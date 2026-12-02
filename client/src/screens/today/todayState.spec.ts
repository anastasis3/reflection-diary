/** The Today state machine: which view follows which action. */
import { describe, expect, it } from 'vitest';
import { initialView, todayReducer } from './todayState.ts';
import type { SavedEntry, TodayView } from './todayState.ts';

const saved: SavedEntry = {
  id: 'q1',
  zone: 'work',
  text: 'A long day',
  at: '2026-12-01T18:00:00Z',
  analysis: 'classified',
};
const run = (...actions: Parameters<typeof todayReducer>[1][]): TodayView => actions.reduce(todayReducer, initialView);

describe('todayReducer', () => {
  it('opens on the picker, or on "done" when something is already answered', () => {
    expect(run({ type: 'loaded', active: null, anyAnswered: false }).phase).toBe('picker');
    expect(run({ type: 'loaded', active: null, anyAnswered: true }).phase).toBe('done');
  });

  it('reopens the question that was being written', () => {
    const v = run({ type: 'loaded', active: 'q2', anyAnswered: true });
    expect(v).toMatchObject({ phase: 'writer', active: 'q2' });
  });

  it('goes picker → writer → saved → done', () => {
    const v = run(
      { type: 'choose', id: 'q1' },
      { type: 'saved', saved, change: null },
      { type: 'rated', rating: 'up' },
    );
    expect(v).toMatchObject({ phase: 'saved', rating: 'up', active: null });
    expect(todayReducer(v, { type: 'dayDone' })).toMatchObject({ phase: 'done', saved: null, arrive: true });
  });

  it('does not jump to "done" if the person has already moved on', () => {
    const v = run({ type: 'saved', saved, change: null }, { type: 'choose', id: 'q2' }, { type: 'dayDone' });
    expect(v).toMatchObject({ phase: 'writer', active: 'q2' });
  });

  it('opens and closes the review of today', () => {
    const done = run({ type: 'loaded', active: null, anyAnswered: true });
    const review = todayReducer(done, { type: 'review' });
    expect(review.phase).toBe('review');
    expect(todayReducer(review, { type: 'closeReview' }).phase).toBe('done');
    expect(todayReducer(done, { type: 'another' }).phase).toBe('picker');
  });

  it('closes "Why this question?" when another question is chosen', () => {
    const open = run({ type: 'choose', id: 'q1' }, { type: 'toggleExplain' });
    expect(open.explain).toBe(true);
    expect(todayReducer(open, { type: 'choose', id: 'q2' }).explain).toBe(false);
  });
});
