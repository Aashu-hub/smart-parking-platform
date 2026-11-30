// Geo-Spatial Parking Discovery & Real-Time Availability Engine (PRD Section 5.3 & 10.3.C)

import {
  ACTIVE_BOOKING_STATUSES,
  DomainError,
  ErrorCode,
  KybStatus,
  SlotApprovalStatus,
                   
} from '../../../../../packages/shared-types/src/index.mjs';
import { calculateBookingQuote } from '../../../../../packages/pricing-engine/src/index.mjs';
import { PlatformStore } from '../../db/store.mjs';
                                                                          

function haversineMeters(lat1        , lng1        , lat2        , lng2        )         {
  const R = 6371000;
  const toRad = (deg        ) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

function getLocalDayAndMinutes(date      , timezone        )                                         {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  const dayMap                         = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  return {
    dayOfWeek: dayMap[parts.weekday] ?? date.getUTCDay(),
    minutes: hour * 60 + minute,
  };
}

function parseTimeToMinutes(hhmm        )         {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

                              
              
              
                    
                     
                   
                             
                    
               
                     
                                                    
 

export class DiscoveryService {
                   store               ;

  constructor(store               ) {
    this.store = store;
  }

  /**
   * Evaluates all 5 real-time availability conditions from PRD Section 5.3.
   */
         isSlotAvailable(
    society               ,
    slot                   ,
    startTime      ,
    endTime      ,
    vehicleType              ,
    nowMs = Date.now(),
  )          {
    // Condition 1: active society, active slot, not paused
    if (
      society.kyb_status !== KybStatus.ACTIVE ||
      slot.approval_status !== SlotApprovalStatus.ACTIVE ||
      slot.is_paused
    ) {
      return false;
    }

    // Condition 2: vehicle type compatibility
    if (vehicleType && !slot.allowed_vehicle_types.includes(vehicleType)) {
      return false;
    }

    // Condition 3: inside recurring availability rules & no overlapping blackouts
    const rules = Array.from(this.store.availabilityRules.values()).filter(
      (r) => r.slot_id === slot.id,
    );
    if (rules.length > 0) {
      const startLocal = getLocalDayAndMinutes(startTime, society.timezone);
      const endLocal = getLocalDayAndMinutes(endTime, society.timezone);
      if (startLocal.dayOfWeek === endLocal.dayOfWeek) {
        const coveredByRule = rules.some(
          (r) =>
            r.day_of_week === startLocal.dayOfWeek &&
            parseTimeToMinutes(r.start_local_time) <= startLocal.minutes &&
            parseTimeToMinutes(r.end_local_time) >= endLocal.minutes,
        );
        if (!coveredByRule) return false;
      } else {
        // Overnight booking spanning midnight (EC-13): check both days
        const startDayOk = rules.some(
          (r) =>
            r.day_of_week === startLocal.dayOfWeek &&
            parseTimeToMinutes(r.start_local_time) <= startLocal.minutes,
        );
        const endDayOk = rules.some(
          (r) =>
            r.day_of_week === endLocal.dayOfWeek &&
            parseTimeToMinutes(r.end_local_time) >= endLocal.minutes,
        );
        if (!startDayOk || !endDayOk) return false;
      }
    }

    const reqStartMs = startTime.getTime();
    const reqEndMs = endTime.getTime();
    for (const blackout of this.store.blackouts.values()) {
      if (blackout.slot_id !== slot.id) continue;
      const bStart = new Date(blackout.blackout_start).getTime();
      const bEnd = new Date(blackout.blackout_end).getTime();
      if (reqStartMs < bEnd && bStart < reqEndMs) return false;
    }

    // Condition 4: no overlapping active bookings (including turnaround buffer)
    const bufferMs = society.turnaround_buffer_min * 60_000;
    const effStart = reqStartMs - bufferMs;
    const effEnd = reqEndMs + bufferMs;

    for (const booking of this.store.bookings.values()) {
      if (booking.slot_id !== slot.id) continue;
      if (!ACTIVE_BOOKING_STATUSES.includes(booking.status)) continue;
      if (
        booking.status === 'PENDING_PAYMENT' &&
        booking.hold_expires_at &&
        new Date(booking.hold_expires_at).getTime() <= nowMs
      ) {
        continue;
      }
      const exStart = new Date(booking.effective_start).getTime();
      const exEnd = new Date(booking.effective_end).getTime();
      if (effStart < exEnd && exStart < effEnd) return false;
    }

    // Condition 5: no active short mutex lock
    if (this.store.slotLocks.has(slot.id)) return false;

    return true;
  }

         search(query             ) {
    const startTime = new Date(query.start_time);
    const endTime = new Date(query.end_time);
    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime()) || endTime <= startTime) {
      throw new DomainError(ErrorCode.ERR_VALIDATION_FAILED, 'Valid start_time and end_time are required.');
    }

    const radiusM = Math.min(Math.max(query.radius_m ?? 2000, 500), 10000);
    const results         
                         
                   
                   
                              
                                  
                                   
                                    
                                    
                       
                                                                                 
                                  
                                                                    
       = [];

    for (const society of this.store.societies.values()) {
      if (society.kyb_status !== KybStatus.ACTIVE) continue;

      const distanceMeters = haversineMeters(query.lat, query.lng, society.lat, society.lng);
      if (distanceMeters > radiusM) continue;

      const availableSlots = Array.from(this.store.slots.values()).filter((slot) => {
        if (slot.society_id !== society.id) return false;
        if (query.covered === true && !slot.is_covered) return false;
        if (query.ev === true && !slot.has_ev_charging) return false;
        if (query.max_price !== undefined && slot.hourly_rate_minor > query.max_price) return false;
        return this.isSlotAvailable(society, slot, startTime, endTime, query.vehicle_type);
      });

      if (availableSlots.length === 0) continue;

      availableSlots.sort((a, b) => a.hourly_rate_minor - b.hourly_rate_minor);
      const cheapest = availableSlots[0];
      const quote = calculateBookingQuote({
        startTime,
        endTime,
        hourlyRateMinor: cheapest.hourly_rate_minor,
        dailyCapMinor: cheapest.daily_cap_minor,
        minDurationMin: cheapest.min_duration_min,
        incrementMin: cheapest.increment_min,
      });

      const entryGate =
        Array.from(this.store.gates.values()).find(
          (g) => g.society_id === society.id && (g.gate_type === 'ENTRY' || g.gate_type === 'BOTH'),
        ) ?? null;

      results.push({
        society_id: society.id,
        name: society.name,
        slug: society.slug,
        distance_meters: distanceMeters,
        walking_eta_minutes: Math.max(1, Math.round(distanceMeters / 80)),
        available_slot_count: availableSlots.length,
        starting_hourly_minor: cheapest.hourly_rate_minor,
        estimated_total_minor: quote.total_amount_minor,
        currency: quote.currency,
        amenities: {
          covered: availableSlots.some((s) => s.is_covered),
          ev_charging: availableSlots.some((s) => s.has_ev_charging),
          guard_24x7: true,
        },
        cancellation_policy: society.cancellation_policy,
        entry_gate: entryGate
          ? { lat: entryGate.lat, lng: entryGate.lng, name: entryGate.name }
          : null,
      });
    }

    const sort = query.sort ?? 'recommended';
    if (sort === 'nearest') {
      results.sort((a, b) => a.distance_meters - b.distance_meters);
    } else if (sort === 'lowest_price') {
      results.sort((a, b) => a.estimated_total_minor - b.estimated_total_minor);
    } else {
      // Recommended: weighted distance + price
      results.sort(
        (a, b) =>
          a.distance_meters * 0.6 +
          a.starting_hourly_minor * 0.04 -
          (b.distance_meters * 0.6 + b.starting_hourly_minor * 0.04),
      );
    }

    return results;
  }

         getSocietyDetail(
    societyId        ,
    startTimeIso        ,
    endTimeIso        ,
    vehicleType              ,
  ) {
    const society = this.store.societies.get(societyId);
    if (!society || society.kyb_status !== KybStatus.ACTIVE) {
      throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Society not found.');
    }

    const startTime = new Date(startTimeIso);
    const endTime = new Date(endTimeIso);

    const gates = Array.from(this.store.gates.values()).filter((g) => g.society_id === societyId);
    const zones = Array.from(this.store.zones.values()).filter((z) => z.society_id === societyId);
    const availableSlots = Array.from(this.store.slots.values())
      .filter(
        (slot) =>
          slot.society_id === societyId &&
          this.isSlotAvailable(society, slot, startTime, endTime, vehicleType),
      )
      .map((slot) => ({
        ...slot,
        quote: calculateBookingQuote({
          startTime,
          endTime,
          hourlyRateMinor: slot.hourly_rate_minor,
          dailyCapMinor: slot.daily_cap_minor,
          minDurationMin: slot.min_duration_min,
          incrementMin: slot.increment_min,
        }),
      }));

    return { society, gates, zones, available_slots: availableSlots };
  }

         quoteSlot(slotId        , startTimeIso        , endTimeIso        , promoCode         ) {
    const slot = this.store.slots.get(slotId);
    if (!slot) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Parking slot not found.');
    const promoDiscountMinor = promoCode?.trim().toUpperCase() === 'FIRST50' ? 5000 : 0;
    return calculateBookingQuote({
      startTime: new Date(startTimeIso),
      endTime: new Date(endTimeIso),
      hourlyRateMinor: slot.hourly_rate_minor,
      dailyCapMinor: slot.daily_cap_minor,
      minDurationMin: slot.min_duration_min,
      incrementMin: slot.increment_min,
      promoDiscountMinor,
    });
  }
}
