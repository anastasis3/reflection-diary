/** Device detection: which layout family a window width belongs to. */
import { describe, expect, it } from 'vitest';
import { formFor, readDevice } from './device.ts';

describe('formFor', () => {
  it.each([
    [320, 'phone'],
    [640, 'phone'],
    [641, 'tablet'],
    [1024, 'tablet'],
    [1280, 'desktop'],
    [1920, 'desktop'],
    [2560, 'wide'],
    [3840, 'wide'],
  ])('%i px is a %s', (width, form) => {
    expect(formFor(width)).toBe(form);
  });
});

describe('the on-screen keyboard', () => {
  it('is closed on a desktop window', () => {
    expect(readDevice().keyboardOpen).toBe(false);
    expect(readDevice().keyboard).toBe(0);
  });

  it('is not what zooming in is: a smaller visible area at scale > 1 keeps the menu', () => {
    const vv = { height: 400, offsetTop: 0, scale: 2, addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    try {
      expect(readDevice().keyboardOpen).toBe(false);
    } finally {
      Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true });
    }
  });
});
