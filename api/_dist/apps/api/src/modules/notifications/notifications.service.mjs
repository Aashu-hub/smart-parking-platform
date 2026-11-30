// Outbox Notifications Worker & Real-Time Event Hub (PRD Section 5.8 & 10.4)

import { randomUUID } from 'node:crypto';
import { OutboxStatus } from '../../../../../packages/shared-types/src/index.mjs';
import { PlatformStore } from '../../db/store.mjs';
                                                       

                                             
                  
                     
                                   
           

export class NotificationsService {
                   store               ;
                   listeners = new Set                       ();

  constructor(store               ) {
    this.store = store;
  }

         subscribe(listener                       )             {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

          broadcast(channel        , eventType        , payload                         ) {
    for (const listener of this.listeners) {
      try {
        listener({ channel, event_type: eventType, payload });
      } catch {
        // Ignore disconnected listeners
      }
    }
  }

  /**
   * Processes pending transactional outbox items into in-app notifications & live broadcasts.
   */
         flushOutbox()         {
    let processed = 0;
    const nowIso = new Date().toISOString();

    for (const item of this.store.outbox) {
      if (item.status !== OutboxStatus.PENDING) continue;

      const p = item.payload;
      const societyId = typeof p.society_id === 'string' ? p.society_id : null;
      const commuterId = typeof p.commuter_id === 'string' ? p.commuter_id : null;
      const residentId = typeof p.resident_id === 'string' ? p.resident_id : null;

      if (commuterId) {
        const id = randomUUID();
        this.store.notifications.set(id, {
          id,
          user_id: commuterId,
          event_type: item.event_type,
          title: this.formatTitle(item.event_type),
          body: this.formatBody(item.event_type, p),
          payload: p,
          is_read: false,
          created_at: nowIso,
        });
        this.broadcast(`user:${commuterId}`, item.event_type, p);
      }

      if (residentId) {
        const id = randomUUID();
        this.store.notifications.set(id, {
          id,
          user_id: residentId,
          event_type: item.event_type,
          title: this.formatTitle(item.event_type),
          body: this.formatBody(item.event_type, p),
          payload: p,
          is_read: false,
          created_at: nowIso,
        });
        this.broadcast(`user:${residentId}`, item.event_type, p);
      }

      if (societyId) {
        this.broadcast(`society:${societyId}:gates`, item.event_type, p);
        this.broadcast(`society:${societyId}:admins`, item.event_type, p);
      }

      item.status = OutboxStatus.SENT;
      item.attempts += 1;
      processed += 1;
    }

    return processed;
  }

          formatTitle(eventType        )         {
    const map                         = {
      BOOKING_CONFIRMED: 'Parking Confirmed & QR Pass Ready',
      NEW_BOOKING_SOCIETY: 'New Visitor Parking Booking',
      VEHICLE_CHECKED_IN: 'Vehicle Checked In',
      VEHICLE_CHECKED_OUT: 'Vehicle Checked Out',
      OVERSTAY_ALERT: 'Parking Overstay Alert',
      BOOKING_CANCELLED: 'Booking Cancelled',
    };
    return map[eventType] ?? eventType;
  }

          formatBody(eventType        , payload                         )         {
    if (eventType === 'BOOKING_CONFIRMED') {
      return `Booking ${payload.booking_ref ?? ''} confirmed. Gate Code: ${payload.gate_code ?? ''}.`;
    }
    if (eventType === 'VEHICLE_CHECKED_IN') {
      return `Vehicle ${payload.vehicle_plate ?? ''} entered Slot ${payload.slot_code ?? ''}.`;
    }
    if (eventType === 'OVERSTAY_ALERT') {
      return `Slot ${payload.slot_code ?? ''} is overstaying by ${payload.overstay_minutes ?? 0} min.`;
    }
    return `Event ${eventType} recorded.`;
  }

         listForUser(auth                  ) {
    this.flushOutbox();
    return Array.from(this.store.notifications.values())
      .filter((n) => n.user_id === auth.sub)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

         markRead(auth                  , notificationId        ) {
    const notif = this.store.notifications.get(notificationId);
    if (notif && notif.user_id === auth.sub) {
      notif.is_read = true;
    }
    return notif ?? null;
  }
}
