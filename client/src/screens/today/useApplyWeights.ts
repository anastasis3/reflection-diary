/**
 * Moving weights on the screen after the server has moved them: the profile
 * (the radar springs to the new shape) and today's point of the week strip.
 */
import { useCallback } from 'react';
import type { Weights, ZoneId } from '../../lib/types.ts';
import { useDiary } from '../../state/DiaryContext.tsx';

export function useApplyWeights() {
  const { profile, setProfile, setWeek } = useDiary();
  return useCallback(
    (updates: Partial<Record<ZoneId, number>>) => {
      const weights: Weights = { ...profile.weights, ...updates };
      setProfile((p) => ({ ...p, weights }));
      setWeek((w) =>
        w?.days?.length ? { ...w, days: w.days.map((d, i) => (i === w.days.length - 1 ? { ...d, weights } : d)) } : w,
      );
    },
    [profile.weights, setProfile, setWeek],
  );
}
