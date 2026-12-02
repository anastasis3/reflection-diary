/**
 * What Today remembers while the person visits another screen and comes back
 * the same day: the question being written, the explanations already
 * fetched, and the "moved up" lines. Kept outside React on purpose: the
 * screen component is unmounted while another screen is shown.
 */
import type { Boost } from '../../lib/types.ts';

export const memory: {
  day: string | null;
  active: string | null;
  why: Record<string, string>;
  boosted: Record<string, Boost>;
} = { day: null, active: null, why: {}, boosted: {} };

/** A new day forgets the old one. */
export function startDay(day: string): void {
  if (memory.day !== day) Object.assign(memory, { day, active: null, why: {}, boosted: {} });
}
