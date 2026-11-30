// Deterministic Minor-Unit Pricing, Cancellation, Overstay & Double-Entry Ledger Engine
// Implements PRD Sections 5.4, 8.4.4, 15.1.2, and 17.1

import {
  BookingStatus,
  CancellationPolicy,
  DomainError,
  ErrorCode,
  LedgerAccountCode,
  LedgerDirection,
  SlotOwnershipType,
} from '../../shared-types/src/index.mjs';

                             
                  
                
                          
                                
                          
                        
                                              
                                            
                                            
                                           
                                           
                                     
 

                                 
                   
                           
                           
                            
                             
                             
                               
                           
                             
 

                                   
                                  
                             
                       
                      
 

                                   
                          
                           
                         
                              
                                                    
                                                                
                                   
 

                                    
                             
                               
                  
                    
                           
                          
                           
                         
                                
                           
                                   
 

                                     
                     
                              
                                
                                    
                                       
 

                                
                       
                     
                       
                       
                                  
                      
                                
                           
                                   
 

                                 
                           
                         
                              
                           
                               
                                     
 

function roundHalfUp(numerator        , denominator        )         {
  if (numerator <= 0) return 0;
  return Math.round(numerator / denominator);
}

/**
 * Computes piecewise dynamic demand multiplier per PRD Section 15.1.2.
 */
export function computeDemandMultiplier(zoneOccupancyPct        )         {
  if (zoneOccupancyPct < 40) return 0.9;
  if (zoneOccupancyPct < 75) return 1.0;
  if (zoneOccupancyPct < 90) return 1.25;
  return 1.5;
}

/**
 * Deterministic minor-unit booking fare quote (PRD Section 5.4 & 17.1 Scenario A).
 */
export function calculateBookingQuote(input            )                 {
  const diffMs = input.endTime.getTime() - input.startTime.getTime();
  if (diffMs <= 0) {
    throw new DomainError(
      ErrorCode.ERR_VALIDATION_FAILED,
      'Booking end_time must be after start_time.',
    );
  }

  const minDurationMin = input.minDurationMin ?? 60;
  const incrementMin = input.incrementMin ?? 30;
  const platformFeeBps = input.platformFeeBps ?? 500;
  const minPlatformFeeMinor = input.minPlatformFeeMinor ?? 0;
  const taxRateBps = input.taxRateBps ?? 1800;
  const demandMultiplier = input.demandMultiplier ?? 1.0;
  const currency = input.currency ?? 'INR';

  const durationMinutes = Math.ceil(diffMs / 60_000);
  const effectiveDuration = Math.max(durationMinutes, minDurationMin);
  const billableUnits = Math.ceil(effectiveDuration / incrementMin);
  const billableMinutes = billableUnits * incrementMin;

  // Compute uncapped base amount in integer minor units
  const adjustedHourlyRate = Math.round(input.hourlyRateMinor * demandMultiplier);
  const uncappedBase = roundHalfUp(billableMinutes * adjustedHourlyRate, 60);

  let baseAmountMinor = uncappedBase;
  let dailyCapApplied = false;
  if (
    input.dailyCapMinor !== undefined &&
    input.dailyCapMinor !== null &&
    input.dailyCapMinor > 0 &&
    uncappedBase > input.dailyCapMinor
  ) {
    baseAmountMinor = input.dailyCapMinor;
    dailyCapApplied = true;
  }

  const rawPlatformFee = roundHalfUp(baseAmountMinor * platformFeeBps, 10_000);
  const platformFeeMinor = Math.max(minPlatformFeeMinor, rawPlatformFee);

  const promoDiscountMinor = Math.min(
    Math.max(0, input.promoDiscountMinor ?? 0),
    baseAmountMinor + platformFeeMinor,
  );

  const taxableBase = Math.max(0, baseAmountMinor + platformFeeMinor - promoDiscountMinor);
  const taxAmountMinor = roundHalfUp(taxableBase * taxRateBps, 10_000);
  const totalAmountMinor = taxableBase + taxAmountMinor;

  return {
    currency,
    duration_minutes: durationMinutes,
    billable_minutes: billableMinutes,
    base_amount_minor: baseAmountMinor,
    daily_cap_applied: dailyCapApplied,
    platform_fee_minor: platformFeeMinor,
    promo_discount_minor: promoDiscountMinor,
    tax_amount_minor: taxAmountMinor,
    total_amount_minor: totalAmountMinor,
  };
}

