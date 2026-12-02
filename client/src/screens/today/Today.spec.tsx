/**
 * Today, driven like a person would: pick a question, write, save, rate.
 * The API is replaced by mocks; everything else is the real component tree.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiaryProvider } from '../../state/DiaryContext.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { entry, profile, question, today, week } from '../../../testing/fixtures.ts';
import { memory } from './memory.ts';
import Today from './Today.tsx';

vi.mock('../../lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api.ts')>();
  return {
    ...actual,
    api: {
      today: vi.fn(),
      profile: vi.fn(),
      entries: vi.fn(),
      snapshots: vi.fn(),
      choose: vi.fn(),
      saveEntry: vi.fn(),
      rate: vi.fn(),
      explanation: vi.fn(),
    },
  };
});
// the radar draws SVG geometry jsdom cannot measure; it is tested in the browser
vi.mock('../../components/Radar.jsx', () => ({ default: () => <div data-testid="radar" /> }));

const q1 = question('q1', 'work', 'What took most of your attention at work today?');
const q2 = question('q2', 'energy', 'How did you sleep last night?');
const q3 = question('q3', 'interest', 'What did you want to learn more about this week?');
const TEXT = 'A long day at the library. The hard chapter finally made sense.';

function renderToday() {
  return render(
    <DiaryProvider>
      <Today />
    </DiaryProvider>,
  );
}

async function writeInto(text: string) {
  const user = userEvent.setup();
  await user.click((await screen.findAllByRole('button', { name: 'Write about this ›' }))[0]);
  const box = await screen.findByLabelText('Your entry');
  await user.type(box, text);
  return { user, box };
}

beforeEach(() => {
  Object.assign(memory, { day: null, active: null, why: {}, boosted: {} });
  vi.mocked(api.today).mockResolvedValue(today([q1, q2, q3]));
  vi.mocked(api.profile).mockResolvedValue(profile());
  vi.mocked(api.entries).mockResolvedValue({ entries: [] });
  vi.mocked(api.snapshots).mockResolvedValue(week());
  vi.mocked(api.choose).mockImplementation(async (id) => ({
    question: { ...[q1, q2, q3].find((q) => q.promptShownId === id)!, wasChosen: true },
    boost: null,
  }));
});

describe('Today', () => {
  it('shows the three questions of the day, all alike', async () => {
    renderToday();
    expect(await screen.findByText('Three questions for today')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Write about this ›' })).toHaveLength(3);
    expect(screen.getByText(q2.text)).toBeInTheDocument();
  });

  it('saves an entry, shows how the profile moved, and is done after the rating', async () => {
    vi.mocked(api.saveEntry).mockResolvedValue({
      entry: entry('e1', TEXT, q1),
      analysis: 'classified',
      weightChanges: [{ zoneId: 'work', zone: q1.zone, from: 0.5, to: 0.65, delta: 0.15 }],
      boost: null,
    });
    vi.mocked(api.rate).mockResolvedValue({ promptShownId: 'q1', relevanceRating: true });
    renderToday();

    const { user } = await writeInto(TEXT);
    expect(api.choose).toHaveBeenCalledWith('q1');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));

    expect(api.saveEntry).toHaveBeenCalledWith(TEXT, 'q1');
    expect(await screen.findByText(/Entry saved at/)).toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    expect(screen.getByText(/after this entry/)).toHaveTextContent('work & study 0.50 → 0.65 after this entry');
    expect(localStorage.getItem('reflection-diary.draft')).toBeNull(); // the draft is gone once saved

    await user.click(screen.getByRole('button', { name: /^Relevant/ }));
    expect(api.rate).toHaveBeenCalledWith('q1', true);
    expect(await screen.findByText('That is today done.', {}, { timeout: 2000 })).toBeInTheDocument();
  });

  it('keeps the text when saving fails', async () => {
    vi.mocked(api.saveEntry).mockRejectedValue(new ApiError(0, 'OFFLINE', 'No connection to the server.'));
    renderToday();

    const { user, box } = await writeInto(TEXT);
    await user.click(screen.getByRole('button', { name: 'Save entry' }));

    expect(await screen.findByText(/Could not save\. Your text is kept on this device/)).toBeInTheDocument();
    expect(box).toHaveValue(TEXT);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('does not send an empty entry', async () => {
    renderToday();
    const { user } = await writeInto('   ');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    expect(screen.getByText('Write a few words before saving.').closest('.err')).toHaveClass('on');
    expect(api.saveEntry).not.toHaveBeenCalled();
  });

  it('keeps the draft on the device across a reload (NFR-7)', async () => {
    const first = renderToday();
    await writeInto(TEXT);
    expect(JSON.parse(localStorage.getItem('reflection-diary.draft')!)).toEqual({ id: 'q1', text: TEXT });

    // a reload: the page and its memory are gone, only the browser storage is left
    first.unmount();
    Object.assign(memory, { day: null, active: null, why: {}, boosted: {} });
    renderToday();
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'Write about this ›' }))[0]);
    await waitFor(() => expect(screen.getByLabelText('Your entry')).toHaveValue(TEXT));
  });

  it('opens on "That is today done" when something is already answered', async () => {
    vi.mocked(api.today).mockResolvedValue(
      today([{ ...q1, wasAnswered: true, wasChosen: true, relevanceRating: true }, q2, q3]),
    );
    vi.mocked(api.entries).mockResolvedValue({ entries: [entry('e1', TEXT, q1)] });
    renderToday();
    expect(await screen.findByText('That is today done.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Answer another (2 left)' })).toBeInTheDocument();
  });
});
