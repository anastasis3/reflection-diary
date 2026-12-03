/**
 * QUESTIONS=claude: the two adaptive questions of the day are written by
 * Claude from the participant's recent entries; the random control keeps a
 * bank question. Any failure leaves the bank questions in place.
 *
 * `fetch` is stubbed, so nothing leaves the machine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { freshApp, registerUser } from '../helpers/testApp.js';
import config from '../../src/config/index.js';

const { app } = freshApp('personal-questions');

/** A participant who has finished the quiz and written one entry. */
async function participant() {
  const user = await registerUser(app);
  for (const zoneId of ['work', 'people', 'health', 'energy', 'emotion', 'self', 'interest', 'meaning', 'everyday']) {
    await user.auth(request(app).post('/api/onboarding/answers').send({ zoneId, value: 3 }));
  }
  await user.auth(request(app).post('/api/onboarding/complete'));
  await user.auth(request(app).post('/api/entries').send({ text: 'The deadline moved again.' }));
  return user;
}

/** Turns on personal questions and replaces fetch for one test. */
function claudeWrites(t, respond) {
  const saved = { questions: config.questions, apiKey: config.claude.apiKey, fetch: globalThis.fetch };
  config.questions = 'claude';
  config.claude.apiKey = 'test-key';
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    return respond(body);
  };
  t.after(() => {
    config.questions = saved.questions;
    config.claude.apiKey = saved.apiKey;
    globalThis.fetch = saved.fetch;
  });
  return sent;
}

test('the two adaptive questions are written from the entries, the control is not', async (t) => {
  const user = await participant();
  const sent = claudeWrites(t, (body) => {
    const zones = body.tools[0].input_schema.required;
    const input = Object.fromEntries(zones.map((z) => [z, `What about ${z} this week?`]));
    return { ok: true, status: 200, json: async () => ({ content: [{ type: 'tool_use', name: 'record_questions', input }] }) };
  });

  const { body } = await user.auth(request(app).get('/api/prompts/today'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].tools[0].input_schema.required.length, 2, 'only the two adaptive zones');
  assert.match(sent[0].messages[0].content, /The deadline moved again\./);
  assert.ok(!sent[0].messages[0].content.includes(user.email), 'no e-mail is sent');

  const written = body.questions.filter((q) => /^What about \w+ this week\?$/.test(q.text));
  assert.equal(written.length, 2);
});

test('when Claude fails, the day still has three bank questions', async (t) => {
  const user = await participant();
  claudeWrites(t, () => ({ ok: false, status: 500, statusText: 'error', json: async () => ({}) }));
  const { status, body } = await user.auth(request(app).get('/api/prompts/today'));
  assert.equal(status, 200);
  assert.equal(body.questions.length, 3);
  assert.ok(body.questions.every((q) => !/^What about/.test(q.text)));
});

test('after the AI consent is withdrawn nothing is sent', async (t) => {
  const user = await participant();
  await user.auth(request(app).delete('/api/account/consents/ai-processing'));
  const sent = claudeWrites(t, () => {
    throw new Error('must not be called');
  });
  const { body } = await user.auth(request(app).get('/api/prompts/today'));
  assert.equal(body.questions.length, 3);
  assert.equal(sent.length, 0);
});
