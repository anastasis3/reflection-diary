/**
 * The state the screens share: who is signed in, the nine weights, the
 * entries, the week, and the messages at the top of the screen.
 *
 * The server owns the data. This context holds what the screens show and
 * offers one loader per kind of data, so Today, Profile and History load and
 * count the same way.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { api, token } from '../lib/api.ts';
import { entryStats, fromProfile } from '../lib/stats.ts';
import type { EntryStats, Profile } from '../lib/stats.ts';
import type { Entry, ProfileResponse, Session, Snapshots, User } from '../lib/types.ts';

export interface Notice {
  id: number;
  message: string;
  /** 'e' error, 'i' information */
  kind: 'e' | 'i';
}

export interface Diary {
  user: User | null;
  setUser: Dispatch<SetStateAction<User | null>>;
  signIn: (session: Session) => void;
  signOut: () => void;
  profile: Profile;
  setProfile: Dispatch<SetStateAction<Profile>>;
  applyProfile: (response: ProfileResponse) => void;
  loadProfile: () => Promise<void>;
  entries: Entry[];
  setEntries: Dispatch<SetStateAction<Entry[]>>;
  loadEntries: () => Promise<Entry[]>;
  stats: EntryStats;
  week: Snapshots | null;
  setWeek: Dispatch<SetStateAction<Snapshots | null>>;
  loadWeek: () => Promise<void>;
  notices: Notice[];
  notify: (message: string, kind?: Notice['kind']) => void;
}

const EMPTY_PROFILE = { weights: {}, startW: {}, muted: [] } as unknown as Profile;

const DiaryContext = createContext<Diary | null>(null);

export function DiaryProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [week, setWeek] = useState<Snapshots | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextNotice = useRef(0);

  const applyProfile = useCallback((response: ProfileResponse) => setProfile(fromProfile(response)), []);
  const loadProfile = useCallback(async () => applyProfile(await api.profile()), [applyProfile]);
  const loadEntries = useCallback(async () => {
    const list = (await api.entries()).entries;
    setEntries(list);
    return list;
  }, []);
  const loadWeek = useCallback(async () => setWeek(await api.snapshots(7)), []);

  /** A message at the top of the screen; it goes away after seven seconds. */
  const notify = useCallback((message: string, kind: Notice['kind'] = 'e') => {
    nextNotice.current += 1;
    const id = nextNotice.current;
    // the same message twice at once (two requests failing for one reason) shows once
    setNotices((list) => (list.some((n) => n.message === message) ? list : [...list, { id, message, kind }]));
    setTimeout(() => setNotices((list) => list.filter((n) => n.id !== id)), 7000);
  }, []);

  const signIn = useCallback(({ user: account, token: value }: Session) => {
    token.set(value);
    setUser(account);
  }, []);

  const signOut = useCallback(() => {
    token.clear();
    setUser(null);
    setEntries([]);
    setWeek(null);
  }, []);

  const stats = useMemo(() => entryStats(entries), [entries]);

  const value: Diary = {
    user,
    setUser,
    signIn,
    signOut,
    profile,
    setProfile,
    applyProfile,
    loadProfile,
    entries,
    setEntries,
    loadEntries,
    stats,
    week,
    setWeek,
    loadWeek,
    notices,
    notify,
  };
  return <DiaryContext.Provider value={value}>{children}</DiaryContext.Provider>;
}

export function useDiary(): Diary {
  const diary = useContext(DiaryContext);
  if (!diary) throw new Error('useDiary() is used outside <DiaryProvider>.');
  return diary;
}
