// Modular Monolith REST API Application (PRD Sections 8 & 10)

import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import {
  DomainError,
  ErrorCode,
  type ApiErrorEnvelope,
  type ApiSuccessEnvelope,
  type VehicleType,
} from '../../../packages/shared-types/src/index.ts';
import { generateQrKeyPair, type QrKeyPair } from '../../../packages/qr-protocol/src/index.ts';
import { PlatformStore } from './db/store.ts';
import { seedLocalDataset } from './db/seed-data.ts';
import { AuthService } from './modules/auth/auth.service.ts';
import { verifyAccessToken, type AuthTokenPayload } from './modules/auth/jwt.ts';
import { SocietiesService } from './modules/societies/societies.service.ts';
import { DiscoveryService } from './modules/discovery/discovery.service.ts';
import { BookingsService } from './modules/bookings/bookings.service.ts';
import { PaymentsService } from './modules/payments/payments.service.ts';

export interface AppContext {
  store: PlatformStore;
  qrKeyPair: QrKeyPair;
  auth: AuthService;
  societies: SocietiesService;
  discovery: DiscoveryService;
  bookings: BookingsService;
  payments: PaymentsService;
}

export function createAppContext(seed = true): AppContext {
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
  };
}

async function readRawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJsonBody<T = Record<string, unknown>>(raw: string): T {
  if (!raw.trim()) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new DomainError(ErrorCode.ERR_VALIDATION_FAILED, 'Invalid JSON request body.');
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-Webhook-Signature',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(body);
}

function sendSuccess<T>(res: ServerResponse, status: number, requestId: string, data: T): void {
  const envelope: ApiSuccessEnvelope<T> = {
    success: true,
    data,
    meta: { request_id: requestId },
  };
  sendJson(res, status, envelope);
}

function sendError(res: ServerResponse, requestId: string, err: unknown): void {
  if (err instanceof DomainError) {
    const envelope: ApiErrorEnvelope = {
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

  const envelope: ApiErrorEnvelope = {
    success: false,
    error: {
      code: ErrorCode.ERR_VALIDATION_FAILED,
      message: err instanceof Error ? err.message : 'Internal server error',
    },
    meta: { request_id: requestId },
  };
  sendJson(res, 500, envelope);
}

function authenticate(req: IncomingMessage): AuthTokenPayload {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new DomainError(
      ErrorCode.ERR_AUTH_INVALID_CREDENTIALS,
      'Missing or invalid Authorization Bearer token.',
    );
  }
  return verifyAccessToken(header.slice(7));
}

export function createHttpServer(ctx: AppContext = createAppContext()) {
  const server = http.createServer(async (req, res) => {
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

      // --- A. AUTHENTICATION & VEHICLES ---
      if (method === 'POST' && path === '/api/v1/auth/otp/request') {
        const body = parseJsonBody<{ phone_e164: string }>(await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.requestOtp(body.phone_e164));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/otp/verify') {
        const body = parseJsonBody<{ phone_e164: string; otp_code: string }>(await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.verifyOtp(body.phone_e164, body.otp_code));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/register') {
        const body = parseJsonBody<Parameters<AuthService['register']>[0]>(await readRawBody(req));
        sendSuccess(res, 201, requestId, ctx.auth.register(body));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/login') {
        const body = parseJsonBody<{ email: string; password: string }>(await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.login(body.email, body.password));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/refresh') {
        const body = parseJsonBody<{ refresh_token: string }>(await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.refresh(body.refresh_token));
        return;
      }
      if (method === 'POST' && path === '/api/v1/auth/guard/login') {
        const body = parseJsonBody<Parameters<AuthService['guardLogin']>[0]>(await readRawBody(req));
        sendSuccess(res, 200, requestId, ctx.auth.guardLogin(body));
        return;
      }
      if (method === 'POST' && path === '/api/v1/vehicles') {
        const auth = authenticate(req);
        const body = parseJsonBody<Parameters<AuthService['addVehicle']>[1]>(await readRawBody(req));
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
        const body = parseJsonBody<Parameters<SocietiesService['createSociety']>[1]>(
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createSociety(auth, body));
        return;
      }

      const verifySocMatch = path.match(/^\/api\/v1\/platform\/societies\/([^/]+)\/verify$/);
      if (method === 'POST' && verifySocMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody<Parameters<SocietiesService['verifySocietyKyb']>[2]>(
          await readRawBody(req),
        );
        sendSuccess(res, 200, requestId, ctx.societies.verifySocietyKyb(auth, verifySocMatch[1], body));
        return;
      }

      const socGatesMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/gates$/);
      if (method === 'POST' && socGatesMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody<Parameters<SocietiesService['createGate']>[2]>(
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createGate(auth, socGatesMatch[1], body));
        return;
      }

      const socZonesMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/zones$/);
      if (method === 'POST' && socZonesMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody<Parameters<SocietiesService['createZone']>[2]>(
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createZone(auth, socZonesMatch[1], body));
        return;
      }

      const socSlotsMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/slots$/);
      if (method === 'POST' && socSlotsMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody<Parameters<SocietiesService['createSlot']>[2]>(
          await readRawBody(req),
        );
        sendSuccess(res, 201, requestId, ctx.societies.createSlot(auth, socSlotsMatch[1], body));
        return;
      }

      const approveSlotMatch = path.match(/^\/api\/v1\/societies\/([^/]+)\/slots\/([^/]+)\/approve$/);
      if (method === 'POST' && approveSlotMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody<Parameters<SocietiesService['approveSlot']>[3]>(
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
        const body = parseJsonBody<{
          rules: Parameters<SocietiesService['replaceAvailabilityRules']>[2];
        }>(await readRawBody(req));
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
        const body = parseJsonBody<Parameters<SocietiesService['addBlackout']>[2]>(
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
          vehicle_type: (q.get('vehicle_type') as VehicleType) || undefined,
          covered: q.get('covered') === 'true' ? true : undefined,
          ev: q.get('ev') === 'true' ? true : undefined,
          max_price: q.get('max_price') ? Number(q.get('max_price')) : undefined,
          sort: (q.get('sort') as 'recommended' | 'nearest' | 'lowest_price') || undefined,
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
            (q.get('vehicle_type') as VehicleType) || undefined,
          ),
        );
        return;
      }

      if (method === 'POST' && path === '/api/v1/parking/quote') {
        authenticate(req);
        const body = parseJsonBody<{
          slot_id: string;
          start_time: string;
          end_time: string;
          promo_code?: string;
        }>(await readRawBody(req));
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
        const body = parseJsonBody<Parameters<BookingsService['createHold']>[1]>(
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
        const body = parseJsonBody<{ reason?: string; admin_fault?: boolean }>(
          await readRawBody(req),
        );
        sendSuccess(res, 200, requestId, ctx.bookings.cancelBooking(auth, bookingCancelMatch[1], body));
        return;
      }

      const bookingExtendMatch = path.match(/^\/api\/v1\/bookings\/([^/]+)\/extend$/);
      if (method === 'POST' && bookingExtendMatch) {
        const auth = authenticate(req);
        const body = parseJsonBody<{ new_end_time: string }>(await readRawBody(req));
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
        sendSuccess(
          res,
          200,
          requestId,
          ctx.payments.handleWebhook(webhookMatch[1], rawBody, signature),
        );
        return;
      }

      throw new DomainError(ErrorCode.ERR_NOT_FOUND, `Route ${method} ${path} not found.`);
    } catch (err) {
      sendError(res, requestId, err);
    }
  });

  return { server, ctx };
}
