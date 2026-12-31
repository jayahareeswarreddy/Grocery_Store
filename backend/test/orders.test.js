const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const address = { fullName: 'A B', phone: '9999999999', street: '1 Main', city: 'X', state: 'Y', pincode: '500001' };
const milk = () => ({ _id: h.id(), name: 'Milk', price: 25, stock: 10 });
const rice = () => ({ _id: h.id(), name: 'Rice', price: 60, stock: 5 });
const post = (call, token, body) => call('POST', '/api/orders', { token, body: { paymentMethod: 'cash', address, ...body } });

describe('creating an order', () => {
  test('prices the order from the stored product, never from the client', async (t) => {
    const call = await h.startServer(t);
    const [m, r] = [milk(), rice()];
    const stock = h.fakeCatalogue(t, [m, r]);
    const saved = h.captureSave(t);
    h.loggedIn(t);
    const userId = h.id();

    const res = await post(call, h.tokenFor('user', userId), {
      items: [{ product: m._id, quantity: 2, price: 0 }, { product: r._id, quantity: 1, price: 0.01 }]
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.total, 2 * 25 + 60);
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0].items.map((i) => i.price), [25, 60]);
    assert.equal(String(saved[0].user), userId);
    assert.equal(saved[0].status, 'pending');
    assert.equal(stock.stock(m._id), 8);
    assert.equal(stock.stock(r._id), 4);
  });

  test('rejects a missing payment method or address', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    const m = milk();
    h.fakeCatalogue(t, [m]);
    const items = [{ product: m._id, quantity: 1 }];
    assert.equal((await call('POST', '/api/orders', { token: h.tokenFor(), body: { items, address } })).status, 400);
    assert.equal((await call('POST', '/api/orders', { token: h.tokenFor(), body: { items, paymentMethod: 'cash' } })).status, 400);
  });

  for (const [label, items] of [
    ['an empty cart', []],
    ['items that are not a list', 'milk'],
    ['a missing items field', undefined]
  ]) {
    test(`rejects ${label} and creates no order`, async (t) => {
      const call = await h.startServer(t);
      h.loggedIn(t);
      h.fakeCatalogue(t, [milk()]);
      const saved = h.captureSave(t);
      const res = await post(call, h.tokenFor(), { items });
      assert.equal(res.status, 400);
      assert.equal(saved.length, 0);
    });
  }

  for (const quantity of [0, -1, 1.5, '2', null, 1000]) {
    test(`rejects quantity ${JSON.stringify(quantity)} and leaves stock alone`, async (t) => {
      const call = await h.startServer(t);
      h.loggedIn(t);
      const m = milk();
      const stock = h.fakeCatalogue(t, [m]);
      const saved = h.captureSave(t);
      const res = await post(call, h.tokenFor(), { items: [{ product: m._id, quantity }] });
      assert.equal(res.status, 400);
      assert.equal(saved.length, 0);
      assert.equal(stock.stock(m._id), 10);
    });
  }

  test('rejects a product id that is not an id', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    h.fakeCatalogue(t, []);
    const res = await post(call, h.tokenFor(), { items: [{ product: 'not-an-id', quantity: 1 }] });
    assert.equal(res.status, 400);
  });

  test('an unknown product gives 404 and returns stock already reserved', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    const m = milk();
    const stock = h.fakeCatalogue(t, [m]);
    const saved = h.captureSave(t);
    const res = await post(call, h.tokenFor(), { items: [{ product: m._id, quantity: 3 }, { product: h.id(), quantity: 1 }] });
    assert.equal(res.status, 404);
    assert.equal(stock.stock(m._id), 10, 'milk stock restored');
    assert.equal(saved.length, 0);
  });

  test('insufficient stock gives 400 naming the product and returns stock already reserved', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    const [m, r] = [milk(), rice()];
    const stock = h.fakeCatalogue(t, [m, r]);
    const saved = h.captureSave(t);
    const res = await post(call, h.tokenFor(), { items: [{ product: m._id, quantity: 2 }, { product: r._id, quantity: 6 }] });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /Rice/);
    assert.equal(stock.stock(m._id), 10, 'milk stock restored');
    assert.equal(stock.stock(r._id), 5);
    assert.equal(saved.length, 0);
  });

  test('two simultaneous orders for the last unit cannot both succeed', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    const last = { _id: h.id(), name: 'Saffron', price: 500, stock: 1 };
    const stock = h.fakeCatalogue(t, [last], { latency: 25 });
    const saved = h.captureSave(t);
    const order = () => post(call, h.tokenFor(), { items: [{ product: last._id, quantity: 1 }] });
    const results = await Promise.all([order(), order()]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
    assert.equal(stock.stock(last._id), 0);
    assert.equal(saved.length, 1);
  });

  test('if saving fails the reserved stock is returned', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    const m = milk();
    const stock = h.fakeCatalogue(t, [m]);
    h.captureSave(t, { fail: true });
    const res = await post(call, h.tokenFor(), { items: [{ product: m._id, quantity: 4 }] });
    assert.equal(res.status, 400);
    assert.equal(stock.stock(m._id), 10);
  });

  test('requires a login', async (t) => {
    const call = await h.startServer(t);
    assert.equal((await call('POST', '/api/orders', { body: {} })).status, 401);
  });

  test('does not write customer details to the log', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    const m = milk();
    h.fakeCatalogue(t, [m]);
    h.captureSave(t);
    const lines = [];
    t.mock.method(console, 'log', (...args) => lines.push(args.map(String).join(' ')));
    const res = await post(call, h.tokenFor(), { items: [{ product: m._id, quantity: 1 }] });
    assert.equal(res.status, 201);
    assert.ok(!lines.join('\n').includes('9999999999'), 'phone number must not be logged');
  });
});

describe('reading and managing orders', () => {
  test('my-orders only asks for the caller\'s orders', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    const userId = h.id();
    let filter;
    t.mock.method(h.Order, 'find', (f) => { filter = f; return h.query([{ total: 10 }]); });
    const res = await call('GET', '/api/orders/my-orders', { token: h.tokenFor('user', userId) });
    assert.equal(res.status, 200);
    assert.deepEqual(filter, { user: userId });
  });

  test('listing every order is admin only', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    t.mock.method(h.Order, 'find', () => h.query([{ total: 1 }, { total: 2 }]));
    assert.equal((await call('GET', '/api/orders', { token: h.tokenFor('user') })).status, 403);
    const admin = await call('GET', '/api/orders', { token: h.tokenFor('admin') });
    assert.equal(admin.status, 200);
    assert.equal(admin.body.length, 2);
  });

  test('changing an order status is admin only, and unknown orders give 404', async (t) => {
    const call = await h.startServer(t);
    h.loggedIn(t);
    t.mock.method(h.Order, 'findByIdAndUpdate', (oid) => h.query(oid === 'missing' ? null : { _id: oid, status: 'shipped' }));
    const path = (oid) => `/api/orders/${oid}/status`;
    assert.equal((await call('PUT', path('abc'), { token: h.tokenFor('user'), body: { status: 'shipped' } })).status, 403);
    assert.equal((await call('PUT', path('abc'), { token: h.tokenFor('admin'), body: { status: 'shipped' } })).status, 200);
    assert.equal((await call('PUT', path('missing'), { token: h.tokenFor('admin'), body: { status: 'shipped' } })).status, 404);
  });
});
