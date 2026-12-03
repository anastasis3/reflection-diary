/**
 * Questions shown — PostgreSQL driver (Drizzle ORM). Table: prompts_shown.
 *
 * The database itself guarantees the daily shape: unique (user, day, slot)
 * and unique (user, day, zone). If two requests race to create the same
 * day, the second insert hits those constraints, ON CONFLICT DO NOTHING
 * drops its rows, and both requests read back the same three questions.
 */
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { orm } from '../../data/db.js';
import { promptsShown } from '../../data/schema.js';

export const SELECTION_REASONS = ['top_three', 'exploration', 'baseline_random'];

const COLS = {
  id: promptsShown.id,
  userId: promptsShown.userId,
  promptId: promptsShown.promptId,
  promptText: promptsShown.promptText,
  textSource: promptsShown.textSource,
  zoneId: promptsShown.zoneId,
  selectionReason: promptsShown.selectionReason,
  shownOn: promptsShown.shownOn,
  slot: promptsShown.slot,
  shownAt: promptsShown.shownAt,
  wasChosen: promptsShown.wasChosen,
  chosenAt: promptsShown.chosenAt,
  wasAnswered: promptsShown.wasAnswered,
  entryId: promptsShown.entryId,
  relevanceRating: promptsShown.relevanceRating,
  ratedAt: promptsShown.ratedAt,
  explanationOpened: promptsShown.explanationOpened,
};

/** Updates one row and returns it, or null if there is no such row. */
async function updateOne(id, changes, extraCondition) {
  const [row] = await orm()
    .update(promptsShown)
    .set(changes)
    .where(and(eq(promptsShown.id, id), extraCondition))
    .returning(COLS);
  return row ?? null;
}

export async function listForDay(userId, day) {
  return orm()
    .select(COLS)
    .from(promptsShown)
    .where(and(eq(promptsShown.userId, userId), eq(promptsShown.shownOn, day)))
    .orderBy(asc(promptsShown.slot));
}

export async function createDay(userId, day, questions) {
  await orm()
    .insert(promptsShown)
    .values(
      questions.map((q) => ({
        userId,
        shownOn: day,
        promptId: q.promptId,
        zoneId: q.zoneId,
        selectionReason: q.selectionReason,
        slot: q.slot,
        promptText: q.promptText ?? null,
        textSource: q.textSource ?? 'bank',
      })),
    )
    .onConflictDoNothing();
  return listForDay(userId, day);
}

export async function findById(id) {
  const [row] = await orm().select(COLS).from(promptsShown).where(eq(promptsShown.id, id));
  return row ?? null;
}

export async function listForUser(userId) {
  return orm()
    .select(COLS)
    .from(promptsShown)
    .where(eq(promptsShown.userId, userId))
    .orderBy(desc(promptsShown.shownOn), asc(promptsShown.slot));
}

/** Marks the question picked. `first` is false when it had been picked before. */
export async function choose(id) {
  const row = await updateOne(id, { wasChosen: true, chosenAt: sql`now()` }, eq(promptsShown.wasChosen, false));
  if (row) return { row, first: true };
  return { row: await findById(id), first: false };
}

export async function linkEntry(id, entryId) {
  return updateOne(id, {
    wasChosen: true,
    chosenAt: sql`coalesce(${promptsShown.chosenAt}, now())`,
    wasAnswered: true,
    entryId,
  });
}

export async function rate(id, relevant) {
  return updateOne(id, { relevanceRating: relevant, ratedAt: sql`now()` });
}

export async function markExplanationOpened(id) {
  return updateOne(id, { explanationOpened: true });
}

export async function removeAllForUser(userId) {
  await orm().delete(promptsShown).where(eq(promptsShown.userId, userId));
}

export default {
  SELECTION_REASONS, createDay, findById, listForDay, listForUser, choose, linkEntry, rate,
  markExplanationOpened, removeAllForUser,
};
