const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const h = require('./helpers');

describe('the login check on protected routes', () => {
  const path = '/api/orders/my-orders';

  test('no token gives 401', async (t) => {
    const call = await h.startServer(t);
    assert.equal((await call('GET', path)).status, 401);
  });

  test('a garbage token gives 401', async (t) => {
    const call = await h.startServer(t);
    assert.equal((await call('GET', path, { token: 'not.a.jwt' })).status, 401);
  });

  test('a token signed with some other secret gives 401', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    assert.equal((await call('GET', path, { token: h.tokenFor('user', h.id(), 'guessed-secret') })).status, 401);
  });

  test('a token for a user who no longer exists gives 401', async (t) => {
    const call = await h.startServer(t);
    t.mock.method(h.User, 'findById', async () => null);
    assert.equal((await call('GET', path, { token: h.tokenFor() })).status, 401);
  });

  test('a valid token is accepted', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    t.mock.method(h.Order, 'find', () => h.query([]));
    assert.equal((await call('GET', path, { token: h.tokenFor() })).status, 200);
  });
});

describe('registration', () => {
  const body = { username: 'asha', email: 'asha@example.com', password: 'secret123', phone: '9999999999' };

  test('always creates a regular user, even if the request asks for admin', async (t) => {
    const call = await h.startServer(t);
    t.mock.method(h.User, 'findOne', async () => null);
    let created;
    t.mock.method(h.User.prototype, 'save', async function save() { created = this; return this; });
    const res = await call('POST', '/api/auth/register', { body: { ...body, userType: 'admin' } });
    assert.equal(res.status, 201);
    assert.equal(created.userType, 'user');
    assert.equal(res.body.user.userType, 'user');
    assert.equal(res.body.user.password, undefined);
    assert.equal(jwt.verify(res.body.token, 'test-secret').userType, 'user');
  });

  test('the admin address cannot be registered', async (t) => {
    const call = await h.startServer(t);
    t.mock.method(h.User, 'findOne', async () => null);
    const res = await call('POST', '/api/auth/register', { body: { ...body, email: 'admin@basketbloom.com' } });
    assert.equal(res.status, 400);
  });

  test('a duplicate user is refused', async (t) => {
    const call = await h.startServer(t);
    t.mock.method(h.User, 'findOne', async () => ({ _id: h.id() }));
    assert.equal((await call('POST', '/api/auth/register', { body })).status, 400);
  });
});

describe('login', () => {
  test('an unknown email gives 401', async (t) => {
    const call = await h.startServer(t);
    t.mock.method(h.User, 'findOne', async () => null);
    assert.equal((await call('POST', '/api/auth/login', { body: { email: 'x@y.z', password: 'p' } })).status, 401);
  });

  test('a wrong password gives 401 with the same message as an unknown email', async (t) => {
    const call = await h.startServer(t);
    t.mock.method(h.User, 'findOne', async () => ({ _id: h.id(), comparePassword: async () => false }));
    const wrong = await call('POST', '/api/auth/login', { body: { email: 'x@y.z', password: 'bad' } });
    t.mock.method(h.User, 'findOne', async () => null);
    const unknown = await call('POST', '/api/auth/login', { body: { email: 'x@y.z', password: 'bad' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.message, unknown.body.message, 'does not reveal which emails exist');
  });

  test('a correct password returns a working token and no password data', async (t) => {
    const call = await h.startServer(t);
    const user = { _id: h.id(), username: 'asha', email: 'x@y.z', userType: 'user', password: 'HASH', comparePassword: async () => true };
    t.mock.method(h.User, 'findOne', async () => user);
    const res = await call('POST', '/api/auth/login', { body: { email: 'x@y.z', password: 'good' } });
    assert.equal(res.status, 200);
    assert.equal(jwt.verify(res.body.token, 'test-secret').userId, user._id);
    assert.ok(!JSON.stringify(res.body).includes('HASH'));
  });
});
