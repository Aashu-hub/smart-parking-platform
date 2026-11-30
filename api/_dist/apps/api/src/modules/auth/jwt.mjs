// JWT Access Token + Rotating Refresh Token Utilities (PRD Section 5.1)

import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  DomainError,
  ErrorCode,
                  
                   
} from '../../../../../packages/shared-types/src/index.mjs';

                                   
              
                      
                                                                
                              
              
              
 

const DEFAULT_JWT_SECRET = process.env.JWT_DEV_SECRET || 'dev-local-jwt-secret-change-in-prod';

export function signAccessToken(
  claims                                       ,
  ttlSeconds = 900, // 15 minutes per PRD Section 5.1
  secret = DEFAULT_JWT_SECRET,
)         {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload                   = { ...claims, iat: now, exp: now + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyAccessToken(
  token        ,
  secret = DEFAULT_JWT_SECRET,
)                   {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Invalid access token format.');
  }
  const [header, body, sig] = parts;
  const expected = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Invalid access token signature.');
  }

  let parsed                  ;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))                    ;
  } catch {
    throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Malformed access token payload.');
  }

  const now = Math.floor(Date.now() / 1000);
  if (parsed.exp <= now) {
    throw new DomainError(ErrorCode.ERR_AUTH_INVALID_CREDENTIALS, 'Access token has expired.');
  }
  return parsed;
}

export function generateOpaqueRefreshToken()                                {
  const raw = randomBytes(32).toString('base64url');
  const hash = hashOpaqueToken(raw);
  return { raw, hash };
}

export function hashOpaqueToken(raw        )         {
  return createHash('sha256').update(raw).digest('hex');
}
