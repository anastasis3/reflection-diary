/**
 * The onboarding quiz (classic card — the tests run with "reduce motion",
 * which is also what the interface shows then): resuming after a reload,
 * saving each answer, and finishing.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiaryProvider } from '../../state/DiaryContext.tsx';
import { api } from '../../lib/api.ts';
import { ZONES } from '../../lib/zones.ts';
import { profile } from '../../../testing/fixtures.ts';
import Quiz from './Quiz.jsx';

vi.mock('../../lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: { onboarding: vi.fn(), answerStatement: vi.fn(), completeOnboarding: vi.fn(), profile: vi.fn() },
  };
});

/** The nine statements; the first `answered` of them already have an answer. */
function quizState(answered) {
  return {
    statements: ZONES.map((zoneId, i) => ({
      step: i + 1,
      zoneId,
      text: `Statement about ${zoneId}.`,
      value: i < answered ? 4 : null,
    })),
    nextStep: answered < 9 ? answered + 1 : null,
    total: 9,
  };
}

const renderQuiz = () =>
  render(
    <DiaryProvider>
      <Quiz />
    </DiaryProvider>,
  );

beforeEach(() => {
  vi.mocked(api.answerStatement).mockResolvedValue({});
  vi.mocked(api.completeOnboarding).mockResolvedValue({});
  vi.mocked(api.profile).mockResolvedValue(profile());
});

describe('Quiz', () => {
  it('resumes at the first unanswered statement after a reload', async () => {
    vi.mocked(api.onboarding).mockResolvedValue(quizState(4));
    renderQuiz();
    expect(await screen.findByText('Statement 5 of 9')).toBeInTheDocument();
    expect(screen.getByText(`“Statement about ${ZONES[4]}.”`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('saves each answer as it is given and keeps earlier answers on Back', async () => {
    vi.mocked(api.onboarding).mockResolvedValue(quizState(4));
    renderQuiz();
    const user = userEvent.setup();
    await screen.findByText('Statement 5 of 9');

    await user.click(screen.getByRole('button', { name: '3' }));
    expect(api.answerStatement).toHaveBeenCalledWith(ZONES[4], 3);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Statement 6 of 9')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: '3' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('answers with the keys 1-5 too', async () => {
    vi.mocked(api.onboarding).mockResolvedValue(quizState(0));
    renderQuiz();
    const user = userEvent.setup();
    await screen.findByText('Statement 1 of 9');
    await user.keyboard('5');
    expect(api.answerStatement).toHaveBeenCalledWith(ZONES[0], 5);
  });

  it('finishes the quiz and opens Today', async () => {
    vi.mocked(api.onboarding).mockResolvedValue(quizState(8));
    renderQuiz();
    const user = userEvent.setup();
    await screen.findByText('Statement 9 of 9');

    await user.click(screen.getByRole('button', { name: '2' }));
    await user.click(screen.getByRole('button', { name: 'Finish' }));

    expect(api.completeOnboarding).toHaveBeenCalled();
    await vi.waitFor(() => expect(location.hash).toBe('#/today'));
  });
});
