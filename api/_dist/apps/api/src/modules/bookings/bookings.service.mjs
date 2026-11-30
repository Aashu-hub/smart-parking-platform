// Bookings, Holds, Extensions & Cancellations Service (PRD Section 5.4, 6.2 & 10.3.D)

import { randomInt, randomUUID } from 'node:crypto';
import {
  ACTIVE_BOOKING_STATUSES,
  BookingStatus,
  CancellationPolicy,
  DomainError,
  ErrorCode,
  GlobalRole,
  KybStatus,
  OutboxStatus,
  PaymentStatus,
  PaymentType,
  SlotApprovalStatus,
  SocietyRole,
  VisitorPassStatus,
  assertBookingTransition,
  assertPassTransition,
} from '../../../../../packages/shared-types/src/index.mjs';
import {
  calculateBookingQuote,
  calculateCancellationRefund,
} from '../../../../../packages/pricing-engine/src/index.mjs';
import { PlatformStore } from '../../db/store.mjs';
                                                       
                                                       
import { requireSocietyTenant } from '../auth/rbac.mjs';

const HOLD_TTL_MS = 300 * 1000; // 300 seconds (5 minutes)
const MAX_ACTIVE_HOLDS_PER_USER = 2; // EC-18 bot protection

export class BookingsService {
                   store               ;

  constructor(store               ) {
    this.store = store;
  }

          generateBookingRef()         {
    const now = new Date();
    const ymd = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    return `SP-${ymd}-${randomInt(1000, 9999)}`;
  }

         createHold(
    auth                  ,
    input   
                      
                         
                         
                       
                          
     ,
    nowMs = Date.now(),
  ) {
    const user = this.store.users.get(auth.sub);
    if (!user) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'User not found.');

