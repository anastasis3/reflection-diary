/**
 * What follows from the list of entries. Several screens need the same
 * numbers (how often each zone came up), so they are computed once, here.
 */
import { ZONES } from './zones.ts';
import { todayIso } from './format.ts';
import type { Entry, ProfileResponse, Weights, ZoneId } from './types.ts';

/** An entry "mentions" a zone when the classifier scored it at least this. */
export const MENTION_THRESHOLD = 0.5; // the same rule as the server's insight

export interface EntryStats {
  /** entries mentioning each zone in the last 5 weeks */
  mentions: Record<ZoneId, number>;
  /** per zone, [W1..W5] — W5 is the most recent 7 days */
  weekly: Record<ZoneId, number[]>;
  /** the day of the newest entry mentioning each zone */
  lastMention: Partial<Record<ZoneId, string>>;
  /** entries in the last 5 weeks */
  entries35: number;
}

/** `entries` is newest first. */
export function entryStats(entries: Entry[]): EntryStats {
  const now = Date.parse(`${todayIso()}T00:00:00Z`);
  const daysAgo = (e: Entry) => Math.floor((now - Date.parse(`${e.day}T00:00:00Z`)) / 86_400_000); // 0 = today
  const mentions = Object.fromEntries(ZONES.map((z) => [z, 0])) as Record<ZoneId, number>;
  const weekly = Object.fromEntries(ZONES.map((z) => [z, [0, 0, 0, 0, 0]])) as Record<ZoneId, number[]>;
  const lastMention: Partial<Record<ZoneId, string>> = {};
  for (const e of entries) {
    const ago = daysAgo(e);
    for (const z of ZONES) {
      if ((e.scores?.[z] ?? 0) < MENTION_THRESHOLD) continue;
      if (!lastMention[z]) lastMention[z] = e.day;
      if (ago < 35) {
        mentions[z] += 1;
        weekly[z][4 - Math.floor(ago / 7)] += 1;
      }
    }
  }
  return { mentions, weekly, lastMention, entries35: entries.filter((e) => daysAgo(e) < 35).length };
}

/** The profile as the screens use it. */
export interface Profile {
  weights: Weights;
  startW: Weights;
  muted: ZoneId[];
}

/** A /profile response as the screens use it. */
export function fromProfile(profile: ProfileResponse): Profile {
  return {
    weights: Object.fromEntries(profile.zones.map((r) => [r.zone.id, r.weight])) as Weights,
    startW: Object.fromEntries(profile.zones.map((r) => [r.zone.id, r.startWeight ?? r.weight])) as Weights,
    muted: profile.zones.filter((r) => r.isMuted).map((r) => r.zone.id),
  };
}
