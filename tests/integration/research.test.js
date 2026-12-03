/**
 * The researcher console: KPI1 and KPI2, the per-participant table, the CSV
 * export, and the password that guards them.
 *
 * Two participants use the diary for a day through the real API; the
 * numbers are then read back and checked against what they did.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { freshApp, registerUser } from '../helpers/testApp.js';
import config from '../../src/config/index.js';
import * as research from '../../src/services/research.service.js';

const { app } = freshApp('research');

async function quiz(user) {
  for (const zoneId of ['work', 'people', 'health', 'energy', 'emotion', 'self', 'interest', 'meaning', 'everyday']) {
    await user.auth(request(app).post('/api/onboarding/answers').send({ zoneId, value: 4 }));
  }
  await user.auth(request(app).post('/api/onboarding/complete'));
}

/**
 * Picks the first card, answers it and rates it. The API does not say which
 * card is the random one (that would spoil the experiment), so the test does
 * not know either; the checks below hold for both cases.
 */
async function answer(user, relevant) {
  const { body } = await user.auth(request(app).get('/api/prompts/today'));
  const q = body.questions[0];
  await user.auth(request(app).post(`/api/prompts/${q.promptShownId}/choose`));
  await user.auth(request(app).post('/api/entries').send({ text: 'Work, then a walk.', promptShownId: q.promptShownId }));
  await user.auth(request(app).post(`/api/prompts/${q.promptShownId}/rating`).send({ relevant }));
  return q;
}

const ann = await registerUser(app, { name: 'Ann' });
const ben = await registerUser(app);
await quiz(ann);
await quiz(ben);
await answer(ann, true);

test('the summary counts participants, first picks and ratings', async () => {
  const s = await research.summary();
  assert.equal(s.participants, 2);
  assert.equal(s.entries, 1);
  assert.equal(s.classifier, 'keyword');
  assert.equal(s.kpi1.firstPicks, 1);
  assert.ok([0, 1].includes(s.kpi1.adaptive));
  assert.equal(s.kpi1.percentAdaptive, s.kpi1.adaptive * 100);
  assert.equal(s.kpi1.percentExpected, 66.7); // two adaptive questions in three
  assert.equal(s.kpi2.adaptive.rated + s.kpi2.random.rated, 1);

  const row = s.table.find((p) => p.name === 'Ann');
  assert.equal(row.pseudonym, 'P-001');
  assert.equal(row.daysShown, 1);
  assert.equal(row.daysWritten, 1);
  assert.equal(row.answered, 1);
  assert.equal(row.onboarded, true);

  assert.ok(s.feed.some((e) => e.what === 'saved an entry'));
  assert.ok(s.feed.some((e) => e.what.startsWith('rated')));
});

test('the CSV has one row per question shown and no e-mail or text', async () => {
  await ben.auth(request(app).get('/api/prompts/today'));
  const csv = await research.exportCsv();
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], 'participant,day,slot,zone,reason,text_source,chosen,first_pick,answered,rating,explanation_opened');
  assert.equal(lines.length, 1 + 6); // two participants × three questions
  assert.ok(lines.slice(1).every((l) => /^P-00[12],/.test(l)));
  assert.equal(lines.filter((l) => l.split(',')[7] === 'true').length, 1); // one first pick
  assert.ok(!csv.includes('@example.test'));
  assert.ok(!csv.includes('Work, then a walk.'));
});

test('without RESEARCH_PASSWORD the console is switched off', async () => {
  const r = await request(app).get('/api/research/summary');
  assert.equal(r.status, 404);
});

test('with a password set, a wrong or missing password is refused', async (t) => {
  config.research.password = 'open sesame';
  t.after(() => {
    config.research.password = '';
  });
  assert.equal((await request(app).get('/api/research/summary')).status, 401);
  assert.equal((await request(app).get('/api/research/summary').set('x-research-password', 'nope')).status, 401);

  const ok = await request(app).get('/api/research/summary').set('x-research-password', 'open sesame');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.equal(ok.body.participants, 2);

  const csv = await request(app).get('/api/research/export.csv').set('x-research-password', 'open sesame');
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.headers['content-disposition'], /attachment; filename="pilot-\d{4}-\d{2}-\d{2}\.csv"/);
});
