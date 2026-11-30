// Cryptographic Ed25519 QR Visitor Pass Protocol (Online + Offline)
// Implements PRD Sections 5.5 and 8.4.3

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
} from 'node:crypto';
import { DomainError, ErrorCode } from '../../shared-types/src/index.mjs';

                            
              
                        
                       
 

                                       
       
                                
                                           
                            
                           
                                          
                                                                
                                        
                                         
                                  
                                         
 

                                    
                   
                                
                             
                   
 

const QR_PREFIX = 'SPV1';
// Unambiguous uppercase alphanumeric alphabet (excludes 0/O and 1/I per PRD Section 11.1)
const GATE_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Generates an Ed25519 asymmetric keypair for signing & verifying Visitor Passes.
 */
export function generateQrKeyPair(kid = 'k2026_11')            {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  return { kid, privateKeyPem: privateKey, publicKeyPem: publicKey };
}

/**
 * Generates a cryptographically random 8-character human-readable fallback Gate Code (e.g., "PK-8492-XZ").
 */
export function generateGateCode()         {
  const bytes = randomBytes(6);
  let chars = '';
  for (let i = 0; i < 6; i++) {
    chars += GATE_CODE_ALPHABET[bytes[i] % GATE_CODE_ALPHABET.length];
  }
  return `PK-${chars.slice(0, 4)}-${chars.slice(4, 6)}`;
}

/**
 * Generates a short random hex nonce for replay protection.
 */
export function generatePassNonce()         {
  return randomBytes(6).toString('hex');
}

/**
 * Signs a compact VisitorPassQrPayload with Ed25519 and formats as:
 * SPV1.<base64url(payload)>.<base64url(ed25519_sign(payload_bytes))>
 */
export function signVisitorPass(
  payload                      ,
  privateKeyPem        ,
  gateCode = generateGateCode(),
)                    {
  const payloadJson = JSON.stringify(payload);
  const payloadBase64Url = Buffer.from(payloadJson, 'utf8').toString('base64url');
  const privateKey = createPrivateKey(privateKeyPem);
  const signatureBuffer = sign(null, Buffer.from(payloadBase64Url, 'utf8'), privateKey);
  const signatureBase64Url = signatureBuffer.toString('base64url');
  const qrString = `${QR_PREFIX}.${payloadBase64Url}.${signatureBase64Url}`;

  return {
    qrString,
    payload,
    signatureBase64Url,
    gateCode,
  };
}

/**
 * Verifies an Ed25519 signed QR string using a key-rotation map (`kid -> publicKeyPem`).
 * Works identically online on the backend and offline on the Security Guard Gate Tablet.
 */
export function verifyVisitorPass(
  qrString        ,
  publicKeysByKid                        ,
)                       {
  const parts = qrString.trim().split('.');
  if (parts.length !== 3 || parts[0] !== QR_PREFIX) {
    throw new DomainError(
      ErrorCode.ERR_PASS_INVALID_SIGNATURE,
      'QR pass format is invalid or corrupted.',
    );
  }

  const [, payloadBase64Url, signatureBase64Url] = parts;

  let parsed                      ;
  try {
    const decoded = Buffer.from(payloadBase64Url, 'base64url').toString('utf8');
    parsed = JSON.parse(decoded)                        ;
  } catch {
    throw new DomainError(
      ErrorCode.ERR_PASS_INVALID_SIGNATURE,
      'QR pass payload could not be decoded.',
    );
  }

  if (!parsed || parsed.v !== 1 || !parsed.kid || !parsed.pid || !parsed.sid) {
    throw new DomainError(
      ErrorCode.ERR_PASS_INVALID_SIGNATURE,
      'QR pass payload is missing required fields.',
    );
  }

  const publicKeyPem = publicKeysByKid[parsed.kid];
  if (!publicKeyPem) {
    throw new DomainError(
      ErrorCode.ERR_PASS_INVALID_SIGNATURE,
      `Unknown signing key id "${parsed.kid}".`,
    );
  }

  let isValid = false;
  try {
    const publicKey = createPublicKey(publicKeyPem);
    const sigBytes = Buffer.from(signatureBase64Url, 'base64url');
    isValid = verify(null, Buffer.from(payloadBase64Url, 'utf8'), publicKey, sigBytes);
  } catch {
    isValid = false;
  }

  if (!isValid) {
    throw new DomainError(
      ErrorCode.ERR_PASS_INVALID_SIGNATURE,
      'QR pass cryptographic signature verification failed.',
    );
  }

  return parsed;
}
