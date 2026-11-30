// Canonical Local Store with Exclusion Constraint & Redis-style Hold/Rate-Limit Semantics
// Mirrors the exact PostgreSQL + PostGIS + Redis contract from PRD Sections 8.4 & 9.2

import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ACTIVE_BOOKING_STATUSES,
  DomainError,
  ErrorCode,
} from '../../../../packages/shared-types/src/index.ts';
import type {
  BookingRecord,
  DomainOutboxRecord,
  GateSecurityAlertRecord,
  GateSessionRecord,
  LedgerEntryRecord,
  NotificationRecord,
  ParkingSlotRecord,
  ParkingZoneRecord,
  PaymentRecord,
  SlotAvailabilityRuleRecord,
  SlotBlackoutRecord,
  SocietyGateRecord,
  SocietyMembershipRecord,
  SocietyRecord,
  UserRecord,
  VehicleRecord,
  VisitorPassRecord,
} from './types.ts';

export function hashSecret(secret: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(secret, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = scryptSync(secret, salt, 32);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

export interface OtpChallenge {
  phone_e164: string;
  otp_code: string;
  expires_at: number;
  failed_attempts: number;
}

export interface RefreshTokenSession {
  token_hash: string;
  family_id: string;
  user_id: string;
  revoked: boolean;
  expires_at: number;
}

export class PlatformStore {
  public users = new Map<string, UserRecord>();
  public vehicles = new Map<string, VehicleRecord>();
  public societies = new Map<string, SocietyRecord>();
  public memberships = new Map<string, SocietyMembershipRecord>();
  public gates = new Map<string, SocietyGateRecord>();
  public zones = new Map<string, ParkingZoneRecord>();
  public slots = new Map<string, ParkingSlotRecord>();
  public availabilityRules = new Map<string, SlotAvailabilityRuleRecord>();
  public blackouts = new Map<string, SlotBlackoutRecord>();
  public bookings = new Map<string, BookingRecord>();
  public visitorPasses = new Map<string, VisitorPassRecord>();
  public gateSessions = new Map<string, GateSessionRecord>();
  public securityAlerts = new Map<string, GateSecurityAlertRecord>();
  public payments = new Map<string, PaymentRecord>();
  public processedWebhooks = new Set<string>(); // `${gateway_name}:${gateway_event_id}`
  public processedOfflineEvents = new Set<string>(); // client_event_id
  public ledgerEntries: LedgerEntryRecord[] = [];
  public outbox: DomainOutboxRecord[] = [];
  public notifications = new Map<string, NotificationRecord>();

  // Redis-equivalent ephemeral maps
  public otpChallenges = new Map<string, OtpChallenge>();
  public otpRequestLog = new Map<string, number[]>(); // phone -> timestamps
  public refreshTokens = new Map<string, RefreshTokenSession>();
  public slotLocks = new Set<string>(); // lock:slot:{slot_id}

  /**
   * Enforces PostgreSQL `no_overlapping_active_bookings` GiST Exclusion Constraint atomically.
   * Rejects overlapping [effective_start, effective_end) windows for any active booking status.
   */
  public insertBookingWithExclusionLock(booking: BookingRecord, nowMs = Date.now()): void {
    // Expire stale holds on this slot before checking overlap
    for (const existing of this.bookings.values()) {
      if (
        existing.slot_id === booking.slot_id &&
        existing.status === 'PENDING_PAYMENT' &&
        existing.hold_expires_at &&
        new Date(existing.hold_expires_at).getTime() <= nowMs
      ) {
        existing.status = 'EXPIRED_HOLD';
      }
    }

    if (this.slotLocks.has(booking.slot_id)) {
      throw new DomainError(
        ErrorCode.ERR_SLOT_UNAVAILABLE,
        'Selected parking slot is currently being reserved by another commuter.',
        { slot_id: booking.slot_id },
      );
    }

    this.slotLocks.add(booking.slot_id);
    try {
      const reqStart = new Date(booking.effective_start).getTime();
      const reqEnd = new Date(booking.effective_end).getTime();

      for (const existing of this.bookings.values()) {
        if (existing.slot_id !== booking.slot_id) continue;
        if (!ACTIVE_BOOKING_STATUSES.includes(existing.status)) continue;

        const exStart = new Date(existing.effective_start).getTime();
        const exEnd = new Date(existing.effective_end).getTime();
        // Half-open interval overlap check: [a, b) && [c, d) <=> a < d && c < b
        if (reqStart < exEnd && exStart < reqEnd) {
          throw new DomainError(
            ErrorCode.ERR_SLOT_UNAVAILABLE,
            'Selected parking slot is no longer available for the requested time window.',
            { slot_id: booking.slot_id, conflicting_booking_id: existing.id },
          );
        }
      }

      this.bookings.set(booking.id, booking);
    } finally {
      this.slotLocks.delete(booking.slot_id);
    }
  }
}
