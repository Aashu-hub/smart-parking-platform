-- Smart Parking & Visitor Access Management Platform
-- Migration 001: Canonical PostgreSQL 16 + PostGIS 3.4 Schema (PRD Section 9.2)

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. USERS & VEHICLES
CREATE TABLE users (
  id UUID PRIMARY KEY,
  phone_e164 VARCHAR(20) UNIQUE,
  email VARCHAR(255) UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  password_hash TEXT,
  global_roles TEXT[] NOT NULL DEFAULT ARRAY['COMMUTER'],
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  overdue_balance_minor INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vehicles (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plate_raw VARCHAR(24) NOT NULL,
  plate_normalized VARCHAR(16) NOT NULL,
  vehicle_type VARCHAR(24) NOT NULL CHECK (
    vehicle_type IN ('TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'EV_FOUR_WHEELER')
  ),
  make_model VARCHAR(80),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, plate_normalized)
);

-- 2. SOCIETIES, MEMBERSHIPS, GATES & ZONES
CREATE TABLE societies (
  id UUID PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  slug VARCHAR(160) UNIQUE NOT NULL,
  society_type VARCHAR(24) NOT NULL CHECK (society_type IN ('RESIDENTIAL', 'COMMERCIAL', 'MIXED')),
  address_line1 TEXT NOT NULL,
  city VARCHAR(80) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  location GEOGRAPHY(Point, 4326) NOT NULL,
  kyb_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_VERIFICATION' CHECK (
    kyb_status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'REJECTED')
  ),
  cancellation_policy VARCHAR(20) NOT NULL DEFAULT 'FLEXIBLE' CHECK (
    cancellation_policy IN ('FLEXIBLE', 'MODERATE', 'STRICT')
  ),
  platform_commission_bps INTEGER NOT NULL DEFAULT 1500, -- 15.00%
  resident_share_bps INTEGER NOT NULL DEFAULT 8000,      -- 80.00% of net slot payout
  turnaround_buffer_min INTEGER NOT NULL DEFAULT 15,
  early_entry_grace_min INTEGER NOT NULL DEFAULT 15,
  exit_grace_min INTEGER NOT NULL DEFAULT 15,
  gst_tax_id VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_societies_location ON societies USING GIST (location);

CREATE TABLE society_memberships (
  id UUID PRIMARY KEY,
  society_id UUID NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(24) NOT NULL CHECK (role IN ('SOCIETY_ADMIN', 'RESIDENT', 'SECURITY_GUARD')),
  unit_number VARCHAR(40),
  guard_code VARCHAR(32),
  guard_pin_hash TEXT,
  guard_device_fingerprint VARCHAR(128),
  verification_status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (
    verification_status IN ('PENDING', 'APPROVED', 'REVOKED')
  ),
  UNIQUE (society_id, user_id, role)
);

CREATE TABLE society_gates (
  id UUID PRIMARY KEY,
  society_id UUID NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL,
  gate_type VARCHAR(16) NOT NULL CHECK (gate_type IN ('ENTRY', 'EXIT', 'BOTH')),
  location GEOGRAPHY(Point, 4326),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE parking_zones (
  id UUID PRIMARY KEY,
  society_id UUID NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL,
  level_label VARCHAR(40),
  entry_instructions TEXT,
  allowed_gate_ids UUID[] NOT NULL
);

-- 3. PARKING SLOTS & AVAILABILITY
CREATE TABLE parking_slots (
  id UUID PRIMARY KEY,
  society_id UUID NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES parking_zones(id),
  owner_user_id UUID REFERENCES users(id), -- NULL if SOCIETY_COMMON
  ownership_type VARCHAR(20) NOT NULL CHECK (ownership_type IN ('SOCIETY_COMMON', 'RESIDENT_OWNED')),
  slot_code VARCHAR(32) NOT NULL,
  allowed_vehicle_types TEXT[] NOT NULL,
  is_covered BOOLEAN NOT NULL DEFAULT TRUE,
  has_ev_charging BOOLEAN NOT NULL DEFAULT FALSE,
  hourly_rate_minor INTEGER NOT NULL CHECK (hourly_rate_minor > 0), -- paise/cents
  daily_cap_minor INTEGER,
  overstay_hourly_rate_minor INTEGER NOT NULL,
  min_duration_min INTEGER NOT NULL DEFAULT 60,
  increment_min INTEGER NOT NULL DEFAULT 30,
  approval_status VARCHAR(24) NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (
    approval_status IN ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'SUSPENDED')
  ),
  rejection_reason TEXT,
  is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  occupancy_state VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE' CHECK (
    occupancy_state IN ('AVAILABLE', 'RESERVED', 'OCCUPIED', 'OVERSTAY', 'MAINTENANCE')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (society_id, slot_code)
);
CREATE INDEX idx_slots_society_active ON parking_slots (society_id, approval_status, is_paused);

