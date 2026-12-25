import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { readToken } from './auth';
import { now } from './clock';
import { query } from './db';
import { connectRedis, redis } from './redis';
import { loadSeatMap, SeatState } from '../services/seatmap';

export interface SeatChange {
  seatId: number;
  label: string;
  state: SeatState;
  ownerId?: number | null;
}

interface BroadcastMessage {
  eventId: number;
  version: number;
  changes: SeatChange[];
  serverTime: string;
}

interface Client {
  socket: WebSocket;
  eventId: number;
  userId: number;
  alive: boolean;
}

const clients = new Set<Client>();

export async function publishSeatUpdate(
  eventId: number,
  version: number,
  changes: SeatChange[],
  serverTime: string = now().toISOString(),
): Promise<void> {
  if (changes.length === 0) return;
  const message: BroadcastMessage = { eventId, version, changes, serverTime };
  try {
    await redis.publish('seat_updates', JSON.stringify(message));
  } catch (error) {
    console.error('Could not publish seat update:', (error as Error).message);
  }
}

export async function startRealtime(server: HttpServer): Promise<() => Promise<void>> {
  await connectRedis();
  const subscriber = redis.duplicate();
  subscriber.on('error', (error: Error) => console.error('Redis subscriber error:', error.message));
  await subscriber.connect();
  await subscriber.subscribe('seat_updates', (raw) => {
    let message: BroadcastMessage;
    try {
      message = JSON.parse(raw) as BroadcastMessage;
    } catch {
      return;
    }
    for (const client of clients) {
      if (client.eventId !== message.eventId) continue;
      if (client.socket.readyState !== WebSocket.OPEN) continue;
      const changes = message.changes.map((change) => ({
        seatId: change.seatId,
        label: change.label,
        state: change.state,
        mine: change.ownerId === client.userId,
      }));
      client.socket.send(
        JSON.stringify({
          type: 'seat_update',
          eventId: message.eventId,
          version: message.version,
          serverTime: message.serverTime,
          changes,
        }),
      );
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket, request) => {
    void (async () => {
      try {
        const url = new URL(request.url ?? '/ws', 'http://localhost');
        const token = url.searchParams.get('token') ?? '';
        const eventId = Number(url.searchParams.get('eventId'));
        const user = readToken(token);
        if (!Number.isInteger(eventId) || eventId <= 0) {
          socket.close(4400, 'eventId is required');
          return;
        }
        const event = await query<{ seat_version: number }>(
          'SELECT seat_version FROM events WHERE id = $1',
          [eventId],
        );
        if (!event.rowCount) {
          socket.close(4404, 'Event not found');
          return;
        }

        const client: Client = { socket, eventId, userId: user.id, alive: true };
        clients.add(client);

        const snapshot = await loadSeatMap(eventId, now(), user.id);
        socket.send(
          JSON.stringify({
            type: 'snapshot',
            eventId,
            version: snapshot.version,
            serverTime: now().toISOString(),
            seats: snapshot.seats.map((seat) => ({
              seatId: seat.seatId,
              label: seat.label,
              state: seat.state,
              mine: seat.mine,
            })),
          }),
        );

        socket.on('pong', () => {
          client.alive = true;
        });
        socket.on('message', (data) => {
          try {
            const parsed = JSON.parse(String(data)) as { type?: string };
            if (parsed.type === 'ping') socket.send(JSON.stringify({ type: 'pong', serverTime: now().toISOString() }));
          } catch {
            // Ignore malformed client messages.
          }
        });
        socket.on('close', () => {
          clients.delete(client);
        });
        socket.on('error', () => {
          clients.delete(client);
        });
      } catch (error) {
        const code = (error as { status?: number }).status === 401 ? 4401 : 1011;
        socket.close(code, code === 4401 ? 'Unauthorized' : 'Server error');
      }
    })();
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.socket.terminate();
        clients.delete(client);
        continue;
      }
      client.alive = false;
      try {
        client.socket.ping();
      } catch {
        clients.delete(client);
      }
    }
  }, 30_000);

  return async () => {
    clearInterval(heartbeat);
    for (const client of clients) client.socket.close(1001, 'Server shutting down');
    clients.clear();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await subscriber.quit();
  };
}
