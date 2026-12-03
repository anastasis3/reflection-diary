/**
 * Loaded before every server test. The tests must never touch the real pilot:
 * whatever is in .env, they run on the in-memory store, with the keyword
 * classifier and the bank questions, and without the Claude key.
 */
process.env.NODE_ENV = 'test';
process.env.DB_DRIVER = 'memory';
process.env.CLASSIFIER = 'keyword';
process.env.QUESTIONS = 'bank';
process.env.ANTHROPIC_API_KEY = '';
process.env.SUPABASE_DB_URL = '';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SECRET_KEY = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
process.env.APP_URL = '';
process.env.RESEARCH_PASSWORD = '';
process.env.LOG_LEVEL = '';