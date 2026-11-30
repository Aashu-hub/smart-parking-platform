import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppContext } from '../src/app.ts';
import { SEED_IDS } from '../src/db/seed-data.ts';
import { verifyAccessToken } from '../src/modules/auth/jwt.ts';
import {
  BookingStatus,
  DomainError,
  ErrorCode,
  SlotOccupancyState,
} from '../../../packages/shared-types/src/index.ts';

function createConfirmedBooking(ctx: ReturnType<typeof createAppContext>) {
  const commuterAuth = verifyAccessToken(
    ctx.auth.login('rohan.commuter@example.com', 'Parking@123').access_token,
  );
  const hold = ctx.bookings.createHold(commuterAuth, {
    slot_id: '01937b02-0001-7000-8000-000000000001',
    vehicle_id: SEED_IDS.vehicles.commuterSedan,
    start_time: '2026-12-01T09:00:00Z',
    end_time: '2026-12-01T13:00:00Z',
  });
  const payment = ctx.payments.createPaymentIntent(commuterAuth, hold.booking_id, `idem-${hold.booking_id}`);
  const rawWebhook = JSON.stringify({
    event_id: `evt-${hold.booking_id}`,
    event_type: 'payment.captured',
    gateway_order_id: payment.gateway_order_id,
    gateway_payment_id: `pay-${hold.booking_id}`,
    amount_minor: payment.amount_minor,
  });
  const sig = ctx.payments.computeWebhookSignature(rawWebhook);
  ctx.payments.handleWebhook('razorpay', rawWebhook, sig);
  const pass = ctx.passes.getBookingPass(commuterAuth, hold.booking_id);

  const guardAuth = verifyAccessToken(
    ctx.auth.guardLogin({
      society_code: 'soc_prestige_01',
      guard_code: 'guard01',
      pin: '123456',
      device_fingerprint: 'tab-gate1-001',
    }).access_token,
  );
  const adminAuth = verifyAccessToken(
    ctx.auth.login('meera.admin@prestige.example.com', 'Parking@123').access_token,
  );

  return { commuterAuth, guardAuth, adminAuth, bookingId: hold.booking_id, pass };
}

