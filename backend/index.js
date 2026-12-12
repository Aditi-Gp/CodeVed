/**
 * Main backend server for CodeVed Online Compiler
 * Architecture: Modular execution system with structured logging
 * Copyright: Aditi Gupta
 */

import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cors from 'cors';

import { v4 as uuid } from 'uuid';


import { withExecutionJob, ExecutionError, isLanguageSupported, getSupportedLanguages } from './executors/index.js';
import { logger } from './utils/logger.js';
import explainRoute from './routes/explain.js';

import fetch from 'node-fetch';
import { Headers, Request, Response } from 'node-fetch';
import { Blob } from 'fetch-blob';
import { FormData } from 'formdata-node';

globalThis.fetch = fetch;
globalThis.Headers = Headers;
globalThis.Request = Request;
globalThis.Response = Response;
globalThis.Blob = Blob;
globalThis.FormData = FormData;

const app = express();
const PORT = Number(process.env.PORT ?? 8000);

if (process.env.RENDER === 'true' && !process.env.CODEVED_QUEUE_API?.trim()) {
  logger.error('Render rollout requires a configured CodeVed queue API', {});
  process.exit(1);
}

const statuses = { compile: 400, runtime: 422, timeout: 408, infrastructure: 503 };
const allowedOrigins = process.env.ALLOWED_ORIGINS 
  ? process.env.ALLOWED_ORIGINS.split(',')
  : ['http://codeved-frontend-bucket.s3-website.eu-north-1.amazonaws.com', 'http://localhost:5173', 'https://www.codeved.org', 'https://codeved.org'];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    // Log CORS rejection for debugging
    logger.warn('CORS blocked request', { origin, allowedOrigins });
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Run-Token'],
}));
app.use(express.urlencoded({ extended: true }));
app.use(express.json({ limit: '512kb' }));


//route1
app.use('/api/explain', explainRoute);
// Request ID middleware for tracking
app.use((req, res, next) => {
  req.id = uuid();
  next();
});

// Health check endpoint
app.get("/", (req, res) => {
  res.json({ 
    online: 'compiler',
    version: '2.0.1',
    supportedLanguages: getSupportedLanguages(),
    timestamp: new Date().toISOString(),
  });
});

// Get supported languages endpoint
app.get("/languages", (req, res) => {
  res.json({
    success: true,
    languages: getSupportedLanguages(),
  });
});


const inlineTest = process.env.NODE_ENV === 'test' && process.env.CODEVED_INLINE_TEST === '1';

async function forwardRun(req, res) {
  try {
    const base = process.env.CODEVED_QUEUE_API || 'http://127.0.0.1:5000';
    const response = await fetch(new URL('/api/submit/run/custom', base), {
      method: req.method,
      headers: { 'Content-Type': 'application/json', 'X-Run-Token': req.get('X-Run-Token') || '' },
      body: req.method === 'POST' ? JSON.stringify(req.body ?? {}) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => ({ error: 'Execution result unavailable' }));
    return res.status(response.status).set('Cache-Control', 'no-store').json(data);
  } catch {
    return res.status(503).json({ success: false, kind: 'infrastructure', error: 'Execution service unavailable', requestId: req.id });
  }
}

app.get('/run', forwardRun);
app.post("/run", async (req, res) => {
  if (!inlineTest) return forwardRun(req, res);
  const requestId = req.id;
  const { language = 'cpp', code, input = '' } = req.body;
  
  logger.request(requestId, req.method, req.path, { language, codeLength: code?.length || 0 });

  // Input validation
  if (!code || typeof code !== 'string' || code.trim() === '') {
    logger.warn('Empty code submission', { requestId });
    return res.status(400).json({
      success: false,
      error: "Empty code! Please provide some code to execute.",
      requestId,
    });
  }

  // Validate language support
  if (!isLanguageSupported(language)) {
    logger.warn('Unsupported language requested', { requestId, language });
    return res.status(400).json({
      success: false,
      error: `Unsupported language: ${language}. Supported languages: ${getSupportedLanguages().join(', ')}`,
      requestId,
      supportedLanguages: getSupportedLanguages(),
    });
  }

  // Validate code size (prevent abuse)
  const MAX_CODE_SIZE = 100 * 1024; // 100KB
  if (code.length > MAX_CODE_SIZE) {
    logger.warn('Code size exceeded limit', { requestId, codeSize: code.length });
    return res.status(400).json({
      success: false,
      error: `Code size exceeds maximum allowed size of ${MAX_CODE_SIZE} bytes`,
      requestId,
    });
  }

  if (typeof input !== 'string') {
    return res.status(400).json({ success: false, error: 'Input must be a string', requestId });
  }

  const startTime = performance.now();
  try {
    const { result: output, compilationMs, runtimeMs } = await withExecutionJob(language.toLowerCase(), code, run => run(input));
    res.json({
      success: true,
      output: output.trim(),
      timings: { compilationMs, runtimeMs },
      language,
      requestId,
      executionTime: Math.round(performance.now() - startTime),
    });
  } catch (error) {
    const kind = error instanceof ExecutionError ? error.kind : 'infrastructure';
    logger.error('Execution failed', { requestId, language, kind });
    res.status(statuses[kind]).json({
      success: false,
      kind,
      error: kind === 'infrastructure'
        ? 'Execution service failed'
        : error.message.replace(/[^\s"'()]*[\\/]codeved-[^\s"'()]+/g, '[workspace]'),
      language,
      requestId,
      executionTime: Math.round(performance.now() - startTime),
    });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  logger.error('Unhandled error', { 
    requestId: req.id, 
    error: err.message, 
    stack: err.stack 
  });

  res.status(500).json({
    success: false,
    error: 'Internal server error',
    requestId: req.id,
  });
});

// Start server
const listener = app.listen(PORT, process.env.BIND_HOST, () => {
  logger.info(`Server started on port ${listener.address().port}`, {
    port: listener.address().port,
    environment: process.env.NODE_ENV || 'development',
    supportedLanguages: getSupportedLanguages(),
  });
  console.log(` CodeVed Online Compiler Server listening on port ${listener.address().port}!`);
  console.log(` Supported languages: ${getSupportedLanguages().join(', ')}`);
});
