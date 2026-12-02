/**
 * Scenario "save the entry" (POST /entries). The server saves the text first
 * and then has it analysed; the answer says how the profile moved. If saving
 * fails, nothing is lost: the text stays in the box and on this device.
 */
import { useCallback, useState } from 'react';
import { api } from '../../lib/api.ts';
import type { ApiError } from '../../lib/api.ts';
import type { Question, ZoneId } from '../../lib/types.ts';
import { useDiary } from '../../state/DiaryContext.tsx';
import { memory } from './memory.ts';
import type { TodayAction } from './todayState.ts';
import { useApplyWeights } from './useApplyWeights.ts';

interface Options {
  dispatch: (action: TodayAction) => void;
  question: Question | null;
  draft: { text: string; clear: () => void };
  updateQuestion: (id: string, changes: Partial<Question>) => void;
  addWritten: (id: string, text: string, at: string) => void;
}

export function useSaveEntry({ dispatch, question, draft, updateQuestion, addWritten }: Options) {
  const { setEntries, loadEntries } = useDiary();
  const applyWeights = useApplyWeights();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);

  const save = useCallback(async () => {
    if (!question) return;
    const text = draft.text.trim();
    if (!text) {
      setEmpty(true);
      document.getElementById('entry')?.focus();
      return;
    }
    const id = question.promptShownId;
    setSaving(true);
    setError(null);
    let result;
    try {
      result = await api.saveEntry(text, id);
    } catch (e) {
      const code = (e as ApiError).code;
      setSaving(false);
      setError(
        code === 'ALREADY_ANSWERED' || code === 'QUESTION_EXPIRED'
          ? (e as Error).message
          : 'Could not save. Your text is kept on this device — try again.',
      );
      return;
    }
    draft.clear();
    memory.active = null;
    updateQuestion(id, { wasAnswered: true, wasChosen: true, entryId: result.entry.id });
    addWritten(id, result.entry.text, result.entry.createdAt);

    const updates: Partial<Record<ZoneId, number>> = {};
    if (result.boost) updates[result.boost.zone.id] = result.boost.to;
    for (const c of result.weightChanges) updates[c.zoneId] = c.to;
    applyWeights(updates);

    // the line under the chart: the asked zone if it moved, otherwise the biggest move
    const change = result.weightChanges.find((c) => c.zoneId === question.zone.id) ?? result.weightChanges[0] ?? null;
    dispatch({
      type: 'saved',
      change,
      saved: {
        id,
        zone: question.zone.id,
        text: result.entry.text,
        at: result.entry.createdAt,
        analysis: result.analysis,
      },
    });
    setSaving(false);
    setEntries((list) => [result.entry, ...list]);
    loadEntries().catch(() => {}); // refresh the counts quietly
  }, [question, draft, updateQuestion, addWritten, applyWeights, dispatch, setEntries, loadEntries]);

  /** Typing again clears the "write a few words" message. */
  const typed = useCallback((value: string) => {
    if (value.trim()) setEmpty(false);
  }, []);

  return { save, saving, error, empty, typed };
}
