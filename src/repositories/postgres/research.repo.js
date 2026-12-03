/**
 * The researcher console's raw rows — PostgreSQL driver (Drizzle ORM).
 * Never reads the text of an entry.
 */
import { eq } from 'drizzle-orm';
import { orm } from '../../data/db.js';
import { authUsers, entries, profiles, promptsShown } from '../../data/schema.js';

/** Participants (with e-mail, for the console only), questions shown, entry events. */
export async function loadRows() {
  const db = orm();
  const [profileRows, shown, entryRows] = await Promise.all([
    db
      .select({
        id: profiles.id,
        createdAt: profiles.createdAt,
        onboardingCompletedAt: profiles.onboardingCompletedAt,
        displayName: profiles.displayName,
        email: authUsers.email,
      })
      .from(profiles)
      .leftJoin(authUsers, eq(authUsers.id, profiles.id))
      .orderBy(profiles.createdAt),
    db
      .select({
        userId: promptsShown.userId,
        zoneId: promptsShown.zoneId,
        selectionReason: promptsShown.selectionReason,
        shownOn: promptsShown.shownOn,
        slot: promptsShown.slot,
        wasChosen: promptsShown.wasChosen,
        chosenAt: promptsShown.chosenAt,
        wasAnswered: promptsShown.wasAnswered,
        relevanceRating: promptsShown.relevanceRating,
        ratedAt: promptsShown.ratedAt,
        explanationOpened: promptsShown.explanationOpened,
        textSource: promptsShown.textSource,
      })
      .from(promptsShown),
    db.select({ userId: entries.userId, createdAt: entries.createdAt, status: entries.status }).from(entries),
  ]);
  return { profiles: profileRows, shown, entries: entryRows };
}

export default { loadRows };