test('FR10 & FR11: 7-step QR verification, early arrival check, replay lock + CRITICAL alert, overstay & checkout', () => {
  const ctx = createAppContext(true);
  const { guardAuth, adminAuth, bookingId, pass } = createConfirmedBooking(ctx);

  // 1. Arriving 25 minutes early -> 422 ERR_PASS_TOO_EARLY with minutes_until_valid: 10
  assert.throws(
    () =>
      ctx.passes.verifyQr(
        guardAuth,
        {
          qr_payload: pass.qr_payload,
          gate_id: SEED_IDS.gates.prestigeMain,
          scan_direction: 'ENTRY',
        },
        new Date('2026-12-01T08:35:00Z').getTime(),
      ),
    (err: unknown) =>
      err instanceof DomainError &&
      err.code === ErrorCode.ERR_PASS_TOO_EARLY &&
      err.httpStatus === 422 &&
      err.details?.minutes_until_valid === 10,
  );

  // 2. Valid scan within entry window -> GREEN VALID verdict
  const verdict = ctx.passes.verifyQr(
    guardAuth,
    {
      qr_payload: pass.qr_payload,
      gate_id: SEED_IDS.gates.prestigeMain,
      scan_direction: 'ENTRY',
    },
    new Date('2026-12-01T08:55:00Z').getTime(),
  );
  assert.equal(verdict.verdict, 'VALID');
  assert.equal(verdict.visitor_display_name, 'Rohan K.');
  assert.equal(verdict.vehicle_plate, 'KA01AB1234');
  assert.equal(verdict.next_action, 'CONFIRM_ENTRY');

  // 3. Check-in locks pass and marks slot OCCUPIED
  ctx.gateOps.checkIn(
    guardAuth,
    { pass_id: pass.pass_id, gate_id: SEED_IDS.gates.prestigeMain, plate_verified: true },
    new Date('2026-12-01T08:56:00Z').getTime(),
  );
  assert.equal(ctx.store.slots.get('01937b02-0001-7000-8000-000000000001')?.occupancy_state, SlotOccupancyState.OCCUPIED);

  // 4. Duplicate QR screenshot scan -> 409 ERR_PASS_ALREADY_USED + CRITICAL DUPLICATE_QR_SCAN alert
  assert.throws(
    () =>
      ctx.passes.verifyQr(
        guardAuth,
        {
          qr_payload: pass.qr_payload,
          gate_id: SEED_IDS.gates.prestigeMain,
          scan_direction: 'ENTRY',
        },
        new Date('2026-12-01T09:12:00Z').getTime(),
      ),
    (err: unknown) =>
      err instanceof DomainError &&
      err.code === ErrorCode.ERR_PASS_ALREADY_USED &&
      err.httpStatus === 409,
  );
  const dupAlert = Array.from(ctx.store.securityAlerts.values()).find(
    (a) => a.alert_type === 'DUPLICATE_QR_SCAN' && a.severity === 'CRITICAL',
  );
  assert.ok(dupAlert, 'Expected CRITICAL DUPLICATE_QR_SCAN security alert');

  // 5. Overstay cron sweep 20 min past end_time (5 min past 15-min grace)
  const sweep = ctx.gateOps.runOverstaySweep(new Date('2026-12-01T13:20:00Z').getTime());
  assert.deepEqual(sweep.flagged_booking_ids, [bookingId]);
  assert.equal(ctx.store.bookings.get(bookingId)?.status, BookingStatus.OVERSTAYED);

  // 6. Check-out 57 min past end_time (42 min past grace -> 2 slabs of 30 min)
  const exit = ctx.gateOps.checkOut(
    guardAuth,
    { booking_id: bookingId, gate_id: SEED_IDS.gates.prestigeRear },
    new Date('2026-12-01T13:57:00Z').getTime(),
  );
  assert.equal(exit.booking_status, BookingStatus.COMPLETED);
  assert.equal(exit.overstay_minutes, 42);
  assert.ok(exit.overstay_fee_minor > 0);
  assert.equal(exit.slot_new_state, SlotOccupancyState.AVAILABLE);

  // 7. Admin Live Dashboard & Utilization Report CSV reflect the activity
  const dash = ctx.analytics.getLiveDashboard(adminAuth, SEED_IDS.societies.prestige);
  assert.equal(dash.kpis.total_slots, 10);
  assert.ok(dash.kpis.gross_revenue_minor > 0);

  const csvReport = ctx.analytics.getUtilizationReport(adminAuth, SEED_IDS.societies.prestige, {
    format: 'csv',
  });
  assert.ok('csv' in csvReport && csvReport.csv.includes('gross_booking_revenue_minor'));
});

test('AI-DIR-06 & EC-07: Guard expected-arrivals hides raw PII & offline sync resolves duplicate check-in conflicts', () => {
  const ctx = createAppContext(true);
  const { guardAuth, pass } = createConfirmedBooking(ctx);

  const feed = ctx.gateOps.getExpectedArrivals(guardAuth, SEED_IDS.societies.prestige);
  const serialized = JSON.stringify(feed);
  assert.ok(!serialized.includes('+919000000001'), 'Guard API must never expose raw commuter phone');
  assert.ok(!serialized.includes('rohan.commuter@example.com'), 'Guard API must never expose raw commuter email');
  assert.equal(feed.expected_next.length, 1);
  assert.ok(feed.offline_bundle.public_keys[ctx.qrKeyPair.kid]);

  // Two offline tablets scan the same QR during an internet outage
  const syncRes = ctx.gateOps.processOfflineSync(guardAuth, {
    device_fingerprint: 'tab-gate1-001',
    events: [
      {
        client_event_id: 'evt_offline_1',
        event_type: 'CHECK_IN',
        pass_id: pass.pass_id,
        gate_id: SEED_IDS.gates.prestigeMain,
        occurred_at: '2026-12-01T09:01:00Z',
        plate_verified: true,
      },
      {
        client_event_id: 'evt_offline_2',
        event_type: 'CHECK_IN',
        pass_id: pass.pass_id,
        gate_id: SEED_IDS.gates.prestigeMain,
        occurred_at: '2026-12-01T09:05:00Z',
        plate_verified: true,
      },
    ],
  });

  assert.equal(syncRes.results[0].status, 'SYNCED');
  assert.equal(syncRes.results[1].status, 'CONFLICT_LOGGED');
  const conflictAlert = Array.from(ctx.store.securityAlerts.values()).find(
    (a) => a.alert_type === 'CONCURRENT_OFFLINE_DUPLICATE' && a.severity === 'CRITICAL',
  );
  assert.ok(conflictAlert, 'Expected CRITICAL CONCURRENT_OFFLINE_DUPLICATE alert');
});
