/**
 * The onboarding quiz (classic card — the tests run with "reduce motion",
 * which is also what the interface shows then): resuming after a reload,
 * saving each answer, and finishing.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiaryProvider } from '../../state/DiaryContext.tsx';
import { api } from '../../lib/api.ts';
import { ZONES } from '../../lib/zones.ts';
import { profile } from '../../../testing/fixtures.ts';
import { deferred } from '../../../testing/deferred.ts';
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

  describe('with a slow network', () => {
    it('shows that an answer is being saved, then that it is saved', async () => {
      vi.mocked(api.onboarding).mockResolvedValue(quizState(4));
      const reply = deferred();
      vi.mocked(api.answerStatement).mockReturnValueOnce(reply.promise);
      renderQuiz();
      const user = userEvent.setup();
      await screen.findByText('Statement 5 of 9');

      await user.click(screen.getByRole('button', { name: '3' }));
      expect(screen.getByRole('status')).toHaveTextContent('Saving…');

      await act(async () => reply.resolve({}));
      expect(screen.getByRole('status')).toHaveTextContent('All answers saved');
    });

    it('lets the quiz be finished only once the last answer is confirmed', async () => {
      vi.mocked(api.onboarding).mockResolvedValue(quizState(8));
      const reply = deferred();
      vi.mocked(api.answerStatement).mockReturnValueOnce(reply.promise);
      renderQuiz();
      const user = userEvent.setup();
      await screen.findByText('Statement 9 of 9');

      await user.click(screen.getByRole('button', { name: '5' }));
      const finish = screen.getByRole('button', { name: 'Finish' });
      expect(finish).toBeDisabled();
      expect(screen.getByText('Waiting for the last answer to be saved')).toBeInTheDocument();
      await user.click(finish);
      expect(api.completeOnboarding).not.toHaveBeenCalled();

      await act(async () => reply.resolve({}));
      expect(finish).toBeEnabled();
      await user.click(finish);
      expect(api.completeOnboarding).toHaveBeenCalledTimes(1);
    });

    it('offers Retry for an answer that was not saved, and finishes after it', async () => {
      vi.mocked(api.onboarding).mockResolvedValue(quizState(8));
      vi.mocked(api.answerStatement).mockRejectedValueOnce(new Error('No connection to the server.'));
      renderQuiz();
      const user = userEvent.setup();
      await screen.findByText('Statement 9 of 9');

      await user.click(screen.getByRole('button', { name: '2' }));
      expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled();

      await user.click(screen.getByRole('button', { name: 'Retry' }));
      expect(api.answerStatement).toHaveBeenLastCalledWith(ZONES[8], 2);
      expect(await screen.findByText('All answers saved')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Finish' }));
      expect(api.completeOnboarding).toHaveBeenCalledTimes(1);
    });

    it('does not let a late reply to an older answer mark a newer one as saved', async () => {
      vi.mocked(api.onboarding).mockResolvedValue(quizState(8));
      const first = deferred();
      const second = deferred();
      vi.mocked(api.answerStatement).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      renderQuiz();
      const user = userEvent.setup();
      await screen.findByText('Statement 9 of 9');

      await user.click(screen.getByRole('button', { name: '2' }));
      await user.click(screen.getByRole('button', { name: '4' })); // changed their mind
      await act(async () => first.resolve({}));
      expect(screen.getByRole('status')).toHaveTextContent('Saving…');
      expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled();

      await act(async () => second.resolve({}));
      expect(screen.getByRole('status')).toHaveTextContent('All answers saved');
    });
  });
});
