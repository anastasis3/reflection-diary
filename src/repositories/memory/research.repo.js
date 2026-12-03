/**
 * The researcher console's raw rows — memory driver.
 * Never reads the text of an entry.
 */
import store from '../../data/store.js';

/** Participants (with e-mail, for the console only), questions shown, entry events. */
export async function loadRows() {
  const s = store.state;
  return {
    profiles: [...s.profiles]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((p) => ({ ...p, email: s.users.find((u) => u.id === p.id)?.email ?? null })),
    shown: s.promptsShown,
    entries: s.entries.map(({ userId, createdAt, status }) => ({ userId, createdAt, status })),
  };
}

export default { loadRows };