CREATE TABLE slot_availability_rules (
  id UUID PRIMARY KEY,
  slot_id UUID NOT NULL REFERENCES parking_slots(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Sun..6=Sat
  start_local_time TIME NOT NULL,
  end_local_time TIME NOT NULL,
  CHECK (end_local_time > start_local_time)
);

CREATE TABLE slot_blackouts (
  id UUID PRIMARY KEY,
  slot_id UUID NOT NULL REFERENCES parking_slots(id) ON DELETE CASCADE,
  blackout_start TIMESTAMPTZ NOT NULL,
  blackout_end TIMESTAMPTZ NOT NULL,
  reason VARCHAR(120),
  CHECK (blackout_end > blackout_start)
);

-- 4. BOOKINGS & ZERO-DOUBLE-BOOKING EXCLUSION LOCK
CREATE TABLE bookings (
  id UUID PRIMARY KEY,
  booking_ref VARCHAR(16) UNIQUE NOT NULL,
  society_id UUID NOT NULL REFERENCES societies(id),
  slot_id UUID NOT NULL REFERENCES parking_slots(id),
  commuter_id UUID NOT NULL REFERENCES users(id),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id),
  vehicle_plate_snapshot VARCHAR(16) NOT NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  effective_start TIMESTAMPTZ NOT NULL, -- start_time - turnaround_buffer
  effective_end TIMESTAMPTZ NOT NULL,   -- end_time + turnaround_buffer
  status VARCHAR(24) NOT NULL CHECK (status IN (
    'PENDING_PAYMENT', 'CONFIRMED', 'CHECKED_IN', 'OVERSTAYED',
    'COMPLETED', 'CANCELLED', 'NO_SHOW', 'EXPIRED_HOLD'
  )),
  hold_expires_at TIMESTAMPTZ,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  base_amount_minor INTEGER NOT NULL,
  platform_fee_minor INTEGER NOT NULL,
  tax_amount_minor INTEGER NOT NULL,
  total_amount_minor INTEGER NOT NULL,
  cancellation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT no_overlapping_active_bookings EXCLUDE USING gist (
    slot_id WITH =,
    tstzrange(effective_start, effective_end, '[)') WITH &&
  ) WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'CHECKED_IN', 'OVERSTAYED'))
);
CREATE INDEX idx_bookings_society_time ON bookings (society_id, start_time, status);
CREATE INDEX idx_bookings_commuter ON bookings (commuter_id, created_at DESC);

-- 5. VISITOR PASSES, GATE SESSIONS & SECURITY ALERTS
CREATE TABLE visitor_passes (
  id UUID PRIMARY KEY,
  booking_id UUID UNIQUE NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  society_id UUID NOT NULL REFERENCES societies(id),
  gate_code VARCHAR(12) UNIQUE NOT NULL,
  qr_payload TEXT NOT NULL,
  signature TEXT NOT NULL,
  key_id VARCHAR(24) NOT NULL,
  nonce VARCHAR(32) NOT NULL,
  valid_from TIMESTAMPTZ NOT NULL,
  valid_until TIMESTAMPTZ NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (
    status IN ('ACTIVE', 'USED_FOR_ENTRY', 'CLOSED', 'REVOKED', 'EXPIRED')
  ),
  used_at TIMESTAMPTZ
);

CREATE TABLE gate_sessions (
  id UUID PRIMARY KEY,
  booking_id UUID UNIQUE NOT NULL REFERENCES bookings(id),
  pass_id UUID NOT NULL REFERENCES visitor_passes(id),
  society_id UUID NOT NULL REFERENCES societies(id),
  entry_gate_id UUID NOT NULL REFERENCES society_gates(id),
  entry_guard_id UUID NOT NULL REFERENCES users(id),
  checked_in_at TIMESTAMPTZ NOT NULL,
  plate_verified BOOLEAN NOT NULL DEFAULT TRUE,
  observed_plate VARCHAR(16),
  exit_gate_id UUID REFERENCES society_gates(id),
  exit_guard_id UUID REFERENCES users(id),
  checked_out_at TIMESTAMPTZ,
  overstay_minutes INTEGER NOT NULL DEFAULT 0,
  overstay_fee_minor INTEGER NOT NULL DEFAULT 0,
  sync_source VARCHAR(16) NOT NULL DEFAULT 'ONLINE' CHECK (
    sync_source IN ('ONLINE', 'OFFLINE_SYNC', 'ANPR_AUTO')
  )
);

CREATE TABLE gate_security_alerts (
  id UUID PRIMARY KEY,
  society_id UUID NOT NULL REFERENCES societies(id),
  gate_id UUID REFERENCES society_gates(id),
  guard_id UUID REFERENCES users(id),
  alert_type VARCHAR(40) NOT NULL,
  severity VARCHAR(16) NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  details JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. PAYMENTS, DOUBLE-ENTRY LEDGER, WEBHOOK IDEMPOTENCY & OUTBOX
CREATE TABLE payments (
  id UUID PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES bookings(id),
  idempotency_key VARCHAR(80) UNIQUE NOT NULL,
  gateway_name VARCHAR(24) NOT NULL,
  gateway_order_id VARCHAR(120) UNIQUE,
  gateway_payment_id VARCHAR(120),
  payment_type VARCHAR(24) NOT NULL CHECK (
    payment_type IN ('INITIAL', 'EXTENSION', 'OVERSTAY', 'REFUND')
  ),
  amount_minor INTEGER NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (
    status IN ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE processed_webhooks (
  id UUID PRIMARY KEY,
  gateway_name VARCHAR(24) NOT NULL,
  gateway_event_id VARCHAR(120) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (gateway_name, gateway_event_id)
);

CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY,
  transaction_group_id UUID NOT NULL,
  booking_id UUID REFERENCES bookings(id),
  society_id UUID REFERENCES societies(id),
  beneficiary_user_id UUID REFERENCES users(id),
  account_code VARCHAR(40) NOT NULL,
  direction VARCHAR(8) NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ledger_tx_group ON ledger_entries (transaction_group_id);

CREATE TABLE domain_outbox (
  id UUID PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  aggregate_id UUID NOT NULL,
  payload JSONB NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'PROCESSING', 'SENT', 'DEAD_LETTER')
  ),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(64) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
