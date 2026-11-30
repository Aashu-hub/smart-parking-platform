import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBookingQuote,
  calculateSplitLedger,
  calculateCancellationRefund,
  calculateOverstayFee,
  computeDemandMultiplier,
  assertLedgerZeroSum,
} from '../src/index.ts';
import {
  BookingStatus,
  CancellationPolicy,
  LedgerAccountCode,
  LedgerDirection,
  SlotOwnershipType,
} from '../../shared-types/src/index.ts';

test('PRD Scenario A: Resident-owned 8-hour booking with daily cap & balanced split ledger', () => {
  const quote = calculateBookingQuote({
    startTime: new Date('2026-12-01T09:00:00Z'),
    endTime: new Date('2026-12-01T17:00:00Z'),
    hourlyRateMinor: 6000,
    dailyCapMinor: 35000,
    minDurationMin: 60,
    incrementMin: 30,
    platformFeeBps: 500,
    taxRateBps: 1800,
  });

  assert.equal(quote.daily_cap_applied, true);
  assert.equal(quote.base_amount_minor, 35000);
  assert.equal(quote.platform_fee_minor, 1750);
  assert.equal(quote.tax_amount_minor, 6615);
  assert.equal(quote.total_amount_minor, 43365);

  const ledger = calculateSplitLedger({
    baseAmountMinor: quote.base_amount_minor,
    platformFeeMinor: quote.platform_fee_minor,
    taxAmountMinor: quote.tax_amount_minor,
    platformCommissionBps: 1500,
    residentShareBps: 8000,
    ownershipType: SlotOwnershipType.RESIDENT_OWNED,
  });

  assert.doesNotThrow(() => assertLedgerZeroSum(ledger));

  const byCode = Object.fromEntries(ledger.map((e) => [e.account_code, e.amount_minor]));
  assert.equal(byCode[LedgerAccountCode.GATEWAY_CLEARING_ASSET], 43365);
  assert.equal(byCode[LedgerAccountCode.PLATFORM_CONVENIENCE_REV], 1750);
  assert.equal(byCode[LedgerAccountCode.PLATFORM_COMMISSION_REV], 5250);
  assert.equal(byCode[LedgerAccountCode.TAX_PAYABLE_LIABILITY], 6615);
  assert.equal(byCode[LedgerAccountCode.SOCIETY_PAYABLE_LIABILITY], 5950);
  assert.equal(byCode[LedgerAccountCode.RESIDENT_PAYABLE_LIABILITY], 23800);
});

test('PRD Scenario B: Flexible cancellation 90 min before start refunds 75% with balanced reversal ledger', () => {
  const result = calculateCancellationRefund({
    policy: CancellationPolicy.FLEXIBLE,
    bookingStatus: BookingStatus.CONFIRMED,
    startTime: new Date('2026-12-01T10:00:00Z'),
    cancelledAt: new Date('2026-12-01T08:30:00Z'), // 90 min before
    baseAmountMinor: 20000,
    platformFeeMinor: 1000,
    taxAmountMinor: 3780,
    totalAmountMinor: 24780,
    platformCommissionBps: 1500,
    residentShareBps: 8000,
    ownershipType: SlotOwnershipType.RESIDENT_OWNED,
  });

  assert.equal(result.refund_pct, 75);
  assert.equal(result.refund_amount_minor, 18585);
  assert.equal(result.retained_amount_minor, 6195);
  assert.doesNotThrow(() => assertLedgerZeroSum(result.reversal_entries));

  const refundCredit = result.reversal_entries.find(
    (e) =>
      e.account_code === LedgerAccountCode.GATEWAY_REFUND_CLEARING &&
      e.direction === LedgerDirection.CREDIT,
  );
  assert.equal(refundCredit?.amount_minor, 18585);
});

test('Cancellation matrix covers boundary timestamps across all 4 tiers', () => {
  const start = new Date('2026-12-01T12:00:00Z');
  const common = {
    bookingStatus: BookingStatus.CONFIRMED,
    startTime: start,
    baseAmountMinor: 10000,
    platformFeeMinor: 500,
    taxAmountMinor: 1890,
    totalAmountMinor: 12390,
    platformCommissionBps: 1500,
    residentShareBps: 8000,
    ownershipType: SlotOwnershipType.SOCIETY_COMMON,
  };

  // Flexible >= 120m -> 100%, < 30m -> 0%
  assert.equal(
    calculateCancellationRefund({
      ...common,
      policy: CancellationPolicy.FLEXIBLE,
      cancelledAt: new Date('2026-12-01T10:00:00Z'),
    }).refund_pct,
    100,
  );
  assert.equal(
    calculateCancellationRefund({
      ...common,
      policy: CancellationPolicy.FLEXIBLE,
      cancelledAt: new Date('2026-12-01T11:50:00Z'),
    }).refund_pct,
    0,
  );

  // Moderate >= 6h -> 100%, 2-6h -> 50%, < 2h -> 0%
  assert.equal(
    calculateCancellationRefund({
      ...common,
      policy: CancellationPolicy.MODERATE,
      cancelledAt: new Date('2026-12-01T09:00:00Z'),
    }).refund_pct,
    50,
  );

  // Strict >= 24h -> 80%, < 24h -> 0%
  assert.equal(
    calculateCancellationRefund({
      ...common,
      policy: CancellationPolicy.STRICT,
      cancelledAt: new Date('2026-11-30T11:00:00Z'),
    }).refund_pct,
    80,
  );

  // Admin fault -> 100% + courtesy credit
  const adminFault = calculateCancellationRefund({
    ...common,
    policy: CancellationPolicy.ADMIN_FAULT,
    cancelledAt: new Date('2026-12-01T11:55:00Z'),
  });
  assert.equal(adminFault.refund_pct, 100);
  assert.equal(adminFault.courtesy_credit_eligible, true);
});

test('PRD Scenario C: Overstay settlement 42 minutes past grace period', () => {
  const overstay = calculateOverstayFee({
    bookingEndTime: new Date('2026-12-01T18:00:00Z'),
    checkedOutAt: new Date('2026-12-01T18:57:00Z'),
    exitGraceMin: 15,
    incrementMin: 30,
    overstayHourlyRateMinor: 15000,
    taxRateBps: 1800,
    platformCommissionBps: 1500,
    residentShareBps: 8000,
    ownershipType: SlotOwnershipType.RESIDENT_OWNED,
  });

  assert.equal(overstay.overstay_minutes, 42);
  assert.equal(overstay.billable_slabs, 2);
  assert.equal(overstay.overstay_base_minor, 15000);
  assert.equal(overstay.tax_amount_minor, 2700);
  assert.equal(overstay.total_overstay_minor, 17700);
  assert.doesNotThrow(() => assertLedgerZeroSum(overstay.ledger_entries));
});

test('Dynamic demand multiplier follows piecewise step curve', () => {
  assert.equal(computeDemandMultiplier(25), 0.9);
  assert.equal(computeDemandMultiplier(60), 1.0);
  assert.equal(computeDemandMultiplier(82), 1.25);
  assert.equal(computeDemandMultiplier(95), 1.5);
});
