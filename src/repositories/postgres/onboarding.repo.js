/** Onboarding answers — PostgreSQL driver (Drizzle ORM). Table: onboarding_answers. */
import { eq, sql } from 'drizzle-orm';
import { orm } from '../../data/db.js';
import { onboardingAnswers } from '../../data/schema.js';

const COLS = {
  userId: onboardingAnswers.userId,
  zoneId: onboardingAnswers.zoneId,
  value: onboardingAnswers.value,
  answeredAt: onboardingAnswers.answeredAt,
};

export async function listForUser(userId) {
  return orm().select(COLS).from(onboardingAnswers).where(eq(onboardingAnswers.userId, userId));
}

export async function upsert(userId, zoneId, value) {
  const [row] = await orm()
    .insert(onboardingAnswers)
    .values({ userId, zoneId, value })
    .onConflictDoUpdate({
      target: [onboardingAnswers.userId, onboardingAnswers.zoneId],
      set: { value, answeredAt: sql`now()` },
    })
    .returning(COLS);
  return row;
}

export async function removeAllForUser(userId) {
  await orm().delete(onboardingAnswers).where(eq(onboardingAnswers.userId, userId));
}

export default { listForUser, upsert, removeAllForUser };
