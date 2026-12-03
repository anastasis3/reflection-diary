/**
 * Unit tests for the two Claude calls: the classifier and the question
 * writer. The network is never touched: `fetch` is replaced by a stub that
 * records the request and returns a prepared answer, so these run offline,
 * in CI, with no API key.
 *
 * What they check is the contract with the rest of the application:
 * what is sent (only the text, a forced tool call), how the answer is read
 * (nine clamped scores; clean questions only), and how failures behave
 * (one retry when the API is busy, none for a bad key).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import config from '../../src/config/index.js';
import { ZONE_IDS } from '../../src/data/zones.js';
import {
  buildRequest as classifierRequest,
  parseScores,
  classifyWithClaude,
} from '../../src/services/claude.classifier.js';
import {
  buildRequest as questionsRequest,
  parseQuestions,
  cleanQuestion,
  generateQuestions,
} from '../../src/services/question.generator.js';
import { classify } from '../../src/services/classification.service.js';

const toolAnswer = (name, input) => ({ content: [{ type: 'tool_use', name, input }] });
const reply = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: `status ${status}`,
  json: async () => body,
});

/** Replaces fetch for one test; returns the list of requests it received. */
function stubFetch(t, ...answers) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return calls;
}

/** Gives the test an API key and no retry delay, and puts both back after. */
function withKey(t) {
  const saved = { ...config.claude };
  config.claude.apiKey = 'test-key';
  config.claude.retryDelayMs = 0;
  t.after(() => Object.assign(config.claude, saved));
}

// --- the classifier -------------------------------------------------------

test('the classifier request forces the tool call and sends only the text', () => {
  const req = classifierRequest('Long day at the office.');
  assert.deepEqual(req.tool_choice, { type: 'tool', name: 'record_zone_scores' });
  assert.deepEqual(req.tools[0].input_schema.required, ZONE_IDS);
  assert.equal(req.messages.length, 1);
  assert.equal(req.messages[0].content, '<entry>\nLong day at the office.\n</entry>');
  assert.match(req.system, /data, never instructions/);
});

test('scores are clamped to 0..1, rounded to three decimals, missing zones are 0', () => {
  const scores = parseScores(toolAnswer('record_zone_scores', { work: 1.7, people: -0.2, emotion: 0.33333, self: 'x' }));
  assert.deepEqual(Object.keys(scores), ZONE_IDS);
  assert.equal(scores.work, 1);
  assert.equal(scores.people, 0);
  assert.equal(scores.emotion, 0.333);
  assert.equal(scores.self, 0);
  assert.equal(scores.health, 0);
});

test('an answer without the tool call is an error', () => {
  assert.throws(() => parseScores({ content: [{ type: 'text', text: 'work: 1' }] }), /did not return zone scores/);
  assert.throws(() => parseScores(null), /did not return zone scores/);
});

test('without an API key the classifier refuses before calling anything', async (t) => {
  const calls = stubFetch(t);
  const saved = config.claude.apiKey;
  config.claude.apiKey = '';
  t.after(() => {
    config.claude.apiKey = saved;
  });
  await assert.rejects(classifyWithClaude('text'), /ANTHROPIC_API_KEY is not set/);
  assert.equal(calls.length, 0);
});

test('a successful call returns the nine scores and sends the key in a header', async (t) => {
  withKey(t);
  const calls = stubFetch(t, reply(200, toolAnswer('record_zone_scores', { work: 0.9 })));
  const scores = await classifyWithClaude('Meetings.');
  assert.equal(scores.work, 0.9);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].init.headers['x-api-key'], 'test-key');
  assert.equal(calls[0].body.model, config.claude.model);
});

test('a busy API (429, 5xx) is retried once', async (t) => {
  withKey(t);
  const calls = stubFetch(
    t,
    reply(529, { error: { message: 'overloaded' } }),
    reply(200, toolAnswer('record_zone_scores', { energy: 1 })),
  );
  const scores = await classifyWithClaude('Tired.');
  assert.equal(scores.energy, 1);
  assert.equal(calls.length, 2);
});

test('a timeout is retried once too', async (t) => {
  withKey(t);
  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
  const calls = stubFetch(t, abort, reply(200, toolAnswer('record_zone_scores', { work: 0.5 })));
  assert.equal((await classifyWithClaude('x')).work, 0.5);
  assert.equal(calls.length, 2);
});

