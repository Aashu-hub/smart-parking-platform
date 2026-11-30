import test from 'node:test';
import assert from 'node:assert/strict';
import { PlatformStore } from '../src/db/store.ts';
import { SEED_IDS, seedLocalDataset } from '../src/db/seed-data.ts';
import { AuthService } from '../src/modules/auth/auth.service.ts';
import { verifyAccessToken } from '../src/modules/auth/jwt.ts';
import { SocietiesService } from '../src/modules/societies/societies.service.ts';
import {
  DomainError,
  ErrorCode,
  SlotApprovalStatus,
  VehicleType,
} from '../../../packages/shared-types/src/index.ts';

function setupServices() {
  const store = new PlatformStore();
  seedLocalDataset(store);
  return {
    store,
    auth: new AuthService(store),
    societies: new SocietiesService(store),
  };
}

test('FR01: Phone OTP login works and enforces 3-per-10-min rate limit', () => {
  const { auth } = setupServices();
  const phone = '+919876543210';

  const r1 = auth.requestOtp(phone);
  assert.equal(r1.expires_in, 180);
  assert.ok(r1.dev_otp_code);

  const tokens = auth.verifyOtp(phone, r1.dev_otp_code!);
  assert.ok(tokens.access_token);
  assert.ok(tokens.refresh_token);

  // Request 2 more -> allowed; 4th request -> 429 ERR_AUTH_RATE_LIMITED
  auth.requestOtp(phone);
  auth.requestOtp(phone);
  assert.throws(
    () => auth.requestOtp(phone),
    (err: unknown) =>
      err instanceof DomainError &&
      err.code === ErrorCode.ERR_AUTH_RATE_LIMITED &&
      err.httpStatus === 429,
  );
});

test('FR01: Refresh token rotates on use and revokes family on replay', () => {
  const { auth } = setupServices();
  const login = auth.login('rohan.commuter@example.com', 'Parking@123');
  const rotated = auth.refresh(login.refresh_token);
  assert.notEqual(rotated.refresh_token, login.refresh_token);

  // Replaying the old refresh token fails and revokes the entire family
  assert.throws(() => auth.refresh(login.refresh_token), DomainError);
  assert.throws(() => auth.refresh(rotated.refresh_token), DomainError);
});

test('FR01: Guard login binds to device fingerprint and rejects unknown devices', () => {
  const { auth } = setupServices();
  const res = auth.guardLogin({
    society_code: 'soc_prestige_01',
    guard_code: 'guard01',
    pin: '123456',
    device_fingerprint: 'tab-gate1-99a8c',
  });
  assert.equal(res.society_id, SEED_IDS.societies.prestige);

  // Same tablet succeeds
  assert.doesNotThrow(() =>
    auth.guardLogin({
      society_code: 'soc_prestige_01',
      guard_code: 'guard01',
      pin: '123456',
      device_fingerprint: 'tab-gate1-99a8c',
    }),
  );

  // Stolen credentials on another tablet rejected
  assert.throws(
    () =>
      auth.guardLogin({
        society_code: 'soc_prestige_01',
        guard_code: 'guard01',
        pin: '123456',
        device_fingerprint: 'rogue-device-xyz',
      }),
    (err: unknown) => err instanceof DomainError && err.code === ErrorCode.ERR_AUTH_INVALID_CREDENTIALS,
  );
});

test('FR02: Society Admin cannot access another society bookings (ERR_FORBIDDEN_TENANT)', () => {
  const { auth, societies } = setupServices();
  const meeraLogin = auth.login('meera.admin@prestige.example.com', 'Parking@123');
  const meeraAuth = verifyAccessToken(meeraLogin.access_token);

  // Allowed for her own society
  assert.doesNotThrow(() => societies.listSocietyBookings(meeraAuth, SEED_IDS.societies.prestige));

  // Denied for Orion Commercial Hub
  assert.throws(
    () => societies.listSocietyBookings(meeraAuth, SEED_IDS.societies.techpark),
    (err: unknown) =>
      err instanceof DomainError &&
      err.code === ErrorCode.ERR_FORBIDDEN_TENANT &&
      err.httpStatus === 403,
  );
});

test('FR04: Resident-submitted slot starts PENDING_APPROVAL until Society Admin approves', () => {
  const { auth, societies } = setupServices();
  const residentAuth = verifyAccessToken(
    auth.login('arjun.resident@example.com', 'Parking@123').access_token,
  );
  const adminAuth = verifyAccessToken(
    auth.login('meera.admin@prestige.example.com', 'Parking@123').access_token,
  );

  const slot = societies.createSlot(residentAuth, SEED_IDS.societies.prestige, {
    zone_id: SEED_IDS.zones.prestigeB1,
    slot_code: 'B1-108',
    allowed_vehicle_types: [VehicleType.HATCHBACK, VehicleType.SEDAN],
    hourly_rate_minor: 6000,
    daily_cap_minor: 35000,
  });

  assert.equal(slot.approval_status, SlotApprovalStatus.PENDING_APPROVAL);

  const approved = societies.approveSlot(adminAuth, SEED_IDS.societies.prestige, slot.id, {
    decision: 'ACTIVE',
  });
  assert.equal(approved.approval_status, SlotApprovalStatus.ACTIVE);
});
