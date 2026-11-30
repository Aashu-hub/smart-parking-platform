// Visitor Pass Retrieval & 7-Step QR Verification Service (PRD Section 5.5 & 10.3.E)

import { randomUUID } from 'node:crypto';
import {
  AlertSeverity,
  DomainError,
  ErrorCode,
  GlobalRole,
  SlotOccupancyState,
  SocietyRole,
  VisitorPassStatus,
  formatVisitorDisplayName,
} from '../../../../../packages/shared-types/src/index.mjs';
import { verifyVisitorPass,                } from '../../../../../packages/qr-protocol/src/index.mjs';
import { PlatformStore } from '../../db/store.mjs';
                                                           
                                                       
import { requireSocietyTenant } from '../auth/rbac.mjs';

                                
                      
                     
                  
                                   
 

export class PassesService {
                   store               ;
                   qrKeyPair           ;

  constructor(store               , qrKeyPair           ) {
    this.store = store;
    this.qrKeyPair = qrKeyPair;
  }

          logSecurityAlert(
    societyId        ,
    gateId               ,
    guardId        ,
    alertType        ,
    severity               ,
    details                         ,
  ) {
    const id = randomUUID();
    this.store.securityAlerts.set(id, {
      id,
      society_id: societyId,
      gate_id: gateId,
      guard_id: guardId,
      alert_type: alertType,
      severity,
      details,
      created_at: new Date().toISOString(),
    });
  }

         getBookingPass(auth                  , bookingId        ) {
    const booking = this.store.bookings.get(bookingId);
    if (!booking) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Booking not found.');

    if (booking.commuter_id !== auth.sub && !auth.roles.includes(GlobalRole.PLATFORM_ADMIN)) {
      throw new DomainError(ErrorCode.ERR_FORBIDDEN_ROLE, 'Only the commuter can view this QR pass.');
    }

    const pass = Array.from(this.store.visitorPasses.values()).find(
      (p) => p.booking_id === bookingId,
    );
    if (!pass) {
      throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Visitor pass has not been issued yet.');
    }

    return {
      pass_id: pass.id,
      booking_id: pass.booking_id,
      booking_ref: booking.booking_ref,
      qr_payload: pass.qr_payload,
      gate_code: pass.gate_code,
      valid_from: pass.valid_from,
      valid_until: pass.valid_until,
      status: pass.status,
    };
  }

