/**
 * Gives every request an id and logs one structured line when it finishes:
 * request id, method, path, status, duration and — once signed in — the
 * account id. The same numbers go to the metrics (utils/metrics.js).
 *
 * The id comes from an incoming X-Request-Id header (a proxy may set one) or
 * is generated. It is sent back in the X-Request-Id response header and is
 * attached to every log line written while handling the request (`req.log`),
 * so an error reported by a participant can be found in the log.
 *
 * It deliberately logs no request body. Bodies here contain diary entries, and
 * writing those into a server log would undo the promise the registration
 * screen makes about where the text goes.
 */
import { randomUUID } from 'node:crypto';
import { logger } from '../utils/logger.js';
import { recordRequest } from '../utils/metrics.js';

const VALID_ID = /^[\w.-]{1,64}$/;

/** 5xx is an error, 4xx a warning (a client mistake), the rest information. */
export function levelFor(status) {
  if (status >= 500) return 'error';
  if (status >= 400) return 'warn';
  return 'info';
}

export function requestLogger(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
  req.log = logger.child({ reqId: req.id });
  res.setHeader('X-Request-Id', req.id);

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10;
    const path = req.originalUrl.split('?')[0];
    recordRequest({ method: req.method, path, status: res.statusCode, ms });
    req.log[levelFor(res.statusCode)](
      {
        method: req.method,
        path,
        status: res.statusCode,
        ms,
        ...(req.user?.id ? { userId: req.user.id } : {}),
      },
      'request',
    );
  });
  return next();
}

export default requestLogger;
