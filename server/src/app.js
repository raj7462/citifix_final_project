import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import mongoose from 'mongoose';

import { env } from './config/env.js';
import authRoutes from './routes/authRoutes.js';
import complaintRoutes from './routes/complaintRoutes.js';
import broadcastRoutes from './routes/broadcastRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import portalIssueRoutes from './routes/portalIssueRoutes.js';
import userRoutes from './routes/userRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import liveRoutes from './routes/liveRoutes.js';
import { notFound, errorHandler, asyncHandler } from './middleware/errorHandler.js';
import { sanitize } from './middleware/sanitize.js';
import { limiter } from './middleware/limits.js';
import { runEscalationCheck } from './utils/escalationJob.js';
import { PUBLIC_DIR } from './services/storage.js';

export const createApp = () => {
  const app = express();

  app.set('trust proxy', 1); // Render terminates TLS in front of the app
  app.set('query parser', 'simple');
  app.disable('x-powered-by');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(compression());
  const allowed = new Set(env.clientUrls);
  app.use(
    cors({
      // Unlisted origins receive no CORS headers, so browsers block them.
      origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(sanitize);
  if (env.nodeEnv !== 'test') app.use(morgan(env.isProd ? 'combined' : 'dev'));

  const health = (_req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
      success: connected,
      service: 'City Fix Citizen Grievance Portal API',
      team: 'localhost:005',
      database: connected ? 'connected' : 'disconnected',
      storage: env.hasCloudinary ? 'cloudinary' : 'local',
      timestamp: new Date().toISOString(),
    });
  };
  app.get('/api/health', health);

  // Lets an external scheduler wake the service and run the timers (free hosts sleep).
  app.post(
    '/api/jobs/run',
    limiter(60, 'Too many requests.'),
    asyncHandler(async (req, res) => {
      const given = Buffer.from(String(req.headers['x-cron-secret'] || ''));
      const expected = Buffer.from(env.cronSecret);
      if (!expected.length || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        return res.status(401).json({ success: false, message: 'Not authorized.' });
      }
      res.json({ success: true, summary: await runEscalationCheck() });
    })
  );

  app.use('/api', limiter(1000, 'Too many requests. Please slow down.'));

  // Development-only local photo storage; production uses Cloudinary.
  if (!env.isProd) app.use('/uploads', express.static(PUBLIC_DIR, { index: false }));

  app.use('/api/auth', authRoutes);
  app.use('/api/complaints', complaintRoutes);
  app.use('/api/broadcasts', broadcastRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/portal-issues', portalIssueRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', liveRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
};
