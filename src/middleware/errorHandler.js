/**
 * The one place an error turns into a response.
 *
 * No controller sends an error itself. They throw, Express routes the throw
 * here, and the shape of an error response is therefore identical everywhere:
 *
 *     { "error": { "code": "...", "message": "...", "details": [...] } }
 *
 * An ApiError was anticipated by the code, so its message is written for the
 * participant and is safe to show. Anything else is a bug: it is logged with
 * its stack as a structured line (with the request id) and answered with a
 * flat 500 that carries only that id, because an unexpected message may
 * contain a file path, a query or a value from someone's entry. The id lets
 * the participant's report be matched to the log line.
 *
 * A third kind is neither: the database out of reach (utils/outage.js). That
 * is not a bug in the code, it is temporary, so it is answered 503 with
 * Retry-After, logged as a warning, and the storage metric goes to 0.
 */
import ApiError from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { isStorageOutage } from '../utils/outage.js';
import { setStorageUp } from '../utils/metrics.js';

/** Seconds a client is asked to wait before trying again during an outage. */
export const RETRY_AFTER = 30;

// eslint-disable-next-line no-unused-vars -- Express needs all four parameters
export function errorHandler(error, req, res, _next) {
  if (error instanceof ApiError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
  }

  // Body parser failures arrive as a SyntaxError with a status.
  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({
      error: { code: 'MALFORMED_JSON', message: 'The request body is not valid JSON.' },
    });
  }

  if (isStorageOutage(error)) {
    setStorageUp(false);
    (req.log ?? logger).warn(
      { err: { type: error.name, code: error.code ?? error.cause?.code }, path: req.originalUrl.split('?')[0] },
      'storage unavailable',
    );
    res.setHeader('Retry-After', String(RETRY_AFTER));
    return res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'The diary cannot reach its database right now. Nothing was lost — please try again in a minute.',
        ...(req.id ? { requestId: req.id } : {}),
      },
    });
  }

  (req.log ?? logger).error(
    { err: error, method: req.method, path: req.originalUrl.split('?')[0] },
    'unhandled error',
  );

  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong on our side. Your data is safe — please try again.',
      ...(req.id ? { requestId: req.id } : {}),
    },
  });
}

export default errorHandler;