    // EC-09: Block new bookings if commuter has unpaid overdue balance
    if (user.overdue_balance_minor > 0) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        'Please settle your overdue parking balance before creating a new booking.',
        { overdue_balance_minor: user.overdue_balance_minor },
      );
    }

    // EC-18: Max 2 active PENDING_PAYMENT holds per user
    let activeUserHolds = 0;
    for (const b of this.store.bookings.values()) {
      if (
        b.commuter_id === auth.sub &&
        b.status === BookingStatus.PENDING_PAYMENT &&
        b.hold_expires_at &&
        new Date(b.hold_expires_at).getTime() > nowMs
      ) {
        activeUserHolds += 1;
      }
    }
    if (activeUserHolds >= MAX_ACTIVE_HOLDS_PER_USER) {
      throw new DomainError(
        ErrorCode.ERR_HOLD_LIMIT_EXCEEDED,
        'You already have 2 active unpaid slot holds. Please complete or cancel them first.',
      );
    }

    const slot = this.store.slots.get(input.slot_id);
    if (!slot || slot.approval_status !== SlotApprovalStatus.ACTIVE || slot.is_paused) {
      throw new DomainError(ErrorCode.ERR_SLOT_UNAVAILABLE, 'Parking slot is not available.');
    }

    const society = this.store.societies.get(slot.society_id);
    if (!society || society.kyb_status !== KybStatus.ACTIVE) {
      throw new DomainError(ErrorCode.ERR_SLOT_UNAVAILABLE, 'Society is not active.');
    }

    const vehicle = this.store.vehicles.get(input.vehicle_id);
    if (!vehicle || vehicle.user_id !== auth.sub) {
      throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Vehicle not found in your garage.');
    }
    if (!slot.allowed_vehicle_types.includes(vehicle.vehicle_type)) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        `Slot ${slot.slot_code} does not allow ${vehicle.vehicle_type} vehicles.`,
      );
    }

    const startTime = new Date(input.start_time);
    const endTime = new Date(input.end_time);
    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime()) || endTime <= startTime) {
      throw new DomainError(ErrorCode.ERR_VALIDATION_FAILED, 'Invalid start_time or end_time.');
    }

    const durationMin = Math.ceil((endTime.getTime() - startTime.getTime()) / 60_000);
    if (durationMin < slot.min_duration_min) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        `Minimum booking duration for this slot is ${slot.min_duration_min} minutes.`,
      );
    }

    const maxLeadMs = 30 * 24 * 60 * 60 * 1000;
    if (startTime.getTime() > nowMs + maxLeadMs) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        'Bookings cannot be made more than 30 days in advance.',
      );
    }

    const promoDiscountMinor = input.promo_code?.trim().toUpperCase() === 'FIRST50' ? 5000 : 0;
    const quote = calculateBookingQuote({
      startTime,
      endTime,
      hourlyRateMinor: slot.hourly_rate_minor,
      dailyCapMinor: slot.daily_cap_minor,
      minDurationMin: slot.min_duration_min,
      incrementMin: slot.increment_min,
      promoDiscountMinor,
    });

    const bufferMs = society.turnaround_buffer_min * 60_000;
    const booking                = {
      id: randomUUID(),
      booking_ref: this.generateBookingRef(),
      society_id: society.id,
      slot_id: slot.id,
      commuter_id: auth.sub,
      vehicle_id: vehicle.id,
      vehicle_plate_snapshot: vehicle.plate_normalized,
      start_time: startTime.toISOString(),
      end_time: endTime.toISOString(),
      effective_start: new Date(startTime.getTime() - bufferMs).toISOString(),
      effective_end: new Date(endTime.getTime() + bufferMs).toISOString(),
      status: BookingStatus.PENDING_PAYMENT,
      hold_expires_at: new Date(nowMs + HOLD_TTL_MS).toISOString(),
      currency: quote.currency,
      base_amount_minor: quote.base_amount_minor,
      platform_fee_minor: quote.platform_fee_minor,
      tax_amount_minor: quote.tax_amount_minor,
      total_amount_minor: quote.total_amount_minor,
      cancellation_reason: null,
      created_at: new Date(nowMs).toISOString(),
    };

    // Atomic two-layer exclusion lock (PRD Section 8.4.1)
    this.store.insertBookingWithExclusionLock(booking, nowMs);

    return {
      booking_id: booking.id,
      booking_ref: booking.booking_ref,
      status: booking.status,
      hold_expires_at: booking.hold_expires_at,
      pricing_breakdown: quote,
    };
  }

         getBooking(auth                  , bookingId        ) {
    const booking = this.store.bookings.get(bookingId);
    if (!booking) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Booking not found.');

    const isOwner = booking.commuter_id === auth.sub;
    if (!isOwner) {
      requireSocietyTenant(auth, booking.society_id, [SocietyRole.SOCIETY_ADMIN]);
    }

    const pass = Array.from(this.store.visitorPasses.values()).find(
      (p) => p.booking_id === booking.id,
    );
    const gateSession = Array.from(this.store.gateSessions.values()).find(
      (s) => s.booking_id === booking.id,
    );

    return { booking, visitor_pass: pass ?? null, gate_session: gateSession ?? null };
  }

         cancelBooking(
    auth                  ,
    bookingId        ,
    input                                             = {},
    nowMs = Date.now(),
  ) {
    const booking = this.store.bookings.get(bookingId);
    if (!booking) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Booking not found.');

    const isOwner = booking.commuter_id === auth.sub;
    const isPlatformAdmin = auth.roles.includes(GlobalRole.PLATFORM_ADMIN);
    if (!isOwner && !isPlatformAdmin) {
      requireSocietyTenant(auth, booking.society_id, [SocietyRole.SOCIETY_ADMIN]);
    }

    assertBookingTransition(booking.status, BookingStatus.CANCELLED);

    const society = this.store.societies.get(booking.society_id) ;
    const slot = this.store.slots.get(booking.slot_id) ;

    const effectivePolicy =
      input.admin_fault && !isOwner ? CancellationPolicy.ADMIN_FAULT : society.cancellation_policy;

    const refund = calculateCancellationRefund({
      policy: effectivePolicy,
      bookingStatus: booking.status,
      startTime: new Date(booking.start_time),
      cancelledAt: new Date(nowMs),
      totalAmountMinor: booking.total_amount_minor,
      baseAmountMinor: booking.base_amount_minor,
      platformFeeMinor: booking.platform_fee_minor,
      taxAmountMinor: booking.tax_amount_minor,
      platformCommissionBps: society.platform_commission_bps,
      residentShareBps: society.resident_share_bps,
      ownershipType: slot.ownership_type,
    });

    booking.status = BookingStatus.CANCELLED;
    booking.cancellation_reason = input.reason ?? 'Cancelled by user';

    // Revoke any active QR pass
    const pass = Array.from(this.store.visitorPasses.values()).find(
      (p) => p.booking_id === booking.id,
    );
    if (pass && pass.status === VisitorPassStatus.ACTIVE) {
      assertPassTransition(pass.status, VisitorPassStatus.REVOKED);
      pass.status = VisitorPassStatus.REVOKED;
    }

    // Write balanced refund reversal ledger entries + refund payment
    if (refund.refund_amount_minor > 0) {
      const txGroupId = randomUUID();
      const nowIso = new Date(nowMs).toISOString();
      for (const draft of refund.reversal_entries) {
        this.store.ledgerEntries.push({
          id: randomUUID(),
          transaction_group_id: txGroupId,
          booking_id: booking.id,
          society_id: society.id,
          beneficiary_user_id: slot.owner_user_id,
          account_code: draft.account_code,
          direction: draft.direction,
          amount_minor: draft.amount_minor,
          created_at: nowIso,
        });
      }

      const refundPaymentId = randomUUID();
      this.store.payments.set(refundPaymentId, {
        id: refundPaymentId,
        booking_id: booking.id,
        idempotency_key: `refund:${booking.id}`,
        gateway_name: process.env.PAYMENT_PROVIDER || 'razorpay',
        gateway_order_id: `rfnd_${booking.booking_ref}`,
        gateway_payment_id: `rfnd_pay_${randomInt(100000, 999999)}`,
        payment_type: PaymentType.REFUND,
        amount_minor: refund.refund_amount_minor,
        status: PaymentStatus.REFUNDED,
        created_at: nowIso,
      });
    }

    this.store.outbox.push({
      id: randomUUID(),
      event_type: 'BOOKING_CANCELLED',
      aggregate_id: booking.id,
      payload: {
        booking_id: booking.id,
        society_id: booking.society_id,
        refund_amount_minor: refund.refund_amount_minor,
        refund_pct: refund.refund_pct,
      },
      status: OutboxStatus.PENDING,
      attempts: 0,
      next_retry_at: new Date(nowMs).toISOString(),
      created_at: new Date(nowMs).toISOString(),
    });

    return {
      booking_id: booking.id,
      status: booking.status,
      refund_pct: refund.refund_pct,
      refund_amount_minor: refund.refund_amount_minor,
      courtesy_credit_eligible: refund.courtesy_credit_eligible,
    };
  }

         extendBooking(
    auth                  ,
    bookingId        ,
    newEndTimeIso        ,
  ) {
    const booking = this.store.bookings.get(bookingId);
    if (!booking) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Booking not found.');
    if (booking.commuter_id !== auth.sub) {
      throw new DomainError(ErrorCode.ERR_FORBIDDEN_ROLE, 'Only the booking owner can extend.');
    }
    if (booking.status !== BookingStatus.CONFIRMED && booking.status !== BookingStatus.CHECKED_IN) {
      throw new DomainError(
        ErrorCode.ERR_INVALID_STATE_TRANSITION,
        'Only confirmed or checked-in bookings can be extended.',
      );
    }

    const currentEnd = new Date(booking.end_time);
    const newEnd = new Date(newEndTimeIso);
    const extensionMin = Math.ceil((newEnd.getTime() - currentEnd.getTime()) / 60_000);
    if (extensionMin < 30 || extensionMin > 240) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        'Extensions must be between 30 minutes and 4 hours.',
      );
    }

    const society = this.store.societies.get(booking.society_id) ;
    const slot = this.store.slots.get(booking.slot_id) ;
    const bufferMs = society.turnaround_buffer_min * 60_000;
    const newEffEndMs = newEnd.getTime() + bufferMs;

    // EC-10: Verify no other active booking starts inside the extension window
    for (const other of this.store.bookings.values()) {
      if (other.id === booking.id || other.slot_id !== booking.slot_id) continue;
      if (!ACTIVE_BOOKING_STATUSES.includes(other.status)) continue;
      const otherStart = new Date(other.effective_start).getTime();
      if (otherStart < newEffEndMs && otherStart >= currentEnd.getTime()) {
        throw new DomainError(
          ErrorCode.ERR_EXTENSION_CONFLICT,
          'Another booking starts soon on this slot; extension not available.',
          { next_booking_start: other.start_time },
        );
      }
    }

    const extensionQuote = calculateBookingQuote({
      startTime: currentEnd,
      endTime: newEnd,
      hourlyRateMinor: slot.hourly_rate_minor,
      minDurationMin: 30,
      incrementMin: slot.increment_min,
    });

    booking.end_time = newEnd.toISOString();
    booking.effective_end = new Date(newEffEndMs).toISOString();
    booking.base_amount_minor += extensionQuote.base_amount_minor;
    booking.platform_fee_minor += extensionQuote.platform_fee_minor;
    booking.tax_amount_minor += extensionQuote.tax_amount_minor;
    booking.total_amount_minor += extensionQuote.total_amount_minor;

    // Update active QR pass valid_until
    const pass = Array.from(this.store.visitorPasses.values()).find(
      (p) => p.booking_id === booking.id,
    );
    if (pass) {
      pass.valid_until = newEnd.toISOString();
    }

    return {
      booking_id: booking.id,
      new_end_time: booking.end_time,
      extension_quote: extensionQuote,
    };
  }
}
