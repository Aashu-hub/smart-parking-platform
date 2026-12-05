// Modular Monolith REST API Application (PRD Sections 8 & 10)

import http, {                                           } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  DomainError,
  ErrorCode,
                        
                          
                   
} from '../../../packages/shared-types/src/index.js';
import { generateQrKeyPair,                } from '../../../packages/qr-protocol/src/index.js';
import { PlatformStore } from './db/store.js';
import { seedLocalDataset } from './db/seed-data.js';
import { AuthService } from './modules/auth/auth.service.js';
import { verifyAccessToken,                       } from './modules/auth/jwt.js';
import { SocietiesService } from './modules/societies/societies.service.js';
import { DiscoveryService } from './modules/discovery/discovery.service.js';
import { BookingsService } from './modules/bookings/bookings.service.js';
import { PaymentsService } from './modules/payments/payments.service.js';
import { PassesService } from './modules/passes/passes.service.js';
import { GateOpsService } from './modules/gate-ops/gate-ops.service.js';
import { NotificationsService } from './modules/notifications/notifications.service.js';
import { AnalyticsService } from './modules/analytics/analytics.service.js';
import { PORTALS } from '../../../lib/portals.js';

                             
                       
                       
                    
                              
                              
                            
                            
                        
                          
                                      
                              
 

export function createAppContext(seed = true)             {
  const store = new PlatformStore();
  if (seed) seedLocalDataset(store);
  const qrKeyPair = generateQrKeyPair(process.env.QR_ACTIVE_KEY_ID || 'k2026_11');

  return {
    store,
    qrKeyPair,
    auth: new AuthService(store),
    societies: new SocietiesService(store),
    discovery: new DiscoveryService(store),
    bookings: new BookingsService(store),
    payments: new PaymentsService(store, qrKeyPair),
    passes: new PassesService(store, qrKeyPair),
    gateOps: new GateOpsService(store, qrKeyPair),
    notifications: new NotificationsService(store),
    analytics: new AnalyticsService(store),
  };
}

async function readRawBody(req                                      )                  {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return req.body;
    if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
    return JSON.stringify(req.body);
  }
  const chunks           = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJsonBody                             (raw        )    {
  if (!raw.trim()) return {}     ;
  try {
    return JSON.parse(raw)     ;
  } catch {
    throw new DomainError(ErrorCode.ERR_VALIDATION_FAILED, 'Invalid JSON request body.');
  }
}

function sendJson(res                , status        , payload         )       {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-Webhook-Signature',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(body);
}

function sendSuccess   (res                , status        , requestId        , data   )       {
  const envelope                        = {
    success: true,
    data,
    meta: { request_id: requestId },
  };
  sendJson(res, status, envelope);
}

function sendError(res                , requestId        , err         )       {
  if (err instanceof DomainError) {
    const envelope                   = {
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      meta: { request_id: requestId },
    };
    sendJson(res, err.httpStatus, envelope);
    return;
  }

  const envelope                   = {
    success: false,
    error: {
      code: ErrorCode.ERR_VALIDATION_FAILED,
      message: err instanceof Error ? err.message : 'Internal server error',
    },
    meta: { request_id: requestId },
  };
  sendJson(res, 500, envelope);
}

function authenticate(req                 )                   {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new DomainError(
      ErrorCode.ERR_AUTH_INVALID_CREDENTIALS,
      'Missing or invalid Authorization Bearer token.',
    );
  }
  return verifyAccessToken(header.slice(7));
}