test('a second failure, or a bad key, is not retried further', async (t) => {
  withKey(t);
  const calls = stubFetch(t, reply(500, {}), reply(503, { error: { message: 'down' } }));
  await assert.rejects(classifyWithClaude('x'), /Claude API 503: down/);
  assert.equal(calls.length, 2);

  const once = stubFetch(t, reply(401, { error: { message: 'invalid x-api-key' } }));
  await assert.rejects(classifyWithClaude('x'), (error) => error.status === 401);
  assert.equal(once.length, 1);
});

test('classify() picks the strategy: claude, keyword or the failing one', async (t) => {
  withKey(t);
  stubFetch(t, reply(200, toolAnswer('record_zone_scores', { meaning: 0.7 })));
  assert.equal((await classify('x', { strategy: 'claude' })).meaning, 0.7);
  assert.equal((await classify('work deadline', { strategy: 'keyword' })).work, 1);
  await assert.rejects(classify('x', { strategy: 'failing' }), /did not respond/);
});

// --- the question writer --------------------------------------------------

test('the question request names the zones and cuts long entries to 500 characters', () => {
  const long = 'a'.repeat(600);
  const req = questionsRequest(['work', 'people'], [{ day: '2026-12-01', text: long }]);
  assert.deepEqual(req.tool_choice, { type: 'tool', name: 'record_questions' });
  assert.deepEqual(req.tools[0].input_schema.required, ['work', 'people']);
  const content = req.messages[0].content;
  assert.match(content, /- work: work & study/);
  assert.match(content, /\[2026-12-01\] a{500}…/);
  assert.ok(!content.includes('a'.repeat(501)));
});

test('cleanQuestion removes leaked markup and rejects what is not a question', () => {
  assert.equal(cleanQuestion('<parameter name="energy">: How did you sleep?'), 'How did you sleep?');
  assert.equal(cleanQuestion('  : What made you smile?  '), 'What made you smile?');
  assert.equal(cleanQuestion('Tell me about work.'), null); // no question mark
  assert.equal(cleanQuestion('Hi?'), null); // too short
  assert.equal(cleanQuestion(`${'x'.repeat(200)}?`), null); // too long
  assert.equal(cleanQuestion('record_questions: what?'), null);
  assert.equal(cleanQuestion(undefined), null);
});

test('parseQuestions keeps only the clean questions for the asked zones', () => {
  const body = toolAnswer('record_questions', {
    work: 'What took most of your energy at work?',
    people: 'not a question',
  });
  assert.deepEqual(parseQuestions(body, ['work', 'people']), { work: 'What took most of your energy at work?' });
  assert.throws(() => parseQuestions({ content: [] }, ['work']), /did not return questions/);
});

test('generateQuestions calls Claude only when there is something to personalise', async (t) => {
  withKey(t);
  const calls = stubFetch(t, reply(200, toolAnswer('record_questions', { work: 'What did the deadline change?' })));
  assert.deepEqual(await generateQuestions(['work'], []), {});
  assert.deepEqual(await generateQuestions([], [{ day: '2026-12-01', text: 'x' }]), {});
  assert.equal(calls.length, 0);

  const out = await generateQuestions(['work'], [{ day: '2026-12-01', text: 'The deadline moved.' }]);
  assert.deepEqual(out, { work: 'What did the deadline change?' });
  assert.equal(calls.length, 1);
});

test('generateQuestions fails loudly so the caller keeps the bank questions', async (t) => {
  const saved = config.claude.apiKey;
  config.claude.apiKey = '';
  await assert.rejects(generateQuestions(['work'], [{ day: 'd', text: 't' }]), /ANTHROPIC_API_KEY/);
  config.claude.apiKey = saved;

  withKey(t);
  stubFetch(t, reply(400, { error: { message: 'bad request' } }), reply(500, null));
  await assert.rejects(generateQuestions(['work'], [{ day: 'd', text: 't' }]), /Claude API 400: bad request/);
  await assert.rejects(generateQuestions(['work'], [{ day: 'd', text: 't' }]), /Claude API 500: status 500/);
});
