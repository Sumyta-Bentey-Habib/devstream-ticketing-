import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { config } from './config';
import { withNow } from './lib/clock';
import { ApiError } from './lib/errors';
import { authRouter } from './routes/auth';
import { bookingsRouter } from './routes/bookings';
import { eventsRouter } from './routes/events';
import { reportsRouter } from './routes/reports';
import { webhookRouter } from './routes/webhooks';

export function createApp(): express.Express {
  const app = express();
  app.use(helmet());

  const origins = config.corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: origins.includes('*') ? true : origins,
    }),
  );

  // Test-only clock override. Normal traffic always uses the server clock.
  app.use((req, _res, next) => {
    if (!config.allowTestClock) return next();
    const header = req.header('x-test-now');
    if (!header) return next();
    const date = new Date(header);
    if (Number.isNaN(date.getTime())) return next();
    withNow(date, next);
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Webhooks need the raw body, so they are mounted before express.json().
  app.use('/webhooks', webhookRouter);
  app.use(express.json({ limit: '100kb' }));

  app.use('/auth', authRouter);
  app.use('/', eventsRouter);
  app.use('/', bookingsRouter);
  app.use('/', reportsRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found.' });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({
        error: error.code,
        message: error.message,
        ...error.extra,
      });
      return;
    }
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: 'BAD_JSON', message: 'Request body is not valid JSON.' });
      return;
    }
    console.error('Unhandled error:', error);
    res.status(500).json({ error: 'INTERNAL', message: 'Something went wrong on the server.' });
  });

  return app;
}
