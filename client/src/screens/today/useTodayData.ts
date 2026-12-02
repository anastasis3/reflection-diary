/**
 * Scenario "open Today": load the three questions, the profile, the entries
 * and the week, and keep the list of today's questions up to date.
 */
import { useCallback, useState } from 'react';
import { api } from '../../lib/api.ts';
import type { Question } from '../../lib/types.ts';
import { useDiary } from '../../state/DiaryContext.tsx';
import { useLoad } from '../../state/useLoad.tsx';
import { memory, startDay } from './memory.ts';

/** promptShownId -> the text written for it today and when */
export type Written = Record<string, { text: string; at: string }>;

export function useTodayData(onLoaded: (state: { active: string | null; anyAnswered: boolean }) => void) {
  const { loadProfile, loadEntries, loadWeek } = useDiary();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [written, setWritten] = useState<Written>({});

  const status = useLoad(async () => {
    const [today, , entries] = await Promise.all([api.today(), loadProfile(), loadEntries(), loadWeek()]);
    startDay(today.day);
    const texts: Written = {};
    for (const e of entries) {
      if (e.prompt?.promptShownId && e.day === today.day)
        texts[e.prompt.promptShownId] = { text: e.text, at: e.createdAt };
    }
    // the question that was being written before visiting another screen
    const open = today.questions.filter((q) => !q.wasAnswered);
    const active = memory.active && open.some((q) => q.promptShownId === memory.active) ? memory.active : null;
    setQuestions(today.questions);
    setWritten(texts);
    onLoaded({ active, anyAnswered: today.questions.some((q) => q.wasAnswered) });
  });

  const updateQuestion = useCallback((id: string, changes: Partial<Question>) => {
    setQuestions((list) => list.map((q) => (q.promptShownId === id ? { ...q, ...changes } : q)));
  }, []);

  const addWritten = useCallback((id: string, text: string, at: string) => {
    setWritten((w) => ({ ...w, [id]: { text, at } }));
  }, []);

  const find = (id: string | null) => questions.find((q) => q.promptShownId === id) ?? null;

  return {
    status,
    questions,
    open: questions.filter((q) => !q.wasAnswered),
    answered: questions.filter((q) => q.wasAnswered),
    written,
    find,
    updateQuestion,
    addWritten,
  };
}
