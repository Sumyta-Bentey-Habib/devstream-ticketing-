import { createHmac, timingSafeEqual } from 'node:crypto';

export function signWebhook(timestamp: string, rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
}

export function verifyWebhook(
  timestamp: string | undefined,
  rawBody: string,
  signature: string | undefined,
  secret: string,
  serverNow: Date,
): { ok: boolean; reason?: string } {
  if (!timestamp || !/^\d+$/.test(timestamp)) {
    return { ok: false, reason: 'Missing or invalid X-Timestamp header' };
  }
  const timestampSeconds = Number(timestamp);
  const nowSeconds = Math.floor(serverNow.getTime() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > 300) {
    return { ok: false, reason: 'Timestamp is more than 5 minutes away from server time' };
  }
  if (!signature) return { ok: false, reason: 'Missing X-Signature header' };
  const expected = Buffer.from(signWebhook(timestamp, rawBody, secret), 'utf8');
  const received = Buffer.from(signature, 'utf8');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return { ok: false, reason: 'Signature does not match' };
  }
  return { ok: true };
}
