// Society, Gates, Zones, Slots, Approvals & Availability Service (PRD Section 5.2 & 10.3.B)

import { randomUUID } from 'node:crypto';
import {
  ACTIVE_BOOKING_STATUSES,
  CancellationPolicy,
  DomainError,
  ErrorCode,
  GlobalRole,
  KybStatus,
  MembershipVerificationStatus,
  SlotApprovalStatus,
  SlotOccupancyState,
  SlotOwnershipType,
  SocietyRole,
  type GateType,
  type SocietyType,
  type VehicleType,
} from '../../../../../packages/shared-types/src/index.ts';
import { PlatformStore } from '../../db/store.ts';
import type {
  ParkingSlotRecord,
  ParkingZoneRecord,
  SlotAvailabilityRuleRecord,
  SlotBlackoutRecord,
  SocietyGateRecord,
  SocietyRecord,
} from '../../db/types.ts';
import type { AuthTokenPayload } from '../auth/jwt.ts';
import { requireGlobalRoles, requireSocietyTenant } from '../auth/rbac.ts';

export class SocietiesService {
  private readonly store: PlatformStore;

  constructor(store: PlatformStore) {
    this.store = store;
  }

  public createSociety(
    auth: AuthTokenPayload,
    input: {
      name: string;
      slug: string;
      society_type: SocietyType;
      address_line1: string;
      city: string;
      postal_code: string;
      lat: number;
      lng: number;
      timezone?: string;
      gst_tax_id?: string;
      cancellation_policy?: CancellationPolicy;
    },
  ): SocietyRecord {
    const slugExists = Array.from(this.store.societies.values()).some(
      (s) => s.slug === input.slug,
    );
    if (slugExists) {
      throw new DomainError(ErrorCode.ERR_DUPLICATE_RESOURCE, 'Society slug already exists.');
    }

    const society: SocietyRecord = {
      id: randomUUID(),
      name: input.name.trim(),
      slug: input.slug.trim(),
      society_type: input.society_type,
      address_line1: input.address_line1.trim(),
      city: input.city.trim(),
      postal_code: input.postal_code.trim(),
      timezone: input.timezone ?? 'Asia/Kolkata',
      lat: input.lat,
      lng: input.lng,
      kyb_status: KybStatus.PENDING_VERIFICATION, // FR03.1: invisible until Platform Admin activates
      cancellation_policy: input.cancellation_policy ?? CancellationPolicy.FLEXIBLE,
      platform_commission_bps: 1500,
      resident_share_bps: 8000,
      turnaround_buffer_min: 15,
      early_entry_grace_min: 15,
      exit_grace_min: 15,
      gst_tax_id: input.gst_tax_id ?? null,
      created_at: new Date().toISOString(),
    };

    this.store.societies.set(society.id, society);

    // Assign creator as Society Admin
    const membershipId = randomUUID();
    this.store.memberships.set(membershipId, {
      id: membershipId,
      society_id: society.id,
      user_id: auth.sub,
      role: SocietyRole.SOCIETY_ADMIN,
      unit_number: null,
      guard_code: null,
      guard_pin_hash: null,
      guard_device_fingerprint: null,
      verification_status: MembershipVerificationStatus.APPROVED,
    });

    return society;
  }

  public verifySocietyKyb(
    auth: AuthTokenPayload,
    societyId: string,
    input: { decision: 'ACTIVE' | 'REJECTED'; commission_bps?: number; notes?: string },
  ): SocietyRecord {
    requireGlobalRoles(auth, [GlobalRole.PLATFORM_ADMIN]);
    const society = this.store.societies.get(societyId);
    if (!society) {
      throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Society not found.');
    }

    society.kyb_status = input.decision === 'ACTIVE' ? KybStatus.ACTIVE : KybStatus.REJECTED;
    if (input.commission_bps !== undefined) {
      society.platform_commission_bps = input.commission_bps;
    }
    return society;
  }

