/** Display settings: what is read from storage, and what lands on <html>. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISPLAY_KEY, applyDisplay, readDisplay, resolveTheme, saveDisplay } from './display.ts';

const prefersLight = (light: boolean) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: light && query.includes('light'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
});

describe('readDisplay', () => {
  it('starts dark, with normal text, whatever the device prefers', () => {
    prefersLight(true);
    expect(readDisplay()).toEqual({ theme: 'dark', textSize: 'normal' });
  });

  it('keeps a saved choice and drops values it does not know', () => {
    localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: 'light', textSize: 'huge' }));
    expect(readDisplay()).toEqual({ theme: 'light', textSize: 'normal' });
  });

  it('survives a broken entry', () => {
    localStorage.setItem(DISPLAY_KEY, '{not json');
    expect(readDisplay()).toEqual({ theme: 'dark', textSize: 'normal' });
  });
});

describe('resolveTheme', () => {
  it('follows the device while the choice is "system"', () => {
    prefersLight(true);
    expect(resolveTheme('system')).toBe('light');
  });

  it('is dark on a dark device', () => {
    prefersLight(false);
    expect(resolveTheme('system')).toBe('dark');
  });

  it('keeps a fixed choice whatever the device prefers', () => {
    prefersLight(true);
    expect(resolveTheme('dark')).toBe('dark');
  });
});

describe('applying and saving', () => {
  it('writes the theme and the text size onto <html>', () => {
    applyDisplay({ theme: 'light', textSize: 'large' });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.textSize).toBe('large');
  });

  it('remembers the choice in this browser only', () => {
    saveDisplay({ theme: 'dark', textSize: 'larger' });
    expect(JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? '')).toEqual({ theme: 'dark', textSize: 'larger' });
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
