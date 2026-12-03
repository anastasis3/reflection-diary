/**
 * Consents — PostgreSQL driver (Drizzle ORM). Table: consents.
 * Withdrawal sets withdrawn_at; consenting again inserts a new row (the
 * partial unique index allows one active row per purpose).
 */
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { orm } from '../../data/db.js';
import { consents } from '../../data/schema.js';

const COLS = {
  id: consents.id,
  userId: consents.userId,
  purpose: consents.purpose,
  textVersion: consents.textVersion,
  grantedAt: consents.grantedAt,
  withdrawnAt: consents.withdrawnAt,
};

/** The latest consent event per purpose. */
export async function listForUser(userId) {
  return orm()
    .selectDistinctOn([consents.purpose], COLS)
    .from(consents)
    .where(eq(consents.userId, userId))
    .orderBy(consents.purpose, desc(consents.grantedAt), desc(consents.id));
}

export async function find(userId, purpose) {
  const [row] = await orm()
    .select(COLS)
    .from(consents)
    .where(and(eq(consents.userId, userId), eq(consents.purpose, purpose)))
    .orderBy(desc(consents.grantedAt), desc(consents.id))
    .limit(1);
  return row ?? null;
}

export async function grant(userId, purpose, textVersion = 'v1.0') {
  const current = await find(userId, purpose);
  if (current && !current.withdrawnAt) return current;
  const [row] = await orm().insert(consents).values({ userId, purpose, textVersion }).returning(COLS);
  return row;
}

export async function withdraw(userId, purpose) {
  await orm()
    .update(consents)
    .set({ withdrawnAt: sql`now()` })
    .where(and(eq(consents.userId, userId), eq(consents.purpose, purpose), isNull(consents.withdrawnAt)));
  return find(userId, purpose);
}

export async function isActive(userId, purpose) {
  const consent = await find(userId, purpose);
  return Boolean(consent && !consent.withdrawnAt);
}

export async function removeAllForUser(userId) {
  await orm().delete(consents).where(eq(consents.userId, userId));
}

export default { listForUser, find, grant, withdraw, isActive, removeAllForUser };
