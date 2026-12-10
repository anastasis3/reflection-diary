/**
 * The nine zones: the same ids, names and colours as the server.
 * The order is the order the zones go round the radar.
 */
import type { Weights, ZoneId } from './types.ts';

export const ZONES: ZoneId[] = [
  'work',
  'energy',
  'emotion',
  'people',
  'self',
  'interest',
  'health',
  'everyday',
  'meaning',
];

export const ZONE_COLOUR: Record<ZoneId, string> = {
  work: '#A99BFF',
  energy: '#F3BE8C',
  self: '#D8B4F2',
  interest: '#8FD1E8',
  meaning: '#B4C6F0',
  everyday: '#95DCC6',
  health: '#9BD9A2',
  people: '#EDB4D0',
  emotion: '#EDD392',
};

// Names from the four WHOQOL-BREF domains and the five PERMA elements,
// adapted as journalling topics (UX specification §1.4).
export const ZONE_NAME: Record<ZoneId, string> = {
  work: 'work & study',
  people: 'close people',
  health: 'health & body',
  energy: 'energy & sleep',
  emotion: 'emotions',
  self: 'self & growth',
  interest: 'interests',
  meaning: 'meaning',
  everyday: 'everyday life',
};

/** The short labels round the radar. */
export const ZONE_SHORT: Record<ZoneId, string> = {
  work: 'work',
  people: 'people',
  health: 'health',
  energy: 'energy',
  emotion: 'emotions',
  self: 'self',
  interest: 'interests',
  meaning: 'meaning',
  everyday: 'everyday',
};

/**
 * A zone's colour, as a CSS variable. The value of --z-<zone> depends on the
 * theme (styles/light.css gives each zone a darker ink that keeps 4.5:1 on a
 * light background), so a switch of theme recolours every chart, chip and
 * label at once, with no re-render. ZONE_COLOUR is the dark-theme value.
 */
export const zc = (z: ZoneId | string): string => (z in ZONE_COLOUR ? `var(--z-${z})` : 'var(--accent)');
export const zl = (z: ZoneId | string): string => ZONE_NAME[z as ZoneId] ?? z;
export const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Zones sorted by weight, highest first: [[zone, weight], …] */
export const sortedZones = (weights: Partial<Weights>): [ZoneId, number][] =>
  (Object.entries(weights) as [ZoneId, number][]).sort((a, b) => b[1] - a[1]);

/** The three zones the diary is asking about (muted ones never count). */
export const topThree = (weights: Partial<Weights>, muted: ZoneId[]): ZoneId[] =>
  sortedZones(weights)
    .filter(([z]) => !muted.includes(z))
    .slice(0, 3)
    .map(([z]) => z);
