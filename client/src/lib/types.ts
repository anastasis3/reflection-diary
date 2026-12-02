/**
 * The contracts between the interface and the API: what each endpoint the
 * screens use sends back (see docs/openapi.yaml for the full reference).
 * `npm run typecheck` (and every build) checks the code against these.
 */

export type ZoneId = 'work' | 'people' | 'health' | 'energy' | 'emotion' | 'self' | 'interest' | 'meaning' | 'everyday';

export type Weights = Record<ZoneId, number>;

export interface Zone {
  id: ZoneId;
  name: string;
  short: string;
  colour: string;
  sortOrder?: number;
}

/* ---------- account ---------- */

export interface User {
  id: string;
  email: string;
  displayName: string | null;
  createdAt: string;
  onboardingCompleted: boolean;
  aiProcessingConsent: boolean;
}

/** POST /auth/register, /auth/login, /auth/reset */
export interface Session {
  user: User;
  token: string;
}

export interface Consent {
  purpose: 'privacy_notice' | 'ai_processing' | string;
  active: boolean;
  grantedAt: string;
  withdrawnAt: string | null;
}

/* ---------- the quiz ---------- */

export interface Statement {
  step: number;
  zoneId: ZoneId;
  text: string;
  value: number | null;
}

/** GET /onboarding */
export interface OnboardingState {
  statements: Statement[];
  nextStep: number | null;
  total: number;
}

/* ---------- three questions a day ---------- */

/** One of today's three. Which one is the random control is never sent. */
export interface Question {
  promptShownId: string;
  slot: number;
  day: string;
  text: string;
  zone: Zone;
  wasChosen: boolean;
  wasAnswered: boolean;
  entryId: string | null;
  relevanceRating: boolean | null;
}

/** GET /prompts/today */
export interface TodayResponse {
  day: string;
  questions: Question[];
  answeredCount: number;
  isNew: boolean;
}

/** How far a zone moved, e.g. when its question was picked. */
export interface Boost {
  zone: Zone;
  from: number;
  to: number;
}

/** POST /prompts/:id/choose */
export interface ChooseResponse {
  question: Question;
  boost: Boost | null;
}

/** GET /prompts/:id/explanation */
export interface Explanation {
  zone: Zone;
  weight: number;
  text: string;
}

/* ---------- entries ---------- */

export type Analysis = 'classified' | 'failed' | 'skipped_no_consent';

export interface Entry {
  id: string;
  text: string;
  status: string;
  createdAt: string;
  classifiedAt: string | null;
  day: string;
  zone: Zone | null;
  scores: Partial<Weights> | null;
  prompt: {
    promptShownId: string;
    zoneId: ZoneId;
    zone: Zone;
    text: string | null;
    relevanceRating: boolean | null;
  } | null;
}

export interface WeightChange {
  zoneId: ZoneId;
  zone: Zone;
  from: number;
  to: number;
  delta: number;
}

/** POST /entries */
export interface SaveEntryResponse {
  entry: Entry;
  analysis: Analysis;
  weightChanges: WeightChange[];
  boost: Boost | null;
}

/* ---------- the profile ---------- */

export interface ProfileZone {
  zone: Zone;
  weight: number;
  isMuted: boolean;
  startWeight: number | null;
  delta: number | null;
  askedAbout: boolean;
}

/** GET /profile, PATCH /profile/weights */
export interface ProfileResponse {
  zones: ProfileZone[];
  askedAbout: ZoneId[];
  mutedCount: number;
  totalZones: number;
}

/** GET /profile/history?days= — the whole profile at the end of each day */
export interface Snapshots {
  days: { day: string; weights: Record<ZoneId, number | null> }[];
}