export function createRequestHandler(ctx             = createAppContext()) {
  const handler = async (req                 , res                ) => {
    const requestId = `req_${randomUUID().slice(0, 12)}`;
    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }

    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const method = req.method || 'GET';
      const path = url.pathname;

      // Health check
      if (method === 'GET' && path === '/health') {
        sendSuccess(res, 200, requestId, {
          status: 'ok',
          service: 'smart-parking-api',
          societies_count: ctx.store.societies.size,
          slots_count: ctx.store.slots.size,
        });
        return;
      }

      // Interactive Client Portals (Landing & Onboarding, Commuter/Resident, Guard Tablet, Society Admin)
      if (method === 'GET' && (path === '/' || path === '/commuter' || path === '/guard' || path === '/admin')) {
        const html =
          path === '/'
            ? PORTALS.landing
            : path === '/guard'
              ? PORTALS.guard
              : path === '/admin'
                ? PORTALS.admin
                : PORTALS.commuter;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      // Demo Payment Simulator (active whenever a live external payment gateway is not enabled)
      if (method === 'POST' && path === '/api/v1/dev/simulate-payment' && process.env.LIVE_PAYMENT_GATEWAY !== 'true') {
        const body = parseJsonBody                                                    (
          await readRawBody(req),
        );
        const webhookBody = JSON.stringify({
          event_id: `dev_evt_${randomUUID().slice(0, 8)}`,
          event_type: 'payment.captured',
          gateway_order_id: body.gateway_order_id,
          gateway_payment_id: `dev_pay_${randomUUID().slice(0, 8)}`,
          amount_minor: body.amount_minor,
        });
        const sig = ctx.payments.computeWebhookSignature(webhookBody);
        const result = ctx.payments.handleWebhook('razorpay', webhookBody, sig);
        ctx.notifications.flushOutbox();
        sendSuccess(res, 200, requestId, result);
        return;
      }

      // --- A. AUTHENTICATION & VEHICLES ---
      if (method === 'POST' && path === '/api/v1/auth/otp/request') {
        const body = parseJsonBody                        (await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.requestOtp(body.phone_e164));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/otp/verify') {
        const body = parseJsonBody                                          (await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.verifyOtp(body.phone_e164, body.otp_code));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/register') {
        const body = parseJsonBody                                        (await readRawBody(req));
        sendSuccess(res, 201, requestId, ctx.auth.register(body));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/login') {
        const body = parseJsonBody                                     (await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.login(body.email, body.password));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/refresh') {
        const body = parseJsonBody                           (await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.refresh(body.refresh_token));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/guard/login') {
        const body = parseJsonBody                                          (await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.guardLogin(body));
        return;
      }
      if (method === 'POST' && path === '/api/v1/vehicles') {
        const auth = authenticate(req);
        const body = parseJsonBody                                          (await readRawBody(req));
        sendSuccess(res, 201, requestId, ctx.auth.addVehicle(auth, body));
        return;
      }
      if (method === 'GET' && path === '/api/v1/vehicles') {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.auth.listVehicles(auth));
        return;
      }

      // --- B. SOCIETIES, GATES, ZONES & SLOTS ---
      if (method === 'POST' && path === '/api/v1/societies') {
        const auth = authenticate(req);
        const body = parseJsonBody                                                  (
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createSociety(auth, body));
        return;
      }

      const verifySocMatch = path.match(/^\/api\/v1\/platform\/societies\/([^/]+)\/verify$/);
      if (method === 'POST' && verifySocMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                                                     (
          await readRawBody(req),
        );
        sendSuccess(res, 200, requestId, ctx.societies.verifySocietyKyb(auth, verifySocMatch[1], body));
        return;
      }

      const socGatesMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/gates$/);
      if (method === 'POST' && socGatesMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                                               (
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createGate(auth, socGatesMatch[1], body));
        return;
      }

      const socZonesMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/zones$/);
      if (method === 'POST' && socZonesMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                                               (
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createZone(auth, socZonesMatch[1], body));
        return;
      }

      const socSlotsMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/slots$/);
      if (method === 'POST' && socSlotsMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                                               (
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createSlot(auth, socSlotsMatch[1], body));
        return;
      }

      const approveSlotMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/slots\/([^/]+)\/approve$/);
      if (method === 'POST' && approveSlotMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                                                (
          await readRawBody(req),
        );
        sendSuccess(
          res,
          200,
          requestId,
          ctx.societies.approveSlot(auth, approveSlotMatch[1], approveSlotMatch[2], body),
        );
        return;
      }

      const socBookingsMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/bookings$/);
      if (method === 'GET' && socBookingsMatch) {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.societies.listSocietyBookings(auth, socBookingsMatch[1]));
        return;
      }

      const slotAvailMatch = path.match(/^\/api\/v1\/slots\/([^/]+)\/availability$/);
      if (method === 'PUT' && slotAvailMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody  
                                                                             
          (await readRawBody(req));
        sendSuccess(
          res,
          200,
          requestId,
          ctx.societies.replaceAvailabilityRules(auth, slotAvailMatch[1], body.rules),
        );
        return;
      }

      const slotBlackoutMatch = path.match(/^\/api\/v1\/slots\/([^/]+)\/blackouts$/);
      if (method === 'POST' && slotBlackoutMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                                                (
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.addBlackout(auth, slotBlackoutMatch[1], body));
        return;
      }

      // --- C. PARKING DISCOVERY & PRICING ---
      if (method === 'GET' && path === '/api/v1/parking/search') {
        authenticate(req);
        const q = url.searchParams;
        const results = ctx.discovery.search({
          lat: Number(q.get('lat')),
          lng: Number(q.get('lng')),
          radius_m: q.get('radius_m') ? Number(q.get('radius_m')) : undefined,
          start_time: q.get('start_time') || '',
          end_time: q.get('end_time') || '',
          vehicle_type: (q.get('vehicle_type')               ) || undefined,
          covered: q.get('covered') === 'true' ? true : undefined,
          ev: q.get('ev') === 'true' ? true : undefined,
          max_price: q.get('max_price') ? Number(q.get('max_price')) : undefined,
          sort: (q.get('sort')                                              ) || undefined,
        });
        sendSuccess(res, 200, requestId, results);
        return;
      }

      const parkSocMatch = path.match(/^\/api\/v1\/parking\/societies\/([^/]+)$/);
      if (method === 'GET' && parkSocMatch) {
        authenticate(req);
        const q = url.searchParams;
        sendSuccess(
          res,
          200,
          requestId,
          ctx.discovery.getSocietyDetail(
            parkSocMatch[1],
            q.get('start_time') || '',
            q.get('end_time') || '',
            (q.get('vehicle_type')               ) || undefined,
          ),
        );
        return;
      }

      if (method === 'POST' && path === '/api/v1/parking/quote') {
        authenticate(req);
        const body = parseJsonBody  
                          
                             
                           
                              
          (await readRawBody(req));
        sendSuccess(
          res,
          200,
          requestId,
          ctx.discovery.quoteSlot(body.slot_id, body.start_time, body.end_time, body.promo_code),
        );
        return;
      }

      // --- D. BOOKINGS, EXTENSIONS & PAYMENTS ---
      if (method === 'POST' && path === '/api/v1/bookings/hold') {
        const auth = authenticate(req);
        const body = parseJsonBody                                              (
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.bookings.createHold(auth, body));
        return;
      }

      const bookingGetMatch = path.match(/^\/api\/v1\/bookings\/([^/]+)$/);
      if (method === 'GET' && bookingGetMatch) {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.bookings.getBooking(auth, bookingGetMatch[1]));
        return;
      }

      const bookingCancelMatch = path.match(/^\/api\/v1\/bookings\/([^/]+)\/cancel$/);
      if (method === 'POST' && bookingCancelMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                                            (
          await readRawBody(req),
        );
        sendSuccess(res, 200, requestId, ctx.bookings.cancelBooking(auth, bookingCancelMatch[1], body));
        return;
      }

      const bookingExtendMatch = path.match(/^\/api\/v1\/bookings\/([^/]+)\/extend$/);
      if (method === 'POST' && bookingExtendMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody                          (await readRawBody(req));
        sendSuccess(
          res,
          200,
          requestId,
          ctx.bookings.extendBooking(auth, bookingExtendMatch[1], body.new_end_time),
        );
        return;
      }

      const paymentIntentMatch = path.match(/^\/api\/v1\/bookings\/([^/]+)\/payment-intent$/);
      if (method === 'POST' && paymentIntentMatch) {
        const auth = authenticate(req);
        const idempotencyKey = String(req.headers['idempotency-key'] || '');
        sendSuccess(
          res,
          200,
          requestId,
          ctx.payments.createPaymentIntent(auth, paymentIntentMatch[1], idempotencyKey),
        );
        return;
      }

      const webhookMatch = path.match(/^\/api\/v1\/webhooks\/payments\/([^/]+)$/);
      if (method === 'POST' && webhookMatch) {
        const rawBody = await readRawBody(req);
        const signature = String(req.headers['x-webhook-signature'] || '');
        const result = ctx.payments.handleWebhook(webhookMatch[1], rawBody, signature);
        ctx.notifications.flushOutbox();
        sendSuccess(res, 200, requestId, result);
        return;
      }

      // --- E. VISITOR ACCESS & GATE OPERATIONS ---
      const bookingPassMatch = path.match(/^\/api\/v1\/bookings\/([^/]+)\/pass$/);
      if (method === 'GET' && bookingPassMatch) {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.passes.getBookingPass(auth, bookingPassMatch[1]));
        return;
      }

      if (method === 'GET' && path === '/api/v1/gate/expected-arrivals') {
        const auth = authenticate(req);
        const societyId =
          url.searchParams.get('society_id') || auth.memberships[0]?.society_id || '';
        sendSuccess(res, 200, requestId, ctx.gateOps.getExpectedArrivals(auth, societyId));
        return;
      }

      if (method === 'POST' && path === '/api/v1/gate/verify-qr') {
        const auth = authenticate(req);
        const body = parseJsonBody                                          (
          await readRawBody(req),
        );
        sendSuccess(res, 200, requestId, ctx.passes.verifyQr(auth, body));
        return;
      }

      if (method === 'POST' && path === '/api/v1/gate/sessions/check-in') {
        const auth = authenticate(req);
        const body = parseJsonBody                                          (
          await readRawBody(req),
        );
        const session = ctx.gateOps.checkIn(auth, body);
        ctx.notifications.flushOutbox();
        sendSuccess(res, 200, requestId, session);
        return;
      }

      if (method === 'POST' && path === '/api/v1/gate/sessions/check-out') {
        const auth = authenticate(req);
        const body = parseJsonBody                                           (
          await readRawBody(req),
        );
        const result = ctx.gateOps.checkOut(auth, body);
        ctx.notifications.flushOutbox();
        sendSuccess(res, 200, requestId, result);
        return;
      }

      if (method === 'POST' && path === '/api/v1/gate/offline-sync') {
        const auth = authenticate(req);
        const body = parseJsonBody                                                     (
          await readRawBody(req),
        );
        const result = ctx.gateOps.processOfflineSync(auth, body);
        ctx.notifications.flushOutbox();
        sendSuccess(res, 200, requestId, result);
        return;
      }

      // --- F. DASHBOARDS, REPORTS & NOTIFICATIONS ---
      const liveDashMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/dashboard\/live$/);
      if (method === 'GET' && liveDashMatch) {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.analytics.getLiveDashboard(auth, liveDashMatch[1]));
        return;
      }

      const utilReportMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/reports\/utilization$/);
      if (method === 'GET' && utilReportMatch) {
        const auth = authenticate(req);
        const format = (url.searchParams.get('format')                  ) || 'json';
        sendSuccess(
          res,
          200,
          requestId,
          ctx.analytics.getUtilizationReport(auth, utilReportMatch[1], {
            from: url.searchParams.get('from') || undefined,
            to: url.searchParams.get('to') || undefined,
            format,
          }),
        );
        return;
      }

      const payoutsMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/payouts$/);
      if (method === 'GET' && payoutsMatch) {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.analytics.getPayouts(auth, payoutsMatch[1]));
        return;
      }

      if (method === 'GET' && path === '/api/v1/notifications') {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.notifications.listForUser(auth));
        return;
      }

      const notifReadMatch = path.match(/^\/api\/v1\/notifications\/([^/]+)\/read$/);
      if (method === 'PATCH' && notifReadMatch) {
        const auth = authenticate(req);
        sendSuccess(res, 200, requestId, ctx.notifications.markRead(auth, notifReadMatch[1]));
        return;
      }

      throw new DomainError(ErrorCode.ERR_NOT_FOUND, `Route ${method} ${path} not found.`);
    } catch (err) {
      sendError(res, requestId, err);
    }
  };

  return { handler, ctx };
}

export function createHttpServer(ctx             = createAppContext()) {
  const { handler } = createRequestHandler(ctx);
  const server = http.createServer(handler);
  return { server, ctx };
}

// Default export for Vercel zero-config Node.js entrypoint auto-detection (src/app.ts)
let defaultHandler                                                                        = null;
export default function app(req                 , res                ) {
  if (!defaultHandler) {
    defaultHandler = createRequestHandler().handler;
  }
  return defaultHandler(req, res);
}
