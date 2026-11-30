// Role-Based Access Control & Tenant Isolation Guards (PRD Section 4.3 & RBAC-TENANT-01)

import {
  DomainError,
  ErrorCode,
  GlobalRole,
  type SocietyRole,
} from '../../../../../packages/shared-types/src/index.ts';
import type { AuthTokenPayload } from './jwt.ts';

export function requireGlobalRoles(auth: AuthTokenPayload, allowed: readonly GlobalRole[]): void {
  if (auth.roles.includes(GlobalRole.PLATFORM_ADMIN)) return;
  const hasRole = auth.roles.some((r) => allowed.includes(r));
  if (!hasRole) {
    throw new DomainError(
      ErrorCode.ERR_FORBIDDEN_ROLE,
      'Your account role does not have permission to perform this action.',
      { required_roles: allowed },
    );
  }
}

/**
 * Enforces RBAC-TENANT-01: Society Admins, Residents, and Security Guards
 * can only access resources belonging to their own verified society_id.
 */
export function requireSocietyTenant(
  auth: AuthTokenPayload,
  societyId: string,
  allowedSocietyRoles?: readonly SocietyRole[],
): void {
  if (auth.roles.includes(GlobalRole.PLATFORM_ADMIN)) return;

  const membership = auth.memberships.find((m) => m.society_id === societyId);
  if (!membership) {
    throw new DomainError(
      ErrorCode.ERR_FORBIDDEN_TENANT,
      'Access denied: you do not belong to this society.',
      { society_id: societyId },
    );
  }

  if (allowedSocietyRoles && !allowedSocietyRoles.includes(membership.role)) {
    throw new DomainError(
      ErrorCode.ERR_FORBIDDEN_ROLE,
      'Your society role does not have permission for this action.',
      { society_id: societyId, required_roles: allowedSocietyRoles },
    );
  }
}
