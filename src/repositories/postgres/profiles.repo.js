/** Profiles — PostgreSQL driver (Drizzle ORM). Table: profiles. */
import { eq, sql } from 'drizzle-orm';
import { orm } from '../../data/db.js';
import { profiles } from '../../data/schema.js';

const COLS = {
  id: profiles.id,
  displayName: profiles.displayName,
  onboardingStartedAt: profiles.onboardingStartedAt,
  onboardingCompletedAt: profiles.onboardingCompletedAt,
  createdAt: profiles.createdAt,
};

export async function findById(userId) {
  const [row] = await orm().select(COLS).from(profiles).where(eq(profiles.id, userId));
  return row ?? null;
}

export async function create(userId, { displayName = null } = {}) {
  const [row] = await orm()
    .insert(profiles)
    .values({ id: userId, displayName, onboardingStartedAt: sql`now()` })
    .returning(COLS);
  return row;
}

export async function setDisplayName(userId, displayName) {
  const [row] = await orm()
    .update(profiles)
    .set({ displayName })
    .where(eq(profiles.id, userId))
    .returning(COLS);
  return row ?? null;
}

export async function markOnboardingComplete(userId) {
  const [row] = await orm()
    .update(profiles)
    .set({ onboardingCompletedAt: sql`now()` })
    .where(eq(profiles.id, userId))
    .returning(COLS);
  return row ?? null;
}

export async function remove(userId) {
  await orm().delete(profiles).where(eq(profiles.id, userId));
}

export default { findById, create, setDisplayName, markOnboardingComplete, remove };
