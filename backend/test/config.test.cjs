const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { validateEnvironment, requireDevelopment } = require('../dist/config/environment.cjs');

const secret = randomUUID();
const JWT_SECRET = randomUUID() + randomUUID();
const DATABASE_URL = 'mysql://fixture:' + secret + '@127.0.0.1:35001/command_x_db';

test('defaults and numeric environment coercion', () => {
  const config = validateEnvironment({ DATABASE_URL, JWT_SECRET, RATE_LIMIT: '4' });
  assert.equal(config.PORT, 5001);
  assert.equal(config.FRONTEND_ORIGIN, 'http://localhost:3000');
  assert.equal(config.RATE_LIMIT, 4);
});

test('invalid settings are rejected without printing secrets', () => {
  for (const override of [
    { JWT_SECRET: undefined }, { JWT_SECRET: secret }, { ACCESS_TTL_SECONDS: 901 }, { DATABASE_URL: undefined }, { DATABASE_URL: DATABASE_URL.replace('fixture', 'root') },
    { DATABASE_URL: DATABASE_URL + '_other' }, { PORT: 0 }, { PORT: '65536' },
    { NODE_ENV: 'invalid' }, { RATE_LIMIT: -1 }, { FRONTEND_ORIGIN: '*' },
    { FRONTEND_ORIGIN: 'https://example.invalid/path' },
  ]) {
    assert.throws(() => validateEnvironment({ DATABASE_URL, JWT_SECRET, ...override }),
      error => error.message.startsWith('Invalid environment') && !error.message.includes(secret));
  }
});

test('development writes require explicit authorization and the expected schema', () => {
  process.env.NODE_ENV = 'production';
  process.env.ALLOW_DEV_DB_WRITES = 'true';
  assert.throws(() => requireDevelopment(DATABASE_URL));
  process.env.NODE_ENV = 'development';
  process.env.ALLOW_DEV_DB_WRITES = 'false';
  assert.throws(() => requireDevelopment(DATABASE_URL));
  process.env.ALLOW_DEV_DB_WRITES = 'true';
  assert.throws(() => requireDevelopment(DATABASE_URL + '_backup'));
  assert.equal(requireDevelopment(DATABASE_URL).pathname, '/command_x_db');
});
