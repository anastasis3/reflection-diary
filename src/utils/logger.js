/**
 * The application log: one JSON object per line (pino), written to stdout.
 *
 * Render, like most platforms, collects stdout, so a structured line can be
 * searched and filtered by field (level, status, reqId) instead of by text.
 *
 *   {"level":"info","time":"2026-12-02T18:00:00.000Z","service":"reflection-diary",
 *    "reqId":"3f2a…","method":"POST","path":"/api/entries","status":201,"ms":184.2,
 *    "msg":"request"}
 *
 * What never goes into the log: request bodies (they hold diary entries),
 * passwords, tokens. The redaction below is a second line of defence for a
 * header or a field that slips into a logged object by mistake.
 *
 * LOG_LEVEL sets the level (default info; the tests run silent).
 */
import pino from 'pino';
import config from '../config/index.js';

export const logger = pino({
  level: process.env.LOG_LEVEL || (config.isTest ? 'silent' : 'info'),
  base: { service: 'reflection-diary' },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    // "level":"info" instead of "level":30, so the log reads without a table
    level: (label) => ({ level: label }),
  },
  redact: {
    paths: [
      'headers.authorization',
      'headers["x-research-password"]',
      'password',
      '*.password',
      'token',
      '*.token',
      'text',
      '*.text',
    ],
    censor: '[redacted]',
  },
});

export default logger;