  /**
   * Executes all 7 sequential verification checks from PRD Section 5.5.
   */
         verifyQr(auth                  , input               , nowMs = Date.now()) {
    const gate = this.store.gates.get(input.gate_id);
    if (!gate) {
      throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Gate not found.');
    }

    requireSocietyTenant(auth, gate.society_id, [
      SocietyRole.SECURITY_GUARD,
      SocietyRole.SOCIETY_ADMIN,
    ]);

    let pass                               ;

    // Check 1: Cryptographic Integrity (if qr_payload provided) or 8-char Gate Code fallback
    if (input.qr_payload) {
      try {
        const verified = verifyVisitorPass(input.qr_payload, {
          [this.qrKeyPair.kid]: this.qrKeyPair.publicKeyPem,
        });
        pass = this.store.visitorPasses.get(verified.pid);
      } catch (err) {
        this.logSecurityAlert(
          gate.society_id,
          gate.id,
          auth.sub,
          'INVALID_QR_SIGNATURE',
          AlertSeverity.CRITICAL,
          { reason: err instanceof Error ? err.message : 'Tampered QR payload' },
        );
        throw err;
      }
    } else if (input.gate_code) {
      const code = input.gate_code.trim().toUpperCase();
      pass = Array.from(this.store.visitorPasses.values()).find((p) => p.gate_code === code);
    }

    if (!pass) {
      this.logSecurityAlert(
        gate.society_id,
        gate.id,
        auth.sub,
        'UNKNOWN_PASS',
        AlertSeverity.WARNING,
        { gate_code: input.gate_code ?? null },
      );
      throw new DomainError(ErrorCode.ERR_PASS_INVALID_SIGNATURE, 'Visitor pass not recognized.');
    }

    const booking = this.store.bookings.get(pass.booking_id) ;
    const slot = this.store.slots.get(booking.slot_id) ;
    const zone = this.store.zones.get(slot.zone_id) ;
    const commuter = this.store.users.get(booking.commuter_id) ;

    // Check 2: Society & Gate Match
    if (pass.society_id !== gate.society_id) {
      this.logSecurityAlert(
        gate.society_id,
        gate.id,
        auth.sub,
        'WRONG_SOCIETY_PASS',
        AlertSeverity.WARNING,
        { pass_id: pass.id, pass_society_id: pass.society_id },
      );
      throw new DomainError(
        ErrorCode.ERR_PASS_WRONG_SOCIETY,
        'This visitor pass belongs to a different society.',
      );
    }

    if (input.scan_direction === 'ENTRY' && !zone.allowed_gate_ids.includes(gate.id)) {
      throw new DomainError(
        ErrorCode.ERR_PASS_WRONG_SOCIETY,
        `Please direct vehicle to an authorized entry gate for zone ${zone.name}.`,
      );
    }

    // Check 3 & 4: Pass Status & Single-Entry Replay Lock
    if (input.scan_direction === 'ENTRY') {
      if (
        pass.status === VisitorPassStatus.USED_FOR_ENTRY ||
        pass.status === VisitorPassStatus.CLOSED
      ) {
        this.logSecurityAlert(
          gate.society_id,
          gate.id,
          auth.sub,
          'DUPLICATE_QR_SCAN',
          AlertSeverity.CRITICAL,
          { pass_id: pass.id, booking_ref: booking.booking_ref, previously_used_at: pass.used_at },
        );
        throw new DomainError(
          ErrorCode.ERR_PASS_ALREADY_USED,
          `Pass already used at ${pass.used_at ?? 'earlier'}. Entry denied.`,
          { pass_id: pass.id, used_at: pass.used_at },
        );
      }
      if (pass.status === VisitorPassStatus.REVOKED) {
        this.logSecurityAlert(
          gate.society_id,
          gate.id,
          auth.sub,
          'REVOKED_PASS_SCAN',
          AlertSeverity.WARNING,
          { pass_id: pass.id },
        );
        throw new DomainError(ErrorCode.ERR_PASS_EXPIRED, 'This pass has been cancelled or revoked.');
      }

      // Check 5: Time Window Check
      const validFromMs = new Date(pass.valid_from).getTime();
      const validUntilMs = new Date(pass.valid_until).getTime();
      if (nowMs < validFromMs) {
        const minutesUntilValid = Math.ceil((validFromMs - nowMs) / 60_000);
        throw new DomainError(
          ErrorCode.ERR_PASS_TOO_EARLY,
          `Arrival is too early. Pass becomes valid in ${minutesUntilValid} minute(s).`,
          { minutes_until_valid: minutesUntilValid, valid_from: pass.valid_from },
        );
      }
      if (nowMs > validUntilMs) {
        pass.status = VisitorPassStatus.EXPIRED;
        throw new DomainError(ErrorCode.ERR_PASS_EXPIRED, 'This visitor pass has expired.');
      }
    } else {
      // EXIT scan expects USED_FOR_ENTRY
      if (pass.status !== VisitorPassStatus.USED_FOR_ENTRY) {
        throw new DomainError(
          ErrorCode.ERR_INVALID_STATE_TRANSITION,
          `Cannot process exit scan for pass in ${pass.status} state.`,
        );
      }
    }

    // Check 6 & 7: Plate info (PII-minimized) & Slot Physical Readiness
    const slotPhysicallyClear =
      input.scan_direction === 'EXIT' || slot.occupancy_state === SlotOccupancyState.AVAILABLE;

    const vehicle = this.store.vehicles.get(booking.vehicle_id);

    return {
      verdict: 'VALID'         ,
      pass_id: pass.id,
      booking_id: booking.id,
      booking_ref: booking.booking_ref,
      visitor_display_name: formatVisitorDisplayName(commuter.full_name),
      vehicle_plate: booking.vehicle_plate_snapshot,
      vehicle_type: vehicle?.vehicle_type ?? 'SEDAN',
      assigned_zone: zone.name,
      assigned_slot_code: slot.slot_code,
      valid_from: pass.valid_from,
      valid_until: pass.valid_until,
      slot_physically_clear: slotPhysicallyClear,
      next_action:
        input.scan_direction === 'ENTRY'
          ? slotPhysicallyClear
            ? 'CONFIRM_ENTRY'
            : 'REASSIGN_SLOT_BLOCKED'
          : 'RECORD_EXIT',
    };
  }
}
