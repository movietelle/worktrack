import {
  canAccessManagement,
  isActive,
  isAdmin,
} from "@/lib/permissions/roles";
import type { ProfileRow } from "@/types/database";

/**
 * GitHub authorization predicates. These mirror the RLS policies in the
 * GitHub migration; RLS remains the enforcement of last resort.
 * - configure/manage/mappings/retry: active admins and super_admins only.
 * - monitoring (repositories + activities, read-only): active managers+.
 * - employees: only their own attributed activity (RLS-scoped queries).
 * Inactive/suspended accounts can never configure or monitor.
 */
export function canConfigureGitHub(
  profile: ProfileSummaryLike | null | undefined,
): boolean {
  return isActive(profile) && isAdmin(profile);
}

export function canManageGitHubIdentityMappings(
  profile: ProfileSummaryLike | null | undefined,
): boolean {
  return canConfigureGitHub(profile);
}

export function canRetryGitHubDeliveries(
  profile: ProfileSummaryLike | null | undefined,
): boolean {
  return canConfigureGitHub(profile);
}

export function canMonitorGitHub(
  profile: ProfileSummaryLike | null | undefined,
): boolean {
  return isActive(profile) && canAccessManagement(profile);
}

type ProfileSummaryLike =
  Pick<ProfileRow, "id" | "role" | "employment_status"> | null | undefined;
