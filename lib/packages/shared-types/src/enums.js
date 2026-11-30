// Canonical Enums & Domain Constants (PRD Sections 4, 6, 9, 10)

export const GlobalRole = {
  COMMUTER: 'COMMUTER',
  RESIDENT: 'RESIDENT',
  SOCIETY_ADMIN: 'SOCIETY_ADMIN',
  SECURITY_GUARD: 'SECURITY_GUARD',
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
}         ;
                                                                      

export const SocietyRole = {
  SOCIETY_ADMIN: 'SOCIETY_ADMIN',
  RESIDENT: 'RESIDENT',
  SECURITY_GUARD: 'SECURITY_GUARD',
}         ;
                                                                         

export const VehicleType = {
  TWO_WHEELER: 'TWO_WHEELER',
  HATCHBACK: 'HATCHBACK',
  SEDAN: 'SEDAN',
  SUV: 'SUV',
  EV_FOUR_WHEELER: 'EV_FOUR_WHEELER',
}         ;
                                                                         

export const SocietyType = {
  RESIDENTIAL: 'RESIDENTIAL',
  COMMERCIAL: 'COMMERCIAL',
  MIXED: 'MIXED',
}         ;
                                                                         

export const KybStatus = {
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  REJECTED: 'REJECTED',
}         ;
                                                                   

export const MembershipVerificationStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REVOKED: 'REVOKED',
}         ;
                                          
                                                                                   

export const CancellationPolicy = {
  FLEXIBLE: 'FLEXIBLE',
  MODERATE: 'MODERATE',
  STRICT: 'STRICT',
  ADMIN_FAULT: 'ADMIN_FAULT',
}         ;
                                                                                              

export const GateType = {
  ENTRY: 'ENTRY',
  EXIT: 'EXIT',
  BOTH: 'BOTH',
}         ;
                                                                

export const SlotOwnershipType = {
  SOCIETY_COMMON: 'SOCIETY_COMMON',
  RESIDENT_OWNED: 'RESIDENT_OWNED',
}         ;
                                                                                           

export const SlotApprovalStatus = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  ACTIVE: 'ACTIVE',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
}         ;
                                                                                              

export const SlotOccupancyState = {
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  OCCUPIED: 'OCCUPIED',
  OVERSTAY: 'OVERSTAY',
  MAINTENANCE: 'MAINTENANCE',
}         ;
                                                                                              

export const BookingStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  CONFIRMED: 'CONFIRMED',
  CHECKED_IN: 'CHECKED_IN',
  OVERSTAYED: 'OVERSTAYED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
  EXPIRED_HOLD: 'EXPIRED_HOLD',
}         ;
                                                                               

export const ACTIVE_BOOKING_STATUSES                           = [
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
}         ;
                                                                                           

export const GateSyncSource = {
  ONLINE: 'ONLINE',
  OFFLINE_SYNC: 'OFFLINE_SYNC',
  ANPR_AUTO: 'ANPR_AUTO',
}         ;
                                                                                  

export const AlertSeverity = {
  INFO: 'INFO',
  WARNING: 'WARNING',
  CRITICAL: 'CRITICAL',
}         ;
                                                                               

export const PaymentType = {
  INITIAL: 'INITIAL',
  EXTENSION: 'EXTENSION',
  OVERSTAY: 'OVERSTAY',
  REFUND: 'REFUND',
}         ;
                                                                         

export const PaymentStatus = {
  CREATED: 'CREATED',
  AUTHORIZED: 'AUTHORIZED',
  CAPTURED: 'CAPTURED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
}         ;
                                                                               

export const LedgerAccountCode = {
  GATEWAY_CLEARING_ASSET: 'GATEWAY_CLEARING_ASSET',
  GATEWAY_REFUND_CLEARING: 'GATEWAY_REFUND_CLEARING',
  PLATFORM_CONVENIENCE_REV: 'PLATFORM_CONVENIENCE_REV',
  PLATFORM_COMMISSION_REV: 'PLATFORM_COMMISSION_REV',
  TAX_PAYABLE_LIABILITY: 'TAX_PAYABLE_LIABILITY',
  SOCIETY_PAYABLE_LIABILITY: 'SOCIETY_PAYABLE_LIABILITY',
  RESIDENT_PAYABLE_LIABILITY: 'RESIDENT_PAYABLE_LIABILITY',
}         ;
                                                                                           

export const LedgerDirection = {
  DEBIT: 'DEBIT',
  CREDIT: 'CREDIT',
}         ;
                                                                                     

export const OutboxStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  SENT: 'SENT',
  DEAD_LETTER: 'DEAD_LETTER',
}         ;
                                                                            
