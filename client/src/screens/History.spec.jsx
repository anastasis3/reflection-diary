/**
 * History with a slow network: the day card shows only the day that was
 * picked, and a late reply for a day or a month already left is dropped.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiaryProvider } from '../state/DiaryContext.tsx';
import { api } from '../lib/api.ts';
import { todayIso } from '../lib/format.ts';
import { zone } from '../../testing/fixtures.ts';
import { deferred } from '../../testing/deferred.ts';
import History, { resetHistoryMemo } from './History.jsx';

vi.mock('../lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: { historySummary: vi.fn(), calendar: vi.fn(), changes: vi.fn(), entries: vi.fn(), day: vi.fn() },
  };
});

const month = todayIso().slice(0, 7);
const dayOf = (n) => `${month}-${String(n).padStart(2, '0')}`;
const WRITTEN = { 1: 'work', 2: 'people', 3: 'health' };

/** A month where the 1st, 2nd and 3rd have one entry each. */
const calendar = (m = month) => ({
  month: m,
  firstWeekday: 0,
  days: Array.from({ length: 28 }, (_, i) => {
    const n = i + 1;
    const z = m === month ? WRITTEN[n] : undefined;
    return {
      day: `${m}-${String(n).padStart(2, '0')}`,
      dayOfMonth: n,
      entryCount: z ? 1 : 0,
      zones: z ? [zone(z)] : [],
    };
  }),
});

/** One day's answer: a free entry with a text that names the day. */
const dayReply = (n) => ({
  day: dayOf(n),
  questions: [],
  entries: [{ id: `e${n}`, text: `What I wrote on day ${n}.`, zone: zone(WRITTEN[n]), status: 'classified' }],
});

const card = () => screen.getByText(/^(Loading this day…|What I wrote on day \d+\.)$/).closest('.card');
const pick = (n) => screen.getByRole('button', { name: new RegExp(`^\\w+day,? ${n} `) });

beforeEach(() => {
  resetHistoryMemo();
  vi.mocked(api.historySummary).mockResolvedValue({ total: 3, zones: [] });
  vi.mocked(api.calendar).mockResolvedValue(calendar());
  vi.mocked(api.changes).mockResolvedValue({ changes: [] });
  vi.mocked(api.entries).mockResolvedValue({ entries: [] });
  vi.mocked(api.day).mockImplementation(async (d) => dayReply(Number(d.slice(8))));
});

const renderHistory = () =>
  render(
    <DiaryProvider>
      <History />
    </DiaryProvider>,
  );

describe('History with a slow network', () => {
  it('says the picked day is loading instead of showing the previous day under its date', async () => {
    renderHistory();
    expect(await screen.findByText('What I wrote on day 3.')).toBeInTheDocument();
    const slow = deferred();
    vi.mocked(api.day).mockReturnValueOnce(slow.promise);

    await userEvent.click(pick(1));
    expect(within(card()).getByText('Loading this day…')).toBeInTheDocument();
    expect(screen.queryByText('What I wrote on day 3.')).not.toBeInTheDocument();

    await act(async () => slow.resolve(dayReply(1)));
    expect(screen.getByText('What I wrote on day 1.')).toBeInTheDocument();
  });

  it('keeps the last picked day when an earlier reply arrives after it', async () => {
    renderHistory();
    await screen.findByText('What I wrote on day 3.');
    const slowFirst = deferred();
    vi.mocked(api.day).mockReturnValueOnce(slowFirst.promise); // day 1: slow
    const user = userEvent.setup();

    await user.click(pick(1));
    await user.click(pick(2)); // day 2 answers at once
    expect(await screen.findByText('What I wrote on day 2.')).toBeInTheDocument();

    await act(async () => slowFirst.resolve(dayReply(1))); // the late reply for day 1
    expect(screen.getByText('What I wrote on day 2.')).toBeInTheDocument();
    expect(screen.queryByText('What I wrote on day 1.')).not.toBeInTheDocument();
    expect(pick(2)).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows an error with Try again when a day cannot be loaded', async () => {
    renderHistory();
    await screen.findByText('What I wrote on day 3.');
    vi.mocked(api.day).mockRejectedValueOnce(new Error('No connection to the server.'));
    const user = userEvent.setup();

    await user.click(pick(2));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this day: No connection to the server.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('What I wrote on day 2.')).toBeInTheDocument();
  });

  it('drops a late calendar for a month already left', async () => {
    renderHistory();
    await screen.findByText('What I wrote on day 3.');
    const slowPrevious = deferred();
    vi.mocked(api.calendar).mockReturnValueOnce(slowPrevious.promise);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText(/^Loading /)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'today' }));
    expect(await screen.findByRole('button', { name: /, work & study$/ })).toBeInTheDocument();

    const earlier = new Date(`${month}-15T12:00:00Z`);
    earlier.setUTCMonth(earlier.getUTCMonth() - 1);
    await act(async () => slowPrevious.resolve(calendar(earlier.toISOString().slice(0, 7))));
    expect(screen.getByRole('button', { name: /, work & study$/ })).toBeInTheDocument(); // still this month's days
  });
});
