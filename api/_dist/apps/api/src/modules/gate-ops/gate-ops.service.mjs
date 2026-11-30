// Gate Operations: Entry/Exit Sessions, Overstay Cron & Offline Sync (PRD Section 5.6 & 10.3.E)

import { randomUUID } from 'node:crypto';
import {
  AlertSeverity,
  BookingStatus,
  DomainError,
  ErrorCode,
  GateSyncSource,
  OutboxStatus,
  SlotOccupancyState,
  SocietyRole,
  VisitorPassStatus,
  assertBookingTransition,
  assertPassTransition,
  formatVisitorDisplayName,
} from '../../../../../packages/shared-types/src/index.mjs';
import { calculateOverstayFee } from '../../../../../packages/pricing-engine/src/index.mjs';
                                                                                  
import { PlatformStore } from '../../db/store.mjs';
                                                           
                                                       
import { requireSocietyTenant } from '../auth/rbac.mjs';

                                   
                          
                                       
                  
                  
                      
                           
                          
 

export class GateOpsService {
                   store               ;
                   qrKeyPair           ;

  constructor(store               , qrKeyPair           ) {
    this.store = store;
    this.qrKeyPair = qrKeyPair;
  }

  /**
   * Returns Expected Arrivals, Currently Inside vehicles, Recent Alerts, and 12h Offline Sync Bundle.
   * Enforces strict PII minimization (AI-DIR-06): never exposes raw commuter phone or email.
   */
         getExpectedArrivals(auth                  , societyId        , nowMs = Date.now()) {
    requireSocietyTenant(auth, societyId, [
      SocietyRole.SECURITY_GUARD,
      SocietyRole.SOCIETY_ADMIN,
    ]);

    const next12hMs = nowMs + 12 * 60 * 60 * 1000;
    const expected                                 = [];
    const inside                                 = [];
    const offlinePasses                                 = [];

    for (const booking of this.store.bookings.values()) {
      if (booking.society_id !== societyId) continue;
      const slot = this.store.slots.get(booking.slot_id) ;
      const zone = this.store.zones.get(slot.zone_id) ;
      const commuter = this.store.users.get(booking.commuter_id) ;
      const vehicle = this.store.vehicles.get(booking.vehicle_id);
      const pass = Array.from(this.store.visitorPasses.values()).find(
        (p) => p.booking_id === booking.id,
      );
      const session = Array.from(this.store.gateSessions.values()).find(
        (s) => s.booking_id === booking.id,
      );

      const summary = {
        booking_id: booking.id,
        booking_ref: booking.booking_ref,
        pass_id: pass?.id ?? null,
        gate_code: pass?.gate_code ?? null,
        visitor_display_name: formatVisitorDisplayName(commuter.full_name),
        vehicle_plate: booking.vehicle_plate_snapshot,
        vehicle_type: vehicle?.vehicle_type ?? 'SEDAN',
        zone_name: zone.name,
        slot_code: slot.slot_code,
        start_time: booking.start_time,
        end_time: booking.end_time,
        status: booking.status,
        checked_in_at: session?.checked_in_at ?? null,
      };

      if (booking.status === BookingStatus.CONFIRMED) {
        expected.push(summary);
        if (pass && new Date(booking.start_time).getTime() <= next12hMs) {
          offlinePasses.push({
            pass_id: pass.id,
            gate_code: pass.gate_code,
            nonce: pass.nonce,
            valid_from: pass.valid_from,
            valid_until: pass.valid_until,
            status: pass.status,
            vehicle_plate: booking.vehicle_plate_snapshot,
            slot_code: slot.slot_code,
            visitor_display_name: formatVisitorDisplayName(commuter.full_name),
          });
        }
      } else if (
        booking.status === BookingStatus.CHECKED_IN ||
        booking.status === BookingStatus.OVERSTAYED
      ) {
        inside.push(summary);
      }
    }

    expected.sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));

    const recentAlerts = Array.from(this.store.securityAlerts.values())
      .filter((a) => a.society_id === societyId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 20);

    return {
      society_id: societyId,
      synced_at: new Date(nowMs).toISOString(),
      expected_next: expected,
      inside_now: inside,
      recent_alerts: recentAlerts,
      offline_bundle: {
        public_keys: { [this.qrKeyPair.kid]: this.qrKeyPair.publicKeyPem },
        passes: offlinePasses,
      },
    };
  }

         checkIn(
    auth                  ,
    input   
                      
                      
                               
                              
                                   
     ,
    occurredAtMs = Date.now(),
  )                    {
    const pass = this.store.visitorPasses.get(input.pass_id);
    if (!pass) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Visitor pass not found.');

    requireSocietyTenant(auth, pass.society_id, [
      SocietyRole.SECURITY_GUARD,
      SocietyRole.SOCIETY_ADMIN,
    ]);

    const gate = this.store.gates.get(input.gate_id);
    if (!gate || gate.society_id !== pass.society_id) {
      throw new DomainError(ErrorCode.ERR_PASS_WRONG_SOCIETY, 'Gate does not belong to this society.');
    }

    // Atomic single-entry replay protection
    if (
      pass.status === VisitorPassStatus.USED_FOR_ENTRY ||
      pass.status === VisitorPassStatus.CLOSED
    ) {
      const alertId = randomUUID();
      this.store.securityAlerts.set(alertId, {
        id: alertId,
        society_id: pass.society_id,
        gate_id: gate.id,
        guard_id: auth.sub,
        alert_type: 'DUPLICATE_QR_SCAN',
        severity: AlertSeverity.CRITICAL,
        details: { pass_id: pass.id, used_at: pass.used_at },
        created_at: new Date(occurredAtMs).toISOString(),
      });
      throw new DomainError(ErrorCode.ERR_PASS_ALREADY_USED, 'Visitor pass has already been used.');
    }

    const booking = this.store.bookings.get(pass.booking_id) ;
    const slot = this.store.slots.get(booking.slot_id) ;

    assertPassTransition(pass.status, VisitorPassStatus.USED_FOR_ENTRY);
    assertBookingTransition(booking.status, BookingStatus.CHECKED_IN);

    const occurredAtIso = new Date(occurredAtMs).toISOString();
    pass.status = VisitorPassStatus.USED_FOR_ENTRY;
    pass.used_at = occurredAtIso;
    booking.status = BookingStatus.CHECKED_IN;
    slot.occupancy_state = SlotOccupancyState.OCCUPIED;

    const session                    = {
      id: randomUUID(),
      booking_id: booking.id,
      pass_id: pass.id,
      society_id: pass.society_id,
      entry_gate_id: gate.id,
      entry_guard_id: auth.sub,
      checked_in_at: occurredAtIso,
      plate_verified: input.plate_verified ?? true,
      observed_plate: input.observed_plate ?? booking.vehicle_plate_snapshot,
      exit_gate_id: null,
      exit_guard_id: null,
      checked_out_at: null,
      overstay_minutes: 0,
      overstay_fee_minor: 0,
      sync_source: input.sync_source ?? GateSyncSource.ONLINE,
    };
    this.store.gateSessions.set(session.id, session);

    this.store.outbox.push({
      id: randomUUID(),
      event_type: 'VEHICLE_CHECKED_IN',
      aggregate_id: booking.id,
      payload: {
        booking_id: booking.id,
        society_id: booking.society_id,
        commuter_id: booking.commuter_id,
        resident_id: slot.owner_user_id,
        slot_code: slot.slot_code,
        vehicle_plate: booking.vehicle_plate_snapshot,
        checked_in_at: occurredAtIso,
      },
      status: OutboxStatus.PENDING,
      attempts: 0,
      next_retry_at: occurredAtIso,
      created_at: occurredAtIso,
    });

    return session;
  }

         checkOut(
    auth                  ,
    input   
                         
                      
                                
                                   
     ,
    occurredAtMs = Date.now(),
  ) {
    const booking = this.store.bookings.get(input.booking_id);
    if (!booking) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Booking not found.');

    requireSocietyTenant(auth, booking.society_id, [
      SocietyRole.SECURITY_GUARD,
      SocietyRole.SOCIETY_ADMIN,
    ]);

    const session = Array.from(this.store.gateSessions.values()).find(
      (s) => s.booking_id === booking.id,
    );
    if (!session || session.checked_out_at) {
      throw new DomainError(
        ErrorCode.ERR_INVALID_STATE_TRANSITION,
        'No active checked-in gate session found for this booking.',
      );
    }

    assertBookingTransition(booking.status, BookingStatus.COMPLETED);

    const society = this.store.societies.get(booking.society_id) ;
    const slot = this.store.slots.get(booking.slot_id) ;
    const pass = this.store.visitorPasses.get(session.pass_id) ;
    const commuter = this.store.users.get(booking.commuter_id) ;

    const checkedOutAt = new Date(occurredAtMs);
    const checkedOutIso = checkedOutAt.toISOString();

    const overstay = calculateOverstayFee({
      bookingEndTime: new Date(booking.end_time),
      checkedOutAt,
      exitGraceMin: society.exit_grace_min,
      incrementMin: slot.increment_min,
      overstayHourlyRateMinor: slot.overstay_hourly_rate_minor,
      platformCommissionBps: society.platform_commission_bps,
      residentShareBps: society.resident_share_bps,
      ownershipType: slot.ownership_type,
    });

    session.exit_gate_id = input.gate_id;
    session.exit_guard_id = auth.sub;
    session.checked_out_at = checkedOutIso;
    session.overstay_minutes = overstay.overstay_minutes;
    session.overstay_fee_minor = overstay.total_overstay_minor;

    if (pass.status === VisitorPassStatus.USED_FOR_ENTRY) {
      assertPassTransition(pass.status, VisitorPassStatus.CLOSED);
      pass.status = VisitorPassStatus.CLOSED;
    }

    booking.status = BookingStatus.COMPLETED;
    slot.occupancy_state = SlotOccupancyState.AVAILABLE;

    let overstayPaymentStatus = 'NONE';
    if (overstay.total_overstay_minor > 0) {
      if (input.overstay_unpaid) {
        // EC-09: Allow physical exit to prevent gate blockage; place overdue hold on commuter account
        commuter.overdue_balance_minor += overstay.total_overstay_minor;
        overstayPaymentStatus = 'OVERDUE_BALANCE_HOLD';
      } else {
        // Write balanced overstay split ledger entries
        const txGroupId = randomUUID();
        for (const draft of overstay.ledger_entries) {
          this.store.ledgerEntries.push({
            id: randomUUID(),
            transaction_group_id: txGroupId,
            booking_id: booking.id,
            society_id: society.id,
            beneficiary_user_id: slot.owner_user_id,
            account_code: draft.account_code,
            direction: draft.direction,
            amount_minor: draft.amount_minor,
            created_at: checkedOutIso,
          });
        }
        overstayPaymentStatus = 'AUTO_CHARGED_OR_DUE_LINK';
      }
    }

    const actualDurationMinutes = Math.max(
      1,
      Math.ceil((checkedOutAt.getTime() - new Date(session.checked_in_at).getTime()) / 60_000),
    );

    this.store.outbox.push({
      id: randomUUID(),
      event_type: 'VEHICLE_CHECKED_OUT',
      aggregate_id: booking.id,
      payload: {
        booking_id: booking.id,
        society_id: booking.society_id,
        commuter_id: booking.commuter_id,
        resident_id: slot.owner_user_id,
        slot_code: slot.slot_code,
        actual_duration_minutes: actualDurationMinutes,
        overstay_fee_minor: overstay.total_overstay_minor,
      },
      status: OutboxStatus.PENDING,
      attempts: 0,
      next_retry_at: checkedOutIso,
      created_at: checkedOutIso,
    });

    return {
      session_id: session.id,
      booking_status: booking.status,
      checked_in_at: session.checked_in_at,
      checked_out_at: checkedOutIso,
      actual_duration_minutes: actualDurationMinutes,
      overstay_minutes: overstay.overstay_minutes,
      overstay_fee_minor: overstay.total_overstay_minor,
      overstay_payment_status: overstayPaymentStatus,
      slot_new_state: slot.occupancy_state,
    };
  }

  /**
   * Background Overstay Detection Cron (PRD Section 5.6.3).
   */
         runOverstaySweep(nowMs = Date.now()) {
    const flagged           = [];
    const nowIso = new Date(nowMs).toISOString();

    for (const booking of this.store.bookings.values()) {
      if (booking.status !== BookingStatus.CHECKED_IN) continue;
      const society = this.store.societies.get(booking.society_id) ;
      const graceCutoffMs =
        new Date(booking.end_time).getTime() + society.exit_grace_min * 60_000;

      if (nowMs > graceCutoffMs) {
        assertBookingTransition(booking.status, BookingStatus.OVERSTAYED);
        booking.status = BookingStatus.OVERSTAYED;
        const slot = this.store.slots.get(booking.slot_id) ;
        slot.occupancy_state = SlotOccupancyState.OVERSTAY;
        flagged.push(booking.id);

        this.store.outbox.push({
          id: randomUUID(),
          event_type: 'OVERSTAY_ALERT',
          aggregate_id: booking.id,
          payload: {
            booking_id: booking.id,
            society_id: booking.society_id,
            commuter_id: booking.commuter_id,
            resident_id: slot.owner_user_id,
            slot_code: slot.slot_code,
            overstay_minutes: Math.ceil((nowMs - graceCutoffMs) / 60_000),
          },
          status: OutboxStatus.PENDING,
          attempts: 0,
          next_retry_at: nowIso,
          created_at: nowIso,
        });
      }
    }

    return { flagged_booking_ids: flagged };
  }

  /**
   * Idempotent Offline Guard Sync Batch Processor with Conflict Resolution (EC-06 & EC-07).
   */
         processOfflineSync(
    auth                  ,
    input                                                            ,
  ) {
    // Sort chronologically so earliest occurred_at wins in conflict scenarios (EC-07)
    const sorted = [...input.events].sort(
      (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime(),
    );

    const results                                                                      = [];

    for (const ev of sorted) {
      if (this.store.processedOfflineEvents.has(ev.client_event_id)) {
        results.push({ client_event_id: ev.client_event_id, status: 'ALREADY_SYNCED' });
        continue;
      }

      const occurredMs = new Date(ev.occurred_at).getTime();
      const pass = this.store.visitorPasses.get(ev.pass_id);
      if (!pass) {
        results.push({
          client_event_id: ev.client_event_id,
          status: 'REJECTED',
          detail: 'Pass not found',
        });
        continue;
      }

      if (ev.event_type === 'CHECK_IN') {
        if (pass.status === VisitorPassStatus.USED_FOR_ENTRY || pass.status === VisitorPassStatus.CLOSED) {
          // EC-07: Concurrent offline duplicate scan on two tablets -> log CRITICAL alert
          const alertId = randomUUID();
          this.store.securityAlerts.set(alertId, {
            id: alertId,
            society_id: pass.society_id,
            gate_id: ev.gate_id,
            guard_id: auth.sub,
            alert_type: 'CONCURRENT_OFFLINE_DUPLICATE',
            severity: AlertSeverity.CRITICAL,
            details: {
              pass_id: pass.id,
              device_fingerprint: input.device_fingerprint,
              duplicate_occurred_at: ev.occurred_at,
              winner_checked_in_at: pass.used_at,
            },
            created_at: new Date().toISOString(),
          });
          this.store.processedOfflineEvents.add(ev.client_event_id);
          results.push({
            client_event_id: ev.client_event_id,
            status: 'CONFLICT_LOGGED',
            detail: 'CONCURRENT_OFFLINE_DUPLICATE',
          });
          continue;
        }

        this.checkIn(
          auth,
          {
            pass_id: ev.pass_id,
            gate_id: ev.gate_id,
            plate_verified: ev.plate_verified,
            observed_plate: ev.observed_plate,
            sync_source: GateSyncSource.OFFLINE_SYNC,
          },
          occurredMs,
        );
        this.store.processedOfflineEvents.add(ev.client_event_id);
        results.push({ client_event_id: ev.client_event_id, status: 'SYNCED' });
      } else {
        this.checkOut(
          auth,
          {
            booking_id: pass.booking_id,
            gate_id: ev.gate_id,
            sync_source: GateSyncSource.OFFLINE_SYNC,
          },
          occurredMs,
        );
        this.store.processedOfflineEvents.add(ev.client_event_id);
        results.push({ client_event_id: ev.client_event_id, status: 'SYNCED' });
      }
    }

    return { synced_count: results.length, results };
  }
}
