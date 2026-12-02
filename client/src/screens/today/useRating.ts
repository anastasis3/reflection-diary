/**
 * Scenario "rate the question" (POST /prompts/:id/rating), only after it is
 * answered. A short burst plays at the button; once it has played, there is
 * nothing left to do today, so the card turns into "That is today done".
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.ts';
import { reduceMotion } from '../../lib/format.ts';
import type { Question } from '../../lib/types.ts';
import { useDiary } from '../../state/DiaryContext.tsx';
import type { Rating, SavedEntry, TodayAction } from './todayState.ts';

export interface Burst {
  kind: Rating;
  rect: DOMRect;
  key: number;
}

export function useRating(
  dispatch: (action: TodayAction) => void,
  saved: SavedEntry | null,
  current: Rating | null,
  updateQuestion: (id: string, changes: Partial<Question>) => void,
) {
  const { notify } = useDiary();
  const [burst, setBurst] = useState<Burst | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(timer.current), []);

  const rate = useCallback(
    async (kind: Rating, button: HTMLElement) => {
      if (!saved || current === kind) return;
      const rect = button.getBoundingClientRect();
      try {
        await api.rate(saved.id, kind === 'up');
      } catch (error) {
        notify((error as Error).message);
        return;
      }
      dispatch({ type: 'rated', rating: kind });
      updateQuestion(saved.id, { relevanceRating: kind === 'up' });
      if (!reduceMotion()) setBurst({ kind, rect, key: Date.now() });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => dispatch({ type: 'dayDone' }), reduceMotion() ? 400 : 1300);
    },
    [saved, current, dispatch, updateQuestion, notify],
  );

  return { rate, burst, clearBurst: useCallback(() => setBurst(null), []) };
}
