/**
 * Unit tests of the business logic in the services, called directly — no
 * HTTP, no Express. The repositories are the in-memory implementation
 * (DB_DRIVER=memory), which keeps the same contract as the PostgreSQL one,
 * so each test sets up exactly the rows it needs and checks the rule.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import store from '../../src/data/store.js';
import { weightsRepo, profilesRepo, consentsRepo, promptsShownRepo } from '../../src/repositories/index.js';
import {
  applyEntryScores,
  applyManualEdit,
  applyChoiceBoost,
  nextWeight,
} from '../../src/services/adaptation.service.js';
import * as entries from '../../src/services/entries.service.js';
import { todaysQuestions, explain, topZones, chooseThree } from '../../src/services/selection.service.js';
import config from '../../src/config/index.js';
import { ZONE_IDS } from '../../src/data/zones.js';
import { toDay } from '../../src/utils/dates.js';

const tmp = path.resolve('tests/.tmp');
fs.mkdirSync(tmp, { recursive: true });
store.useFile(path.join(tmp, 'unit-services.json'));
store.reset();

/** A participant with the nine weights given (default 0.5 each). */
async function participant(weights = {}, { consent = true } = {}) {
  const id = randomUUID();
  await profilesRepo.create(id, {});
  if (consent) await consentsRepo.grant(id, 'ai_processing');
  for (const zoneId of ZONE_IDS) {
    await weightsRepo.set(id, zoneId, { weight: weights[zoneId] ?? 0.5, isMuted: false, source: 'quiz' });
  }
  return id;
}

// --- adaptation -----------------------------------------------------------

test('an entry moves each scored zone by the moving average, largest change first', async () => {
  const id = await participant({ work: 0.2, people: 0.5 });
  const changes = await applyEntryScores(id, { work: 1, people: 0.6 });
  assert.deepEqual(changes, [
    { zoneId: 'work', from: 0.2, to: nextWeight(0.2, 1) },
    { zoneId: 'people', from: 0.5, to: nextWeight(0.5, 0.6) },
  ]);
  assert.equal((await weightsRepo.find(id, 'work')).weight, 0.44);
  assert.equal((await weightsRepo.find(id, 'work')).source, 'learned');
});

test('a zone the entry does not mention, or a muted one, is left alone', async () => {
  const id = await participant({ health: 0.8 });
  await weightsRepo.set(id, 'energy', { isMuted: true, source: 'manual' });
  const changes = await applyEntryScores(id, { health: 0, energy: 1 });
  assert.deepEqual(changes, []);
  assert.equal((await weightsRepo.find(id, 'health')).weight, 0.8);
  assert.equal((await weightsRepo.find(id, 'energy')).weight, 0.5);
});

test('a score equal to the weight changes nothing', async () => {
  const id = await participant({ work: 0.5 });
  assert.deepEqual(await applyEntryScores(id, { work: 0.5 }), []);
});

test('a manual edit sets values and mutes, and keeps at least three zones on', async () => {
  const id = await participant();
  const ok = await applyManualEdit(id, [
    { zoneId: 'work', weight: 0.9 },
    { zoneId: 'people', isMuted: true },
    { zoneId: 'nope', weight: 1 },
    { zoneId: 'health', weight: 0.5 }, // unchanged → not reported
  ]);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.changes.map((c) => c.zoneId), ['work', 'people']);
  assert.equal((await weightsRepo.find(id, 'people')).isMuted, true);

  const tooMany = await applyManualEdit(
    id,
    ZONE_IDS.slice(0, 7).map((zoneId) => ({ zoneId, isMuted: true })),
  );
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.code, 'TOO_FEW_ACTIVE_ZONES');
  assert.equal((await weightsRepo.find(id, 'work')).isMuted, false, 'nothing was written');
});

test('picking a question nudges its zone up once, never above 1, never a muted one', async () => {
  const id = await participant({ work: 0.5, people: 0.99 });
  assert.deepEqual(await applyChoiceBoost(id, 'work'), { zoneId: 'work', from: 0.5, to: 0.53 });
  assert.equal((await weightsRepo.find(id, 'work')).source, 'choice');
  assert.equal((await applyChoiceBoost(id, 'people')).to, 1);
  assert.equal(await applyChoiceBoost(id, 'people'), null); // already 1
  await weightsRepo.set(id, 'health', { isMuted: true, source: 'manual' });
  assert.equal(await applyChoiceBoost(id, 'health'), null);
  assert.equal(await applyChoiceBoost(id, 'work', 0), null);
});

