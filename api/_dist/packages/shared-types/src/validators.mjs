// Validation & PII Masking Helpers (PRD Sections 5.1, 11.1, 12.1)

import { DomainError, ErrorCode } from './errors.mjs';

const INDIA_PLATE_REGEX = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/;
const GENERIC_PLATE_REGEX = /^[A-Z0-9]{4,12}$/;

/**
 * Strips spaces and hyphens and uppercases a license plate.
 * Example: "ka 01 ab-1234" -> "KA01AB1234"
 */
export function normalizeLicensePlate(plateRaw        , region                   = 'IN')         {
  const normalized = plateRaw.trim().toUpperCase().replace(/[\s-]+/g, '');
  const isValid =
    region === 'IN'
      ? INDIA_PLATE_REGEX.test(normalized) || GENERIC_PLATE_REGEX.test(normalized)
      : GENERIC_PLATE_REGEX.test(normalized);

  if (!isValid) {
    throw new DomainError(
      ErrorCode.ERR_VALIDATION_FAILED,
      `Invalid vehicle license plate format: "${plateRaw}".`,
      { plate_raw: plateRaw },
    );
  }

  return normalized;
}

/**
 * Formats a full name into Guard/Resident-safe display format: "First Name + Last Initial".
 * Example: "Rohan Kumar" -> "Rohan K."
 */
export function formatVisitorDisplayName(fullName        )         {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Visitor';
  if (parts.length === 1) return parts[0];
  const lastInitial = parts[parts.length - 1][0].toUpperCase();
  return `${parts[0]} ${lastInitial}.`;
}

/**
 * Masks an E.164 phone number so raw PII is never exposed to Guards or Residents.
 * Example: "+919876543210" -> "+91******3210"
 */
export function maskPhoneNumber(phoneE164        )         {
  const cleaned = phoneE164.trim();
  if (cleaned.length <= 4) return '****';
  const visiblePrefix = cleaned.startsWith('+') ? cleaned.slice(0, 3) : '';
  const visibleSuffix = cleaned.slice(-4);
  const maskedLength = Math.max(4, cleaned.length - visiblePrefix.length - visibleSuffix.length);
  return `${visiblePrefix}${'*'.repeat(maskedLength)}${visibleSuffix}`;
}
