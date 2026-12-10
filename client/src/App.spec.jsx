/** Which screen a person may see: App.jsx guards the addresses. */
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiaryProvider } from './state/DiaryContext.tsx';
import { api, onSessionExpired, token } from './lib/api.ts';
import { user } from '../testing/fixtures.ts';
import { ZONES } from './lib/zones.ts';
import App from './App.jsx';

vi.mock('./lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { me: vi.fn(), onboarding: vi.fn() }, onSessionExpired: vi.fn() };
});
// the background is a canvas, which jsdom does not draw
vi.mock('./components/Haze.jsx', () => ({ default: () => null }));

const renderApp = () =>
  render(
    <DiaryProvider>
      <App />
    </DiaryProvider>,
  );

beforeEach(() => {
  vi.mocked(api.onboarding).mockResolvedValue({
    statements: ZONES.map((zoneId, i) => ({ step: i + 1, zoneId, text: `About ${zoneId}.`, value: null })),
    nextStep: 1,
    total: 9,
  });
});

describe('App routing', () => {
  it('sends a visitor without a session to registration', async () => {
    location.hash = '#/history';
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    await waitFor(() => expect(location.hash).toBe('#/register'));
    expect(screen.getByRole('navigation', { hidden: true })).not.toBeVisible();
  });

  it('lets a visitor open the log-in screen', async () => {
    location.hash = '#/login';
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('sends a signed-in person without a finished quiz to the quiz, whatever the address', async () => {
    token.set('a-token');
    vi.mocked(api.me).mockResolvedValue({ user: user({ onboardingCompleted: false }) });
    location.hash = '#/profile';
    renderApp();
    expect(await screen.findByRole('heading', { name: 'A few words about you' })).toBeInTheDocument();
    expect(location.hash).toBe('#/quiz');
  });

  it('forgets a token the server no longer accepts', async () => {
    token.set('expired');
    vi.mocked(api.me).mockRejectedValue(Object.assign(new Error('expired'), { status: 401 }));
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(token.get()).toBeNull();
  });

  it('opens the login page with a message when the session ends, and returns there after logging in', async () => {
    token.set('a-token');
    vi.mocked(api.me).mockResolvedValue({ user: user({ onboardingCompleted: false }) });
    location.hash = '#/quiz';
    renderApp();
    await screen.findByRole('heading', { name: 'A few words about you' });

    // what lib/api.ts does when a signed-in request is answered 401
    const ended = vi.mocked(onSessionExpired).mock.calls.findLast(([h]) => h)[0];
    location.hash = '#/history';
    await act(async () => ended());

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText('Your session has ended. Please log in again.')).toBeInTheDocument();
    expect(location.hash).toBe('#/login');
    expect(sessionStorage.getItem('reflection-diary.return')).toBe('history');
  });
});
