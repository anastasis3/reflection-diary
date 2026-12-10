/** The request layer: an ended session is reported once; wrong credentials are not a session ending. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, onSessionExpired, token } from './api.ts';

const reply = (status: number, body: unknown) =>
  vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

const handler = vi.fn();
beforeEach(() => {
  localStorage.clear();
  handler.mockReset();
  onSessionExpired(handler);
});
afterEach(() => {
  onSessionExpired(null);
  vi.restoreAllMocks();
});

describe('an ended session', () => {
  it('is reported when a signed-in request gets 401, and the token is dropped', async () => {
    token.set('expired-token');
    reply(401, { error: { code: 'UNAUTHORIZED', message: 'No token, an expired token…' } });
    await expect(api.entries()).rejects.toMatchObject({ status: 401, code: 'SESSION_EXPIRED' });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(token.get()).toBeNull();
  });

  it('is not what a wrong password on the login form is', async () => {
    reply(401, { error: { code: 'INVALID_CREDENTIALS', message: 'E-mail or password is incorrect.' } });
    await expect(api.login({ email: 'a@b.test', password: 'nope' })).rejects.toMatchObject({ status: 401 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('is not reported for a 401 without a stored session', async () => {
    reply(401, { error: { code: 'UNAUTHORIZED', message: 'No token.' } });
    await expect(api.entries()).rejects.toMatchObject({ status: 401 });
    expect(handler).not.toHaveBeenCalled();
  });
});
