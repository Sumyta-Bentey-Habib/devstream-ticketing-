# Devstream Ticketing — Backend

Backend for the Devstream ticketing task: authenticated seat holds, pricing and
refunds in integer poisha, the fake payment gateway and signed webhooks, a live
seat map over WebSocket, organizer reports on 200,000 bookings, and a
reproducible test suite for Section 9.

The existing `frontend/` Next.js starter is intentionally untouched; it is
served by `docker compose` so the stack starts all required services, but the
four screens, mobile/desktop seat-map screenshots, and browser client work are
**unfinished** in this backend handoff (see [Unfinished work](#unfinished-work)).

## Quick start with Docker Compose

From a clean clone at the repository root:

```bash
cp .env.example .env    # optional: fill ports/secrets; local defaults exist in compose
docker compose up --build
```

Services started:

- `db` — PostgreSQL 16 (with `pg_trgm` available)
- `redis` — Redis 7 with append-only persistence
- `setup` — one-shot `npm run build`-output migration + idempotent seed; `api`
  and `worker` wait for it to finish successfully
- `api` — Express API on <http://localhost:4000> (`GET /health`)
- `worker` — background ticket job and expired-hold sweeper
- `web` — existing Next.js starter on <http://localhost:3000>

The API CORS origin defaults to `http://localhost:3000`. Host ports can be
changed in `.env` (`API_PORT`, `WEB_PORT`, `POSTGRES_PORT`, `REDIS_PORT`) if
something already uses them. The root `.env.example` contains variable names
only; no secret values are committed. `backend/.env.example` lists the variable
names for running the backend locally.

Seeded accounts (created by `setup` on first start):

| Role | Email | Password |
|---|---|---|
| Customer | `customer@example.com` | `password123` |
| Organizer | `organizer@example.com` | `password123` |

The seeded event is **Dhaka Winter Concert**, 15 January 2027 at 19:00
Asia/Dhaka, with VIP/GOLD/SILVER sections, 158 seats, and the promotion and
refund configuration from Appendix A stored in PostgreSQL.

## Local development (without Docker for the API)

Prerequisites: Node.js 22+, PostgreSQL 16+, Redis 7+.

```bash
cd backend
cp .env.example .env
# Fill DATABASE_URL, REDIS_URL, JWT_SECRET, WEBHOOK_SECRET, CORS_ORIGIN,
# API_BASE_URL and the SEED_* account variables in .env.
npm ci
npm run db:migrate
npm run seed
npm run dev            # API on http://localhost:4000
# in a second terminal:
npm run worker:dev     # expiry sweeper + ticket worker
```

Useful scripts (run from `backend/`):

| Command | Purpose |
|---|---|
| `npm run dev` | API with `tsx` (source directly) |
| `npm run build` | Compile TypeScript to `dist/` and copy migrations |
| `npm start` | Run compiled API from `dist/src/index.js` |
| `npm run worker:dev` / `npm run worker` | Run worker (source / compiled) |
| `npm run db:migrate` | Apply `src/migrations/*.sql` |
| `npm run seed` | Idempotently seed venue + test accounts (`-- --reset` wipes first) |
| `npm run seed:answers` | Reset and create Appendix B paid bookings |
| `npm run answers` | Reset, seed Appendix B, and print Q1–Q7 |
| `npm run seed:big` | Create the 200,000-paid-booking load-test event |
| `npm test` | Run all automated tests (Node test runner, serial) |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`) |

### One test command

```bash
cd backend
npm test
```

Tests default to `postgres://postgres:postgres@localhost:5432/ticketing_test`
and `redis://localhost:6379`; override the environment variables in
`tests/testEnv.ts` if your local services differ. The suite requires real
PostgreSQL and Redis, runs serially, and includes the 200,000-booking TC-22
benchmark (so allow a few minutes on first run).

## Architecture

```text
                         +-----------------------------+
  Browser / Next.js ---> |  api (Express + TypeScript) | ---> PostgreSQL 16
  REST JSON + JWT        |  :4000                      |      users, events,
                         |  - /auth, /events, /holds   |      sections, seats,
                         |  - /bookings, /payments     |      promotions,
                         |  - /organizer/.../reports   |      bookings, claims,
                         |  - /gateway/.../actions     |      payments, webhooks,
                         |  - /webhooks/payment        |      tickets, refunds,
                         +-------------+---------------+      jobs
                                       |                       (constraints +
                                       | SQL                    indexes)
                                       v
  Browser / Next.js ---> WebSocket /ws?eventId=...&token=... (same HTTP server)
                                       ^
                                       | pub/sub 'seat_updates'
                         +-------------+---------------+
                         |  Redis 7                    |
                         |  rate-limit counters,      |
                         |  pub/sub, job wake list    |
                         +-------------+---------------+
                                       ^
                                       | BLPop wake + polling
                         +-------------+---------------+
                         |  worker (Node process)      |
                         |  - create_tickets jobs      |
                         |  - expire holds -> free     |
                         +-------------+---------------+
                                       |
                                       v  PostgreSQL is source of truth
                                    PostgreSQL

  Fake gateway actions on api POST signed webhooks -> /webhooks/payment
  (HMAC-SHA256 over "{timestamp}.{raw body}") -> PostgreSQL transaction
```

The API and worker are built from the same `backend/Dockerfile` image and
started with different commands. Redis is used for hold rate limiting, waking
the worker when a ticket job is queued, and fan-out of seat updates to all API
WebSocket clients. PostgreSQL remains the source of truth: the webhook handler
commits booking/payment/seat-claim/job/webhook-log rows atomically, and the
worker scans the `jobs` table even if a Redis wake-up was lost.

## API overview

All JSON errors have the shape `{ "error": "CODE", "message": "...", ... }`
(extra fields such as `taken` or `violations` accompany validation errors).
Protected REST routes require `Authorization: Bearer <jwt>`; WebSocket uses
`?token=<jwt>` because browser WebSocket clients cannot set custom headers.
Authorization is always checked on the server.

### Auth and events

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /auth/register` | none | Create customer account; body `{email, password, name?}`; returns token + user |
| `POST /auth/login` | none | Sign in; returns token + user |
| `GET /auth/me` | bearer | Current user from token |
| `GET /events` | none | List visible events and sections/prices |
| `GET /events/:eventId/seats` | optional bearer | Full seat map + event config + promotions + `serverTime`; with a token, sets `mine` |
| `POST /events/:eventId/price-preview` | none | Pure preview of price breakdown for seat labels + optional coupon |

### Holds, bookings, payments

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /holds` | customer bearer + `Idempotency-Key` | Body `{eventId, seats, couponCode?}`; holds all seats atomically or returns 409 `taken` / 422 `violations`; retry with same key returns same hold |
| `GET /bookings` | bearer | Current customer's bookings |
| `GET /bookings/:bookingId` | owner bearer | Booking with full price breakdown, per-seat nets, refunds and tickets; another customer gets 404 |
| `POST /bookings/:bookingId/cancel` | owner bearer | Body `{seats?}`; cancel selected active seats (or all if omitted); paid bookings only; returns refund |
| `POST /bookings/:bookingId/payments` | owner bearer | Create/reuse pending fake payment attempt; returns `paymentRef`, `amountBdt`, `payUrl`, `actionsUrl` |
| `GET /payments/:paymentRef` | owner bearer | Payment status; another/nonexistent ref gets 404 |
| `POST /gateway/payments/:paymentRef/actions` | none (fake gateway) | Body `{action: "succeed"\|"fail"\|"succeed_twice"\|"succeed_after_delay", eventId?, delayMs?}`; sends signed webhook(s) to `/webhooks/payment` |
| `POST /webhooks/payment` | HMAC headers | Raw body + `X-Timestamp` + `X-Signature`; verifies freshness/signature in raw bytes, logs every received webhook, applies legal state transitions |

The browser can never mark a booking paid by asserting success; only a
signature-verified `payment.succeeded` webhook with the matching whole-BDT
amount changes the booking to `paid` and queues the ticket job. The gateway
action endpoint is only the fake payment page's test helper.

### Organizer reports

All require an organizer bearer token and return 404 for another organizer's
event; customers get 403.

| Method & path | Query parameters | Result |
|---|---|---|
| `GET /organizer/events/:eventId/reports/revenue` | `from`, `to` (`YYYY-MM-DD`, Asia/Dhaka) | Revenue (payable) and booking count per business day, including zero-sales days, plus totals |
| `GET /organizer/events/:eventId/reports/sections` | `from`, `to` | Per-section total seats, seats sold, occupancy % (2 dp), refunds paid; totals |
| `GET /organizer/events/:eventId/reports/bookings` | `search`, `status`, `from`, `to`, `limit` (1–200), `cursor` | Booking list with email search, filters, and keyset pagination (`nextCursor`) |
| `GET /organizer/events/:eventId/reports/payment-issues` | none | Amount mismatches, `refund_due` payments, and failure reasons visible to the organizer |

### WebSocket protocol

Connect to `ws://localhost:4000/ws?eventId=<id>&token=<jwt>`.

On success the server immediately sends a full snapshot:

```json
{"type":"snapshot","eventId":1,"version":12,"serverTime":"2026-12-26T00:00:00.000Z",
 "seats":[{"seatId":1,"label":"A-1","state":"free","mine":false}]}
```

Every held/sold/free change is published as:

```json
{"type":"seat_update","eventId":1,"version":13,"serverTime":"...",
 "changes":[{"seatId":1,"label":"A-1","state":"held","mine":true}]}
```

`state` is `free`, `held`, or `sold`; `mine` is true only when the connected
user owns the hold/sold seat. The server sends WebSocket pings every 30 s and
answers `{"type":"ping"}` with `{"type":"pong","serverTime":"..."}`. Close
codes: `4400` missing/invalid `eventId`, `4401` missing/invalid token, `4404`
event not found, `1011` server error. Reconnecting clients replace their map
from the new snapshot and ignore older versions.

### Time rules and test clock

All business rules call `src/lib/clock.ts`'s `now()`; production uses the
server clock. When `ALLOW_TEST_CLOCK=1`, the test suite can pass
`X-Test-Now: <ISO timestamp>` and/or use `withNow()` to reproduce Section 9
instants. The API also returns `serverTime` on seat maps, previews, and
WebSocket messages so a client countdown follows server time rather than the
browser clock.

## Pricing and refund rules

The pricing engine is a pure function (`src/domain/pricing.ts`) with no
database or clock access; it receives seats, promotions, coupon code, the hold
timestamp, and event fee/VAT configuration. All money is integer poisha and
every percentage step uses explicit half-up rounding to the nearest poisha;
only the final payable is rounded half-up to whole BDT.

Order: gross section prices → early bird per eligible GOLD/SILVER seat before
2027-01-01 00:00 Asia/Dhaka (12% from seeded config) → larger of group
discount (4+ seats, 8%) and STAGE15 coupon (15% of subtotal, capped at 600 BDT,
requires subtotal ≥ 5,000 BDT and booking before 2027-01-10 00:00 Dhaka; ties
go to group) → service fee 2.5% of (subtotal − discount), clamped to 40–150
BDT → VAT 5% of (subtotal − discount + service fee) → payable rounded to whole
BDT. The discount is split over seats in proportion to post-early-bird price,
rounding each share down to poisha and distributing leftover poisha to largest
remainders (tie: earlier row/number). Per-seat net prices and the full
breakdown are stored on the booking/booking_seats snapshots.

Cancellation refunds a percentage of each seat's stored net price only; service
fee and VAT are not refunded. The tier table is stored in `events.refund_tiers`
(seeded 90% at ≥72 h, 50% at ≥24 h, 0% otherwise). Cancelled seats are removed
from `seat_claims`, receive `cancelled_at`/refund fields and a `refunds` row,
and return to sale immediately. Refunds are recorded in the database (there is
no real payment provider in this task).

## Database schema, constraints, and indexes

Migration: `backend/src/migrations/001_schema.sql`. It enables `pg_trgm` and
creates the following tables (data-driven venue/event configuration included):

- **`users`** — `id bigserial PK`, unique `email`, `role CHECK IN
  ('customer','organizer')`, scrypt `password_hash`, `created_at`.
  Index `users_email_trgm_idx` (GIN `pg_trgm` on email) for report search.
- **`events`** — `id PK`, `organizer_id FK users`, `starts_at`, `timezone`,
  `max_seats_per_booking CHECK > 0`, `hold_minutes CHECK > 0`, fee/VAT bps and
  floor/cap checks, `refund_tiers jsonb`, `seat_version` monotonic counter for
  live updates, `created_at`.
- **`sections`** — `id PK`, `event_id FK ON DELETE CASCADE`, `price_poisha
  CHECK > 0`, `sort_order`, `UNIQUE(event_id, name)`.
- **`seats`** — `id PK`, `event_id`, `section_id`, `row_label`, `seat_number
  CHECK > 0`, `label`, `UNIQUE(event_id, row_label, seat_number)` and
  `UNIQUE(event_id, label)`; indexes `seats_event_row_idx
  (event_id,row_label,seat_number)`, `seats_section_idx (section_id)`.
- **`promotions`** — `id PK`, `event_id FK`, `kind CHECK IN
  ('early_bird','group','coupon')`, `config jsonb`, `active`; index
  `promotions_event_idx`.
- **`bookings`** — `id PK`, `user_id`, `event_id`, `status CHECK IN
  ('held','expired','paid','cancelled','refund_due')`, `idempotency_key`,
  `coupon_code`, `pricing_at`, `hold_expires_at`, all pricing breakdown columns
  (`*_poisha`, `payable_bdt`, `discount_kind CHECK IN ('group','coupon')`),
  `created_at`, `paid_at`, `cancelled_at`, `UNIQUE(user_id, idempotency_key)`.
  Indexes: `bookings_event_created_idx (event_id, created_at DESC, id DESC)`;
  `bookings_event_status_created_idx (event_id, status, created_at DESC, id
  DESC)`; `bookings_event_paid_idx (event_id, paid_at) INCLUDE
  (payable_poisha,status) WHERE paid_at IS NOT NULL`;
  `bookings_user_created_idx (user_id, created_at DESC, id DESC)`;
  `bookings_status_expiry_idx (status, hold_expires_at) WHERE status='held'`.
- **`booking_seats`** — snapshot of each booked seat with `price_poisha`,
  `early_bird_poisha`, `net_poisha`, `cancelled_at`, `refund_poisha`,
  `refund_percent`; `UNIQUE(booking_id, seat_id)`; indexes
  `booking_seats_booking_idx`, `booking_seats_event_section_idx`.
- **`seat_claims`** — one row per claimed seat: **`seat_id PK`** (primary
  double-sale guarantee), `event_id`, `section_id`, `booking_id`, `kind CHECK
  IN ('hold','sold')`, `expires_at`, CHECK that holds have an expiry and sold
  rows do not; indexes `seat_claims_event_idx`, partial
  `seat_claims_expiry_idx (expires_at) WHERE kind='hold'`, and partial
  `seat_claims_event_sold_idx (event_id,section_id) WHERE kind='sold'`.
- **`payments`** — `id PK`, `booking_id FK`, unique `payment_ref`, `amount_bdt
  CHECK > 0`, `status CHECK IN ('pending','succeeded','failed',
  'amount_mismatch','refund_due')`, `failure_reason`, timestamps; index
  `payments_booking_idx`.
- **`webhooks`** — append-only audit of every received webhook: parsed
  `event_id`, `type`, `payment_ref`, `amount`, raw body, signature, timestamp
  header, `outcome`, `message`, `received_at`; indexes on event id and payment
  ref. Nothing is deleted.
- **`tickets`** — `id PK`, `booking_id`, `seat_id`, unique `code`,
  **`UNIQUE(booking_id, seat_id)`** making ticket creation idempotent;
  `tickets_booking_idx`.
- **`refunds`** — `id PK`, booking/booking_seat/event/section references,
  `amount_poisha CHECK >= 0`, `percent`, `created_at`, **`UNIQUE
  (booking_seat_id)`**; indexes `refunds_event_created_idx` and
  `refunds_event_section_idx`.
- **`jobs`** — transactional outbox for ticket creation: `type`, `payload
  jsonb`, `status CHECK IN ('pending','done','failed')`, `attempts`,
  `run_after`, timestamps, `last_error`; partial index
  `jobs_pending_idx (status, run_after, id) WHERE status='pending'`.

Database-level guarantees: `seat_claims.seat_id` PK prevents two claims for one
seat; `bookings(user_id, idempotency_key)` makes hold retries idempotent;
`tickets(booking_id, seat_id)`, `refunds(booking_seat_id)`, and
`booking_seats(booking_id, seat_id)` prevent duplicates; status/role/kind
checks reject invalid enum values; foreign keys and `ON DELETE CASCADE` keep
container entities consistent. Every seat mutation also takes the event row
lock first (see `DECISIONS.md` C1/D1).

## Data-driven behavior

Sections, seat rows/counts, prices, event fee/VAT config, hold duration,
maximum seats per booking, promotion definitions, and refund tiers are loaded
from PostgreSQL (`seedVenueIntoClient` seeds them from Appendix A data). The
pricing and lonely-seat logic read event/section/promotion rows; there are no
hardcoded section names or price tables in the engine. Tests modify
`max_seats_per_booking`, fee config, section prices, and refund tiers in the
database to verify this. The seed JSON is just the initial import data.

## Authentication choice and where the browser keeps the token

The API issues stateless **JWT** tokens signed with HS256 (`JWT_SECRET`,
24-hour expiry) carrying the user id (`sub`), email, and role. Passwords are
hashed with Node's `scrypt` and a random salt; only the hash is stored. JWT was
chosen over server-side sessions because the API and worker are separate
services, the token works for both REST (`Authorization: Bearer`) and
WebSocket authentication (query parameter), and no session store/cleanup is
needed for this assignment.

The intended browser storage is `localStorage` (with the token attached as a
Bearer header on REST calls and as `?token=` on WebSocket connections); this is
documented here because the frontend client is not implemented in this
handoff. The trade-off is that `localStorage` is readable by JavaScript and
therefore vulnerable if an XSS bug exists; the API sends `helmet` security
headers and the UI should escape output and use a CSP, and tokens expire after
24 hours. An `httpOnly; Secure; SameSite=Lax` cookie would reduce XSS token
theft, but requires CSRF protection and cookie handling for cross-origin
development; that alternative was rejected for this simple stateless API.
There is no refresh-token rotation or server-side token revocation list.

## Trade-offs

- **Event-level row lock vs per-seat locks.** Locking the event row serializes
  all holds/cancels/payments for one event. It is simple, deadlock-free, and
  gives the lonely-seat rule a stable whole-row view, but limits write
  throughput on a single popular event; `seat_claims` PK remains a second
  safety net. A finer-grained scheme would need per-row locking plus careful
  lock ordering and still needs a consistent view for neighbour checks.
- **Raw SQL over an ORM.** `pg` with explicit SQL keeps constraints, indexes,
  locking clauses (`FOR UPDATE`, `SKIP LOCKED`), keyset comparisons, and
  `EXPLAIN ANALYZE` inspectable and avoids hidden N+1 queries. The cost is more
  manual row mapping and migration discipline.
- **Integer poisha everywhere.** Avoids float rounding bugs and makes webhook
  amount equality exact; all BDT values are derived only at the API boundary
  by dividing poisha by 100.
- **Idempotency and the webhook log.** Every hold requires an
  `Idempotency-Key`; payments are deduped by `payment_ref` and legal state
  transitions, and every webhook (including rejects, duplicates, unknown refs,
  and amount mismatches) is retained in `webhooks`. Ambiguous late payments are
  stored as `refund_due` instead of silently losing money.
- **Transactional outbox + Redis wake-up.** Tickets are queued in the same
  transaction as the payment; Redis only wakes the worker. This deliberately
  favors at-least-once recovery over relying on an in-memory queue. Ticket
  inserts are idempotent through `(booking_id, seat_id)`.
- **WebSocket snapshot, not delta replay.** Redis pub/sub is ephemeral and
  clients replace state from a fresh snapshot on reconnect; this is simpler and
  self-healing, at the cost of a full snapshot query per reconnect (and no
  offline event replay). Seat updates are sent after commit with a monotonic
  `version` per event.
- **Reports.** Keyset pagination instead of `OFFSET`, half-open timezone
  bounds computed from the event timezone, one aggregate query per report
  (constant query count), and covering/trigram/composite indexes. See
  `PERFORMANCE.md` for measured plans; the full-range revenue query remains a
  sequential aggregate, which is acceptable at 200k rows (~60–80 ms) and below
  the 300 ms target.
- **JWT without refresh/revocation** is a deliberate simplification for the
  task; production would add refresh rotation/revocation and possibly move to
  `httpOnly` cookies.

## Project layout

```text
backend/
  src/
    app.ts, index.ts, worker.ts, config.ts
    migrations/001_schema.sql
    lib/          clock, db, redis, auth, webhook, realtime, http, errors
    domain/       pricing.ts (pure integer engine), lonely.ts (seat rules)
    services/     seed, seatmap, bookings, payments, reports, appendixB, loadData
    routes/       auth, events, bookings, webhooks, reports
    scripts/      migrate, seed, seedAppendixB, seedBig, printAnswers
    seed/venue.json
  tests/          pricing, holds, checkout, payments, access, realtime, reports
  Dockerfile
frontend/         existing Next.js starter (untouched)
docker-compose.yml
DECISIONS.md      C1–C4 and D1–D7
ANSWERS.md        Q1–Q7 with commands and working
PERFORMANCE.md    load data, EXPLAIN ANALYZE before/after, query counts
REVIEW.md         Appendix D review, 17 findings
```

## Automated test coverage

`npm test` runs `tests/*.test.ts` against real PostgreSQL and Redis with serial
execution:

- **Pricing (`pricing.test.ts`)**: pure engine TC-08–TC-13, tie/cutoff/floor
  cases, Appendix C signature vectors (including Q7), webhook freshness/altered
  body rejection.
- **Checkout/refunds (`checkout.test.ts`)**: preview values, stored fixed
  prices, TC-12 net splits, TC-13a/b 72 h boundary, DB-driven refund tiers and
  section prices, cancellation validation.
- **Holds (`holds.test.ts`)**: TC-01–TC-07 real parallel connections (TC-05,
  TC-06, TC-07), TC-14 expiry with worker stopped, TC-15 idempotency, D2
  last-pair exception, DB max-seat config, rate limit.
- **Payments (`payments.test.ts`)**: TC-16 parallel duplicate success, TC-17
  failure after success, out-of-order webhooks, amount mismatch organizer
  visibility, TC-18 late payment conflicts, D3 late free seats, TC-19 bad
  signature/stale timestamp, unknown references, fake gateway actions.
- **Access control (`access.test.ts`)**: register/login/me validation, TC-20
  cross-customer 404s for bookings/cancel/payments/status, customer 403 on
  reports, organizer isolation, report query validation.
- **Realtime (`realtime.test.ts`)**: full snapshot, token/event close codes,
  TC-21 update <1 s and reconnect snapshot, `mine` ownership, sold/free
  broadcasts.
- **Reports (`reports.test.ts`)**: Appendix B revenue/Q4/Q5 reports, zero
  days, search/filter/pagination, Dhaka date boundaries, TC-22 200k latency
  and constant query counts including deep cursor.

## Unfinished work

- **Frontend screens** (seat map, checkout, my booking/cancel, organizer
  dashboard, pay page buttons) are not implemented; `frontend/` remains the
  Next.js starter scaffold served by Compose. D5 design notes are in
  `DECISIONS.md`, but the required mobile/desktop seat-map screenshots have not
  been added.
- **Browser client state**: token storage/reconnect/countdown UI and
  accessibility (360 px, keyboard-only, non-color state) are not implemented
  in `frontend/`; the backend API/WebSocket protocol supports them.
- **Real ticket email delivery** is not implemented. Ticket rows are created
  idempotently by the worker and returned on the owner's booking response, but
  no SMTP/provider integration or email template exists.
- **Delayed fake-gateway action** (`succeed_after_delay`) uses an in-process
  `setTimeout` after returning 202; it is intended only for local/manual
  testing and would be lost if the API restarts. A durable delayed queue was
  not built.
- **Waiting list** bonus, GitHub Actions workflow, live demo URL, refresh-token
  rotation/revocation, and a dead-letter/admin UI for failed jobs after 5
  attempts are not built. Failed jobs remain inspectable in the `jobs` table.
- **Seat-map WebSocket snapshot fan-out at 20k clients** is not built; D7 in
  `DECISIONS.md` is the written scaling plan only.

## Actual hours spent

Approximately **11 hours** of wall-clock work recorded from the repository and
session timestamps (25 December 2026 ~13:44 to 26 December 2026 ~00:50
Asia/Dhaka), covering repository setup, backend implementation, tests, Docker
files, and the written deliverables. It does not include time for a live demo
or screen recording.
