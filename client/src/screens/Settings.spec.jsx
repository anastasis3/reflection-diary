/** Settings → Display: the theme and text size apply at once and stay on this device. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DISPLAY_KEY } from '../lib/display.ts';
import { DisplaySettings } from './Settings.jsx';

beforeEach(() => localStorage.clear());
afterEach(() => {
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
});

describe('Display settings', () => {
  it('offers three themes and four text sizes, "System" and "Normal" first chosen', () => {
    render(<DisplaySettings />);
    const theme = screen.getByRole('group', { name: 'Theme' });
    const size = screen.getByRole('group', { name: 'Text size' });
    expect(theme).toBeInTheDocument();
    expect(size).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getAllByRole('radio')).toHaveLength(7);
  });

  it('switches to the light theme at once and remembers it', async () => {
    render(<DisplaySettings />);
    await userEvent.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
    expect(JSON.parse(localStorage.getItem(DISPLAY_KEY))).toEqual({ theme: 'light', textSize: 'normal' });
  });

  it('makes the text larger', async () => {
    render(<DisplaySettings />);
    await userEvent.click(screen.getByRole('radio', { name: 'Larger' }));
    expect(document.documentElement.dataset.textSize).toBe('larger');
  });
});
