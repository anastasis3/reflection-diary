/**
 * Scenario "pick a question": open it for writing and tell the server
 * (POST /prompts/:id/choose). The first pick of a question moves its zone up
 * a little — the choice itself is a signal — and that is shown at once.
 */
import { useCallback, useState } from 'react';
import { api } from '../../lib/api.ts';
import type { Boost, Question } from '../../lib/types.ts';
import { useDiary } from '../../state/DiaryContext.tsx';
import { memory } from './memory.ts';
import type { TodayAction } from './todayState.ts';
import { useApplyWeights } from './useApplyWeights.ts';

export function useChooseQuestion(
  dispatch: (action: TodayAction) => void,
  updateQuestion: (id: string, changes: Partial<Question>) => void,
) {
  const { notify } = useDiary();
  const applyWeights = useApplyWeights();
  const [boosted, setBoosted] = useState<Record<string, Boost>>(memory.boosted);

  const choose = useCallback(
    async (id: string) => {
      memory.active = id;
      dispatch({ type: 'choose', id });
      try {
        const { question, boost } = await api.choose(id);
        updateQuestion(id, question);
        if (boost) {
          memory.boosted = { ...memory.boosted, [id]: boost };
          setBoosted(memory.boosted);
          applyWeights({ [boost.zone.id]: boost.to });
        }
      } catch (error) {
        notify((error as Error).message);
      }
    },
    [dispatch, updateQuestion, applyWeights, notify],
  );

  const back = useCallback(() => {
    memory.active = null;
    dispatch({ type: 'back' });
  }, [dispatch]);

  return { choose, back, boosted };
}
