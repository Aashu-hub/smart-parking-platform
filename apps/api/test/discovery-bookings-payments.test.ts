import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppContext, createHttpServer } from '../src/app.ts';
import { SEED_IDS } from '../src/db/seed-data.ts';
import { verifyAccessToken } from '../src/modules/auth/jwt.ts';
import {
  BookingStatus,
  DomainError,
  ErrorCode,
  LedgerDirection,
  VehicleType,
} from '../../../packages/shared-types/src/index.ts';

function assertAllLedgerGroupsZeroSum(ctx: ReturnType<typeof createAppContext>) {
  const groups = new Map<string, { debit: number; credit: number }>();
  for (const entry of ctx.store.ledgerEntries) {
    const g = groups.get(entry.transaction_group_id) ?? { debit: 0, credit: 0 };
    if (entry.direction === LedgerDirection.DEBIT) g.debit += entry.amount_minor;
    else g.credit += entry.amount_minor;
    groups.set(entry.transaction_group_id, g);
  }
  assert.ok(groups.size > 0, 'Expected at least one ledger transaction group');
  for (const [groupId, totals] of groups.entries()) {
    assert.equal(
      totals.debit,
      totals.credit,
      `Ledger group ${groupId} out of balance: DEBIT=${totals.debit} CREDIT=${totals.credit}`,
    );
  }
}

test('FR05: Geo-spatial parking search returns active societies sorted by distance and respects filters', () => {
  const ctx = createAppContext(true);
  // Tuesday 10:00–14:00 IST = 04:30–08:30 UTC
  const results = ctx.discovery.search({
    lat: 12.9716,
    lng: 77.5946,
    radius_m: 3000,
    start_time: '2026-12-01T04:30:00Z',
    end_time: '2026-12-01T08:30:00Z',
    vehicle_type: VehicleType.SEDAN,
    ev: true,
    sort: 'nearest',
  });

  assert.equal(results.length, 2);
  assert.equal(results[0].slug, 'soc_prestige_01');
  assert.equal(results[0].distance_meters, 0);
  assert.equal(results[0].amenities.ev_charging, true);
  assert.ok(results[0].available_slot_count >= 1);
});

test('FR06: 25-request concurrency race test allows exactly 1 winner and rejects 24 with 409 ERR_SLOT_UNAVAILABLE', async () => {
  const ctx = createAppContext(true);
  const slotId = '01937b02-0001-7000-8000-000000000001';

  // Register 25 distinct commuters each with their own vehicle
  const commuters = Array.from({ length: 25 }, (_, i) => {
    const reg = ctx.auth.register({
      email: `racer${i}@example.com`,
      password: 'Password1',
      full_name: `Racer ${i}`,
    });
    const auth = verifyAccessToken(reg.access_token);
    const vehicle = ctx.auth.addVehicle(auth, {
      plate_raw: `KA 01 AB ${String(1000 + i)}`,
      vehicle_type: VehicleType.SEDAN,
    });
    return { auth, vehicleId: vehicle.id };
  });

  const outcomes = await Promise.allSettled(
    commuters.map(({ auth, vehicleId }) =>
      Promise.resolve().then(() =>
        ctx.bookings.createHold(auth, {
          slot_id: slotId,
          vehicle_id: vehicleId,
          start_time: '2026-12-01T04:30:00Z',
          end_time: '2026-12-01T08:30:00Z',
        }),
      ),
    ),
  );

  const winners = outcomes.filter((o) => o.status === 'fulfilled');
  const rejected = outcomes.filter((o) => o.status === 'rejected');

  assert.equal(winners.length, 1);
  assert.equal(rejected.length, 24);
  for (const r of rejected) {
    assert.equal(r.status, 'rejected');
    assert.ok(r.reason instanceof DomainError);
    assert.equal(r.reason.code, ErrorCode.ERR_SLOT_UNAVAILABLE);
    assert.equal(r.reason.httpStatus, 409);
  }
});

