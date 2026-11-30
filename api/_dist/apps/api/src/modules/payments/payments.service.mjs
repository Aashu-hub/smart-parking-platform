// Payments, HMAC Webhooks, Double-Entry Split Ledger & QR Pass Issuance (PRD Section 5.4, 8.4.4 & 10.3.D)

import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  ACTIVE_BOOKING_STATUSES,
  BookingStatus,
  DomainError,
  ErrorCode,
  OutboxStatus,
  PaymentStatus,
  PaymentType,
  VisitorPassStatus,
  assertBookingTransition,
  formatVisitorDisplayName,
} from '../../../../../packages/shared-types/src/index.mjs';
import { calculateSplitLedger } from '../../../../../packages/pricing-engine/src/index.mjs';
import {
  generatePassNonce,
  signVisitorPass,
                 
} from '../../../../../packages/qr-protocol/src/index.mjs';
import { PlatformStore } from '../../db/store.mjs';
                                                                          
                                                       

                                        
                   
                                                    
                           
                             
                       
 

export class PaymentsService {
                   store               ;
                   qrKeyPair           ;
                   webhookSecret        ;

  constructor(
    store               ,
    qrKeyPair           ,
    webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || 'dev-webhook-hmac-secret',
  ) {
    this.store = store;
    this.qrKeyPair = qrKeyPair;
    this.webhookSecret = webhookSecret;
  }

         computeWebhookSignature(rawBody        )         {
    return createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
  }

