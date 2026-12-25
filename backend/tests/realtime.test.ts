import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import WebSocket from 'ws';
import './testEnv';
import { query } from '../src/lib/db';
import { SeededEvent } from '../src/services/seed';
import {
  api,
  baseUrl,
  createCustomers,
  holdSeats,
  resetTest,
  seededTokens,
  startTestServer,
  stopTestServer,
  succeedPayment,
} from './helpers';

interface Received {
  msg: any;
  at: number;
}

interface WsClient {
  ws: WebSocket;
  received: Received[];
  waitFor: (predicate: (msg: any) => boolean, timeoutMs?: number) => Promise<Received>;
  close: () => Promise<void>;
}

let seeded: SeededEvent;
let auth: { customer: string; organizer: string };

before(async () => {
  await startTestServer();
});

after(async () => {
  await stopTestServer();
});

beforeEach(async () => {
  seeded = await resetTest();
  auth = seededTokens(seeded);
});

function wsUrl(token: string | null, eventId: string | null): string {
  const params = new URLSearchParams();
  if (eventId !== null) params.set('eventId', eventId);
  if (token !== null) params.set('token', token);
  const suffix = params.toString();
  return `${baseUrl.replace(/^http/, 'ws')}/ws${suffix ? `?${suffix}` : ''}`;
}

function connectWs(url: string): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const received: Received[] = [];
    const waiters: Array<{
      predicate: (msg: any) => boolean;
      resolve: (value: Received) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }> = [];

    ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      const item = { msg, at: performance.now() };
      received.push(item);
      for (let index = waiters.length - 1; index >= 0; index -= 1) {
        const waiter = waiters[index];
        if (!waiter.predicate(msg)) continue;
        clearTimeout(waiter.timer);
        waiters.splice(index, 1);
        waiter.resolve(item);
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        received,
        waitFor: (predicate, timeoutMs = 2000) => {
          const existing = received.find((item) => predicate(item.msg));
          if (existing) return Promise.resolve(existing);
          return new Promise<Received>((resolveWait, rejectWait) => {
            const timer = setTimeout(() => {
              const index = waiters.findIndex((waiter) => waiter.timer === timer);
              if (index >= 0) waiters.splice(index, 1);
              rejectWait(
                new Error(
                  `Timed out waiting for WS message; received: ${JSON.stringify(received.map((item) => item.msg))}`,
                ),
              );
            }, timeoutMs);
            waiters.push({ predicate, resolve: resolveWait, reject: rejectWait, timer });
          });
        },
        close: () =>
          new Promise<void>((resolveClose) => {
            if (ws.readyState === WebSocket.CLOSED) {
              resolveClose();
              return;
            }
            ws.once('close', () => resolveClose());
            ws.close();
          }),
      });
    });
    ws.once('error', reject);
  });
}

function waitForCloseCode(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('Timed out waiting for socket close'));
    }, 3000);
    ws.once('close', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    ws.once('error', () => {
      // A close event still follows for protocol-level errors.
    });
  });
}

test('WebSocket snapshot contains the full seat map and rejects bad credentials or events', async () => {
  const client = await connectWs(wsUrl(auth.customer, '1'));
  const snapshot = await client.waitFor((msg) => msg.type === 'snapshot');
  assert.equal(snapshot.msg.eventId, 1);
  assert.equal(snapshot.msg.version, 0);
  assert.equal(snapshot.msg.seats.length, 158);
  assert.ok(!Number.isNaN(Date.parse(snapshot.msg.serverTime)));
  for (const seat of snapshot.msg.seats) {
    assert.equal(typeof seat.seatId, 'number');
    assert.equal(typeof seat.label, 'string');
    assert.equal(seat.state, 'free');
    assert.equal(seat.mine, false);
  }
  assert.ok(snapshot.msg.seats.some((seat: any) => seat.label === 'M-15'));
  assert.ok(snapshot.msg.seats.some((seat: any) => seat.label === 'A-1'));

  client.ws.send(JSON.stringify({ type: 'ping' }));
  const pong = await client.waitFor((msg) => msg.type === 'pong');
  assert.ok(!Number.isNaN(Date.parse(pong.msg.serverTime)));
  await client.close();

  assert.equal(await waitForCloseCode(wsUrl('bad-token', '1')), 4401);
  assert.equal(await waitForCloseCode(wsUrl(null, '1')), 4401);
  assert.equal(await waitForCloseCode(wsUrl(auth.customer, null)), 4400);
  assert.equal(await waitForCloseCode(wsUrl(auth.customer, '999')), 4404);
});

