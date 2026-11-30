import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BookingStatus,
  VisitorPassStatus,
  ErrorCode,
  DomainError,
  assertBookingTransition,
  assertPassTransition,
  normalizeLicensePlate,
  formatVisitorDisplayName,
  maskPhoneNumber,
} from '../src/index.ts';

test('Booking state machine allows valid transitions and rejects illegal transitions with 409', () => {
  assert.doesNotThrow(() =>
    assertBookingTransition(BookingStatus.PENDING_PAYMENT, BookingStatus.CONFIRMED),
  );
  assert.doesNotThrow(() =>
    assertBookingTransition(BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN),
  );
  assert.doesNotThrow(() =>
    assertBookingTransition(BookingStatus.CHECKED_IN, BookingStatus.OVERSTAYED),
  );
  assert.doesNotThrow(() =>
    assertBookingTransition(BookingStatus.OVERSTAYED, BookingStatus.COMPLETED),
  );

  assert.throws(
    () => assertBookingTransition(BookingStatus.CANCELLED, BookingStatus.CHECKED_IN),
    (err: unknown) =>
      err instanceof DomainError &&
      err.code === ErrorCode.ERR_INVALID_STATE_TRANSITION &&
      err.httpStatus === 409,
  );
});

test('Visitor Pass state machine prevents duplicate entry transitions', () => {
  assert.doesNotThrow(() =>
    assertPassTransition(VisitorPassStatus.ACTIVE, VisitorPassStatus.USED_FOR_ENTRY),
  );
  assert.doesNotThrow(() =>
    assertPassTransition(VisitorPassStatus.USED_FOR_ENTRY, VisitorPassStatus.CLOSED),
  );
  assert.throws(
    () => assertPassTransition(VisitorPassStatus.USED_FOR_ENTRY, VisitorPassStatus.USED_FOR_ENTRY),
    (err: unknown) =>
      err instanceof DomainError && err.code === ErrorCode.ERR_INVALID_STATE_TRANSITION,
  );
});

test('License plate normalization strips spaces/hyphens and uppercases', () => {
  assert.equal(normalizeLicensePlate('ka 01 ab-1234'), 'KA01AB1234');
  assert.equal(normalizeLicensePlate('  MH-12 DE 9999 '), 'MH12DE9999');
  assert.throws(() => normalizeLicensePlate('!@#'), DomainError);
});

test('PII masking formats visitor names and hides phone middle digits', () => {
  assert.equal(formatVisitorDisplayName('Rohan Kumar'), 'Rohan K.');
  assert.equal(formatVisitorDisplayName('Meera'), 'Meera');
  assert.equal(maskPhoneNumber('+919876543210'), '+91******3210');
});
