/** Server answers the front-end tests use, shaped like the real API (lib/types.ts). */
import type {
  Entry,
  ProfileResponse,
  Question,
  Snapshots,
  TodayResponse,
  User,
  Zone,
  ZoneId,
} from '../src/lib/types.ts';
import { ZONES, ZONE_NAME, ZONE_SHORT, ZONE_COLOUR } from '../src/lib/zones.ts';

export const DAY = new Date().toISOString().slice(0, 10);

export const zone = (id: ZoneId): Zone => ({ id, name: ZONE_NAME[id], short: ZONE_SHORT[id], colour: ZONE_COLOUR[id] });

export const user = (over: Partial<User> = {}): User => ({
  id: 'u1',
  email: 'mia@example.test',
  displayName: 'Mia',
  createdAt: '2026-11-01T10:00:00.000Z',
  onboardingCompleted: true,
  aiProcessingConsent: true,
  ...over,
});

export const question = (id: string, z: ZoneId, text: string, over: Partial<Question> = {}): Question => ({
  promptShownId: id,
  slot: 1,
  day: DAY,
  text,
  zone: zone(z),
  wasChosen: false,
  wasAnswered: false,
  entryId: null,
  relevanceRating: null,
  ...over,
});

export const today = (questions: Question[]): TodayResponse => ({
  day: DAY,
  questions,
  answeredCount: questions.filter((q) => q.wasAnswered).length,
  isNew: false,
});

export const profile = (): ProfileResponse => ({
  zones: ZONES.map((id, i) => ({
    zone: zone(id),
    weight: 0.9 - i * 0.08,
    isMuted: false,
    startWeight: 0.5,
    delta: 0,
    askedAbout: i < 3,
  })),
  askedAbout: ZONES.slice(0, 3),
  mutedCount: 0,
  totalZones: 9,
});

export const week = (): Snapshots => ({
  days: [...Array(7)].map((_, i) => ({
    day: new Date(Date.now() - (6 - i) * 86_400_000).toISOString().slice(0, 10),
    weights: Object.fromEntries(ZONES.map((z) => [z, 0.5])) as Record<ZoneId, number>,
  })),
});

export const entry = (id: string, text: string, q: Question): Entry => ({
  id,
  text,
  status: 'classified',
  createdAt: `${DAY}T18:30:00.000Z`,
  classifiedAt: `${DAY}T18:30:01.000Z`,
  day: DAY,
  zone: q.zone,
  scores: { [q.zone.id]: 0.9 },
  prompt: { promptShownId: q.promptShownId, zoneId: q.zone.id, zone: q.zone, text: q.text, relevanceRating: null },
});
