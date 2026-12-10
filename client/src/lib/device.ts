/**
 * What kind of screen the diary is on, kept up to date as it changes.
 *
 * Most adaptation is plain CSS (media queries on width, hover and motion).
 * This module adds what CSS cannot see, or sees too late, as attributes on
 * <html> that the stylesheets and the screens can read:
 *
 *   data-form         phone | tablet | desktop | wide   (by width)
 *   data-orientation  portrait | landscape
 *   data-input        touch | mouse                      (coarse or fine pointer)
 *   data-density      1x | 2x | 3x                       (device pixel ratio)
 *   data-keyboard     open | closed                      (on-screen keyboard)
 *   --keyboard        the height the on-screen keyboard covers, in px
 *
 * The on-screen keyboard is found in two ways, because browsers handle it in
 * two ways:
 *   - it lies over the page (iOS Safari): the visible part (visualViewport)
 *     gets shorter than the window; that height is --keyboard, and the Save
 *     button is lifted by it;
 *   - it shrinks the page (Chrome on Android with
 *     interactive-widget=resizes-content): the window itself gets shorter
 *     while a text field has the focus, so the page is compared with the
 *     tallest it has been at this width. --keyboard stays 0 (the layout is
 *     already above the keyboard) but data-keyboard is "open".
 * Either way the bottom navigation steps aside while the keyboard is up, so
 * the text box and its Save button have the room.
 */

export type Form = 'phone' | 'tablet' | 'desktop' | 'wide';

export interface DeviceInfo {
  form: Form;
  orientation: 'portrait' | 'landscape';
  input: 'touch' | 'mouse';
  density: '1x' | '2x' | '3x';
  /** px the keyboard lies over the page (0 when it shrinks the page instead) */
  keyboard: number;
  keyboardOpen: boolean;
}

/** Widths where the layout changes; the same numbers as the CSS. */
export function formFor(width: number): Form {
  if (width <= 640) return 'phone';
  if (width <= 1024) return 'tablet';
  if (width <= 1920) return 'desktop';
  return 'wide';
}

/** A keyboard shorter than this is a toolbar or the browser's own bar, not a keyboard. */
const KEYBOARD_MIN = 120;

/** The tallest the window has been at the current width: the height without a keyboard. */
let tallest = { width: 0, height: 0 };
function fullHeight(width: number, height: number): number {
  if (width !== tallest.width) tallest = { width, height };
  else if (height > tallest.height) tallest.height = height;
  return tallest.height;
}

const isTextField = (el: Element | null): boolean =>
  !!el?.matches?.('textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]), [contenteditable=true]');

export function readDevice(): DeviceInfo {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const vv = window.visualViewport;
  const touch = !!window.matchMedia?.('(pointer: coarse)').matches;
  // Only an on-screen keyboard counts: a touch device with a text field in
  // focus. Zooming in (a pinch on a phone or a laptop touchpad) also makes the
  // visible part smaller than the window, but that is not a keyboard, so a
  // zoomed view (scale above 1) is never read as one.
  const typing = touch && isTextField(document.activeElement);
  const zoomed = !!vv && vv.scale > 1.01;
  const covered = vv && typing && !zoomed ? Math.max(0, Math.round(height - vv.height - vv.offsetTop)) : 0;
  const shrunk = typing ? fullHeight(width, height) - height : 0;
  if (!shrunk) fullHeight(width, height);
  const keyboard = covered >= KEYBOARD_MIN ? covered : 0;
  const dpr = window.devicePixelRatio || 1;
  return {
    form: formFor(width),
    orientation: width > height ? 'landscape' : 'portrait',
    input: touch ? 'touch' : 'mouse',
    density: dpr >= 2.5 ? '3x' : dpr >= 1.5 ? '2x' : '1x',
    keyboard,
    keyboardOpen: keyboard > 0 || shrunk >= KEYBOARD_MIN,
  };
}

export function applyDevice(info: DeviceInfo = readDevice()): DeviceInfo {
  const root = document.documentElement;
  root.dataset.form = info.form;
  root.dataset.orientation = info.orientation;
  root.dataset.input = info.input;
  root.dataset.density = info.density;
  root.dataset.keyboard = info.keyboardOpen ? 'open' : 'closed';
  root.style.setProperty('--keyboard', `${info.keyboard}px`);
  return info;
}

/** Starts following the screen; returns a function that stops it. */
export function followDevice(): () => void {
  let frame = 0;
  let keyboardWasOpen = false;
  const update = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const { keyboardOpen } = applyDevice();
      // the keyboard has just come up: the field being typed in may now be under it
      const el = document.activeElement as HTMLElement | null;
      if (keyboardOpen && !keyboardWasOpen && isTextField(el)) el?.scrollIntoView?.({ block: 'center' });
      keyboardWasOpen = keyboardOpen;
    });
  };
  applyDevice();
  const vv = window.visualViewport;
  addEventListener('resize', update);
  addEventListener('orientationchange', update);
  vv?.addEventListener('resize', update);
  vv?.addEventListener('scroll', update);

  // When a text field gets the focus on a touch screen, bring it, and the
  // button under it, into the visible part once the keyboard is up.
  const onFocus = (event: FocusEvent) => {
    const el = event.target as HTMLElement | null;
    if (!el || !el.matches?.('textarea, input:not([type=checkbox]):not([type=radio]), select')) return;
    if (document.documentElement.dataset.input !== 'touch') return;
    setTimeout(() => {
      update();
      el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    }, 300);
  };
  addEventListener('focusin', onFocus);
  addEventListener('focusout', update);

  return () => {
    cancelAnimationFrame(frame);
    removeEventListener('resize', update);
    removeEventListener('orientationchange', update);
    vv?.removeEventListener('resize', update);
    vv?.removeEventListener('scroll', update);
    removeEventListener('focusin', onFocus);
    removeEventListener('focusout', update);
  };
}
