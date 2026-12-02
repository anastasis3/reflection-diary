/**
 * Loading a screen's data. A screen passes one async function; until it
 * finishes the screen shows "Loading…", and if it fails, the message and a
 * "Try again" button. A 401 (the session has expired) signs the person out,
 * which takes them to the log-in screen.
 */
import { useEffect, useState } from 'react';
import type { DependencyList } from 'react';
import { useDiary } from './DiaryContext.tsx';
import type { ApiError } from '../lib/api.ts';

export interface LoadStatus {
  ready: boolean;
  error: ApiError | null;
  retry: () => void;
}

export function useLoad(load: () => Promise<unknown>, deps: DependencyList = []): LoadStatus {
  const { signOut } = useDiary();
  const [state, setState] = useState<{ ready: boolean; error: ApiError | null }>({ ready: false, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState({ ready: false, error: null });
    load()
      .then(() => {
        if (live) setState({ ready: true, error: null });
      })
      .catch((error: ApiError) => {
        if (!live) return;
        if (error.status === 401) {
          signOut();
          return;
        }
        setState({ ready: false, error });
      });
    return () => {
      live = false;
    };
    // `load` is a new function on every render; the screen says when to reload through `deps`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

/** What a screen shows while its data is loading or failed to load. */
export function LoadState({ state }: { state: LoadStatus }) {
  if (state.error) {
    return (
      <div className="card">
        <p className="card-text">{state.error.message}</p>
        <button className="btn ghost" onClick={state.retry}>
          Try again
        </button>
      </div>
    );
  }
  return <p className="sub">Loading…</p>;
}
