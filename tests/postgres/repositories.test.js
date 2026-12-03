/**
 * Every function of the PostgreSQL repositories (Drizzle ORM), called
 * directly against a real database with the migrations applied.
 *
 * The API tests in postgres.test.js go through the routes and reach most of
 * the repositories; this file reaches the rest, and checks the shapes the
 * services rely on: ISO timestamps, numbers for weights and scores,
 * 'YYYY-MM-DD' for days — the same shapes the memory driver returns.
 *
 * Skipped unless TEST_DATABASE_URL is set (see postgres.test.js).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const url = process.env.TEST_DATABASE_URL;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

if (!url) {
  test('postgres repositories (skipped: TEST_DATABASE_URL is not set)', { skip: true }, () => {});
} else {
  process.env.NODE_ENV = 'test';
  process.env.DB_DRIVER = 'supabase';
  process.env.SUPABASE_DB_URL = url;
  process.env.ENTRY_ENCRYPTION_KEY = 'ab'.repeat(32);

  const repos = await import('../../src/repositories/index.js');
  const db = await import('../../src/data/db.js');
  const research = await import('../../src/services/research.service.js');
  const { profilesRepo, consentsRepo, onboardingRepo, weightsRepo, entriesRepo, promptsShownRepo } = repos;

  test.after(() => db.close());

  /** A participant: the Supabase Auth row (stub) and the profile. */
  async function participant(displayName = null) {
    const id = randomUUID();
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, `repo.${id}@example.test`]);
    await profilesRepo.create(id, { displayName });
    return id;
  }

  test('initStorage loads the question bank through the ORM', async () => {
    const result = await repos.initStorage();
    assert.equal(result.driver, 'supabase');
    assert.ok(result.prompts >= 18);
  });

  test('profiles: create, rename, complete the quiz, remove', async () => {
    const id = await participant('Ann');
    const created = await profilesRepo.findById(id);
    assert.equal(created.displayName, 'Ann');
    assert.match(created.createdAt, ISO);
    assert.match(created.onboardingStartedAt, ISO);
    assert.equal(created.onboardingCompletedAt, null);

    assert.equal((await profilesRepo.setDisplayName(id, 'Anna')).displayName, 'Anna');
    assert.match((await profilesRepo.markOnboardingComplete(id)).onboardingCompletedAt, ISO);

    await profilesRepo.remove(id);
    assert.equal(await profilesRepo.findById(id), null);
    assert.equal(await profilesRepo.setDisplayName(id, 'x'), null);
    assert.equal(await profilesRepo.markOnboardingComplete(id), null);
  });

  test('consents: grant is idempotent, withdraw, grant again, latest per purpose', async () => {
    const id = await participant();
    const first = await consentsRepo.grant(id, 'study');
    assert.equal(typeof first.id, 'number');
    assert.equal((await consentsRepo.grant(id, 'study')).id, first.id);
    await consentsRepo.grant(id, 'ai_processing');

    const withdrawn = await consentsRepo.withdraw(id, 'ai_processing');
    assert.match(withdrawn.withdrawnAt, ISO);
    assert.equal(await consentsRepo.isActive(id, 'ai_processing'), false);

    await consentsRepo.grant(id, 'ai_processing');
    assert.equal(await consentsRepo.isActive(id, 'ai_processing'), true);

    const latest = await consentsRepo.listForUser(id);
    assert.deepEqual(latest.map((c) => c.purpose), ['ai_processing', 'study']);
    assert.ok(latest.every((c) => c.withdrawnAt === null));

    await consentsRepo.removeAllForUser(id);
    assert.equal(await consentsRepo.find(id, 'study'), null);
  });

  test('onboarding: upsert replaces the answer for the same zone', async () => {
    const id = await participant();
    await onboardingRepo.upsert(id, 'work', 2);
    const row = await onboardingRepo.upsert(id, 'work', 5);
    assert.equal(row.value, 5);
    assert.match(row.answeredAt, ISO);
    assert.equal((await onboardingRepo.listForUser(id)).length, 1);
    await onboardingRepo.removeAllForUser(id);
    assert.deepEqual(await onboardingRepo.listForUser(id), []);
  });

  test('weights: seed, partial updates, history and the audit trail', async () => {
    const id = await participant();
    const seeded = await weightsRepo.seedFromQuiz(id, [{ zoneId: 'work', value: 5 }]);
    assert.equal(seeded.length, 9);
    const work = await weightsRepo.find(id, 'work');
    assert.equal(work.weight, 1);
    assert.equal(typeof work.weight, 'number');
    assert.equal((await weightsRepo.find(id, 'people')).weight, 0.5);

    // a field left out keeps its value
    const muted = await weightsRepo.set(id, 'work', { isMuted: true, source: 'manual' });
    assert.equal(muted.weight, 1);
    assert.equal(muted.isMuted, true);
    const moved = await weightsRepo.set(id, 'work', { weight: 0.4567, source: 'learned' });
    assert.equal(moved.weight, 0.457);
    assert.equal(moved.isMuted, true);

    const changes = await weightsRepo.changesForUser(id);
    assert.ok(changes.length >= 11);
    assert.equal(changes[0].zoneId, 'work');
    assert.equal(changes[0].newWeight, 0.457);
    assert.match(changes[0].changedAt, ISO);

    const history = await weightsRepo.historyForZone(id, 'work');
    assert.equal(history.length, 1);
    assert.match(history[0].asOf, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(history[0].weight, 0.457);
    assert.deepEqual(await weightsRepo.historyForZone(id, 'work', '2999-01-01'), []);
    assert.equal((await weightsRepo.historyForUser(id)).length, 9);

    await weightsRepo.removeAllForUser(id);
    assert.deepEqual(await weightsRepo.listForUser(id), []);
    assert.deepEqual(await weightsRepo.changesForUser(id), []);
  });

  test('entries and questions: scores, failure, filters, links and ratings', async () => {
    const id = await participant();
    const day = new Date().toISOString().slice(0, 10);
    const three = await promptsShownRepo.createDay(id, day, [
      { promptId: 1, zoneId: 'work', selectionReason: 'top_three', slot: 1 },
      { promptId: 3, zoneId: 'people', selectionReason: 'exploration', slot: 2,
        promptText: 'Who made you laugh this week?', textSource: 'generated' },
      { promptId: 5, zoneId: 'health', selectionReason: 'baseline_random', slot: 3 },
    ]);
    assert.deepEqual(three.map((q) => q.slot), [1, 2, 3]);
    assert.equal(three[1].textSource, 'generated');
    assert.equal(three[0].shownOn, day);

    // the same day again changes nothing
    const again = await promptsShownRepo.createDay(id, day, [
      { promptId: 2, zoneId: 'work', selectionReason: 'top_three', slot: 1 },
    ]);
    assert.deepEqual(again.map((q) => q.id), three.map((q) => q.id));

    const q = three[0];
    const picked = await promptsShownRepo.choose(q.id);
    assert.equal(picked.first, true);
    assert.match(picked.row.chosenAt, ISO);
    assert.equal((await promptsShownRepo.choose(q.id)).first, false);

    const entry = await entriesRepo.create({ userId: id, text: 'Meetings all day.' });
    assert.equal(entry.status, 'saved');
    assert.deepEqual(entry.scores, {});
    assert.equal(entry.topZoneId, null);

    const linked = await promptsShownRepo.linkEntry(q.id, entry.id);
    assert.equal(linked.wasAnswered, true);
    assert.equal(linked.chosenAt, picked.row.chosenAt); // kept, not moved

    const classified = await entriesRepo.saveScores(entry.id, { work: 0.9, emotion: 0.3333 });
    assert.equal(classified.status, 'classified');
    assert.deepEqual(classified.scores, { work: 0.9, emotion: 0.333 });
    assert.equal(classified.topZoneId, 'work');
    assert.equal(classified.question.promptShownId, q.id);
    assert.equal(classified.text, 'Meetings all day.');

    const rated = await promptsShownRepo.rate(q.id, true);
    assert.equal(rated.relevanceRating, true);
    assert.match(rated.ratedAt, ISO);
    assert.equal((await promptsShownRepo.markExplanationOpened(q.id)).explanationOpened, true);

    const other = await entriesRepo.create({ userId: id, text: 'Could not be analysed.' });
    const failed = await entriesRepo.markFailed(other.id);
    assert.equal(failed.status, 'classification_failed');
    assert.equal(failed.classifiedAt, null);

    assert.equal(await entriesRepo.countForUser(id), 2);
    assert.equal((await entriesRepo.listForUser(id)).length, 2);
    assert.equal((await entriesRepo.listForUser(id, { zoneId: 'work' })).length, 1);
    assert.equal((await entriesRepo.listForUser(id, { from: day, to: day })).length, 2);
    assert.equal((await entriesRepo.listForUser(id, { from: '2999-01-01' })).length, 0);
    assert.equal((await promptsShownRepo.listForUser(id)).length, 3);
    assert.equal(await promptsShownRepo.rate(randomUUID(), true), null);

    await promptsShownRepo.removeAllForUser(id);
    await entriesRepo.removeAllForUser(id);
    assert.equal(await entriesRepo.countForUser(id), 0);
    assert.equal(await entriesRepo.findById(entry.id), null);
  });

  test('the researcher summary and CSV read through the ORM', async () => {
    const name = `Researcher ${randomUUID().slice(0, 8)}`;
    const id = await participant(name);
    const day = new Date().toISOString().slice(0, 10);
    const [q] = await promptsShownRepo.createDay(id, day, [
      { promptId: 1, zoneId: 'work', selectionReason: 'top_three', slot: 1 },
      { promptId: 3, zoneId: 'people', selectionReason: 'top_three', slot: 2 },
      { promptId: 5, zoneId: 'health', selectionReason: 'baseline_random', slot: 3 },
    ]);
    await promptsShownRepo.choose(q.id);

    const summary = await research.summary();
    assert.ok(summary.participants >= 1);
    assert.ok(summary.kpi1.firstPicks >= 1);
    const me = summary.table.find((p) => p.name === name);
    assert.equal(me.daysShown, 1);
    assert.match(me.email, /@example\.test$/);

    const csv = await research.exportCsv();
    assert.match(csv.split('\n')[0], /^participant,day,slot,zone,reason/);
    assert.ok(!csv.includes('@example.test'), 'the CSV holds pseudonyms only');
  });
}
