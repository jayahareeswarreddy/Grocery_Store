// Shared test setup. No database, no network: models are stubbed per test with node:test mocks.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';

const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../src/server');
const User = require('../src/models/User');
const Product = require('../src/models/Product');
const Order = require('../src/models/Order');

const id = () => new mongoose.Types.ObjectId().toString();

async function startServer(t) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (method, path, { token, body } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let json = null;
    try { json = await res.json(); } catch { /* empty body */ }
    return { status: res.status, body: json };
  };
}

const tokenFor = (userType = 'user', userId = id(), secret = 'test-secret') =>
  jwt.sign({ userId, userType }, secret, { expiresIn: '1h' });

/** Make the auth middleware find a user for any token that carries this id. */
function loggedIn(t) {
  t.mock.method(User, 'findById', async (userId) => ({ _id: userId }));
}

/** A thenable that behaves like a mongoose query chain: .populate(...).populate(...) then await. */
const query = (result) => {
  const q = { populate: () => q, then: (ok, fail) => Promise.resolve(result).then(ok, fail) };
  return q;
};

/** An in-memory product catalogue whose stock updates behave like MongoDB's conditional $inc. */
function fakeCatalogue(t, products, { latency = 0 } = {}) {
  const byId = new Map(products.map((p) => [String(p._id), { ...p }]));
  // A real database takes time to answer. With latency, two requests overlap, which is what makes a
  // "check the stock, then decrement it" race visible. The conditional update below stays atomic.
  const wait = () => (latency ? new Promise((resolve) => setTimeout(resolve, latency)) : null);
  t.mock.method(Product, 'findById', async (pid) => { await wait(); return byId.get(String(pid)) || null; });
  t.mock.method(Product, 'findOneAndUpdate', async (filter, update) => {
    await wait();
    const p = byId.get(String(filter._id));
    if (!p || (filter.stock && p.stock < filter.stock.$gte)) return null;
    const before = { ...p };
    p.stock += update.$inc.stock;
    return before; // mongoose returns the document as it was before the update by default
  });
  t.mock.method(Product, 'findByIdAndUpdate', async (pid, update) => {
    await wait();
    const p = byId.get(String(pid));
    if (p) p.stock += update.$inc.stock;
    return p || null;
  });
  return { stock: (pid) => byId.get(String(pid)).stock };
}

/** Capture the order the route builds instead of writing it to a database. */
function captureSave(t, { fail = false } = {}) {
  const saved = [];
  t.mock.method(Order.prototype, 'save', async function save() {
    if (fail) throw new Error('database is down');
    saved.push(this);
    return this;
  });
  return saved;
}

module.exports = { startServer, tokenFor, loggedIn, query, fakeCatalogue, captureSave, id, User, Product, Order };
