/**
 * The database schema for Drizzle ORM (Supabase driver only).
 *
 * The tables themselves are created by the SQL files in supabase/migrations/,
 * which also hold what Drizzle does not model: CHECK constraints, row level
 * security, triggers and views. This file describes the same tables to the
 * ORM, so the repositories build their queries from typed column objects
 * instead of SQL strings. Column names here must match the migrations; the
 * Postgres tests in CI run every repository against those migrations, so a
 * mismatch fails there.
 *
 * Property names are camelCase and are what the rest of the application sees
 * (`userId`, `createdAt`); the column names are snake_case in the database.
 */
import {
  bigint,
  boolean,
  customType,
  date,
  integer,
  pgSchema,
  pgTable,
  primaryKey,
  smallint,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * timestamptz as an ISO string ("2026-11-18T08:00:00.000Z") — the shape the
 * memory driver stores, so the services never see two kinds of time.
 */
const timestamp = customType({
  dataType: () => 'timestamp with time zone',
  fromDriver: (value) => (value === null ? null : new Date(value).toISOString()),
  toDriver: (value) => value,
});

/**
 * numeric(4,3) as a JavaScript number. pg returns numeric as a string because
 * a number cannot hold every numeric exactly; three decimals fit easily.
 */
const weight = customType({
  dataType: () => 'numeric(4, 3)',
  fromDriver: (value) => (value === null ? null : Number(value)),
  toDriver: (value) => (value === null ? null : String(value)),
});

/** Supabase Auth's table, read only for the researcher console (e-mail). */
export const authUsers = pgSchema('auth').table('users', {
  id: uuid('id').primaryKey(),
  email: text('email'),
});

export const zones = pgTable('zones', {
  id: text('id').primaryKey(),
  nameEn: text('name_en').notNull(),
  description: text('description').notNull(),
  sortOrder: smallint('sort_order').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const prompts = pgTable('prompts', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  zoneId: text('zone_id').notNull().references(() => zones.id),
  text: text('text').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().default(sql`now()`),
});

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey(),
  displayName: text('display_name'),
  onboardingStartedAt: timestamp('onboarding_started_at'),
  onboardingCompletedAt: timestamp('onboarding_completed_at'),
  createdAt: timestamp('created_at').notNull().default(sql`now()`),
});

export const consents = pgTable('consents', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  purpose: text('purpose', { enum: ['study', 'ai_processing'] }).notNull(),
  textVersion: text('text_version').notNull(),
  grantedAt: timestamp('granted_at').notNull().default(sql`now()`),
  withdrawnAt: timestamp('withdrawn_at'),
});

export const onboardingAnswers = pgTable(
  'onboarding_answers',
  {
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    zoneId: text('zone_id').notNull().references(() => zones.id),
    value: smallint('value').notNull(),
    answeredAt: timestamp('answered_at').notNull().default(sql`now()`),
  },
  (t) => [primaryKey({ columns: [t.userId, t.zoneId] })],
);

export const entries = pgTable('entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  textEncrypted: text('text_encrypted').notNull(),
  status: text('status', { enum: ['saved', 'classified', 'classification_failed'] })
    .notNull()
    .default('saved'),
  createdAt: timestamp('created_at').notNull().default(sql`now()`),
  classifiedAt: timestamp('classified_at'),
});

export const entryTopicScores = pgTable(
  'entry_topic_scores',
  {
    entryId: uuid('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
    zoneId: text('zone_id').notNull().references(() => zones.id),
    score: weight('score').notNull(),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.zoneId] })],
);

const WEIGHT_SOURCES = ['quiz', 'learned', 'manual', 'choice'];

export const userTopicWeights = pgTable(
  'user_topic_weights',
  {
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    zoneId: text('zone_id').notNull().references(() => zones.id),
    weight: weight('weight').notNull(),
    isMuted: boolean('is_muted').notNull().default(false),
    source: text('source', { enum: WEIGHT_SOURCES }).notNull().default('quiz'),
    updatedAt: timestamp('updated_at').notNull().default(sql`now()`),
  },
  (t) => [primaryKey({ columns: [t.userId, t.zoneId] })],
);

/** Filled by the trigger record_weight_change(); read only here. */
export const weightHistory = pgTable(
  'weight_history',
  {
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    zoneId: text('zone_id').notNull().references(() => zones.id),
    asOf: date('as_of', { mode: 'string' }).notNull(),
    weight: weight('weight').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.zoneId, t.asOf] })],
);

/** Filled by the trigger record_weight_change(); read only here. */
export const weightChanges = pgTable('weight_changes', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  zoneId: text('zone_id').notNull().references(() => zones.id),
  oldWeight: weight('old_weight'),
  newWeight: weight('new_weight').notNull(),
  oldMuted: boolean('old_muted'),
  newMuted: boolean('new_muted').notNull(),
  source: text('source', { enum: WEIGHT_SOURCES }).notNull(),
  changedAt: timestamp('changed_at').notNull().default(sql`now()`),
});

export const promptsShown = pgTable('prompts_shown', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  promptId: integer('prompt_id').notNull().references(() => prompts.id),
  promptText: text('prompt_text'),
  textSource: text('text_source', { enum: ['bank', 'generated'] }).notNull().default('bank'),
  zoneId: text('zone_id').notNull().references(() => zones.id),
  selectionReason: text('selection_reason', {
    enum: ['top_three', 'exploration', 'baseline_random'],
  }).notNull(),
  shownOn: date('shown_on', { mode: 'string' }).notNull(),
  slot: smallint('slot').notNull(),
  shownAt: timestamp('shown_at').notNull().default(sql`now()`),
  wasChosen: boolean('was_chosen').notNull().default(false),
  chosenAt: timestamp('chosen_at'),
  wasAnswered: boolean('was_answered').notNull().default(false),
  entryId: uuid('entry_id').references(() => entries.id, { onDelete: 'set null' }),
  relevanceRating: boolean('relevance_rating'),
  ratedAt: timestamp('rated_at'),
  explanationOpened: boolean('explanation_opened').notNull().default(false),
});