         createPaymentIntent(
    auth                  ,
    bookingId        ,
    idempotencyKey        ,
    nowMs = Date.now(),
  )                {
    if (!idempotencyKey?.trim()) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        'Idempotency-Key header is required for payment creation.',
      );
    }

    // FR08.1: Return existing payment order on client retry
    const existing = Array.from(this.store.payments.values()).find(
      (p) => p.idempotency_key === idempotencyKey,
    );
    if (existing) return existing;

    const booking = this.store.bookings.get(bookingId);
    if (!booking) throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Booking not found.');
    if (booking.commuter_id !== auth.sub) {
      throw new DomainError(ErrorCode.ERR_FORBIDDEN_ROLE, 'Only the booking owner can pay.');
    }
    if (booking.status !== BookingStatus.PENDING_PAYMENT) {
      throw new DomainError(
        ErrorCode.ERR_INVALID_STATE_TRANSITION,
        `Booking is in ${booking.status} state and cannot accept initial payment.`,
      );
    }

    if (booking.hold_expires_at && new Date(booking.hold_expires_at).getTime() <= nowMs) {
      booking.status = BookingStatus.EXPIRED_HOLD;
      throw new DomainError(
        ErrorCode.ERR_BOOKING_HOLD_EXPIRED,
        'Your 5-minute checkout hold has expired. Please reserve the slot again.',
      );
    }

    const payment                = {
      id: randomUUID(),
      booking_id: booking.id,
      idempotency_key: idempotencyKey,
      gateway_name: process.env.PAYMENT_PROVIDER || 'razorpay',
      gateway_order_id: `order_${booking.booking_ref}_${randomInt(1000, 9999)}`,
      gateway_payment_id: null,
      payment_type: PaymentType.INITIAL,
      amount_minor: booking.total_amount_minor,
      status: PaymentStatus.CREATED,
      created_at: new Date(nowMs).toISOString(),
    };
    this.store.payments.set(payment.id, payment);
    return payment;
  }

         handleWebhook(
    provider        ,
    rawBody        ,
    signatureHeader        ,
    nowMs = Date.now(),
  ) {
    // FR08.2: Verify HMAC-SHA256 signature
    const expectedSig = this.computeWebhookSignature(rawBody);
    const actualBuf = Buffer.from(signatureHeader || '');
    const expectedBuf = Buffer.from(expectedSig);
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      throw new DomainError(
        ErrorCode.ERR_WEBHOOK_INVALID_SIGNATURE,
        'Webhook HMAC signature verification failed.',
      );
    }

    const payload = JSON.parse(rawBody)                         ;
    const dedupKey = `${provider}:${payload.event_id}`;

    // EC-15: Duplicate webhooks return 200 OK idempotently
    if (this.store.processedWebhooks.has(dedupKey)) {
      return { status: 'ALREADY_PROCESSED', event_id: payload.event_id };
    }

    const payment = Array.from(this.store.payments.values()).find(
      (p) => p.gateway_order_id === payload.gateway_order_id,
    );
    if (!payment) {
      throw new DomainError(ErrorCode.ERR_NOT_FOUND, 'Payment order not found.');
    }

    const booking = this.store.bookings.get(payment.booking_id) ;
    const nowIso = new Date(nowMs).toISOString();

    if (payload.event_type === 'payment.failed') {
      payment.status = PaymentStatus.FAILED;
      if (booking.status === BookingStatus.PENDING_PAYMENT) {
        assertBookingTransition(booking.status, BookingStatus.EXPIRED_HOLD);
        booking.status = BookingStatus.EXPIRED_HOLD;
      }
      this.store.processedWebhooks.add(dedupKey);
      return { status: 'PAYMENT_FAILED', booking_id: booking.id };
    }

    // EC-02: Late payment webhook after hold expired
    if (booking.status === BookingStatus.EXPIRED_HOLD) {
      const slotTaken = Array.from(this.store.bookings.values()).some((other) => {
        if (other.id === booking.id || other.slot_id !== booking.slot_id) return false;
        if (!ACTIVE_BOOKING_STATUSES.includes(other.status)) return false;
        const reqS = new Date(booking.effective_start).getTime();
        const reqE = new Date(booking.effective_end).getTime();
        const exS = new Date(other.effective_start).getTime();
        const exE = new Date(other.effective_end).getTime();
        return reqS < exE && exS < reqE;
      });

      if (slotTaken) {
        payment.status = PaymentStatus.REFUNDED;
        payment.gateway_payment_id = payload.gateway_payment_id;
        this.store.processedWebhooks.add(dedupKey);
        return {
          status: 'REFUND_INITIATED',
          code: ErrorCode.ERR_BOOKING_SLOT_TAKEN_REFUNDED,
          booking_id: booking.id,
        };
      }
      // Slot still free -> reclaim hold to confirm
      booking.status = BookingStatus.PENDING_PAYMENT;
    }

    assertBookingTransition(booking.status, BookingStatus.CONFIRMED);
    booking.status = BookingStatus.CONFIRMED;
    payment.status = PaymentStatus.CAPTURED;
    payment.gateway_payment_id = payload.gateway_payment_id;

    const society = this.store.societies.get(booking.society_id) ;
    const slot = this.store.slots.get(booking.slot_id) ;
    const commuter = this.store.users.get(booking.commuter_id) ;

    // 1. Write balanced double-entry split ledger (PRD Section 8.4.4 & 17.1)
    const ledgerDrafts = calculateSplitLedger({
      baseAmountMinor: booking.base_amount_minor,
      platformFeeMinor: booking.platform_fee_minor,
      taxAmountMinor: booking.tax_amount_minor,
      platformCommissionBps: society.platform_commission_bps,
      residentShareBps: society.resident_share_bps,
      ownershipType: slot.ownership_type,
    });

    const txGroupId = randomUUID();
    for (const draft of ledgerDrafts) {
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

    // 2. Automatically issue signed Ed25519 QR Visitor Pass (FR09.1)
    const passId = randomUUID();
    const validFrom = new Date(
      new Date(booking.start_time).getTime() - society.early_entry_grace_min * 60_000,
    );
    const validUntil = new Date(booking.end_time);
    const nonce = generatePassNonce();

    const signed = signVisitorPass(
      {
        v: 1,
        pid: passId,
        bid: booking.booking_ref,
        sid: society.id,
        slt: slot.slot_code,
        plt: booking.vehicle_plate_snapshot,
        usr: formatVisitorDisplayName(commuter.full_name),
        vf: Math.floor(validFrom.getTime() / 1000),
        vu: Math.floor(validUntil.getTime() / 1000),
        nnc: nonce,
        kid: this.qrKeyPair.kid,
      },
      this.qrKeyPair.privateKeyPem,
    );

    const passRecord                    = {
      id: passId,
      booking_id: booking.id,
      society_id: society.id,
      gate_code: signed.gateCode,
      qr_payload: signed.qrString,
      signature: signed.signatureBase64Url,
      key_id: this.qrKeyPair.kid,
      nonce,
      valid_from: validFrom.toISOString(),
      valid_until: validUntil.toISOString(),
      status: VisitorPassStatus.ACTIVE,
      used_at: null,
    };
    this.store.visitorPasses.set(passRecord.id, passRecord);

    // 3. Emit transactional outbox events for notifications & Guard WebSocket feed
    this.store.outbox.push(
      {
        id: randomUUID(),
        event_type: 'BOOKING_CONFIRMED',
        aggregate_id: booking.id,
        payload: {
          booking_id: booking.id,
          booking_ref: booking.booking_ref,
          commuter_id: commuter.id,
          pass_id: passRecord.id,
          gate_code: passRecord.gate_code,
        },
        status: OutboxStatus.PENDING,
        attempts: 0,
        next_retry_at: nowIso,
        created_at: nowIso,
      },
      {
        id: randomUUID(),
        event_type: 'NEW_BOOKING_SOCIETY',
        aggregate_id: booking.id,
        payload: {
          society_id: society.id,
          slot_code: slot.slot_code,
          start_time: booking.start_time,
          vehicle_plate: booking.vehicle_plate_snapshot,
          visitor_display_name: formatVisitorDisplayName(commuter.full_name),
        },
        status: OutboxStatus.PENDING,
        attempts: 0,
        next_retry_at: nowIso,
        created_at: nowIso,
      },
    );

    this.store.processedWebhooks.add(dedupKey);

    return {
      status: 'CONFIRMED',
      booking_id: booking.id,
      pass_id: passRecord.id,
      gate_code: passRecord.gate_code,
      ledger_transaction_group_id: txGroupId,
    };
  }
}
