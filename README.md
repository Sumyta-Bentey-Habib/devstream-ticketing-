# Devstream Ticketing

An event-ticketing backend built with **Express**, **TypeScript**, **PostgreSQL**, and **Redis**. It handles atomic seat holds, real-time seat-map updates over WebSockets, integer-safe pricing and refunds, a simulated payment gateway with HMAC-signed webhooks, background ticket generation, and organizer reporting.

> **Project status:** The backend API, background worker, database schema, Docker setup, and automated test suite are complete. The `frontend/` directory currently contains the default Next.js starter scaffold and still needs the customer and organizer UI built on top of this API.

---

## Table of Contents

- [Quick Start (Docker Compose)](#quick-start-docker-compose)
- [Local Development Setup](#local-development-setup)
- [How It Works](#how-it-works)
- [API Overview](#api-overview)
- [Live Seat Map (WebSocket)](#live-seat-map-websocket)
- [Business Rules (Seats, Pricing & Refunds)](#business-rules-seats-pricing--refunds)
- [Database Design](#database-design)
- [Architecture Decisions & Trade-offs](#architecture-decisions--trade-offs)
- [Scripts & Testing](#scripts--testing)
- [Project Structure](#project-structure)
- [What's Left to Build](#whats-left-to-build)

---

## Quick Start (Docker Compose)

The fastest way to boot the entire stack is with Docker Compose from the repository root:

```bash
cp .env.example .env   # optional — compose ships with local dev defaults
docker compose up --build
```

This starts six services:

| Service | What it does | URL / Port |
|---|---|---|
| `db` | PostgreSQL 16 (with `pg_trgm` enabled) | `localhost:5432` |
| `redis` | Redis 7 with append-only persistence | `localhost:6379` |
| `setup` | Runs SQL migrations and seeds sample data, then exits | — |
| `api` | Express REST API + WebSocket server (`GET /health`) | <http://localhost:4000> |
| `worker` | Background worker for ticket creation & expired holds | — |
| `web` | Next.js frontend starter | <http://localhost:3000> |

You can override host ports (`API_PORT`, `WEB_PORT`, `POSTGRES_PORT`, `REDIS_PORT`) or secrets in the root `.env` file. Never commit `.env` files to version control.

### Seeded Demo Data

On first startup, `setup` seeds one sample event—**Dhaka Winter Concert** (15 January 2027 at 19:00 `Asia/Dhaka`, 158 seats across `VIP`, `GOLD`, and `SILVER` sections, along with promotion and refund rules)—and two demo accounts:

| Role | Email | Password |
|---|---|---|
| Customer | `customer@example.com` | `password123` |
| Organizer | `organizer@example.com` | `password123` |

---

## Local Development Setup

If you prefer running the Node services directly on your machine (requires **Node.js 22+**, **PostgreSQL 16+**, and **Redis 7+**):

```bash
cd backend
cp .env.example .env
```

Fill in `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `WEBHOOK_SECRET`, `CORS_ORIGIN`, `API_BASE_URL`, and the `SEED_*` variables in `backend/.env`, then install dependencies, migrate, seed, and start both processes:

```bash
npm ci
npm run db:migrate
npm run seed

# Terminal 1 — API & WebSocket server (http://localhost:4000)
npm run dev

# Terminal 2 — Background worker (ticket issuance & hold expiration)
npm run worker:dev
```

---

## How It Works

```text
  Browser / Client
     │
     ├── REST (JSON + Bearer JWT) ──▶ API Server (:4000) ──────▶ PostgreSQL 16
     │                                    │                         (source of truth)
     └── WebSocket (/ws?eventId=...&token=...)
                                          ▲
                                    pub/sub ('seat_updates')
                                          │
                                      Redis 7 ◀─── wake list ─── Background Worker
                                  (rate limits,                  - issues tickets
                                   pub/sub, wake)                - expires old holds
```

1. **API (`src/index.ts`):** Handles authentication, seat browsing, atomic seat holds, fake payment initiation, signed webhook ingestion, and organizer reports.
2. **Worker (`src/worker.ts`):** Listens on a Redis wake queue (with a polling fallback against PostgreSQL) to process `create_tickets` jobs and release expired seat holds back to the pool.
3. **PostgreSQL:** Acts as the single source of truth. Every state change (holding seats, confirming payments, queueing ticket jobs, issuing refunds) happens inside a database transaction.
4. **Redis:** Handles per-user hold rate limiting, wakes the background worker when new jobs arrive, and fans out live seat-state changes to connected WebSocket clients.

---

## API Overview

- **Errors:** Returned consistently as `{ "error": "CODE", "message": "..." }` (plus extra context like `taken` seats or `violations` when applicable).
- **Auth:** Protected REST endpoints expect `Authorization: Bearer <jwt>`. Authorization is always enforced server-side.
- **Health check:** `GET /health` returns `{ "ok": true }`.

### Authentication & Events

| Method & Path | Auth | Description |
|---|---|---|
| `POST /auth/register` | Public | Register a customer account (`{ email, password, name? }`); returns JWT + user |
| `POST /auth/login` | Public | Sign in and receive a JWT + user profile |
| `GET /auth/me` | Bearer | Fetch the currently authenticated user |
| `GET /events` | Public | List visible events with their sections and prices |
| `GET /events/:eventId/seats` | Optional | Full seat map, event settings, promotions, and `serverTime` (sets `mine` when authenticated) |
| `POST /events/:eventId/price-preview` | Public | Calculate a price breakdown for selected seat labels and an optional coupon |

### Holds, Bookings & Payments

| Method & Path | Auth | Description |
|---|---|---|
| `POST /holds` | Customer + `Idempotency-Key` | Atomically hold `{ eventId, seats, couponCode? }`. Returns `409` if taken, `422` for seat-rule violations, or replays the existing hold on retry |
| `GET /bookings` | Customer | List the authenticated customer's bookings |
| `GET /bookings/:bookingId` | Owner | View full booking details, per-seat net prices, refunds, and tickets (`404` for other users) |
| `POST /bookings/:bookingId/cancel` | Owner | Cancel selected active seats (or all seats if omitted) on a paid booking and record a refund |
| `POST /bookings/:bookingId/payments` | Owner | Create or reuse a pending payment attempt; returns `paymentRef`, `amountBdt`, `payUrl`, and `actionsUrl` |
| `GET /payments/:paymentRef` | Owner | Check payment status (`404` for unknown or other users' payments) |
| `POST /gateway/payments/:paymentRef/actions` | Simulated gateway | Trigger test outcomes (`succeed`, `fail`, `succeed_twice`, `succeed_after_delay`) that dispatch signed webhooks |
| `POST /webhooks/payment` | HMAC-SHA256 | Verifies raw body signature (`X-Timestamp` + `X-Signature`), logs every call, and transitions booking/payment state |

> **Payment security:** A client can never mark a booking as paid directly. Only a signature-verified `payment.succeeded` webhook matching the expected whole-BDT amount transitions a booking to `paid` and queues ticket generation.

### Organizer Reports

All report routes require an organizer account (`403` for customers) and return `404` if the event belongs to a different organizer.

| Method & Path | Query Params | Description |
|---|---|---|
| `GET /organizer/events/:eventId/reports/revenue` | `from`, `to` (`YYYY-MM-DD`, `Asia/Dhaka`) | Daily payable revenue and booking counts (including zero-sales days) plus totals |
| `GET /organizer/events/:eventId/reports/sections` | `from`, `to` | Seats total, seats sold, occupancy %, and refunds paid per section |
| `GET /organizer/events/:eventId/reports/bookings` | `search`, `status`, `from`, `to`, `limit` (1–200), `cursor` | Email search, filtering, and keyset-paginated booking list (`nextCursor`) |
| `GET /organizer/events/:eventId/reports/payment-issues` | — | Surfaces amount mismatches, `refund_due` payments, and failure reasons |

---

## Live Seat Map (WebSocket)

Connect to:

```text
ws://localhost:4000/ws?eventId=<id>&token=<jwt>
```

*(The token is passed as a query parameter because browser `WebSocket` clients cannot set custom `Authorization` headers.)*

1. **On connect:** The server immediately sends a full `snapshot` with a monotonic `version` and `serverTime`:
   ```json
   {
     "type": "snapshot",
     "eventId": 1,
     "version": 12,
     "serverTime": "2026-12-26T00:00:00.000Z",
     "seats": [{ "seatId": 1, "label": "A-1", "state": "free", "mine": false }]
   }
   ```
2. **On seat changes:** Whenever seats are held, sold, or released, the server broadcasts a `seat_update`:
   ```json
   {
     "type": "seat_update",
     "eventId": 1,
     "version": 13,
     "serverTime": "2026-12-26T00:01:00.000Z",
     "changes": [{ "seatId": 1, "label": "A-1", "state": "held", "mine": true }]
   }
   ```
3. **Heartbeats & Reconnects:** The server pings every 30 seconds and responds to `{"type":"ping"}` with `{"type":"pong","serverTime":"..."}`. Clients should replace their local seat map on reconnect and ignore any `seat_update` older than the snapshot version.
4. **Close codes:** `4400` invalid `eventId`, `4401` missing/invalid token, `4404` event not found, `1011` internal error.

---

## Business Rules (Seats, Pricing & Refunds)

All rules are driven by data stored in PostgreSQL (`events`, `sections`, `promotions`) rather than hardcoded venue tables, so changing prices, fees, hold durations, or refund tiers in the database immediately changes system behavior.

### Lonely-Seat Rule

When selecting seats, customers cannot leave an isolated single empty seat stranded next to occupied/selected seats (`src/domain/lonely.ts`).
- **Exception:** If an event has **only two free seats left** and they sit right next to each other, a customer is allowed to book one of them so the last two seats don't become permanently unbookable.

### Pricing Pipeline (`src/domain/pricing.ts`)

All money calculations run as a pure function in **integer poisha** (1 BDT = 100 poisha) using explicit half-up rounding at each percentage step. Only the final payable total is rounded half-up to whole BDT:

1. **Base prices** from each seat's section.
2. **Early-bird discount** per eligible seat (e.g., `GOLD` / `SILVER` before `2027-01-01 00:00 Asia/Dhaka` — 12% in the seeded config).
3. **Cart-level discount** — picks whichever gives the larger discount between:
   - **Group discount** (e.g., 4+ seats → 8%), or
   - **Promo coupon** (e.g., `STAGE15` → 15% up to 600 BDT cap, minimum 5,000 BDT subtotal, valid before `2027-01-10 00:00 Asia/Dhaka`; ties favor the group discount).
4. **Service fee** — 2.5% of `(subtotal - discount)`, clamped between 40 BDT and 150 BDT.
5. **VAT** — 5% of `(subtotal - discount + service fee)`.
6. **Per-seat net allocation** — cart discounts are distributed proportionally across seats, with leftover rounding poisha assigned by largest remainder (ties broken by row/seat order) and saved on `booking_seats` so partial cancellations stay exact.

### Cancellations & Refunds

- Only `paid` bookings can be cancelled (either specific seats or the entire booking).
- Refunds are calculated from each cancelled seat's stored `net_poisha` using the event's `refund_tiers` (seeded as 90% at ≥72 hours before the event, 50% at ≥24 hours, 0% under 24 hours). Service fees and VAT are non-refundable.
- Cancelled seats are immediately removed from `seat_claims` and returned to sale, with an audit record written to `refunds`.

### Server & Test Clock

All time-sensitive checks go through `src/lib/clock.ts` (`now()`), and API responses include `serverTime` so UI countdowns stay synced with the server. When `ALLOW_TEST_CLOCK=1` (test environments only), tests can pass `X-Test-Now: <ISO timestamp>` to test time cutoffs deterministically.

---

## Database Design

Schema migrations live in [001_schema.sql](file:///Users/sumytabenteyhabib/Developer/devstream-ticketing/backend/src/migrations/001_schema.sql).

| Table | Role |
|---|---|
| `users` | Customer and organizer accounts (`scrypt` password hashes + `pg_trgm` GIN index on email) |
| `events` | Event metadata, timezone, hold window, seat limits, fee/VAT config, `refund_tiers`, and `seat_version` |
| `sections` & `seats` | Venue layout, row/seat coordinates, and per-section pricing |
| `promotions` | Data-driven `early_bird`, `group`, and `coupon` rules |
| `bookings` & `booking_seats` | Booking lifecycle, `Idempotency-Key` uniqueness, frozen pricing snapshots, and per-seat cancellation state |
| `seat_claims` | Active `hold` and `sold` claims (`seat_id` is the primary key—preventing double-booking at the DB level) |
| `payments` & `webhooks` | Payment attempts and an append-only audit log of every incoming webhook payload & signature |
| `tickets` | Issued tickets with `UNIQUE(booking_id, seat_id)` for idempotent generation |
| `refunds` | Recorded refunds tied uniquely to each cancelled `booking_seat_id` |
| `jobs` | Transactional outbox table for background ticket generation |

---

## Architecture Decisions & Trade-offs

- **Event-level row locking for mutations:** Holds, payments, and cancellations lock the parent `events` row first (`FOR UPDATE`). This prevents deadlocks and gives the lonely-seat validator a stable snapshot of the entire venue, while `seat_claims.seat_id` acts as a hard database safety net. The trade-off is serialized writes per event under very high single-event contention.
- **Raw SQL (`pg`) instead of an ORM:** Keeps locking clauses (`FOR UPDATE`, `SKIP LOCKED`), keyset pagination, and query plans transparent and predictable, at the cost of manual SQL queries and row mapping.
- **Integer poisha math:** Eliminates floating-point drift and guarantees exact webhook amount matching.
- **Transactional outbox + Redis wake-up:** Ticket jobs are written inside the same transaction that marks a booking `paid`. Redis wakes the worker immediately for low latency, while PostgreSQL ensures no job is lost if a Redis signal is missed.
- **Stateless JWT auth:** Users authenticate with HS256 JWTs (`24h` expiry) so both the REST API and WebSocket server can verify requests without shared session state. For a production frontend, tokens would ideally move to `httpOnly` cookies with CSRF protection and refresh-token rotation/revocation.
- **Full snapshots on WebSocket reconnect:** Instead of storing delta logs for offline replay, reconnecting clients fetch a fresh snapshot and discard older `version` events. Simple and self-healing, though high-traffic events (20k+ concurrent listeners) would eventually benefit from cached snapshots at the edge or pub/sub layer.

---

## Scripts & Testing

Run all commands from `backend/`:

| Command | Purpose |
|---|---|
| `npm run dev` | Start the API server with `tsx` |
| `npm run worker:dev` | Start the background worker with `tsx` |
| `npm run build` | Compile TypeScript to `dist/` and copy SQL migrations |
| `npm start` / `npm run worker` | Run the compiled API / worker from `dist/` |
| `npm run typecheck` | Run strict TypeScript checking (`tsc --noEmit`) |
| `npm run db:migrate` | Apply `src/migrations/*.sql` |
| `npm run seed` | Seed venue, event, promotions, and demo users (`-- --reset` to wipe first) |
| `npm run seed:answers` | Reset and seed sample paid bookings |
| `npm run answers` | Reset, seed sample bookings, and print report figures |
| `npm run seed:big` | Generate a 200,000-booking dataset for report load testing |
| `npm test` | Run the full integration & unit test suite serially |

### Running the Test Suite

```bash
cd backend
npm test
```

The suite (`tests/*.test.ts`) uses Node's built-in test runner against **real PostgreSQL and Redis** instances (defaulting to `postgres://postgres:postgres@localhost:5432/ticketing_test` and `redis://localhost:6379`, configurable in `backend/tests/testEnv.ts`). Tests run serially and cover pricing math, parallel hold contention, idempotency, webhook signature/replay edge cases, role/ownership access control, WebSocket updates, and 200,000-row organizer reporting performance.

---

## Project Structure

```text
.
├── backend/
│   ├── src/
│   │   ├── domain/       # Pure business logic (pricing.ts, lonely.ts)
│   │   ├── lib/          # Auth, DB pool, Redis, clock, webhook HMAC, WebSocket hub
│   │   ├── migrations/   # 001_schema.sql
│   │   ├── routes/       # Express routers (auth, events, bookings, webhooks, reports)
│   │   ├── scripts/      # CLI scripts for migrations, seeding, and benchmarks
│   │   ├── seed/         # Default venue layout & pricing JSON
│   │   ├── services/     # Transactional service layer
│   │   ├── app.ts        # Express app setup & error handling
│   │   ├── index.ts      # API + WebSocket server entry point
│   │   └── worker.ts     # Background job & expiry worker
│   ├── tests/            # Integration and unit tests
│   ├── Dockerfile
│   └── package.json
├── frontend/             # Next.js starter (UI not yet implemented)
├── docker-compose.yml
└── .env.example
```

---

## What's Left to Build

- **Frontend UI (`frontend/`):** Seat map selector, checkout flow, customer booking/cancellation views, simulated payment page, and organizer reporting dashboard (including accessible keyboard navigation and mobile/desktop layouts).
- **Email delivery:** Tickets are generated idempotently in the `tickets` table and returned via the booking API, but no SMTP/email provider is wired up yet.
- **Durable delayed gateway:** The `succeed_after_delay` fake-gateway action uses an in-process `setTimeout` for local testing and does not survive server restarts.
- **Production hardening:** Refresh-token rotation/revocation, an admin view for permanently failed background jobs (after 5 retries), a waitlist feature, and CI/CD workflows.
