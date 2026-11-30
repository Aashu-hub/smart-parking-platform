// Canonical Entity Interfaces matching PostgreSQL Schema (PRD Section 9.2)

import type {
  AlertSeverity,
  BookingStatus,
  CancellationPolicy,
  GateSyncSource,
  GateType,
  GlobalRole,
  KybStatus,
  LedgerAccountCode,
  LedgerDirection,
  MembershipVerificationStatus,
  OutboxStatus,
  PaymentStatus,
  PaymentType,
  SlotApprovalStatus,
  SlotOccupancyState,
  SlotOwnershipType,
  SocietyRole,
  SocietyType,
  VehicleType,
  VisitorPassStatus,
} from '../../../../packages/shared-types/src/index.ts';

export interface UserRecord {
  id: string;
  phone_e164: string | null;
  email: string | null;
  full_name: string;
  password_hash: string | null;
  global_roles: GlobalRole[];
  is_active: boolean;
  overdue_balance_minor: number;
  created_at: string;
  updated_at: string;
}

export interface VehicleRecord {
  id: string;
  user_id: string;
  plate_raw: string;
  plate_normalized: string;
  vehicle_type: VehicleType;
  make_model: string | null;
  is_default: boolean;
  created_at: string;
}

export interface SocietyRecord {
  id: string;
  name: string;
  slug: string;
  society_type: SocietyType;
  address_line1: string;
  city: string;
  postal_code: string;
  timezone: string;
  lat: number;
  lng: number;
  kyb_status: KybStatus;
  cancellation_policy: CancellationPolicy;
  platform_commission_bps: number;
  resident_share_bps: number;
  turnaround_buffer_min: number;
  early_entry_grace_min: number;
  exit_grace_min: number;
  gst_tax_id: string | null;
  created_at: string;
}

export interface SocietyMembershipRecord {
  id: string;
  society_id: string;
  user_id: string;
  role: SocietyRole;
  unit_number: string | null;
  guard_code: string | null;
  guard_pin_hash: string | null;
  guard_device_fingerprint: string | null;
  verification_status: MembershipVerificationStatus;
}

export interface SocietyGateRecord {
  id: string;
  society_id: string;
  name: string;
  gate_type: GateType;
  lat: number;
  lng: number;
  is_active: boolean;
}

export interface ParkingZoneRecord {
  id: string;
  society_id: string;
  name: string;
  level_label: string | null;
  entry_instructions: string | null;
  allowed_gate_ids: string[];
}

export interface ParkingSlotRecord {
  id: string;
  society_id: string;
  zone_id: string;
  owner_user_id: string | null;
  ownership_type: SlotOwnershipType;
  slot_code: string;
  allowed_vehicle_types: VehicleType[];
  is_covered: boolean;
  has_ev_charging: boolean;
  hourly_rate_minor: number;
  daily_cap_minor: number | null;
  overstay_hourly_rate_minor: number;
  min_duration_min: number;
  increment_min: number;
  approval_status: SlotApprovalStatus;
  rejection_reason: string | null;
  is_paused: boolean;
  occupancy_state: SlotOccupancyState;
  created_at: string;
}

export interface SlotAvailabilityRuleRecord {
  id: string;
  slot_id: string;
  day_of_week: number; // 0=Sun..6=Sat
  start_local_time: string; // HH:MM
  end_local_time: string; // HH:MM
}

export interface SlotBlackoutRecord {
  id: string;
  slot_id: string;
  blackout_start: string;
  blackout_end: string;
  reason: string | null;
}

export interface BookingRecord {
  id: string;
  booking_ref: string;
  society_id: string;
  slot_id: string;
  commuter_id: string;
  vehicle_id: string;
  vehicle_plate_snapshot: string;
  start_time: string;
  end_time: string;
  effective_start: string;
  effective_end: string;
  status: BookingStatus;
  hold_expires_at: string | null;
  currency: string;
  base_amount_minor: number;
  platform_fee_minor: number;
  tax_amount_minor: number;
  total_amount_minor: number;
  cancellation_reason: string | null;
  created_at: string;
}

export interface VisitorPassRecord {
  id: string;
  booking_id: string;
  society_id: string;
  gate_code: string;
  qr_payload: string;
  signature: string;
  key_id: string;
  nonce: string;
  valid_from: string;
  valid_until: string;
  status: VisitorPassStatus;
  used_at: string | null;
}

export interface GateSessionRecord {
  id: string;
  booking_id: string;
  pass_id: string;
  society_id: string;
  entry_gate_id: string;
  entry_guard_id: string;
  checked_in_at: string;
  plate_verified: boolean;
  observed_plate: string | null;
  exit_gate_id: string | null;
  exit_guard_id: string | null;
  checked_out_at: string | null;
  overstay_minutes: number;
  overstay_fee_minor: number;
  sync_source: GateSyncSource;
}

export interface GateSecurityAlertRecord {
  id: string;
  society_id: string;
  gate_id: string | null;
  guard_id: string | null;
  alert_type: string;
  severity: AlertSeverity;
  details: Record<string, unknown>;
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  booking_id: string;
  idempotency_key: string;
  gateway_name: string;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  payment_type: PaymentType;
  amount_minor: number;
  status: PaymentStatus;
  created_at: string;
}

export interface LedgerEntryRecord {
  id: string;
  transaction_group_id: string;
  booking_id: string | null;
  society_id: string | null;
  beneficiary_user_id: string | null;
  account_code: LedgerAccountCode;
  direction: LedgerDirection;
  amount_minor: number;
  created_at: string;
}

export interface DomainOutboxRecord {
  id: string;
  event_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  next_retry_at: string;
  created_at: string;
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  event_type: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}
