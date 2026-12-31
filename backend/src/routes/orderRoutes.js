const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Order = require('../models/Order');
const Product = require('../models/Product');
const { auth } = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');

// Get all orders (admin only)
router.get('/', auth, adminAuth, async (req, res) => {
  try {
    const orders = await Order.find().populate('user', 'username email').populate('items.product');
    res.json(orders);
  } catch (error) {
    console.error('Error fetching orders:', error);
    res.status(500).json({ message: 'Error fetching orders', error: error.message });
  }
});

// Get user's orders
router.get('/my-orders', auth, async (req, res) => {
  try {
    const orders = await Order.find({ user: req.user.userId }).populate('items.product');
    res.json(orders);
  } catch (error) {
    console.error('Error fetching user orders:', error);
    res.status(500).json({ message: 'Error fetching orders', error: error.message });
  }
});

// Limits on one order: enough for a real shop basket, small enough to refuse nonsense.
const MAX_LINES = 50;
const MAX_QUANTITY = 100;

function validLines(items) {
  return Array.isArray(items) && items.length > 0 && items.length <= MAX_LINES && items.every((item) =>
    item && mongoose.isValidObjectId(item.product) &&
    Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= MAX_QUANTITY);
}

// Create order
router.post('/', auth, async (req, res) => {
  const reserved = []; // stock already taken for this order, returned if anything goes wrong
  const giveBack = () => Promise.all(reserved.splice(0).map((r) =>
    Product.findByIdAndUpdate(r.id, { $inc: { stock: r.quantity } }).catch((err) =>
      console.error('Could not restore stock for', String(r.id), err.message))));

  try {
    const { items, paymentMethod, address } = req.body;

    if (!items || !paymentMethod || !address) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (!validLines(items)) {
      return res.status(400).json({
        message: `Items must be a list of 1 to ${MAX_LINES} products, each with a valid product id and a whole quantity from 1 to ${MAX_QUANTITY}`
      });
    }

    // Take the stock first, one conditional update per line: it only succeeds while enough is left, so
    // two orders for the last unit cannot both pass. The price comes from the stored product (the
    // document as it was before the update), never from the client.
    let total = 0;
    const lines = [];
    for (const item of items) {
      const product = await Product.findOneAndUpdate(
        { _id: item.product, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } }
      );
      if (!product) {
        const existing = await Product.findById(item.product);
        await giveBack();
        return existing
          ? res.status(400).json({ message: `Insufficient stock for ${existing.name}` })
          : res.status(404).json({ message: `Product ${item.product} not found` });
      }
      reserved.push({ id: product._id, quantity: item.quantity });
      total += product.price * item.quantity;
      lines.push({ product: product._id, quantity: item.quantity, price: product.price });
    }

    const order = new Order({
      user: req.user.userId,
      items: lines,
      total,
      paymentMethod,
      address,
      status: 'pending'
    });
    await order.save();
    console.log('Order created:', String(order._id)); // never log the address or phone number

    res.status(201).json(order);
  } catch (error) {
    await giveBack();
    console.error('Error creating order:', error.message);
    res.status(400).json({ message: 'Error creating order', error: error.message });
  }
});

// Update order status (admin only)
router.put('/:id/status', auth, adminAuth, async (req, res) => {
  try {
    const { status } = req.body;
    const order = await Order.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    ).populate('items.product');

    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    console.log('Order status updated:', String(order._id), order.status);
    res.json(order);
  } catch (error) {
    console.error('Error updating order status:', error);
    res.status(400).json({ message: 'Error updating order status', error: error.message });
  }
});

module.exports = router; 