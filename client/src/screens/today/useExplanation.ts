/**
 * Scenario "Why this question?": fetched from the server only when asked,
 * after the choice (GET /prompts/:id/explanation), and remembered for the day.
 * The explanation tells the truth, including when the reason was chance.
 */
import { useCallback, useState } from 'react';
import { api } from '../../lib/api.ts';
import { memory } from './memory.ts';

export function useExplanation() {
  const [why, setWhy] = useState<Record<string, string>>(memory.why);

  const fetchWhy = useCallback(async (id: string) => {
    if (memory.why[id]) return;
    let text: string;
    try {
      text = (await api.explanation(id)).text;
    } catch (e) {
      text = (e as Error).message;
    }
    memory.why = { ...memory.why, [id]: text };
    setWhy(memory.why);
  }, []);

  return { why, fetchWhy };
}
