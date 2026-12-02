/**
 * The draft of an entry. It is kept in this browser while the person types
 * and survives a reload or a lost connection (NFR-7); it reaches the server
 * only when Save is pressed. One draft at a time, tied to its question.
 */
import { useCallback, useEffect, useState } from 'react';

const KEY = 'reflection-diary.draft';

export const draftStore = {
  read(id: string): string {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null') as { id: string; text: string } | null;
      return d && d.id === id ? d.text : '';
    } catch {
      return '';
    }
  },
  write(id: string, text: string): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ id, text }));
    } catch {
      /* private mode: the text still stays in the box */
    }
  },
  clear(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};

/** The text box of the question `id`: its value, a setter that also stores it, and clear. */
export function useDraft(id: string | null) {
  const [text, setText] = useState(() => (id ? draftStore.read(id) : ''));

  // another question opened: show its own draft
  useEffect(() => {
    setText(id ? draftStore.read(id) : '');
  }, [id]);

  const change = useCallback(
    (value: string) => {
      setText(value);
      if (id) draftStore.write(id, value);
    },
    [id],
  );

  const clear = useCallback(() => {
    draftStore.clear();
    setText('');
  }, []);

  return { text, change, clear };
}
