import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpServer } from '../src/app.ts';
import { SEED_IDS } from '../src/db/seed-data.ts';

test('E2E Full Journey: Portals load + Commuter Booking -> Payment -> QR Pass -> Guard Entry/Exit -> Admin Report', async () => {
  const { server, ctx } = createHttpServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Verify all 3 client portals load cleanly
    for (const route of ['/commuter', '/guard', '/admin']) {
      const r = await fetch(`${baseUrl}${route}`);
      assert.equal(r.status, 200, `Expected 200 for ${route}`);
      const html = await r.text();
      assert.ok(html.includes('Smart Parking'));
    }

    // 2. Commuter logs in
    const commuterLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rohan.commuter@example.com', password: 'Parking@123' }),
    }).then((r) => r.json() as Promise<{ data: { access_token: string } }>);
    const commuterToken = commuterLogin.data.access_token;

    // 3. Commuter searches nearby parking (and verify fast latency < 300ms)
    const now = Date.now();
    const startIso = new Date(now + 5 * 60_000).toISOString(); // 5 mins from now (within 15m early grace)
    const endIso = new Date(now + 125 * 60_000).toISOString(); // 2 hours later

    const t0 = performance.now();
    const searchRes = await fetch(
      `${baseUrl}/api/v1/parking/search?lat=12.9716&lng=77.5946&radius_m=3000&start_time=2026-12-01T04:30:00Z&end_time=2026-12-01T08:30:00Z&vehicle_type=SEDAN`,
      { headers: { Authorization: `Bearer ${commuterToken}` } },
    );
    const searchMs = performance.now() - t0;
    assert.equal(searchRes.status, 200);
    assert.ok(searchMs < 300, `Search latency ${searchMs.toFixed(1)}ms exceeded 300ms target`);

    // 4. Commuter holds slot -> creates payment intent -> completes payment -> gets QR pass
    const hold = await fetch(`${baseUrl}/api/v1/bookings/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${commuterToken}` },
      body: JSON.stringify({
        slot_id: '01937b02-0001-7000-8000-000000000001',
        vehicle_id: SEED_IDS.vehicles.commuterSedan,
        start_time: startIso,
        end_time: endIso,
      }),
    }).then((r) => r.json() as Promise<{ success: boolean; data: { booking_id: string } }>);
    assert.equal(hold.success, true);

    const intent = await fetch(`${baseUrl}/api/v1/bookings/${hold.data.booking_id}/payment-intent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${commuterToken}`, 'Idempotency-Key': 'e2e-idem-1' },
    }).then((r) => r.json() as Promise<{ data: { gateway_order_id: string; amount_minor: number } }>);

    const webhookBody = JSON.stringify({
      event_id: 'e2e_evt_001',
      event_type: 'payment.captured',
      gateway_order_id: intent.data.gateway_order_id,
      gateway_payment_id: 'e2e_pay_001',
      amount_minor: intent.data.amount_minor,
    });
    const webhookRes = await fetch(`${baseUrl}/api/v1/webhooks/payments/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': ctx.payments.computeWebhookSignature(webhookBody),
      },
      body: webhookBody,
    });
    assert.equal(webhookRes.status, 200);

    const pass = await fetch(`${baseUrl}/api/v1/bookings/${hold.data.booking_id}/pass`, {
      headers: { Authorization: `Bearer ${commuterToken}` },
    }).then((r) => r.json() as Promise<{ data: { pass_id: string; qr_payload: string; gate_code: string } }>);
    assert.ok(pass.data.qr_payload.startsWith('SPV1.'));

    // 5. Guard logs in, verifies QR pass (< 200ms), checks vehicle in & out
    const guardLogin = await fetch(`${baseUrl}/api/v1/auth/guard/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        society_code: 'soc_prestige_01',
        guard_code: 'guard01',
        pin: '123456',
        device_fingerprint: 'e2e-tablet-1',
      }),
    }).then((r) => r.json() as Promise<{ data: { access_token: string } }>);
    const guardToken = guardLogin.data.access_token;

    const v0 = performance.now();
    const verifyRes = await fetch(`${baseUrl}/api/v1/gate/verify-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guardToken}` },
      body: JSON.stringify({
        qr_payload: pass.data.qr_payload,
        gate_id: SEED_IDS.gates.prestigeMain,
        scan_direction: 'ENTRY',
      }),
    }).then((r) => r.json() as Promise<{ success: boolean; data: { verdict: string; pass_id: string } }>);
    const verifyMs = performance.now() - v0;
    assert.equal(verifyRes.success, true);
    assert.equal(verifyRes.data.verdict, 'VALID');
    assert.ok(verifyMs < 200, `QR verify latency ${verifyMs.toFixed(1)}ms exceeded 200ms target`);

    const checkInRes = await fetch(`${baseUrl}/api/v1/gate/sessions/check-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guardToken}` },
      body: JSON.stringify({
        pass_id: pass.data.pass_id,
        gate_id: SEED_IDS.gates.prestigeMain,
        plate_verified: true,
      }),
    });
    assert.equal(checkInRes.status, 200);

    const checkOutRes = await fetch(`${baseUrl}/api/v1/gate/sessions/check-out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guardToken}` },
      body: JSON.stringify({
        booking_id: hold.data.booking_id,
        gate_id: SEED_IDS.gates.prestigeRear,
      }),
    }).then((r) => r.json() as Promise<{ success: boolean; data: { booking_status: string; slot_new_state: string } }>);
    assert.equal(checkOutRes.success, true);
    assert.equal(checkOutRes.data.booking_status, 'COMPLETED');
    assert.equal(checkOutRes.data.slot_new_state, 'AVAILABLE');

    // 6. Society Admin verifies live dashboard & revenue report
    const adminLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'meera.admin@prestige.example.com', password: 'Parking@123' }),
    }).then((r) => r.json() as Promise<{ data: { access_token: string } }>);

    const dash = await fetch(
      `${baseUrl}/api/v1/societies/${SEED_IDS.societies.prestige}/dashboard/live`,
      { headers: { Authorization: `Bearer ${adminLogin.data.access_token}` } },
    ).then((r) => r.json() as Promise<{ success: boolean; data: { kpis: { gross_revenue_minor: number } } }>);
    assert.equal(dash.success, true);
    assert.ok(dash.data.kpis.gross_revenue_minor > 0);
  } finally {
    server.close();
  }
});
