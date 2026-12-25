CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE users (
  id bigserial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('customer', 'organizer')),
  created_at timestamptz NOT NULL
);

CREATE INDEX users_email_trgm_idx ON users USING gin (email gin_trgm_ops);

CREATE TABLE events (
  id bigserial PRIMARY KEY,
  organizer_id bigint NOT NULL REFERENCES users(id),
  name text NOT NULL,
  venue text NOT NULL,
  starts_at timestamptz NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Dhaka',
  max_seats_per_booking int NOT NULL CHECK (max_seats_per_booking > 0),
  hold_minutes int NOT NULL CHECK (hold_minutes > 0),
  service_fee_bps int NOT NULL CHECK (service_fee_bps >= 0),
  service_fee_min_poisha bigint NOT NULL CHECK (service_fee_min_poisha >= 0),
  service_fee_max_poisha bigint NOT NULL CHECK (service_fee_max_poisha >= service_fee_min_poisha),
  vat_bps int NOT NULL CHECK (vat_bps >= 0),
  refund_tiers jsonb NOT NULL,
  seat_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL
);

CREATE TABLE sections (
  id bigserial PRIMARY KEY,
  event_id bigint NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name text NOT NULL,
  price_poisha bigint NOT NULL CHECK (price_poisha > 0),
  sort_order int NOT NULL DEFAULT 0,
  UNIQUE (event_id, name)
);

CREATE TABLE seats (
  id bigserial PRIMARY KEY,
  event_id bigint NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  section_id bigint NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  row_label text NOT NULL,
  seat_number int NOT NULL CHECK (seat_number > 0),
  label text NOT NULL,
  UNIQUE (event_id, row_label, seat_number),
  UNIQUE (event_id, label)
);

CREATE INDEX seats_event_row_idx ON seats(event_id, row_label, seat_number);
CREATE INDEX seats_section_idx ON seats(section_id);

CREATE TABLE promotions (
  id bigserial PRIMARY KEY,
  event_id bigint NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('early_bird', 'group', 'coupon')),
  config jsonb NOT NULL,
  active boolean NOT NULL DEFAULT true
);

CREATE INDEX promotions_event_idx ON promotions(event_id);

CREATE TABLE bookings (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  event_id bigint NOT NULL REFERENCES events(id),
  status text NOT NULL CHECK (status IN ('held', 'expired', 'paid', 'cancelled', 'refund_due')),
  idempotency_key text NOT NULL,
  coupon_code text,
  pricing_at timestamptz NOT NULL,
  hold_expires_at timestamptz NOT NULL,
  gross_poisha bigint NOT NULL,
  early_bird_poisha bigint NOT NULL,
  subtotal_poisha bigint NOT NULL,
  group_discount_poisha bigint NOT NULL,
  coupon_discount_poisha bigint NOT NULL,
  discount_poisha bigint NOT NULL,
  discount_kind text CHECK (discount_kind IN ('group', 'coupon')),
  service_fee_poisha bigint NOT NULL,
  vat_poisha bigint NOT NULL,
  payable_poisha bigint NOT NULL,
  payable_bdt int NOT NULL,
  created_at timestamptz NOT NULL,
  paid_at timestamptz,
  cancelled_at timestamptz,
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX bookings_event_created_idx ON bookings(event_id, created_at DESC, id DESC);
CREATE INDEX bookings_event_status_created_idx ON bookings(event_id, status, created_at DESC, id DESC);
CREATE INDEX bookings_event_paid_idx ON bookings(event_id, paid_at) INCLUDE (payable_poisha, status) WHERE paid_at IS NOT NULL;
CREATE INDEX bookings_user_created_idx ON bookings(user_id, created_at DESC, id DESC);
CREATE INDEX bookings_status_expiry_idx ON bookings(status, hold_expires_at) WHERE status = 'held';

CREATE TABLE booking_seats (
  id bigserial PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  seat_id bigint NOT NULL REFERENCES seats(id),
  event_id bigint NOT NULL REFERENCES events(id),
  section_id bigint NOT NULL REFERENCES sections(id),
  seat_label text NOT NULL,
  row_label text NOT NULL,
  seat_number int NOT NULL,
  price_poisha bigint NOT NULL,
  early_bird_poisha bigint NOT NULL,
  net_poisha bigint NOT NULL,
  cancelled_at timestamptz,
  refund_poisha bigint NOT NULL DEFAULT 0,
  refund_percent int NOT NULL DEFAULT 0,
  UNIQUE (booking_id, seat_id)
);

CREATE INDEX booking_seats_booking_idx ON booking_seats(booking_id);
CREATE INDEX booking_seats_event_section_idx ON booking_seats(event_id, section_id);

CREATE TABLE seat_claims (
  seat_id bigint PRIMARY KEY REFERENCES seats(id) ON DELETE CASCADE,
  event_id bigint NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  section_id bigint NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  booking_id bigint NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('hold', 'sold')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL,
  CHECK ((kind = 'hold' AND expires_at IS NOT NULL) OR (kind = 'sold' AND expires_at IS NULL))
);

CREATE INDEX seat_claims_event_idx ON seat_claims(event_id);
CREATE INDEX seat_claims_expiry_idx ON seat_claims(expires_at) WHERE kind = 'hold';
CREATE INDEX seat_claims_event_sold_idx ON seat_claims(event_id, section_id) WHERE kind = 'sold';

CREATE TABLE payments (
  id bigserial PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings(id),
  payment_ref text NOT NULL UNIQUE,
  amount_bdt int NOT NULL CHECK (amount_bdt > 0),
  status text NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'amount_mismatch', 'refund_due')),
  failure_reason text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE INDEX payments_booking_idx ON payments(booking_id);

CREATE TABLE webhooks (
  id bigserial PRIMARY KEY,
  event_id text,
  type text,
  payment_ref text,
  amount int,
  raw_body text NOT NULL,
  signature text,
  timestamp_header text,
  outcome text NOT NULL,
  message text,
  received_at timestamptz NOT NULL
);

CREATE INDEX webhooks_event_id_idx ON webhooks(event_id);
CREATE INDEX webhooks_payment_ref_idx ON webhooks(payment_ref);

CREATE TABLE tickets (
  id bigserial PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings(id),
  seat_id bigint NOT NULL REFERENCES seats(id),
  code text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL,
  UNIQUE (booking_id, seat_id)
);

CREATE INDEX tickets_booking_idx ON tickets(booking_id);

CREATE TABLE refunds (
  id bigserial PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings(id),
  booking_seat_id bigint NOT NULL REFERENCES booking_seats(id),
  event_id bigint NOT NULL REFERENCES events(id),
  section_id bigint NOT NULL REFERENCES sections(id),
  amount_poisha bigint NOT NULL CHECK (amount_poisha >= 0),
  percent int NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (booking_seat_id)
);

CREATE INDEX refunds_event_created_idx ON refunds(event_id, created_at);
CREATE INDEX refunds_event_section_idx ON refunds(event_id, section_id);

CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  type text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  run_after timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  last_error text
);

CREATE INDEX jobs_pending_idx ON jobs(status, run_after, id) WHERE status = 'pending';
