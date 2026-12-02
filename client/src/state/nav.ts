/**
 * Navigation. The address bar holds the screen (#/today, #/profile …), so
 * reload and the Back button work. `go(name)` changes it; App.jsx listens to
 * the change and shows that screen, if the person may see it.
 */
export type ScreenName = 'register' | 'login' | 'gone' | 'quiz' | 'today' | 'profile' | 'history' | 'settings';

export const go = (name: ScreenName): void => {
  location.hash = `#/${name}`;
};
