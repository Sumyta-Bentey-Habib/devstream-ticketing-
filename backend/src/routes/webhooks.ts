import express, { Router } from 'express';
import { asyncRoute } from '../lib/http';
import { handleWebhook } from '../services/payments';

export const webhookRouter = Router();

// Raw body is required for the signature check, so this router is mounted
// before the JSON body parser in app.ts.
webhookRouter.post(
  '/payment',
  express.raw({ type: '*/*', limit: '100kb' }),
  asyncRoute(async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body ?? '');
    const result = await handleWebhook({
      rawBody,
      signature: req.header('x-signature'),
      timestamp: req.header('x-timestamp'),
    });
    res.status(result.status).json(result.body);
  }),
);
