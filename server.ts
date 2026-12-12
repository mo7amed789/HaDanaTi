import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { initDatabase } from './server/db/database';
import { authRouter } from './server/modules/identity/authRoutes';
import { platformRouter } from './server/modules/platform/platformRoutes';
import { nurseryRouter } from './server/modules/nurseries/nurseryRoutes';
import { classroomRouter } from './server/modules/classrooms/classroomRoutes';
import { childrenRouter } from './server/modules/children/childrenRoutes';
import { attendanceRouter } from './server/modules/attendance/attendanceRoutes';
import { reportRouter } from './server/modules/reports/reportRoutes';
import { billingRouter } from './server/modules/billing/billingRoutes';
import { announcementRouter } from './server/modules/announcements/announcementRoutes';
import { parentRequestRouter } from './server/modules/parentRequests/parentRequestRoutes';
import { trackingRouter } from './server/modules/tracking/trackingRoutes';
import { notificationRouter } from './server/modules/notifications/notificationRoutes';

/**
 * Frontend host for Hadanaty.
 *
 * All /api requests are proxied to the .NET backend by Vite
 * (see the "proxy" section in vite.config.ts).
 * The old TypeScript API in ./server is no longer mounted.
 */
async function bootstrap() {
  const app = express();
  app.disable('x-powered-by');
  const PORT = parseInt(process.env.PORT || '3000', 10);
  const API_URL = process.env.HADANATY_API_URL || 'http://127.0.0.1:5083';
  const useExternalApi = Boolean(process.env.HADANATY_API_URL);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '64kb' }));

  if (!useExternalApi) {
    initDatabase();
    app.use('/api/auth', authRouter);
    app.use('/api/platform', platformRouter);
    app.use('/api/nurseries', nurseryRouter);
    app.use('/api/nurseries', classroomRouter);
    app.use('/api/nurseries', childrenRouter);
    app.use('/api/nurseries', attendanceRouter);
    app.use('/api/nurseries', reportRouter);
    app.use('/api/nurseries', billingRouter);
    app.use('/api/nurseries', announcementRouter);
    app.use('/api/nurseries', parentRequestRouter);
    app.use('/api/nurseries', trackingRouter);
    app.use('/api/notifications', notificationRouter);
    app.get('/api/health', (_req, res) => {
      res.json({ status: 'ok', product: 'حضانتي (Hadanaty)', version: '1.0.1-local', runtime: 'Node.js + SQLite' });
    });
  }

  // 1. Mount Frontend
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const HOST = process.env.HOST || '0.0.0.0';
  app.listen(PORT, HOST, () => {
    console.log(`[Hadanaty Web] Running on http://${HOST}:${PORT}`);
    console.log(`[Hadanaty Web] API requests go to ${API_URL}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
