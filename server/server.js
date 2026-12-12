/**
 * Main Server File
 * Production-grade Express server with authentication, rate limiting, and structured logging
 */

import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import { v4 as uuid } from 'uuid';
import problemRoutes from './routes/problems.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import submitRoutes from './routes/submit.js';
import explainRoutes from './routes/explain.js';
import { rateLimiters } from './middleware/rateLimiter.js';
import { logger } from '../backend/utils/logger.js';
import Submission from './models/Submission.js';

const app = express();
mongoose.set('bufferCommands', false);
const PORT = Number(process.env.PORT ?? 5000);

// Request ID middleware for tracking
app.use((req, res, next) => {
  req.id = uuid();
  res.setHeader('X-Request-ID', req.id);
  next();
});

// CORS configuration
const allowedOrigins = process.env.ALLOWED_ORIGINS 
  ? process.env.ALLOWED_ORIGINS.split(',')
  : [
      'http://codeved-frontend-bucket.s3-website.eu-north-1.amazonaws.com',
      'http://localhost:5173',
      'http://localhost:3000',
      'https://codeved.org',
      'https://www.codeved.org'
    ];

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) {
      return callback(null, true);
    }
    // Allow requests from allowed origins
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    // Log CORS rejection for debugging
    logger.warn('CORS blocked request', { origin, allowedOrigins });
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  exposedHeaders: ['X-Request-ID', 'Retry-After'],
}));

app.use(express.json({ limit: '512kb' }));
app.use(express.urlencoded({ extended: true }));

// Health check endpoint
app.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'database unavailable',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// API routes with rate limiting
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/submit', submitRoutes);
app.use('/api/problems', rateLimiters.api, problemRoutes);
app.use('/api/explain', explainRoutes); // Rate limiting handled in route

// Error handling middleware
app.use((err, req, res, next) => {
  logger.error('Unhandled error', { 
    requestId: req.id, 
    error: err.message, 
    stack: err.stack,
    path: req.path,
    method: req.method,
  });

  res.status(err.status || 500).json({
    success: false,
    error: process.env.NODE_ENV === 'production' 
      ? 'Internal server error' 
      : err.message,
    requestId: req.id,
  });
});

// 404 handler
app.use((req, res) => {
  logger.warn('Route not found', { 
    requestId: req.id, 
    path: req.path, 
    method: req.method 
  });
  res.status(404).json({ 
    success: false,
    error: 'Route not found',
    requestId: req.id,
  });
});

try {
  if (process.env.RENDER === 'true' && process.env.CODEVED_RENDER_WORKER_CONFIGURED !== '1') {
    logger.error('Render rollout requires a verified CodeVed worker', {});
    process.exit(1);
  }
  if (!process.env.JWT_SECRET?.trim()) {
    logger.error('JWT_SECRET is required for API startup', {});
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await Submission.init();
} catch (error) {
  logger.error('Database initialization failed', { errorType: error.name });
  process.exit(1);
}

const listener = app.listen(PORT, process.env.BIND_HOST, () => {
  logger.info('Server started', { 
    port: listener.address().port,
    environment: process.env.NODE_ENV || 'development' 
  });
  console.log(`Server started on port ${listener.address().port}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => listener.close(() => mongoose.disconnect()));
}

