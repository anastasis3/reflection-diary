/**
 * Navigation. The address bar holds the screen (#/today, #/profile …), so
 * reload and the Back button work. `go(name)` changes it; App.jsx listens to
 * the change and shows that screen, if the person may see it.
 */
export type ScreenName = 'register' | 'login' | 'gone' | 'quiz' | 'today' | 'profile' | 'history' | 'settings';

export const go = (name: ScreenName): void => {
  location.hash = `#/${name}`;
};

/** Where to go back to after logging in again when a session has ended (sessionStorage). */
export const RETURN_KEY = 'reflection-diary.return';

/** The screen to open after logging in: the one the session ended on, once. */
export function afterLogin(onboardingCompleted: boolean): ScreenName {
  if (!onboardingCompleted) return 'quiz';
  let back: string | null = null;
  try {
    back = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* private mode */
  }
  return back === 'profile' || back === 'history' || back === 'settings' ? back : 'today';
}
