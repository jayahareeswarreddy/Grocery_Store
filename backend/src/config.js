const crypto = require('crypto');

// Used only outside production, so local development works without any setup.
const DEV_FALLBACK = 'your-secret-key';

let generated;

/**
 * The secret that signs and verifies login tokens.
 *
 * - JWT_SECRET set: use it.
 * - Not set, outside production: a fixed development value.
 * - Not set, in production: a random secret made once per process. Logins then stop working after a
 *   restart, but nobody can forge a token with a value that is public in the source code.
 */
function jwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV !== 'production') return DEV_FALLBACK;
  if (!generated) {
    generated = crypto.randomBytes(32).toString('hex');
    console.warn('JWT_SECRET is not set: using a random secret for this process. Logins reset on every restart. Set JWT_SECRET.');
  }
  return generated;
}

module.exports = { jwtSecret, DEV_FALLBACK };
