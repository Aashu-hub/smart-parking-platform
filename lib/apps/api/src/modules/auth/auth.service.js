// Auth & Vehicles Service (PRD Section 5.1 & 10.3.A)

import { randomInt, randomUUID } from 'node:crypto';
import {
  DomainError,
  ErrorCode,
  GlobalRole,
  MembershipVerificationStatus,
  SocietyRole,
  normalizeLicensePlate,
                   
} from '../../../../../packages/shared-types/src/index.js';
import { PlatformStore, hashSecret, verifySecret } from '../../db/store.js';
                                                                   
import {
  generateOpaqueRefreshToken,
  hashOpaqueToken,
  signAccessToken,
                        
} from './jwt.js';

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

export class AuthService {
                   store               ;

  constructor(store               ) {
    this.store = store;
  }

          buildTokensForUser(user            , deviceFingerprint         ) {
    const memberships = Array.from(this.store.memberships.values())
      .filter(
        (m) =>
          m.user_id === user.id &&
          m.verification_status === MembershipVerificationStatus.APPROVED,
      )
      .map((m) => ({ society_id: m.society_id, role: m.role }));

    const access_token = signAccessToken({
      sub: user.id,
      roles: user.global_roles,
      memberships,
      device_fingerprint: deviceFingerprint,
    });

    const { raw, hash } = generateOpaqueRefreshToken();
    const familyId = randomUUID();
    this.store.refreshTokens.set(hash, {
      token_hash: hash,
      family_id: familyId,
      user_id: user.id,
      revoked: false,
      expires_at: Date.now() + 30 * 24 * 60 * 60 * 1000, // 30 days
    });

    return {
      access_token,
      refresh_token: raw,
      user: this.sanitizeUser(user),
    };
  }

          sanitizeUser(user            ) {
    return {
      id: user.id,
      phone_e164: user.phone_e164,
      email: user.email,
      full_name: user.full_name,
      global_roles: user.global_roles,
      is_active: user.is_active,
      overdue_balance_minor: user.overdue_balance_minor,
    };
  }

         requestOtp(phoneE164        , nowMs = Date.now()) {
    const normalizedPhone = phoneE164.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      throw new DomainError(ErrorCode.ERR_VALIDATION_FAILED, 'Invalid E.164 phone number format.');
    }

    const windowStart = nowMs - 10 * 60 * 1000;
    const recent = (this.store.otpRequestLog.get(normalizedPhone) ?? []).filter(
      (ts) => ts >= windowStart,
    );
    if (recent.length >= 3) {
      throw new DomainError(
        ErrorCode.ERR_AUTH_RATE_LIMITED,
        'Too many OTP requests. Please wait 10 minutes before requesting another code.',
      );
    }

    recent.push(nowMs);
    this.store.otpRequestLog.set(normalizedPhone, recent);

    const otpCode = String(randomInt(100000, 999999));
    this.store.otpChallenges.set(normalizedPhone, {
      phone_e164: normalizedPhone,
      otp_code: otpCode,
      expires_at: nowMs + 180 * 1000,
      failed_attempts: 0,
    });

