/**
 * Entries — PostgreSQL driver (Drizzle ORM). Tables: entries, entry_topic_scores.
 *
 * The text is encrypted here, on the way in, and decrypted on the way out
 * (AES-256-GCM, utils/crypto.js). The database holds ciphertext only, which
 * is why there is no text search in SQL and filtering uses the stored
 * classification.
 *
 * Reads return the same shape as the memory driver: the entry with `scores`,
 * `topZoneId` and `question` attached, from a single query.
 */
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { orm } from '../../data/db.js';
import { entries, entryTopicScores, promptsShown } from '../../data/schema.js';
import { encrypt, decrypt } from '../../utils/crypto.js';

/** All nine-or-fewer scores of the entry as one JSON object, inside the same query. */
const scoresOfEntry = sql`coalesce(
  (select jsonb_object_agg(${entryTopicScores.zoneId}, ${entryTopicScores.score})
   from ${entryTopicScores} where ${entryTopicScores.entryId} = ${entries.id}),
  '{}'::jsonb)`;

/** The UTC calendar day an entry was written on. */
const dayOfEntry = sql`(${entries.createdAt} at time zone 'UTC')::date`;

function selectEntries() {
  return orm()
    .select({
      id: entries.id,
      userId: entries.userId,
      textEncrypted: entries.textEncrypted,
      status: entries.status,
      createdAt: entries.createdAt,
      classifiedAt: entries.classifiedAt,
      scores: scoresOfEntry,
      psId: promptsShown.id,
      psPromptId: promptsShown.promptId,
      psPromptText: promptsShown.promptText,
      psZoneId: promptsShown.zoneId,
      psRating: promptsShown.relevanceRating,
    })
    .from(entries)
    .leftJoin(promptsShown, eq(promptsShown.entryId, entries.id));
}

function topOf(scores) {
  const list = Object.entries(scores).filter(([, v]) => v > 0);
  if (list.length === 0) return null;
  return list.sort((a, b) => b[1] - a[1])[0][0];
}

function hydrate(row) {
  if (!row) return null;
  const scores = Object.fromEntries(Object.entries(row.scores).map(([k, v]) => [k, Number(v)]));
  return {
    id: row.id,
    userId: row.userId,
    text: decrypt(row.textEncrypted),
    status: row.status,
    createdAt: row.createdAt,
    classifiedAt: row.classifiedAt,
    scores,
    topZoneId: topOf(scores),
    question: row.psId
      ? {
          promptShownId: row.psId,
          promptId: row.psPromptId,
          promptText: row.psPromptText,
          zoneId: row.psZoneId,
          relevanceRating: row.psRating,
        }
      : null,
  };
}

export async function findById(id) {
  const [row] = await selectEntries().where(eq(entries.id, id));
  return hydrate(row);
}

export async function create({ userId, text }) {
  const [row] = await orm()
    .insert(entries)
    .values({ userId, textEncrypted: encrypt(text), status: 'saved' })
    .returning({ id: entries.id });
  return findById(row.id);
}

export async function listForUser(userId, { zoneId, from, to } = {}) {
  const rows = await selectEntries()
    .where(
      and(
        eq(entries.userId, userId),
        from ? sql`${dayOfEntry} >= ${from}::date` : undefined,
        to ? sql`${dayOfEntry} <= ${to}::date` : undefined,
      ),
    )
    .orderBy(desc(entries.createdAt));
  const out = rows.map(hydrate);
  return zoneId ? out.filter((e) => e.topZoneId === zoneId) : out;
}

/** Stores the classifier's scores and marks the entry classified, in one transaction. */
export async function saveScores(entryId, scores) {
  await orm().transaction(async (tx) => {
    await tx
      .update(entries)
      .set({ status: 'classified', classifiedAt: sql`now()` })
      .where(eq(entries.id, entryId));
    await tx.delete(entryTopicScores).where(eq(entryTopicScores.entryId, entryId));
    const zones = Object.keys(scores);
    if (zones.length > 0) {
      await tx.insert(entryTopicScores).values(
        zones.map((zoneId) => ({ entryId, zoneId, score: Math.round(scores[zoneId] * 1000) / 1000 })),
      );
    }
  });
  return findById(entryId);
}

export async function markFailed(entryId) {
  await orm()
    .update(entries)
    .set({ status: 'classification_failed', classifiedAt: null })
    .where(eq(entries.id, entryId));
  return findById(entryId);
}

export async function countForUser(userId) {
  const [row] = await orm().select({ n: count() }).from(entries).where(eq(entries.userId, userId));
  return row.n;
}

export async function removeAllForUser(userId) {
  await orm().delete(entries).where(eq(entries.userId, userId)); // scores cascade
}

export default { create, findById, listForUser, saveScores, markFailed, countForUser, removeAllForUser };