// --- selection ------------------------------------------------------------

test('the day is created once: a second request returns the same three', async () => {
  const id = await participant({ work: 0.9, people: 0.8, health: 0.7 });
  const first = await todaysQuestions(id);
  const again = await todaysQuestions(id);
  assert.equal(first.isNew, true);
  assert.equal(again.isNew, false);
  assert.deepEqual(again.questions.map((q) => q.id), first.questions.map((q) => q.id));
  assert.deepEqual(first.questions.map((q) => q.slot).sort(), [1, 2, 3]);
  assert.equal(first.questions.filter((q) => q.selectionReason === 'baseline_random').length, 1);
});

test('without the quiz there is nothing to choose from', async () => {
  const id = randomUUID();
  await profilesRepo.create(id, {});
  await assert.rejects(todaysQuestions(id), (e) => e.code === 'ONBOARDING_INCOMPLETE');
});

test('fewer than three zones on is refused', () => {
  const weights = ZONE_IDS.map((zoneId, i) => ({ zoneId, weight: 0.5, isMuted: i > 1 }));
  assert.throws(() => chooseThree({ weights }), (e) => e.code === 'NO_ACTIVE_ZONES');
});

test('topZones ranks the active zones; explain tells the real reason', async () => {
  const id = await participant({ work: 0.9, people: 0.8, health: 0.7, energy: 0.95 });
  await weightsRepo.set(id, 'energy', { isMuted: true, source: 'manual' });
  assert.deepEqual(await topZones(id), ['work', 'people', 'health']);

  const random = await explain(id, { zoneId: 'meaning', selectionReason: 'baseline_random' });
  assert.match(random.text, /drawn at random/);
  const top = await explain(id, { zoneId: 'work', selectionReason: 'top_three' });
  assert.equal(top.rank, 1);
  assert.match(top.text, /weight 0\.90/);
  const quiet = await explain(id, { zoneId: 'everyday', selectionReason: 'exploration' });
  assert.match(quiet.text, /quieter zones/);
});

// --- entries --------------------------------------------------------------

test('saving an entry classifies it and moves the profile', async () => {
  const id = await participant({ work: 0.2 });
  const result = await entries.create(id, { text: 'The deadline at work moved and the meeting ran late.' });
  assert.equal(result.analysis, 'classified');
  assert.ok(result.weightChanges.some((c) => c.zoneId === 'work'));
  assert.equal(result.entry.zone.id, 'work');
});

test('without the AI consent the entry is kept but not analysed', async () => {
  const id = await participant({}, { consent: false });
  const result = await entries.create(id, { text: 'A day at work.' });
  assert.equal(result.analysis, 'skipped_no_consent');
  assert.deepEqual(result.weightChanges, []);
});

test('a failing classifier keeps the entry, marked failed, and the profile unchanged', async (t) => {
  const saved = config.classifier;
  config.classifier = 'failing';
  t.after(() => {
    config.classifier = saved;
  });
  const id = await participant({ work: 0.2 });
  const result = await entries.create(id, { text: 'Work work work.' });
  assert.equal(result.analysis, 'failed');
  assert.equal(result.entry.status, 'classification_failed');
  assert.equal((await weightsRepo.find(id, 'work')).weight, 0.2);
});

test('a question from another day, or answered already, cannot be answered', async () => {
  const id = await participant();
  const { questions } = await todaysQuestions(id);
  const q = questions[0];
  await entries.create(id, { text: 'First answer.', promptShownId: q.id });
  await assert.rejects(entries.create(id, { text: 'Again.', promptShownId: q.id }), (e) => e.code === 'ALREADY_ANSWERED');

  const old = await promptsShownRepo.createDay(id, '2026-01-01', [
    { promptId: 1, zoneId: 'work', selectionReason: 'top_three', slot: 1 },
  ]);
  await assert.rejects(entries.create(id, { text: 'Late.', promptShownId: old[0].id }), (e) => e.code === 'QUESTION_EXPIRED');
  assert.notEqual(old[0].shownOn, toDay());
});

test('an entry of another participant is "not found", never "forbidden"', async () => {
  const a = await participant();
  const b = await participant();
  const { entry } = await entries.create(a, { text: 'Mine.' });
  await assert.rejects(entries.getById(b, entry.id), (e) => e.status === 404);
  assert.equal((await entries.getById(a, entry.id)).text, 'Mine.');
});
