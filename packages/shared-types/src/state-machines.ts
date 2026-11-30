// Formal State Machines (PRD Section 6.2)

import { BookingStatus, VisitorPassStatus } from './enums.ts';
import { DomainError, ErrorCode } from './errors.ts';

export const BOOKING_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  [BookingStatus.PENDING_PAYMENT]: [BookingStatus.CONFIRMED, BookingStatus.EXPIRED_HOLD],
  [BookingStatus.CONFIRMED]: [
    BookingStatus.CANCELLED,
    BookingStatus.CHECKED_IN,
    BookingStatus.NO_SHOW,
  ],
  [BookingStatus.CHECKED_IN]: [BookingStatus.COMPLETED, BookingStatus.OVERSTAYED],
  [BookingStatus.OVERSTAYED]: [BookingStatus.COMPLETED],
  [BookingStatus.COMPLETED]: [],
  [BookingStatus.CANCELLED]: [],
  [BookingStatus.NO_SHOW]: [],
  [BookingStatus.EXPIRED_HOLD]: [],
};

export const VISITOR_PASS_TRANSITIONS: Record<VisitorPassStatus, readonly VisitorPassStatus[]> = {
  [VisitorPassStatus.ACTIVE]: [
    VisitorPassStatus.USED_FOR_ENTRY,
    VisitorPassStatus.REVOKED,
    VisitorPassStatus.EXPIRED,
  ],
  [VisitorPassStatus.USED_FOR_ENTRY]: [VisitorPassStatus.CLOSED],
  [VisitorPassStatus.CLOSED]: [],
  [VisitorPassStatus.REVOKED]: [],
  [VisitorPassStatus.EXPIRED]: [],
};

export function canTransitionBooking(from: BookingStatus, to: BookingStatus): boolean {
  return BOOKING_TRANSITIONS[from].includes(to);
}

export function assertBookingTransition(from: BookingStatus, to: BookingStatus): void {
  if (!canTransitionBooking(from, to)) {
    throw new DomainError(
      ErrorCode.ERR_INVALID_STATE_TRANSITION,
      `Cannot transition booking from ${from} to ${to}.`,
      { from, to },
    );
  }
}

export function canTransitionPass(from: VisitorPassStatus, to: VisitorPassStatus): boolean {
  return VISITOR_PASS_TRANSITIONS[from].includes(to);
}

export function assertPassTransition(from: VisitorPassStatus, to: VisitorPassStatus): void {
  if (!canTransitionPass(from, to)) {
    throw new DomainError(
      ErrorCode.ERR_INVALID_STATE_TRANSITION,
      `Cannot transition visitor pass from ${from} to ${to}.`,
      { from, to },
    );
  }
}
