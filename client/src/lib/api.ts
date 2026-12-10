/**
 * The only place the front-end talks to the server.
 *
 * Every screen calls a named function from here, never `fetch` directly. That
 * gives one place to attach the token, one place to turn an error response
 * into a thrown `ApiError`, and one list of the endpoints the interface uses —
 * which is also how a reader checks that it agrees with docs/openapi.yaml.
 */

import type {
  ChooseResponse,
  Consent,
  Entry,
  Explanation,
  OnboardingState,
  ProfileResponse,
  SaveEntryResponse,
  Session,
  Snapshots,
  TodayResponse,
  User,
  ZoneId,
} from './types.ts';

const BASE = '/api';
const TOKEN_KEY = 'reflection-diary.token';

/** The error every failed call throws. `fields` drives the inline messages. */
export interface FieldIssue {
  field: string;
  message: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: FieldIssue[];

  constructor(status: number, code: string, message: string, details?: FieldIssue[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details ?? [];
  }

  /** Validation messages keyed by field name, for marking inputs. */
  get fields(): Record<string, string> {
    return Object.fromEntries(this.details.map((d) => [d.field, d.message]));
  }
}

/** The bearer token, kept in this browser between visits. */
export const token = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (value: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, value);
    } catch {
      /* private mode */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/**
 * A signed-in request answered 401 means the session is over: the token has
 * expired, or the account no longer exists. The app registers one handler
 * here (App.jsx) that signs out and opens the login page. Wrong credentials
 * on the login form are a 401 too, but there is no session to end then, so
 * the /auth/login, /auth/register and password-reset calls never trigger it.
 */
let sessionExpired: (() => void) | null = null;
export const onSessionExpired = (handler: (() => void) | null): void => {
  sessionExpired = handler;
};
const SIGN_IN_PATHS = ['/auth/login', '/auth/register', '/auth/forgot', '/auth/reset'];

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const stored = token.get();
  if (stored) headers.authorization = `Bearer ${stored}`;

  let response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // Never reached the server: offline, or the server is down.
    throw new ApiError(0, 'OFFLINE', 'No connection to the server. Your text is kept on this device.');
  }

  if (response.status === 204) return null as T;
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = payload?.error ?? {};
    if (response.status === 401 && stored && !SIGN_IN_PATHS.includes(path)) {
      token.clear();
      sessionExpired?.();
      throw new ApiError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
    }
    if (response.status === 401) token.clear();
    throw new ApiError(
      response.status,
      error.code ?? 'UNKNOWN',
      error.message ?? 'Something went wrong.',
      error.details,
    );
  }
  return payload as T;
}

// The type parameter names what the endpoint sends back (lib/types.ts).
// Responses the screens only pass through untouched stay loosely typed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const get = <T = Loose>(path: string) => request<T>('GET', path);
const post = <T = Loose>(path: string, body?: unknown) => request<T>('POST', path, body);
const patch = <T = Loose>(path: string, body?: unknown) => request<T>('PATCH', path, body);
const del = <T = Loose>(path: string) => request<T>('DELETE', path);

export const api = {
  // --- account --------------------------------------------------------------
  register: (payload: {
    name: string;
    email: string;
    password: string;
    acceptPrivacyNotice: boolean;
    acceptAiProcessing: boolean;
  }) => post<Session>('/auth/register', payload),
  login: (payload: { email: string; password: string }) => post<Session>('/auth/login', payload),
  me: () => get<{ user: User }>('/auth/me'),
  forgotPassword: (email: string) => post<{ sent: boolean }>('/auth/forgot', { email }),
  resetPassword: (resetToken: string, password: string) =>
    post<Session>('/auth/reset', { token: resetToken, password }),
  setName: (name: string | null) => patch<{ user: User }>('/account/name', { name }),

  // --- the quiz -------------------------------------------------------------
  onboarding: () => get<OnboardingState>('/onboarding'),
  answerStatement: (zoneId: ZoneId, value: number) => post('/onboarding/answers', { zoneId, value }),
  completeOnboarding: () => post('/onboarding/complete'),

  // --- three questions a day ------------------------------------------------
  today: () => get<TodayResponse>('/prompts/today'),
  choose: (promptShownId: string) => post<ChooseResponse>(`/prompts/${promptShownId}/choose`),
  explanation: (promptShownId: string) => get<Explanation>(`/prompts/${promptShownId}/explanation`),
  rate: (promptShownId: string, relevant: boolean) =>
    post<{ promptShownId: string; relevanceRating: boolean }>(`/prompts/${promptShownId}/rating`, { relevant }),

  // --- entries --------------------------------------------------------------
  saveEntry: (text: string, promptShownId: string | null) =>
    post<SaveEntryResponse>('/entries', { text, promptShownId }),
  entries: (filters: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams(
      Object.entries(filters).filter((pair): pair is [string, string] => pair[1] !== undefined && pair[1] !== ''),
    );
    return get<{ entries: Entry[] }>(`/entries${query.size ? `?${query}` : ''}`);
  },

  // --- the topic profile ----------------------------------------------------
  profile: () => get<ProfileResponse>('/profile'),
  insight: () => get('/profile/insight'),
  snapshots: (days = 7) => get<Snapshots>(`/profile/history?days=${days}`),
  updateWeights: (zones: { zoneId: ZoneId; weight: number; isMuted: boolean }[]) =>
    patch<ProfileResponse>('/profile/weights', { zones }),
  trend: (zone: ZoneId, days = 30) => get(`/profile/trend?zone=${zone}&days=${days}`),
  changes: () => get('/profile/changes'),

  // --- history --------------------------------------------------------------
  historySummary: () => get('/history/summary'),
  calendar: (month: string) => get(`/history/calendar?month=${month}`),
  day: (day: string) => get(`/history/day/${day}`),

  // --- settings -------------------------------------------------------------
  consents: () => get<{ consents: Consent[] }>('/account/consents'),
  withdrawAiConsent: () => del<{ consents: Consent[] }>('/account/consents/ai-processing'),
  grantAiConsent: () => post<{ consents: Consent[] }>('/account/consents/ai-processing'),
  exportData: () => get('/account/export'),
  deleteAccount: () => del('/account'),
};

export default api;
