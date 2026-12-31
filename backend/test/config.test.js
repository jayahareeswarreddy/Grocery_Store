const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const KEYS = ['JWT_SECRET', 'NODE_ENV'];
let saved;
beforeEach(() => { saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]])); });
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

// a fresh copy each time, because the production fallback is generated once per process
const load = () => { delete require.cache[require.resolve('../src/config')]; return require('../src/config'); };

describe('jwtSecret', () => {
  test('uses JWT_SECRET when it is set', () => {
    process.env.JWT_SECRET = 'real-secret';
    process.env.NODE_ENV = 'production';
    assert.equal(load().jwtSecret(), 'real-secret');
  });

  test('uses the development value outside production', () => {
    delete process.env.JWT_SECRET;
    process.env.NODE_ENV = 'development';
    const { jwtSecret, DEV_FALLBACK } = load();
    assert.equal(jwtSecret(), DEV_FALLBACK);
  });

  test('in production without JWT_SECRET it never falls back to the public default', (t) => {
    delete process.env.JWT_SECRET;
    process.env.NODE_ENV = 'production';
    t.mock.method(console, 'warn', () => {});
    const { jwtSecret, DEV_FALLBACK } = load();
    const secret = jwtSecret();
    assert.notEqual(secret, DEV_FALLBACK);
    assert.match(secret, /^[0-9a-f]{64}$/);
    assert.equal(jwtSecret(), secret, 'stable for the life of the process');
  });
});
