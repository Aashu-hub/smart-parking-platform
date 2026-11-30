// Society Admin & Platform Ops Analytics, Live Dashboard & Financial Reports (PRD Section 5.7 & 10.3.F)

import {
  BookingStatus,
  LedgerAccountCode,
  LedgerDirection,
  SlotApprovalStatus,
  SlotOccupancyState,
  SocietyRole,
} from '../../../../../packages/shared-types/src/index.mjs';
import { PlatformStore } from '../../db/store.mjs';
                                                       
import { requireSocietyTenant } from '../auth/rbac.mjs';

export class AnalyticsService {
                   store               ;

  constructor(store               ) {
    this.store = store;
  }

         getLiveDashboard(auth                  , societyId        ) {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN]);

    const slots = Array.from(this.store.slots.values()).filter((s) => s.society_id === societyId);
    const zones = Array.from(this.store.zones.values()).filter((z) => z.society_id === societyId);
    const bookings = Array.from(this.store.bookings.values()).filter(
      (b) => b.society_id === societyId,
    );
    const alerts = Array.from(this.store.securityAlerts.values())
      .filter((a) => a.society_id === societyId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const activeListed = slots.filter((s) => s.approval_status === SlotApprovalStatus.ACTIVE).length;
    const currentlyOccupied = slots.filter(
      (s) =>
        s.occupancy_state === SlotOccupancyState.OCCUPIED ||
        s.occupancy_state === SlotOccupancyState.OVERSTAY,
    ).length;
    const overstayCount = slots.filter(
      (s) => s.occupancy_state === SlotOccupancyState.OVERSTAY,
    ).length;
    const pendingApprovals = slots.filter(
      (s) => s.approval_status === SlotApprovalStatus.PENDING_APPROVAL,
    );

    const grossRevenueMinor = this.sumSocietyLedgerAccount(
      societyId,
      LedgerAccountCode.GATEWAY_CLEARING_ASSET,
      LedgerDirection.DEBIT,
    );

    return {
      society_id: societyId,
      kpis: {
        total_slots: slots.length,
        active_listed: activeListed,
        currently_occupied: currentlyOccupied,
        expected_upcoming: bookings.filter((b) => b.status === BookingStatus.CONFIRMED).length,
        overstay_alerts: overstayCount,
        pending_slot_approvals: pendingApprovals.length,
        gross_revenue_minor: grossRevenueMinor,
      },
      zones: zones.map((z) => ({
        ...z,
        slots: slots.filter((s) => s.zone_id === z.id),
      })),
      pending_approvals: pendingApprovals,
      recent_alerts: alerts.slice(0, 15),
    };
  }

          sumSocietyLedgerAccount(
    societyId        ,
    accountCode                   ,
    netDirection                 ,
  )         {
    let total = 0;
    for (const entry of this.store.ledgerEntries) {
      if (entry.society_id !== societyId || entry.account_code !== accountCode) continue;
      if (entry.direction === netDirection) total += entry.amount_minor;
      else total -= entry.amount_minor;
    }
    return total;
  }

         getUtilizationReport(
    auth                  ,
    societyId        ,
    period                                                          = {},
  ) {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN]);

    const slots = Array.from(this.store.slots.values()).filter(
      (s) => s.society_id === societyId && s.approval_status === SlotApprovalStatus.ACTIVE,
    );
    const bookings = Array.from(this.store.bookings.values()).filter(
      (b) => b.society_id === societyId,
    );

    const confirmedOrDone = bookings.filter((b) =>
      [
        BookingStatus.CONFIRMED,
        BookingStatus.CHECKED_IN,
        BookingStatus.OVERSTAYED,
        BookingStatus.COMPLETED,
      ].includes(b.status),
    );
    const cancelledCount = bookings.filter((b) => b.status === BookingStatus.CANCELLED).length;
    const bookedSlotHours = confirmedOrDone.reduce((acc, b) => {
      const hrs = (new Date(b.end_time).getTime() - new Date(b.start_time).getTime()) / 3_600_000;
      return acc + Math.max(0, hrs);
    }, 0);

    const availableSlotHours = Math.max(1, slots.length * 12); // 12 daytime hours/day baseline
    const utilizationPct = Number(((bookedSlotHours / availableSlotHours) * 100).toFixed(1));

    const grossBookingRevenueMinor = this.sumSocietyLedgerAccount(
      societyId,
      LedgerAccountCode.GATEWAY_CLEARING_ASSET,
      LedgerDirection.DEBIT,
    );
    const platformCommissionMinor = this.sumSocietyLedgerAccount(
      societyId,
      LedgerAccountCode.PLATFORM_COMMISSION_REV,
      LedgerDirection.CREDIT,
    );
    const netSocietyPayoutMinor = this.sumSocietyLedgerAccount(
      societyId,
      LedgerAccountCode.SOCIETY_PAYABLE_LIABILITY,
      LedgerDirection.CREDIT,
    );
    const netResidentPayoutMinor = this.sumSocietyLedgerAccount(
      societyId,
      LedgerAccountCode.RESIDENT_PAYABLE_LIABILITY,
      LedgerDirection.CREDIT,
    );

    const report = {
      society_id: societyId,
      period: { from: period.from ?? '2026-11-01', to: period.to ?? '2026-11-30' },
      summary: {
        total_active_slots: slots.length,
        available_slot_hours: availableSlotHours,
        booked_slot_hours: Number(bookedSlotHours.toFixed(1)),
        utilization_pct: utilizationPct,
        total_confirmed_bookings: confirmedOrDone.length,
        cancellation_rate_pct:
          confirmedOrDone.length + cancelledCount > 0
            ? Number(((cancelledCount / (confirmedOrDone.length + cancelledCount)) * 100).toFixed(1))
            : 0,
        gross_booking_revenue_minor: grossBookingRevenueMinor,
        platform_commission_minor: platformCommissionMinor,
        net_society_payout_minor: netSocietyPayoutMinor,
        net_resident_payout_minor: netResidentPayoutMinor,
      },
    };

    if (period.format === 'csv') {
      const headers = Object.keys(report.summary).join(',');
      const values = Object.values(report.summary).join(',');
      return { format: 'csv', csv: `${headers}\n${values}\n` };
    }

    return report;
  }

         getPayouts(auth                  , societyId        ) {
    requireSocietyTenant(auth, societyId, [SocietyRole.SOCIETY_ADMIN]);

    return {
      society_id: societyId,
      net_society_payable_minor: this.sumSocietyLedgerAccount(
        societyId,
        LedgerAccountCode.SOCIETY_PAYABLE_LIABILITY,
        LedgerDirection.CREDIT,
      ),
      net_resident_payable_minor: this.sumSocietyLedgerAccount(
        societyId,
        LedgerAccountCode.RESIDENT_PAYABLE_LIABILITY,
        LedgerDirection.CREDIT,
      ),
      tax_payable_minor: this.sumSocietyLedgerAccount(
        societyId,
        LedgerAccountCode.TAX_PAYABLE_LIABILITY,
        LedgerDirection.CREDIT,
      ),
      next_settlement_window: 'T + 2 business days',
    };
  }
}
