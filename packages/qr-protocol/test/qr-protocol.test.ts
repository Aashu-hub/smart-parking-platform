import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateQrKeyPair,
  generateGateCode,
  generatePassNonce,
  signVisitorPass,
  verifyVisitorPass,
} from '../src/index.ts';
import { DomainError, ErrorCode } from '../../shared-types/src/index.ts';

test('Ed25519 QR Visitor Pass signs, stays compact, and verifies round-trip', () => {
  const keyPair = generateQrKeyPair('k2026_11');
  const signed = signVisitorPass(
    {
      v: 1,
      pid: '9f2c1a81',
      bid: 'SP-261201-8492',
      sid: 'soc_prestige_01',
      slt: 'B1-024',
      plt: 'KA01AB1234',
      usr: 'Rohan K.',
      vf: 1795921200,
      vu: 1795957200,
      nnc: generatePassNonce(),
      kid: keyPair.kid,
    },
    keyPair.privateKeyPem,
  );

  assert.ok(signed.qrString.startsWith('SPV1.'));
  assert.match(signed.gateCode, /^PK-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{2}$/);

  const verified = verifyVisitorPass(signed.qrString, { [keyPair.kid]: keyPair.publicKeyPem });
  assert.equal(verified.pid, '9f2c1a81');
  assert.equal(verified.plt, 'KA01AB1234');
  assert.equal(verified.slt, 'B1-024');
});

test('Tampered QR payload fails verification with ERR_PASS_INVALID_SIGNATURE', () => {
  const keyPair = generateQrKeyPair('k2026_11');
  const signed = signVisitorPass(
    {
      v: 1,
      pid: 'pass_001',
      bid: 'SP-261201-1111',
      sid: 'soc_prestige_01',
      slt: 'B1-001',
      plt: 'KA01AB1234',
      usr: 'Rohan K.',
      vf: 1795921200,
      vu: 1795957200,
      nnc: generatePassNonce(),
      kid: keyPair.kid,
    },
    keyPair.privateKeyPem,
  );

  // Tamper with a single character in the payload segment
  const parts = signed.qrString.split('.');
  const flippedChar = parts[1][5] === 'A' ? 'B' : 'A';
  const tampered = `${parts[0]}.${parts[1].slice(0, 5)}${flippedChar}${parts[1].slice(6)}.${parts[2]}`;

  assert.throws(
    () => verifyVisitorPass(tampered, { [keyPair.kid]: keyPair.publicKeyPem }),
    (err: unknown) =>
      err instanceof DomainError &&
      err.code === ErrorCode.ERR_PASS_INVALID_SIGNATURE &&
      err.httpStatus === 400,
  );
});

test('Gate code generator avoids ambiguous 0/O and 1/I characters', () => {
  for (let i = 0; i < 50; i++) {
    const code = generateGateCode();
    assert.doesNotMatch(code, /[0O1I]/);
  }
});