/**
 * Builds balanced double-entry ledger rows for a captured payment (PRD Section 17.1 Scenario A).
 */
export function calculateSplitLedger(input                  )                     {
  const promoDiscount = input.promoDiscountMinor ?? 0;
  const netBaseForSplit = Math.max(0, input.baseAmountMinor - promoDiscount);
  const totalGross = netBaseForSplit + input.platformFeeMinor + input.taxAmountMinor;

  const platformCommission = roundHalfUp(netBaseForSplit * input.platformCommissionBps, 10_000);
  const netSlotPool = netBaseForSplit - platformCommission;

  let residentShare = 0;
  let societyShare = netSlotPool;

  if (input.ownershipType === SlotOwnershipType.RESIDENT_OWNED) {
    residentShare = roundHalfUp(netSlotPool * input.residentShareBps, 10_000);
    societyShare = netSlotPool - residentShare;
  }

  const entries                     = [
    {
      account_code: LedgerAccountCode.GATEWAY_CLEARING_ASSET,
      direction: LedgerDirection.DEBIT,
      amount_minor: totalGross,
      description: 'Gross funds captured from Commuter',
    },
  ];

  if (input.platformFeeMinor > 0) {
    entries.push({
      account_code: LedgerAccountCode.PLATFORM_CONVENIENCE_REV,
      direction: LedgerDirection.CREDIT,
      amount_minor: input.platformFeeMinor,
      description: 'Commuter convenience fee',
    });
  }

  if (platformCommission > 0) {
    entries.push({
      account_code: LedgerAccountCode.PLATFORM_COMMISSION_REV,
      direction: LedgerDirection.CREDIT,
      amount_minor: platformCommission,
      description: 'Marketplace commission on slot base',
    });
  }

  if (input.taxAmountMinor > 0) {
    entries.push({
      account_code: LedgerAccountCode.TAX_PAYABLE_LIABILITY,
      direction: LedgerDirection.CREDIT,
      amount_minor: input.taxAmountMinor,
      description: 'GST/VAT tax collected',
    });
  }

  if (societyShare > 0) {
    entries.push({
      account_code: LedgerAccountCode.SOCIETY_PAYABLE_LIABILITY,
      direction: LedgerDirection.CREDIT,
      amount_minor: societyShare,
      description:
        input.ownershipType === SlotOwnershipType.RESIDENT_OWNED
          ? 'Society maintenance share of net pool'
          : 'Society common slot net payout',
    });
  }

  if (residentShare > 0) {
    entries.push({
      account_code: LedgerAccountCode.RESIDENT_PAYABLE_LIABILITY,
      direction: LedgerDirection.CREDIT,
      amount_minor: residentShare,
      description: 'Resident owner share of net pool',
    });
  }

  assertLedgerZeroSum(entries);
  return entries;
}

/**
 * Evaluates standardized cancellation & refund policy matrix (PRD Section 5.4 & 17.1 Scenario B).
 */
