// Canonical Enums & Domain Constants (PRD Sections 4, 6, 9, 10)

export const GlobalRole = {
  COMMUTER: 'COMMUTER',
  RESIDENT: 'RESIDENT',
  SOCIETY_ADMIN: 'SOCIETY_ADMIN',
  SECURITY_GUARD: 'SECURITY_GUARD',
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
} as const;
export type GlobalRole = (typeof GlobalRole)[keyof typeof GlobalRole];

export const SocietyRole = {
  SOCIETY_ADMIN: 'SOCIETY_ADMIN',
  RESIDENT: 'RESIDENT',
  SECURITY_GUARD: 'SECURITY_GUARD',
} as const;
export type SocietyRole = (typeof SocietyRole)[keyof typeof SocietyRole];

export const VehicleType = {
  TWO_WHEELER: 'TWO_WHEELER',
  HATCHBACK: 'HATCHBACK',
  SEDAN: 'SEDAN',
  SUV: 'SUV',
  EV_FOUR_WHEELER: 'EV_FOUR_WHEELER',
} as const;
export type VehicleType = (typeof VehicleType)[keyof typeof VehicleType];

export const SocietyType = {
  RESIDENTIAL: 'RESIDENTIAL',
  COMMERCIAL: 'COMMERCIAL',
  MIXED: 'MIXED',
} as const;
export type SocietyType = (typeof SocietyType)[keyof typeof SocietyType];

export const KybStatus = {
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  REJECTED: 'REJECTED',
} as const;
export type KybStatus = (typeof KybStatus)[keyof typeof KybStatus];

export const MembershipVerificationStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REVOKED: 'REVOKED',
} as const;
export type MembershipVerificationStatus =
  (typeof MembershipVerificationStatus)[keyof typeof MembershipVerificationStatus];

export const CancellationPolicy = {
  FLEXIBLE: 'FLEXIBLE',
  MODERATE: 'MODERATE',
  STRICT: 'STRICT',
  ADMIN_FAULT: 'ADMIN_FAULT',
} as const;
export type CancellationPolicy = (typeof CancellationPolicy)[keyof typeof CancellationPolicy];

export const GateType = {
  ENTRY: 'ENTRY',
  EXIT: 'EXIT',
  BOTH: 'BOTH',
} as const;
export type GateType = (typeof GateType)[keyof typeof GateType];

export const SlotOwnershipType = {
  SOCIETY_COMMON: 'SOCIETY_COMMON',
  RESIDENT_OWNED: 'RESIDENT_OWNED',
} as const;
export type SlotOwnershipType = (typeof SlotOwnershipType)[keyof typeof SlotOwnershipType];

export const SlotApprovalStatus = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  ACTIVE: 'ACTIVE',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
} as const;
export type SlotApprovalStatus = (typeof SlotApprovalStatus)[keyof typeof SlotApprovalStatus];

export const SlotOccupancyState = {
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  OCCUPIED: 'OCCUPIED',
  OVERSTAY: 'OVERSTAY',
  MAINTENANCE: 'MAINTENANCE',
} as const;
export type SlotOccupancyState = (typeof SlotOccupancyState)[keyof typeof SlotOccupancyState];

export const BookingStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  CONFIRMED: 'CONFIRMED',
  CHECKED_IN: 'CHECKED_IN',
  OVERSTAYED: 'OVERSTAYED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
  EXPIRED_HOLD: 'EXPIRED_HOLD',
} as const;
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING_PAYMENT,
  BookingStatus.CONFIRMED,
  BookingStatus.CHECKED_IN,
  BookingStatus.OVERSTAYED,
];

export const VisitorPassStatus = {
  ACTIVE: 'ACTIVE',
  USED_FOR_ENTRY: 'USED_FOR_ENTRY',
  CLOSED: 'CLOSED',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED',
} as const;
export type VisitorPassStatus = (typeof VisitorPassStatus)[keyof typeof VisitorPassStatus];

export const GateSyncSource = {
  ONLINE: 'ONLINE',
  OFFLINE_SYNC: 'OFFLINE_SYNC',
  ANPR_AUTO: 'ANPR_AUTO',
} as const;
export type GateSyncSource = (typeof GateSyncSource)[keyof typeof GateSyncSource];

export const AlertSeverity = {
  INFO: 'INFO',
  WARNING: 'WARNING',
  CRITICAL: 'CRITICAL',
} as const;
export type AlertSeverity = (typeof AlertSeverity)[keyof typeof AlertSeverity];

export const PaymentType = {
  INITIAL: 'INITIAL',
  EXTENSION: 'EXTENSION',
  OVERSTAY: 'OVERSTAY',
  REFUND: 'REFUND',
} as const;
export type PaymentType = (typeof PaymentType)[keyof typeof PaymentType];

export const PaymentStatus = {
  CREATED: 'CREATED',
  AUTHORIZED: 'AUTHORIZED',
  CAPTURED: 'CAPTURED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const LedgerAccountCode = {
  GATEWAY_CLEARING_ASSET: 'GATEWAY_CLEARING_ASSET',
  GATEWAY_REFUND_CLEARING: 'GATEWAY_REFUND_CLEARING',
  PLATFORM_CONVENIENCE_REV: 'PLATFORM_CONVENIENCE_REV',
  PLATFORM_COMMISSION_REV: 'PLATFORM_COMMISSION_REV',
  TAX_PAYABLE_LIABILITY: 'TAX_PAYABLE_LIABILITY',
  SOCIETY_PAYABLE_LIABILITY: 'SOCIETY_PAYABLE_LIABILITY',
  RESIDENT_PAYABLE_LIABILITY: 'RESIDENT_PAYABLE_LIABILITY',
} as const;
export type LedgerAccountCode = (typeof LedgerAccountCode)[keyof typeof LedgerAccountCode];

export const LedgerDirection = {
  DEBIT: 'DEBIT',
  CREDIT: 'CREDIT',
} as const;
export type LedgerDirection = (typeof LedgerDirection)[keyof typeof LedgerDirection];

export const OutboxStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  SENT: 'SENT',
  DEAD_LETTER: 'DEAD_LETTER',
} as const;
export type OutboxStatus = (typeof OutboxStatus)[keyof typeof OutboxStatus];