  public createGate(
    auth: AuthTokenPayload,
    societyId: string,
    input: { name: string; gate_type: GateType; lat: number; lng: number },
  ): SocietyGateRecord {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN]);
    const gate: SocietyGateRecord = {
      id: randomUUID(),
      society_id: societyId,
      name: input.name.trim(),
      gate_type: input.gate_type,
      lat: input.lat,
      lng: input.lng,
      is_active: true,
    };
    this.store.gates.set(gate.id, gate);
    return gate;
  }

  public createZone(
    auth: AuthTokenPayload,
    societyId: string,
    input: {
      name: string;
      level_label?: string;
      entry_instructions?: string;
      allowed_gate_ids: string[];
    },
  ): ParkingZoneRecord {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN]);
    const zone: ParkingZoneRecord = {
      id: randomUUID(),
      society_id: societyId,
      name: input.name.trim(),
      level_label: input.level_label ?? null,
      entry_instructions: input.entry_instructions ?? null,
      allowed_gate_ids: input.allowed_gate_ids,
    };
    this.store.zones.set(zone.id, zone);
    return zone;
  }

  public createSlot(
    auth: AuthTokenPayload,
    societyId: string,
    input: {
      zone_id: string;
      slot_code: string;
      allowed_vehicle_types: VehicleType[];
      is_covered?: boolean;
      has_ev_charging?: boolean;
      hourly_rate_minor: number;
      daily_cap_minor?: number | null;
      overstay_hourly_rate_minor?: number;
      min_duration_min?: number;
      increment_min?: number;
    },
  ): ParkingSlotRecord {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN, SocietyRole.RESIDENT]);

    const membership = auth.memberships.find((m) => m.society_id === societyId);
    const isAdmin =
      auth.roles.includes(GlobalRole.PLATFORM_ADMIN) ||
      membership?.role === SocietyRole.SOCIETY_ADMIN;

    const duplicate = Array.from(this.store.slots.values()).find(
      (s) => s.society_id === societyId && s.slot_code === input.slot_code.trim().toUpperCase(),
    );
    if (duplicate) {
      throw new DomainError(
        ErrorCode.ERR_DUPLICATE_RESOURCE,
        `Slot ${input.slot_code} already exists in this society.`,
      );
    }

    const slot: ParkingSlotRecord = {
      id: randomUUID(),
      society_id: societyId,
      zone_id: input.zone_id,
      owner_user_id: isAdmin ? null : auth.sub,
      ownership_type: isAdmin ? SlotOwnershipType.SOCIETY_COMMON : SlotOwnershipType.RESIDENT_OWNED,
      slot_code: input.slot_code.trim().toUpperCase(),
      allowed_vehicle_types: input.allowed_vehicle_types,
      is_covered: input.is_covered ?? true,
      has_ev_charging: input.has_ev_charging ?? false,
      hourly_rate_minor: input.hourly_rate_minor,
      daily_cap_minor: input.daily_cap_minor ?? null,
      overstay_hourly_rate_minor:
        input.overstay_hourly_rate_minor ?? Math.round(input.hourly_rate_minor * 1.5),
      min_duration_min: input.min_duration_min ?? 60,
      increment_min: input.increment_min ?? 30,
      // FR04.1: Resident-submitted slots default to PENDING_APPROVAL until Society Admin approves
      approval_status: isAdmin ? SlotApprovalStatus.ACTIVE : SlotApprovalStatus.PENDING_APPROVAL,
      rejection_reason: null,
      is_paused: false,
      occupancy_state: SlotOccupancyState.AVAILABLE,
      created_at: new Date().toISOString(),
    };

    this.store.slots.set(slot.id, slot);
    return slot;
  }

  public approveSlot(
    auth: AuthTokenPayload,
    societyId: string,
    slotId: string,
    input: { decision: 'ACTIVE' | 'REJECTED'; rejection_reason?: string },
  ): ParkingSlotRecord {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN]);

    const slot = this.store.slots.get(slotId);
    if (!slot || slot.society_id !== societyId) {
      throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Parking slot not found in this society.');
    }

    if (input.decision === 'REJECTED' && !input.rejection_reason?.trim()) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        'A rejection reason is required when rejecting a resident parking slot.',
      );
    }

    slot.approval_status =
      input.decision === 'ACTIVE' ? SlotApprovalStatus.ACTIVE : SlotApprovalStatus.REJECTED;
    slot.rejection_reason = input.rejection_reason?.trim() ?? null;
    return slot;
  }

  public replaceAvailabilityRules(
    auth: AuthTokenPayload,
    slotId: string,
    rules: Array<{ day_of_week: number; start_local_time: string; end_local_time: string }>,
  ): SlotAvailabilityRuleRecord[] {
    const slot = this.store.slots.get(slotId);
    if (!slot) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Parking slot not found.');

    const isOwner = slot.owner_user_id === auth.sub;
    if (!isOwner) {
      requireSocietyTenant(auth, slot.society_id, [SocietyRole.SOCIETY_ADMIN]);
    }

    // Remove previous rules for this slot
    for (const [id, rule] of this.store.availabilityRules.entries()) {
      if (rule.slot_id === slotId) this.store.availabilityRules.delete(id);
    }

    const created: SlotAvailabilityRuleRecord[] = [];
    for (const r of rules) {
      if (r.day_of_week < 0 || r.day_of_week > 6 || r.end_local_time <= r.start_local_time) {
        throw new DomainError(ErrorCode.ERR_VALIDATION_FAILED, 'Invalid availability rule time window.');
      }
      const record: SlotAvailabilityRuleRecord = {
        id: randomUUID(),
        slot_id: slotId,
        day_of_week: r.day_of_week,
        start_local_time: r.start_local_time,
        end_local_time: r.end_local_time,
      };
      this.store.availabilityRules.set(record.id, record);
      created.push(record);
    }
    return created;
  }

  public addBlackout(
    auth: AuthTokenPayload,
    slotId: string,
    input: { blackout_start: string; blackout_end: string; reason?: string },
  ): SlotBlackoutRecord {
    const slot = this.store.slots.get(slotId);
    if (!slot) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Parking slot not found.');

    const isOwner = slot.owner_user_id === auth.sub;
    if (!isOwner) {
      requireSocietyTenant(auth, slot.society_id, [SocietyRole.SOCIETY_ADMIN]);
    }

    const bStart = new Date(input.blackout_start).getTime();
    const bEnd = new Date(input.blackout_end).getTime();
    if (bEnd <= bStart) {
      throw new DomainError(ErrorCode.ERR_VALIDATION_FAILED, 'blackout_end must be after blackout_start.');
    }

    // EC-11: Reject blackout if an active booking overlaps
    for (const booking of this.store.bookings.values()) {
      if (booking.slot_id !== slotId) continue;
      if (!ACTIVE_BOOKING_STATUSES.includes(booking.status)) continue;
      const exStart = new Date(booking.start_time).getTime();
      const exEnd = new Date(booking.end_time).getTime();
      if (bStart < exEnd && exStart < bEnd) {
        throw new DomainError(
          ErrorCode.ERR_EXISTING_BOOKINGS,
          'Cannot add blackout window while confirmed bookings exist. Request Admin Reallocation instead.',
          { booking_id: booking.id },
        );
      }
    }

    const blackout: SlotBlackoutRecord = {
      id: randomUUID(),
      slot_id: slotId,
      blackout_start: input.blackout_start,
      blackout_end: input.blackout_end,
      reason: input.reason?.trim() ?? null,
    };
    this.store.blackouts.set(blackout.id, blackout);
    return blackout;
  }

  public listSocietyBookings(auth: AuthTokenPayload, societyId: string) {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN]);
    return Array.from(this.store.bookings.values()).filter((b) => b.society_id === societyId);
  }
}
