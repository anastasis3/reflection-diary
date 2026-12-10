/**
 * Is this error the database being out of reach, rather than a bug?
 *
 * The difference matters to the person using the diary. A bug is a 500 and a
 * report; an outage is temporary, so the answer is 503 with Retry-After, the
 * interface says "try again in a minute", and the draft stays on the device.
 * It also matters for the session: an outage while checking a token must not
 * look like "this account no longer exists" and log everyone out.
 *
 * Recognised: network failures of the pg driver (refused, reset, timed out,
 * DNS), PostgreSQL's own "cannot connect now / shutting down / too many
 * connections" codes, and pool timeouts. Drizzle wraps the driver's error,
 * so the whole `cause` chain is checked.
 */
const NETWORK = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'EHOSTUNREACH']);
// 08xxx connection exceptions, 57P01-57P03 admin shutdown / crash shutdown / cannot connect now, 53300 too many connections
const POSTGRES = /^(08\d{3}|57P0[1-3]|53300)$/;
const MESSAGE = /Connection terminated|timeout exceeded when trying to connect|Connection refused|the database system is (starting up|shutting down)/i;

export function isStorageOutage(error) {
  for (let e = error, depth = 0; e && depth < 5; e = e.cause, depth += 1) {
    if (NETWORK.has(e.code) || POSTGRES.test(e.code ?? '') || MESSAGE.test(e.message ?? '')) return true;
    if (e.name === 'StorageUnavailableError') return true;
  }
  return false;
}

/** Thrown by a storage check that ran out of time. */
export class StorageUnavailableError extends Error {
  constructor(message = 'The database did not answer in time.') {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

export default isStorageOutage;