    return {
      expires_in: 180,
      // Exposed in demo/sandbox mode when no live SMS provider is configured
      ...(process.env.LIVE_SMS_PROVIDER !== 'true' ? { dev_otp_code: otpCode } : {}),
    };
  }

         verifyOtp(phoneE164        , otpCode        , nowMs = Date.now()) {
    const normalizedPhone = phoneE164.trim();
    const challenge = this.store.otpChallenges.get(normalizedPhone);
    if (!challenge || challenge.expires_at < nowMs) {
      throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'OTP is invalid or expired.');
    }

    if (challenge.failed_attempts >= 5) {
      throw new DomainError(
        ErrorCode.ERR_AUTH_RATE_LIMITED,
        'Maximum OTP verification attempts exceeded. Please wait 15 minutes.',
      );
    }

    if (challenge.otp_code !== otpCode.trim()) {
      challenge.failed_attempts += 1;
      throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Incorrect OTP code.');
    }

    this.store.otpChallenges.delete(normalizedPhone);

    let user = Array.from(this.store.users.values()).find((u) => u.phone_e164 === normalizedPhone);
    if (!user) {
      const nowIso = new Date(nowMs).toISOString();
      user = {
        id: randomUUID(),
        phone_e164: normalizedPhone,
        email: null,
        full_name: 'New Commuter',
        password_hash: null,
        global_roles: [GlobalRole.COMMUTER],
        is_active: true,
        overdue_balance_minor: 0,
        created_at: nowIso,
        updated_at: nowIso,
      };
      this.store.users.set(user.id, user);
    }

    return this.buildTokensForUser(user);
  }

         register(input   
                  
                     
                      
                      
                        
   ) {
    const email = input.email.trim().toLowerCase();
    if (!PASSWORD_REGEX.test(input.password)) {
      throw new DomainError(
        ErrorCode.ERR_VALIDATION_FAILED,
        'Password must be at least 8 characters and include uppercase, lowercase, and a number.',
      );
    }

    const exists = Array.from(this.store.users.values()).some(
      (u) => u.email === email || (input.phone_e164 && u.phone_e164 === input.phone_e164),
    );
    if (exists) {
      throw new DomainError(
        ErrorCode.ERR_DUPLICATE_RESOURCE,
        'An account with this email or phone number already exists.',
      );
    }

    const role =
      input.role && input.role !== GlobalRole.PLATFORM_ADMIN ? input.role : GlobalRole.COMMUTER;
    const now = new Date().toISOString();
    const user             = {
      id: randomUUID(),
      phone_e164: input.phone_e164 ?? null,
      email,
      full_name: input.full_name.trim(),
      password_hash: hashSecret(input.password),
      global_roles: role === GlobalRole.RESIDENT ? [GlobalRole.RESIDENT, GlobalRole.COMMUTER] : [role],
      is_active: true,
      overdue_balance_minor: 0,
      created_at: now,
      updated_at: now,
    };
    this.store.users.set(user.id, user);

    return this.buildTokensForUser(user);
  }

         login(email        , password        ) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = Array.from(this.store.users.values()).find((u) => u.email === normalizedEmail);
    if (!user || !verifySecret(password, user.password_hash)) {
      throw new DomainError(
        ErrorCode.ERR_AUTH_INVALID_CREDENTIALS,
        'Invalid email or password.',
      );
    }
    return this.buildTokensForUser(user);
  }

         refresh(refreshTokenRaw        ) {
    const hash = hashOpaqueToken(refreshTokenRaw);
    const session = this.store.refreshTokens.get(hash);
    if (!session || session.expires_at < Date.now()) {
      throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Invalid or expired refresh token.');
    }

    // Replay detection: if a previously rotated token is reused, revoke entire family
    if (session.revoked) {
      for (const s of this.store.refreshTokens.values()) {
        if (s.family_id === session.family_id) s.revoked = true;
      }
      throw new DomainError(
        ErrorCode.ERR_AUTH_INVALID_CREDENTIALS,
        'Refresh token reuse detected. Please log in again.',
      );
    }

    session.revoked = true;
    const user = this.store.users.get(session.user_id);
    if (!user) {
      throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Account not found.');
    }

    const result = this.buildTokensForUser(user);
    // Keep same family ID for the newly issued refresh token
    const newHash = hashOpaqueToken(result.refresh_token);
    const newSession = this.store.refreshTokens.get(newHash);
    if (newSession) newSession.family_id = session.family_id;

    return result;
  }

         guardLogin(input   
                         
                       
                
                               
   ) {
    const society = Array.from(this.store.societies.values()).find(
      (s) => s.slug === input.society_code || s.id === input.society_code,
    );
    if (!society) {
      throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Invalid society code.');
    }

    const membership = Array.from(this.store.memberships.values()).find(
      (m) =>
        m.society_id === society.id &&
        m.role === SocietyRole.SECURITY_GUARD &&
        m.guard_code === input.guard_code &&
        m.verification_status === MembershipVerificationStatus.APPROVED,
    );

    if (!membership || !verifySecret(input.pin, membership.guard_pin_hash)) {
      throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Invalid guard code or PIN.');
    }

    // Bind device fingerprint on first login; enforce match on subsequent logins
    if (!membership.guard_device_fingerprint) {
      membership.guard_device_fingerprint = input.device_fingerprint;
    } else if (membership.guard_device_fingerprint !== input.device_fingerprint) {
      throw new DomainError(
        ErrorCode.ERR_AUTH_INVALID_CREDENTIALS,
        'Guard credentials are bound to a different gate tablet device.',
      );
    }

    const user = this.store.users.get(membership.user_id) ;
    return {
      ...this.buildTokensForUser(user, input.device_fingerprint),
      society_id: society.id,
      society_name: society.name,
    };
  }

         addVehicle(
    auth                  ,
    input                                                                                             ,
  )                {
    const plateNormalized = normalizeLicensePlate(input.plate_raw);
    const duplicate = Array.from(this.store.vehicles.values()).find(
      (v) => v.user_id === auth.sub && v.plate_normalized === plateNormalized,
    );
    if (duplicate) {
      throw new DomainError(
        ErrorCode.ERR_DUPLICATE_RESOURCE,
        `Vehicle ${plateNormalized} is already in your garage.`,
      );
    }

    const existingVehicles = this.listVehicles(auth);
    const shouldBeDefault = input.is_default ?? existingVehicles.length === 0;
    if (shouldBeDefault) {
      for (const v of existingVehicles) v.is_default = false;
    }

    const vehicle                = {
      id: randomUUID(),
      user_id: auth.sub,
      plate_raw: input.plate_raw.trim(),
      plate_normalized: plateNormalized,
      vehicle_type: input.vehicle_type,
      make_model: input.make_model?.trim() ?? null,
      is_default: shouldBeDefault,
      created_at: new Date().toISOString(),
    };
    this.store.vehicles.set(vehicle.id, vehicle);
    return vehicle;
  }

         listVehicles(auth                  )                  {
    return Array.from(this.store.vehicles.values()).filter((v) => v.user_id === auth.sub);
  }
}
