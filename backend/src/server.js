const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const { auth, isAdmin } = require('./middleware/auth');
const errorHandler = require('./middleware/errorHandler');
const { jwtSecret } = require('./config');
const userRoutes = require('./routes/userRoutes');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');

// Load environment variables
dotenv.config();

// Import routes
const authRoutes = require('./routes/auth');

const app = express();

// Middleware
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*'
}));
app.use(express.json());

// Routes
app.use('/api/users', userRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', auth, orderRoutes);
app.use('/api/auth', authRoutes);

// Error handling
app.use(errorHandler);

// Connect to the database and listen only when run directly (`node src/server.js`), so tests can
// import `app` without opening a connection or a port.
if (require.main === module) {
  jwtSecret(); // warn loudly at startup if JWT_SECRET is missing
  mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/grocery-store', {
    useNewUrlParser: true,
    useUnifiedTopology: true
  })
  .then(() => console.log('Connected to MongoDB'))
  .catch((err) => console.error('MongoDB connection error:', err));

  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
}

module.exports = app;
