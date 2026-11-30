// Canonical Local Store with Exclusion Constraint & Redis-style Hold/Rate-Limit Semantics
// Mirrors the exact PostgreSQL + PostGIS + Redis contract from PRD Sections 8.4 & 9.2

import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ACTIVE_BOOKING_STATUSES,
  DomainError,
  ErrorCode,
} from '../../../../packages/shared-types/src/index.mjs';
             
                
                     
                          
                    
                    
                     
                    
                    
                
                             
                     
                    
                          
                
             
                
                    
                    

export function hashSecret(secret        )         {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(secret, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret        , storedHash               )          {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = scryptSync(secret, salt, 32);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

                               
                     
                   
                     
                          
 

                                      
                     
                    
                  
                   
                     
 

export class PlatformStore {
         users = new Map                    ();
         vehicles = new Map                       ();
         societies = new Map                       ();
         memberships = new Map                                 ();
         gates = new Map                           ();
         zones = new Map                           ();
         slots = new Map                           ();
         availabilityRules = new Map                                    ();
         blackouts = new Map                            ();
         bookings = new Map                       ();
         visitorPasses = new Map                           ();
         gateSessions = new Map                           ();
         securityAlerts = new Map                                 ();
         payments = new Map                       ();
         processedWebhooks = new Set        (); // `${gateway_name}:${gateway_event_id}`
         processedOfflineEvents = new Set        (); // client_event_id
         ledgerEntries                      = [];
         outbox                       = [];
         notifications = new Map                            ();

  // Redis-equivalent ephemeral maps
         otpChallenges = new Map                      ();
         otpRequestLog = new Map                  (); // phone -> timestamps
         refreshTokens = new Map                             ();
         slotLocks = new Set        (); // lock:slot:{slot_id}

  /**
   * Enforces PostgreSQL `no_overlapping_active_bookings` GiST Exclusion Constraint atomically.
   * Rejects overlapping [effective_start, effective_end) windows for any active booking status.
   */
         insertBookingWithExclusionLock(booking               , nowMs = Date.now())       {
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
