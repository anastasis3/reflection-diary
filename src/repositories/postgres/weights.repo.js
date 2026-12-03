/**
 * Topic weights — PostgreSQL driver (Drizzle ORM).
 *
 * Only user_topic_weights is written here. weight_changes and weight_history
 * are filled by the trigger record_weight_change(), so the audit trail
 * cannot be skipped by any code path, including a manual SQL edit.
 */
import { and, asc, desc, eq, gte } from 'drizzle-orm';
import { orm } from '../../data/db.js';
import { userTopicWeights, weightChanges, weightHistory } from '../../data/schema.js';
import { ZONE_IDS } from '../../data/zones.js';

const round3 = (w) => Math.round(Math.min(1, Math.max(0, w)) * 1000) / 1000;

const COLS = {
  userId: userTopicWeights.userId,
  zoneId: userTopicWeights.zoneId,
  weight: userTopicWeights.weight,
  isMuted: userTopicWeights.isMuted,
  source: userTopicWeights.source,
  updatedAt: userTopicWeights.updatedAt,
};

const HISTORY_COLS = {
  userId: weightHistory.userId,
  zoneId: weightHistory.zoneId,
  asOf: weightHistory.asOf,
  weight: weightHistory.weight,
};

export async function listForUser(userId) {
  return orm().select(COLS).from(userTopicWeights).where(eq(userTopicWeights.userId, userId));
}

export async function find(userId, zoneId) {
  const [row] = await orm()
    .select(COLS)
    .from(userTopicWeights)
    .where(and(eq(userTopicWeights.userId, userId), eq(userTopicWeights.zoneId, zoneId)));
  return row ?? null;
}

/**
 * Creates or updates one weight. A field left out of `patch` keeps its
 * current value (or the default, for a new row).
 *
 * @param {{weight?: number, isMuted?: boolean, source: string}} patch
 */
export async function set(userId, zoneId, patch) {
  const changes = { source: patch.source };
  if (patch.weight !== undefined) changes.weight = round3(patch.weight);
  if (patch.isMuted !== undefined) changes.isMuted = Boolean(patch.isMuted);

  const [row] = await orm()
    .insert(userTopicWeights)
    .values({ userId, zoneId, weight: 0, isMuted: false, ...changes })
    .onConflictDoUpdate({ target: [userTopicWeights.userId, userTopicWeights.zoneId], set: changes })
    .returning(COLS);
  return row;
}

export async function seedFromQuiz(userId, answers) {
  for (const zoneId of ZONE_IDS) {
    const answer = answers.find((a) => a.zoneId === zoneId);
    await set(userId, zoneId, {
      weight: answer ? (answer.value - 1) / 4 : 0.5,
      isMuted: false,
      source: 'quiz',
    });
  }
  return listForUser(userId);
}

export async function historyForZone(userId, zoneId, fromDay) {
  return orm()
    .select(HISTORY_COLS)
    .from(weightHistory)
    .where(
      and(
        eq(weightHistory.userId, userId),
        eq(weightHistory.zoneId, zoneId),
        fromDay ? gte(weightHistory.asOf, fromDay) : undefined,
      ),
    )
    .orderBy(asc(weightHistory.asOf));
}

export async function historyForUser(userId) {
  return orm()
    .select(HISTORY_COLS)
    .from(weightHistory)
    .where(eq(weightHistory.userId, userId))
    .orderBy(asc(weightHistory.asOf), asc(weightHistory.zoneId));
}

export async function changesForUser(userId) {
  return orm()
    .select({
      id: weightChanges.id,
      userId: weightChanges.userId,
      zoneId: weightChanges.zoneId,
      oldWeight: weightChanges.oldWeight,
      newWeight: weightChanges.newWeight,
      oldMuted: weightChanges.oldMuted,
      newMuted: weightChanges.newMuted,
      source: weightChanges.source,
      changedAt: weightChanges.changedAt,
    })
    .from(weightChanges)
    .where(eq(weightChanges.userId, userId))
    .orderBy(desc(weightChanges.changedAt), desc(weightChanges.id));
}

export async function removeAllForUser(userId) {
  const db = orm();
  await db.delete(userTopicWeights).where(eq(userTopicWeights.userId, userId));
  await db.delete(weightHistory).where(eq(weightHistory.userId, userId));
  await db.delete(weightChanges).where(eq(weightChanges.userId, userId));
}

export default {
  listForUser, find, set, seedFromQuiz, historyForZone, historyForUser, changesForUser, removeAllForUser,
};