test('FR08 & EC-15: Payment intent idempotency, HMAC webhook verification, duplicate webhook protection & zero-sum ledger', () => {
  const ctx = createAppContext(true);
  const commuterAuth = verifyAccessToken(
    ctx.auth.login('rohan.commuter@example.com', 'Parking@123').access_token,
  );

  // 1. Create hold on a resident-owned slot
  const hold = ctx.bookings.createHold(commuterAuth, {
    slot_id: '01937b02-0001-7000-8000-000000000006',
    vehicle_id: SEED_IDS.vehicles.commuterSedan,
    start_time: '2026-12-01T04:30:00Z',
    end_time: '2026-12-01T12:30:00Z', // 8-hour stay -> hits daily cap!
  });

  // 2. Payment intent idempotency: two calls with same key return same order
  const p1 = ctx.payments.createPaymentIntent(commuterAuth, hold.booking_id, 'idem-key-1');
  const p2 = ctx.payments.createPaymentIntent(commuterAuth, hold.booking_id, 'idem-key-1');
  assert.equal(p1.id, p2.id);
  assert.equal(p1.gateway_order_id, p2.gateway_order_id);

  // 3. Invalid webhook signature fails with 401
  const rawWebhook = JSON.stringify({
    event_id: 'evt_capture_001',
    event_type: 'payment.captured',
    gateway_order_id: p1.gateway_order_id,
    gateway_payment_id: 'pay_rzp_999',
    amount_minor: p1.amount_minor,
  });
  assert.throws(
    () => ctx.payments.handleWebhook('razorpay', rawWebhook, 'bad-signature'),
    (err: unknown) =>
      err instanceof DomainError &&
      err.code === ErrorCode.ERR_WEBHOOK_INVALID_SIGNATURE &&
      err.httpStatus === 401,
  );

  // 4. Valid HMAC webhook confirms booking, issues QR pass, writes balanced ledger
  const validSig = ctx.payments.computeWebhookSignature(rawWebhook);
  const res1 = ctx.payments.handleWebhook('razorpay', rawWebhook, validSig);
  assert.equal(res1.status, 'CONFIRMED');
  assert.ok('gate_code' in res1 && res1.gate_code);

  const ledgerCountAfterFirst = ctx.store.ledgerEntries.length;

  // 5. Duplicate webhook (3x delivery) returns ALREADY_PROCESSED without duplicating ledger or passes
  const res2 = ctx.payments.handleWebhook('razorpay', rawWebhook, validSig);
  assert.equal(res2.status, 'ALREADY_PROCESSED');
  assert.equal(ctx.store.ledgerEntries.length, ledgerCountAfterFirst);
  assert.equal(ctx.store.visitorPasses.size, 1);

  // 6. Cancel booking 90 min before start -> 75% refund + balanced reversal ledger
  const cancelRes = ctx.bookings.cancelBooking(
    commuterAuth,
    hold.booking_id,
    { reason: 'Meeting moved online' },
    new Date('2026-12-01T03:00:00Z').getTime(),
  );
  assert.equal(cancelRes.status, BookingStatus.CANCELLED);
  assert.equal(cancelRes.refund_pct, 75);

  // 7. Zero-sum invariant across ALL ledger transaction groups
  assertAllLedgerGroupsZeroSum(ctx);
});

test('HTTP API smoke test: health check + login + search endpoints respond with canonical envelopes', async () => {
  const { server } = createHttpServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { success: boolean; data: { slots_count: number } };
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.data.slots_count, 20);

    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'rohan.commuter@example.com',
        password: 'Parking@123',
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as { data: { access_token: string } };
    const token = loginJson.data.access_token;

    const searchRes = await fetch(
      `${baseUrl}/api/v1/parking/search?lat=12.9716&lng=77.5946&start_time=2026-12-01T04:30:00Z&end_time=2026-12-01T08:30:00Z&vehicle_type=SEDAN`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as { success: boolean; data: unknown[] };
    assert.equal(searchJson.success, true);
    assert.equal(searchJson.data.length, 2);
  } finally {
    server.close();
  }
});
