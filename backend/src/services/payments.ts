import { randomBytes } from 'node:crypto';
import { PoolClient, QueryResultRow } from 'pg';
import { config } from '../config';
import { now } from '../lib/clock';
import { pool, query, withTransaction } from '../lib/db';
import { publishSeatUpdate, SeatChange } from '../lib/realtime';
import { redis } from '../lib/redis';
import { signWebhook, verifyWebhook } from '../lib/webhook';

type Exec = <T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: unknown[],
) => Promise<{ rows: T[]; rowCount: number | null }>;

const poolExec: Exec = (sql, params = []) => pool.query(sql, params as never[]);

function clientExec(client: PoolClient): Exec {
  return (sql, params = []) => client.query(sql, params as never[]);
}

export interface WebhookBody {
  event_id?: string;
  type?: string;
  payment_ref?: string;
  amount?: number;
}

interface WebhookInsert {
  eventId: string | null;
  type: string | null;
  paymentRef: string | null;
  amount: number | null;
  rawBody: string;
  signature: string | null;
  timestampHeader: string | null;
  outcome: string;
  message: string | null;
  receivedAt: Date;
}

async function insertWebhook(exec: Exec, row: WebhookInsert): Promise<void> {
  await exec(
    `INSERT INTO webhooks (
       event_id, type, payment_ref, amount, raw_body, signature, timestamp_header,
       outcome, message, received_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      row.eventId,
      row.type,
      row.paymentRef,
      row.amount,
      row.rawBody,
      row.signature,
      row.timestampHeader,
      row.outcome,
      row.message,
      row.receivedAt,
    ],
  );
}

function readWebhookBody(rawBody: string): WebhookBody | null {
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as WebhookBody;
  } catch {
    return null;
  }
}

interface PaymentLockRow {
  id: number;
  booking_id: number;
  payment_ref: string;
  amount_bdt: number;
  status: 'pending' | 'succeeded' | 'failed' | 'amount_mismatch' | 'refund_due';
  failure_reason: string | null;
  event_id: number;
  booking_status: 'held' | 'expired' | 'paid' | 'cancelled' | 'refund_due';
  hold_expires_at: Date;
  payable_bdt: number;
  user_id: number;
}

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
}

export async function handleWebhook(params: {
  rawBody: string;
  signature?: string;
  timestamp?: string;
}): Promise<WebhookResult> {
  const at = now();
  const { rawBody, signature, timestamp } = params;
  const parsed = readWebhookBody(rawBody);
  const basic = {
    eventId: typeof parsed?.event_id === 'string' ? parsed.event_id : null,
    type: typeof parsed?.type === 'string' ? parsed.type : null,
    paymentRef: typeof parsed?.payment_ref === 'string' ? parsed.payment_ref : null,
    amount: typeof parsed?.amount === 'number' ? parsed.amount : null,
    rawBody,
    signature: signature ?? null,
    timestampHeader: timestamp ?? null,
    receivedAt: at,
  };

  const verification = verifyWebhook(timestamp, rawBody, signature, config.webhookSecret, at);
  if (!verification.ok) {
    await insertWebhook(poolExec, { ...basic, outcome: 'rejected', message: verification.reason ?? 'Rejected' });
    return { status: 401, body: { error: 'INVALID_WEBHOOK', message: verification.reason } };
  }
  if (
    !parsed ||
    typeof parsed.payment_ref !== 'string' ||
    !parsed.payment_ref ||
    typeof parsed.event_id !== 'string' ||
    !parsed.event_id ||
    typeof parsed.type !== 'string' ||
    !parsed.type
  ) {
    await insertWebhook(poolExec, { ...basic, outcome: 'rejected', message: 'Malformed webhook body' });
    return { status: 400, body: { error: 'BAD_REQUEST', message: 'Malformed webhook body' } };
  }

  const paymentRef = String(parsed.payment_ref);
  let broadcast: { eventId: number; version: number; changes: SeatChange[] } | null = null;
  let jobId: number | null = null;

  const outcome = await withTransaction(async (client) => {
    const exec = clientExec(client);

    const eventLookup = await exec<{ event_id: number }>(
      `SELECT b.event_id FROM payments p JOIN bookings b ON b.id = p.booking_id
       WHERE p.payment_ref = $1`,
      [paymentRef],
    );
    if (!eventLookup.rows[0]) {
      await insertWebhook(exec, { ...basic, outcome: 'ignored', message: 'Unknown payment_ref' });
      return { outcome: 'ignored', status: 200 };
    }
    const eventId = eventLookup.rows[0].event_id;

    // Same global lock order as holds and cancellations: event, then booking/payment.
    await exec('SELECT id FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    const lockedResult = await exec<PaymentLockRow>(
      `SELECT p.id, p.booking_id, p.payment_ref, p.amount_bdt, p.status, p.failure_reason,
              b.event_id, b.status AS booking_status, b.hold_expires_at, b.payable_bdt, b.user_id
       FROM payments p JOIN bookings b ON b.id = p.booking_id
       WHERE p.payment_ref = $1
       FOR UPDATE OF p, b`,
      [paymentRef],
    );
    const locked = lockedResult.rows[0];
    if (!locked) {
      await insertWebhook(exec, { ...basic, outcome: 'ignored', message: 'Unknown payment_ref' });
      return { outcome: 'ignored', status: 200 };
    }

    if (parsed.type === 'payment.failed') {
      if (['succeeded', 'refund_due', 'amount_mismatch'].includes(locked.status)) {
        await insertWebhook(exec, { ...basic, outcome: 'ignored', message: 'Payment was already finalised' });
        return { outcome: 'ignored', status: 200 };
      }
      if (locked.status === 'failed') {
        await insertWebhook(exec, { ...basic, outcome: 'duplicate', message: 'Payment already marked failed' });
        return { outcome: 'duplicate', status: 200 };
      }
      await exec(
        `UPDATE payments SET status = 'failed', failure_reason = 'Payment failed at gateway', updated_at = $1
         WHERE id = $2`,
        [at, locked.id],
      );
      await insertWebhook(exec, { ...basic, outcome: 'processed', message: 'Payment marked failed' });
      return { outcome: 'processed', status: 200 };
    }

    if (parsed.type !== 'payment.succeeded') {
      await insertWebhook(exec, { ...basic, outcome: 'ignored', message: `Unknown event type ${parsed.type}` });
      return { outcome: 'ignored', status: 200 };
    }

    if (locked.status === 'succeeded' || locked.status === 'refund_due') {
      await insertWebhook(exec, { ...basic, outcome: 'duplicate', message: 'Payment already handled' });
      return { outcome: 'duplicate', status: 200 };
    }
    if (locked.status === 'amount_mismatch') {
      await insertWebhook(exec, { ...basic, outcome: 'duplicate', message: 'Payment already failed amount check' });
      return { outcome: 'duplicate', status: 200 };
    }

    if (parsed.amount !== locked.payable_bdt) {
      const message = `Webhook amount ${String(parsed.amount)} BDT does not match payable ${locked.payable_bdt} BDT`;
      await exec(
        `UPDATE payments SET status = 'amount_mismatch', failure_reason = $1, updated_at = $2 WHERE id = $3`,
        [message, at, locked.id],
      );
      await insertWebhook(exec, { ...basic, outcome: 'amount_mismatch', message });
      return { outcome: 'amount_mismatch', status: 200 };
    }

    if (['paid', 'cancelled', 'refund_due'].includes(locked.booking_status)) {
      const message = 'Booking was already paid by another payment attempt';
      await exec(
        `UPDATE payments SET status = 'refund_due', failure_reason = $1, updated_at = $2 WHERE id = $3`,
        [message, at, locked.id],
      );
      await insertWebhook(exec, { ...basic, outcome: 'refund_due', message });
      return { outcome: 'refund_due', status: 200 };
    }

    // Expired holds are free immediately. Delete any expired hold claims for the
    // event, then see whether all of this booking's seats can be claimed.
    const expiredDeleted = await exec<{ seat_id: number; label: string }>(
      `DELETE FROM seat_claims c
       USING seats s
       WHERE c.seat_id = s.id AND c.event_id = $1 AND c.kind = 'hold' AND c.expires_at <= $2
       RETURNING c.seat_id, s.label`,
      [eventId, at],
    );
    await exec(
      `UPDATE bookings SET status = 'expired'
       WHERE event_id = $1 AND status = 'held' AND hold_expires_at <= $2`,
      [eventId, at],
    );

    const seatsResult = await exec<{ seat_id: number; seat_label: string; section_id: number }>(
      `SELECT seat_id, seat_label, section_id FROM booking_seats
       WHERE booking_id = $1 ORDER BY row_label, seat_number`,
      [locked.booking_id],
    );
    const seatIds = seatsResult.rows.map((seat) => seat.seat_id);
    const claimsResult = await exec<{ seat_id: number; kind: string; booking_id: number }>(
      `SELECT seat_id, kind, booking_id FROM seat_claims
       WHERE seat_id = ANY($1::bigint[]) FOR UPDATE`,
      [seatIds],
    );
    const claimBySeat = new Map(claimsResult.rows.map((claim) => [claim.seat_id, claim]));
    const conflicts = claimsResult.rows.filter((claim) => claim.booking_id !== locked.booking_id);

    if (conflicts.length > 0) {
      const message = 'Hold had expired and the seats were sold to another customer';
      await exec(
        `UPDATE payments SET status = 'refund_due', failure_reason = $1, updated_at = $2 WHERE id = $3`,
        [message, at, locked.id],
      );
      await exec(`UPDATE bookings SET status = 'refund_due' WHERE id = $1`, [locked.booking_id]);
      if (expiredDeleted.rows.length > 0) {
        const versionResult = await exec<{ seat_version: number }>(
          'UPDATE events SET seat_version = seat_version + 1 WHERE id = $1 RETURNING seat_version',
          [eventId],
        );
        broadcast = {
          eventId,
          version: versionResult.rows[0].seat_version,
          changes: expiredDeleted.rows.map((freed) => ({
            seatId: freed.seat_id,
            label: freed.label,
            state: 'free',
            ownerId: null,
          })),
        };
      }
      await insertWebhook(exec, { ...basic, outcome: 'refund_due', message });
      return { outcome: 'refund_due', status: 200 };
    }

    for (const seat of seatsResult.rows) {
      const existing = claimBySeat.get(seat.seat_id);
      if (existing) {
        await exec(
          `UPDATE seat_claims SET kind = 'sold', expires_at = NULL
           WHERE seat_id = $1 AND booking_id = $2`,
          [seat.seat_id, locked.booking_id],
        );
      } else {
        await exec(
          `INSERT INTO seat_claims (seat_id, event_id, section_id, booking_id, kind, expires_at, created_at)
           VALUES ($1,$2,$3,$4,'sold',NULL,$5)`,
          [seat.seat_id, eventId, seat.section_id, locked.booking_id, at],
        );
      }
    }

    await exec(
      `UPDATE bookings SET status = 'paid', paid_at = $1, cancelled_at = NULL WHERE id = $2`,
      [at, locked.booking_id],
    );
    await exec(
      `UPDATE payments SET status = 'succeeded', failure_reason = NULL, updated_at = $1 WHERE id = $2`,
      [at, locked.id],
    );
    const jobResult = await exec<{ id: number }>(
      `INSERT INTO jobs (type, payload, status, attempts, run_after, created_at, updated_at)
       VALUES ('create_tickets', $1, 'pending', 0, $2, $2, $2) RETURNING id`,
      [JSON.stringify({ bookingId: locked.booking_id }), at],
    );
    jobId = jobResult.rows[0].id;
    const versionResult = await exec<{ seat_version: number }>(
      'UPDATE events SET seat_version = seat_version + 1 WHERE id = $1 RETURNING seat_version',
      [eventId],
    );

    const changeMap = new Map<number, SeatChange>();
    for (const freed of expiredDeleted.rows) {
      changeMap.set(freed.seat_id, {
        seatId: freed.seat_id,
        label: freed.label,
        state: 'free',
        ownerId: null,
      });
    }
    for (const seat of seatsResult.rows) {
      changeMap.set(seat.seat_id, {
        seatId: seat.seat_id,
        label: seat.seat_label,
        state: 'sold',
        ownerId: locked.user_id,
      });
    }
    broadcast = {
      eventId,
      version: versionResult.rows[0].seat_version,
      changes: [...changeMap.values()],
    };

    await insertWebhook(exec, {
      ...basic,
      outcome: 'processed',
      message:
        locked.hold_expires_at.getTime() <= at.getTime()
          ? 'Late payment accepted because the seats were still free'
          : null,
    });
    return { outcome: 'processed', status: 200 };
  });

  if (jobId !== null) {
    try {
      await redis.lPush('jobs', String(jobId));
    } catch (error) {
      console.error('Could not push job to Redis (DB scan will recover):', (error as Error).message);
    }
  }
  if (broadcast) {
    const { eventId, version, changes } = broadcast;
    await publishSeatUpdate(eventId, version, changes);
  }

  return {
    status: outcome.status,
    body: { ok: true, outcome: outcome.outcome },
  };
}

async function processJobById(jobId: number, at: Date): Promise<boolean> {
  try {
    return await withTransaction(async (client) => {
      const exec = clientExec(client);
      const jobResult = await exec<{ id: number; type: string; payload: { bookingId: number }; attempts: number }>(
        `SELECT id, type, payload, attempts FROM jobs
         WHERE id = $1 AND status = 'pending' AND run_after <= $2
         FOR UPDATE SKIP LOCKED`,
        [jobId, at],
      );
      const job = jobResult.rows[0];
      if (!job) return false;

      if (job.type === 'create_tickets') {
        await exec(
          `INSERT INTO tickets (booking_id, seat_id, code, created_at)
           SELECT bs.booking_id, bs.seat_id,
                  'TKT-' || bs.booking_id || '-' || bs.seat_id, $2
           FROM booking_seats bs
           JOIN bookings b ON b.id = bs.booking_id
           WHERE bs.booking_id = $1 AND bs.cancelled_at IS NULL AND b.status = 'paid'
           ON CONFLICT (booking_id, seat_id) DO NOTHING`,
          [job.payload.bookingId, at],
        );
      }

      await exec(
        `UPDATE jobs SET status = 'done', attempts = attempts + 1, updated_at = $1 WHERE id = $2`,
        [at, job.id],
      );
      return true;
    });
  } catch (error) {
    const message = (error as Error).message;
    await pool.query(
      `UPDATE jobs
       SET attempts = attempts + 1,
           status = CASE WHEN attempts + 1 >= 5 THEN 'failed' ELSE 'pending' END,
           last_error = $1, updated_at = $2
       WHERE id = $3`,
      [message, at, jobId],
    );
    console.error(`Job ${jobId} failed:`, message);
    return false;
  }
}

export async function processPendingJobs(at: Date = now()): Promise<number> {
  const result = await query<{ id: number }>(
    `SELECT id FROM jobs
     WHERE status = 'pending' AND run_after <= $1
     ORDER BY id LIMIT 50`,
    [at],
  );
  let processed = 0;
  for (const row of result.rows) {
    if (await processJobById(row.id, at)) processed += 1;
  }
  return processed;
}

export async function expireHolds(at: Date = now()): Promise<number> {
  let broadcasts: Array<{ eventId: number; version: number; changes: SeatChange[] }> = [];

  const expiredCount = await withTransaction(async (client) => {
    const exec = clientExec(client);
    const eventRows = await exec<{ event_id: number }>(
      `SELECT DISTINCT event_id FROM seat_claims
       WHERE kind = 'hold' AND expires_at <= $1 ORDER BY event_id`,
      [at],
    );
    if (eventRows.rows.length === 0) return 0;
    const eventIds = eventRows.rows.map((row) => row.event_id);
    await exec('SELECT id FROM events WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [eventIds]);

    const deleted = await exec<{ seat_id: number; label: string; event_id: number }>(
      `DELETE FROM seat_claims c
       USING seats s
       WHERE c.seat_id = s.id AND c.kind = 'hold' AND c.expires_at <= $1 AND c.event_id = ANY($2::bigint[])
       RETURNING c.seat_id, s.label, c.event_id`,
      [at, eventIds],
    );
    if (deleted.rows.length === 0) return 0;

    await exec(
      `UPDATE bookings SET status = 'expired'
       WHERE status = 'held' AND hold_expires_at <= $1 AND event_id = ANY($2::bigint[])`,
      [at, eventIds],
    );

    const grouped = new Map<number, SeatChange[]>();
    for (const row of deleted.rows) {
      const list = grouped.get(row.event_id) ?? [];
      list.push({ seatId: row.seat_id, label: row.label, state: 'free', ownerId: null });
      grouped.set(row.event_id, list);
    }

    const versions = await exec<{ id: number; seat_version: number }>(
      `UPDATE events SET seat_version = seat_version + 1
       WHERE id = ANY($1::bigint[]) RETURNING id, seat_version`,
      [[...grouped.keys()]],
    );
    const versionById = new Map(versions.rows.map((row) => [row.id, row.seat_version]));
    for (const [eventId, changes] of grouped) {
      broadcasts.push({ eventId, version: versionById.get(eventId) ?? 0, changes });
    }
    return deleted.rows.length;
  });

  for (const item of broadcasts) {
    await publishSeatUpdate(item.eventId, item.version, item.changes);
  }
  return expiredCount;
}

export interface GatewayDeliveryResult {
  ok: boolean;
  status: number;
  body: string;
}

// Simulates the fake gateway delivering one signed webhook. Retries up to five
// times with a new timestamp and the same event_id, matching Appendix C.
export async function deliverGatewayWebhook(params: {
  baseUrl: string;
  paymentRef: string;
  type: 'payment.succeeded' | 'payment.failed';
  eventId?: string;
  amount?: number;
  extraHeaders?: Record<string, string>;
  maxAttempts?: number;
}): Promise<GatewayDeliveryResult> {
  const payment = await query<{ amount_bdt: number }>(
    'SELECT amount_bdt FROM payments WHERE payment_ref = $1',
    [params.paymentRef],
  );
  if (!payment.rows[0]) throw new Error(`Unknown payment_ref ${params.paymentRef}`);

  const eventId = params.eventId ?? `evt_${randomBytes(8).toString('hex')}`;
  const rawBody = JSON.stringify({
    event_id: eventId,
    type: params.type,
    payment_ref: params.paymentRef,
    amount: params.amount ?? payment.rows[0].amount_bdt,
  });

  const maxAttempts = params.maxAttempts ?? 5;
  const delays = [100, 300, 700, 1500];
  let last: GatewayDeliveryResult = { ok: false, status: 0, body: '' };

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const timestamp = String(Math.floor(now().getTime() / 1000));
    const signature = signWebhook(timestamp, rawBody, config.webhookSecret);
    try {
      const response = await fetch(`${params.baseUrl}/webhooks/payment`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-timestamp': timestamp,
          'x-signature': signature,
          ...(params.extraHeaders ?? {}),
        },
        body: rawBody,
      });
      const text = await response.text();
      last = { ok: response.ok, status: response.status, body: text };
      if (response.ok) return last;
    } catch (error) {
      last = { ok: false, status: 0, body: (error as Error).message };
    }
    if (attempt < maxAttempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, delays[attempt] ?? 1500));
    }
  }
  return last;
}


