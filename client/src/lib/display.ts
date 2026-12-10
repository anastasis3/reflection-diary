/**
 * Display settings: the colour scheme and the text size.
 *
 * They belong to the device, not to the account: a phone in bright daylight
 * and a laptop at night may want different ones. So they are kept in this
 * browser (localStorage) and never sent to the server.
 *
 *   theme     'system' follows the device (prefers-color-scheme) and changes
 *             with it; 'light' and 'dark' fix one
 *   textSize  scales every text of the interface (the CSS sizes are in rem)
 *
 * The result is two attributes on <html>, which the stylesheets read:
 *   data-theme="light" | "dark"   data-text-size="small" | … | "larger"
 * index.html sets them before the first paint, so a light page never flashes
 * dark; applyDisplay() keeps them up to date afterwards.
 */

export type ThemeChoice = 'system' | 'light' | 'dark';
export type TextSize = 'small' | 'normal' | 'large' | 'larger';
export type Theme = 'light' | 'dark';

export interface Display {
  theme: ThemeChoice;
  textSize: TextSize;
}

export const DISPLAY_KEY = 'reflection-diary.display';
export const THEMES: ThemeChoice[] = ['dark', 'light', 'system'];
export const TEXT_SIZES: TextSize[] = ['small', 'normal', 'large', 'larger'];
/** Dark is the diary's own look; light (or following the device) is a choice in Settings. */
export const DEFAULT_DISPLAY: Display = { theme: 'dark', textSize: 'normal' };

/** The colour of the browser's own bar (Android, installed web apps) in each theme. */
const BAR_COLOUR: Record<Theme, string> = { dark: '#07030E', light: '#F7F3FC' };

const LIGHT_QUERY = '(prefers-color-scheme: light)';

export function readDisplay(): Display {
  try {
    const saved = JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? '{}') as Partial<Display>;
    return {
      theme: THEMES.includes(saved.theme as ThemeChoice) ? (saved.theme as ThemeChoice) : DEFAULT_DISPLAY.theme,
      textSize: TEXT_SIZES.includes(saved.textSize as TextSize)
        ? (saved.textSize as TextSize)
        : DEFAULT_DISPLAY.textSize,
    };
  } catch {
    return { ...DEFAULT_DISPLAY };
  }
}

/** The theme that is actually shown: a fixed choice, or what the device prefers. */
export function resolveTheme(choice: ThemeChoice): Theme {
  if (choice !== 'system') return choice;
  return window.matchMedia?.(LIGHT_QUERY).matches ? 'light' : 'dark';
}

/** Writes the settings onto <html> and the browser bar. */
export function applyDisplay(display: Display = readDisplay()): Theme {
  const theme = resolveTheme(display.theme);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.textSize = display.textSize;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[theme]);
  return theme;
}

/** Saves the settings for this browser and applies them at once. */
export function saveDisplay(display: Display): Theme {
  try {
    localStorage.setItem(DISPLAY_KEY, JSON.stringify(display));
  } catch {
    // private mode or storage full: the choice still applies until the page is closed
  }
  return applyDisplay(display);
}

/**
 * Follows the device while the choice is "system": switching the phone to
 * dark mode in the evening switches the diary too, without a reload.
 */
export function followSystemTheme(): () => void {
  const query = window.matchMedia?.(LIGHT_QUERY);
  if (!query) return () => {};
  const onChange = () => {
    if (readDisplay().theme === 'system') applyDisplay();
  };
  query.addEventListener?.('change', onChange);
  return () => query.removeEventListener?.('change', onChange);
}