export function calculateCancellationRefund(input                   )                     {
  const minutesBeforeStart = (input.startTime.getTime() - input.cancelledAt.getTime()) / 60_000;
  const isCheckedIn = input.bookingStatus === BookingStatus.CHECKED_IN;

  let refundPct = 0;
  let courtesyCreditEligible = false;

  if (input.policy === CancellationPolicy.ADMIN_FAULT) {
    refundPct = 100;
    courtesyCreditEligible = !isCheckedIn;
  } else if (isCheckedIn) {
    refundPct = 0;
  } else if (input.policy === CancellationPolicy.FLEXIBLE) {
    if (minutesBeforeStart >= 120) refundPct = 100;
    else if (minutesBeforeStart >= 30) refundPct = 75;
    else refundPct = 0;
  } else if (input.policy === CancellationPolicy.MODERATE) {
    if (minutesBeforeStart >= 360) refundPct = 100;
    else if (minutesBeforeStart >= 120) refundPct = 50;
    else refundPct = 0;
  } else if (input.policy === CancellationPolicy.STRICT) {
    if (minutesBeforeStart >= 1440) refundPct = 80;
    else refundPct = 0;
  }

  const refundAmountMinor = roundHalfUp(input.totalAmountMinor * refundPct, 100);
  const retainedAmountMinor = input.totalAmountMinor - refundAmountMinor;

  const reversalEntries                     = [];

  if (refundAmountMinor > 0) {
    const originalCredits = calculateSplitLedger({
      baseAmountMinor: input.baseAmountMinor,
      platformFeeMinor: input.platformFeeMinor,
      taxAmountMinor: input.taxAmountMinor,
      platformCommissionBps: input.platformCommissionBps,
      residentShareBps: input.residentShareBps,
      ownershipType: input.ownershipType,
    }).filter((e) => e.direction === LedgerDirection.CREDIT);

    let allocatedDebits = 0;
    originalCredits.forEach((credit, index) => {
      const isLast = index === originalCredits.length - 1;
      const debitAmount = isLast
        ? refundAmountMinor - allocatedDebits
        : roundHalfUp(credit.amount_minor * refundPct, 100);

      if (debitAmount > 0) {
        allocatedDebits += debitAmount;
        reversalEntries.push({
          account_code: credit.account_code,
          direction: LedgerDirection.DEBIT,
          amount_minor: debitAmount,
          description: `Refund reversal (${refundPct}%) — ${credit.description}`,
        });
      }
    });

    reversalEntries.push({
      account_code: LedgerAccountCode.GATEWAY_REFUND_CLEARING,
      direction: LedgerDirection.CREDIT,
      amount_minor: refundAmountMinor,
      description: `Commuter refund clearing (${refundPct}%)`,
    });

    assertLedgerZeroSum(reversalEntries);
  }

  return {
    refund_pct: refundPct,
    refund_amount_minor: refundAmountMinor,
    retained_amount_minor: retainedAmountMinor,
    courtesy_credit_eligible: courtesyCreditEligible,
    reversal_entries: reversalEntries,
  };
}

/**
 * Computes overstay minutes, slab billing, tax, and double-entry split ledger (PRD Section 17.1 Scenario C).
 */
export function calculateOverstayFee(input               )                 {
  const graceCutoffMs = input.bookingEndTime.getTime() + input.exitGraceMin * 60_000;
  const elapsedPastGraceMs = input.checkedOutAt.getTime() - graceCutoffMs;

  if (elapsedPastGraceMs <= 0) {
    return {
      overstay_minutes: 0,
      billable_slabs: 0,
      overstay_base_minor: 0,
      tax_amount_minor: 0,
      total_overstay_minor: 0,
      ledger_entries: [],
    };
  }

  const overstayMinutes = Math.ceil(elapsedPastGraceMs / 60_000);
  const billableSlabs = Math.ceil(overstayMinutes / input.incrementMin);
  const billableMinutes = billableSlabs * input.incrementMin;
  const overstayBaseMinor = roundHalfUp(billableMinutes * input.overstayHourlyRateMinor, 60);
  const taxRateBps = input.taxRateBps ?? 1800;
  const taxAmountMinor = roundHalfUp(overstayBaseMinor * taxRateBps, 10_000);
  const totalOverstayMinor = overstayBaseMinor + taxAmountMinor;

  const ledgerEntries = calculateSplitLedger({
    baseAmountMinor: overstayBaseMinor,
    platformFeeMinor: 0,
    taxAmountMinor,
    platformCommissionBps: input.platformCommissionBps,
    residentShareBps: input.residentShareBps,
    ownershipType: input.ownershipType,
  });

  return {
    overstay_minutes: overstayMinutes,
    billable_slabs: billableSlabs,
    overstay_base_minor: overstayBaseMinor,
    tax_amount_minor: taxAmountMinor,
    total_overstay_minor: totalOverstayMinor,
    ledger_entries: ledgerEntries,
  };
}

/**
 * Verifies the fundamental accounting invariant: SUM(DEBIT) === SUM(CREDIT).
 */
export function assertLedgerZeroSum(entries                             )       {
  let debits = 0;
  let credits = 0;
  for (const entry of entries) {
    if (entry.amount_minor <= 0 || !Number.isInteger(entry.amount_minor)) {
      throw new Error(`Ledger entry amount_minor must be a positive integer, got ${entry.amount_minor}`);
    }
    if (entry.direction === LedgerDirection.DEBIT) debits += entry.amount_minor;
    else credits += entry.amount_minor;
  }
  if (debits !== credits) {
    throw new Error(`Ledger zero-sum violation: DEBIT=${debits} !== CREDIT=${credits}`);
  }
}
