import {
  canAccessManagement,
  isActive,
  isAdmin,
} from "@/lib/permissions/roles";
import type { ProfileRow } from "@/types/database";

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