test('TC-21: an online map updates within 1 second, while a disconnected map catches up from a fresh snapshot', async () => {
  const [customerB, customerC] = await createCustomers(2);
  const online = await connectWs(wsUrl(auth.customer, '1'));
  await online.waitFor((msg) => msg.type === 'snapshot');
  const offline = await connectWs(wsUrl(customerB.token, '1'));
  await offline.waitFor((msg) => msg.type === 'snapshot');
  await offline.close();

  // While B is offline, C holds two seats.
  const holdStarted = performance.now();
  const held = await holdSeats(customerC.token, ['C-1', 'C-2']);
  assert.equal(held.status, 201);
  const holdUpdate = await online.waitFor(
    (msg) =>
      msg.type === 'seat_update' &&
      msg.changes.some((change: any) => change.label === 'C-1' && change.state === 'held'),
  );
  assert.ok(holdUpdate.at - holdStarted < 1000, `hold update took ${holdUpdate.at - holdStarted}ms`);
  const heldLabels = holdUpdate.msg.changes
    .filter((change: any) => change.state === 'held')
    .map((change: any) => change.label)
    .sort();
  assert.deepEqual(heldLabels, ['C-1', 'C-2']);
  assert.equal(holdUpdate.msg.changes.find((change: any) => change.label === 'C-1').mine, false);

  // Still offline, B misses the payment sold update as well.
  const payment = (await api(`/bookings/${held.body.booking.id}/payments`, {
    method: 'POST',
    token: customerC.token,
    body: {},
  })).body.payment;
  const payStarted = performance.now();
  const paid = await succeedPayment(payment);
  assert.equal(paid.status, 200);
  const soldUpdate = await online.waitFor(
    (msg) =>
      msg.type === 'seat_update' &&
      msg.changes.some((change: any) => change.label === 'C-1' && change.state === 'sold'),
  );
  assert.ok(soldUpdate.at - payStarted < 1000, `sold update took ${soldUpdate.at - payStarted}ms`);
  assert.equal(soldUpdate.msg.changes.find((change: any) => change.label === 'C-2').state, 'sold');
  assert.equal(soldUpdate.msg.changes.find((change: any) => change.label === 'C-2').mine, false);

  // B comes back and gets a complete snapshot; no reload or replay is needed.
  const reconnected = await connectWs(wsUrl(customerB.token, '1'));
  const fresh = await reconnected.waitFor((msg) => msg.type === 'snapshot');
  const byLabel = new Map(fresh.msg.seats.map((seat: any) => [seat.label, seat]));
  assert.equal((byLabel.get('C-1') as any).state, 'sold');
  assert.equal((byLabel.get('C-2') as any).state, 'sold');
  assert.equal((byLabel.get('C-1') as any).mine, false);
  assert.equal((byLabel.get('C-3') as any).state, 'free');
  const dbVersion = await query<{ seat_version: number }>(
    'SELECT seat_version FROM events WHERE id = 1',
  );
  assert.equal(fresh.msg.version, dbVersion.rows[0].seat_version);

  // The buyer sees the same seats as theirs.
  const owner = await connectWs(wsUrl(customerC.token, '1'));
  const ownerSnapshot = await owner.waitFor((msg) => msg.type === 'snapshot');
  const ownerByLabel = new Map(ownerSnapshot.msg.seats.map((seat: any) => [seat.label, seat]));
  assert.equal((ownerByLabel.get('C-1') as any).mine, true);
  assert.equal((ownerByLabel.get('C-2') as any).mine, true);
  assert.equal((ownerByLabel.get('C-3') as any).mine, false);

  await Promise.all([online.close(), reconnected.close(), owner.close()]);
});

test('seat updates mark mine only for the owner, and payment then cancellation broadcast sold then free', async () => {
  const [customerA, customerB] = await createCustomers(2);
  const socketA = await connectWs(wsUrl(customerA.token, '1'));
  const socketB = await connectWs(wsUrl(customerB.token, '1'));
  await Promise.all([
    socketA.waitFor((msg) => msg.type === 'snapshot'),
    socketB.waitFor((msg) => msg.type === 'snapshot'),
  ]);

  const held = await holdSeats(customerA.token, ['G-1', 'G-2']);
  assert.equal(held.status, 201);
  const bookingId = held.body.booking.id;
  const [updateA, updateB] = await Promise.all([
    socketA.waitFor(
      (msg) =>
        msg.type === 'seat_update' &&
        msg.changes.some((change: any) => change.label === 'G-1' && change.state === 'held'),
    ),
    socketB.waitFor(
      (msg) =>
        msg.type === 'seat_update' &&
        msg.changes.some((change: any) => change.label === 'G-1' && change.state === 'held'),
    ),
  ]);
  for (const label of ['G-1', 'G-2']) {
    assert.equal(updateA.msg.changes.find((change: any) => change.label === label).mine, true);
    assert.equal(updateB.msg.changes.find((change: any) => change.label === label).mine, false);
  }
  assert.equal(updateA.msg.version, updateB.msg.version);

  const payment = (await api(`/bookings/${bookingId}/payments`, {
    method: 'POST',
    token: customerA.token,
    body: {},
  })).body.payment;
  const paid = await succeedPayment(payment);
  assert.equal(paid.body.outcome, 'processed');
  const soldA = await socketA.waitFor(
    (msg) =>
      msg.type === 'seat_update' &&
      msg.changes.some((change: any) => change.label === 'G-1' && change.state === 'sold'),
  );
  assert.equal(soldA.msg.changes.find((change: any) => change.label === 'G-1').mine, true);
  const soldB = await socketB.waitFor(
    (msg) =>
      msg.type === 'seat_update' &&
      msg.changes.some((change: any) => change.label === 'G-1' && change.state === 'sold'),
  );
  assert.equal(soldB.msg.changes.find((change: any) => change.label === 'G-1').mine, false);

  const cancelled = await api(`/bookings/${bookingId}/cancel`, {
    method: 'POST',
    token: customerA.token,
    body: { seats: ['G-1', 'G-2'] },
  });
  assert.equal(cancelled.status, 200);
  for (const socket of [socketA, socketB]) {
    const freeUpdate = await socket.waitFor(
      (msg) =>
        msg.type === 'seat_update' &&
        msg.changes.some((change: any) => change.label === 'G-2' && change.state === 'free'),
    );
    const freed = freeUpdate.msg.changes.filter((change: any) => change.state === 'free');
    assert.deepEqual(freed.map((change: any) => change.label).sort(), ['G-1', 'G-2']);
    for (const change of freed) assert.equal(change.mine, false);
  }

  await Promise.all([socketA.close(), socketB.close()]);
});
