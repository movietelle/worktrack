import { describe, expect, it } from "vitest";
import {
  isPublicPath,
  isSessionBypassPath,
  safeNextPath,
} from "@/lib/supabase/middleware";
import {
  canConfigureGitHub,
  canManageGitHubIdentityMappings,
  canMonitorGitHub,
  canRetryGitHubDeliveries,
} from "@/modules/github/permissions";
import type { AppRole, EmploymentStatus } from "@/types/database";

function profile(role: AppRole, employment_status: EmploymentStatus) {
  return { id: "p1", role, employment_status };
}

describe("GitHub authorization predicates", () => {
  it("allows only active admins/super_admins to configure", () => {
    expect(canConfigureGitHub(profile("admin", "active"))).toBe(true);
    expect(canConfigureGitHub(profile("super_admin", "active"))).toBe(true);
    expect(canConfigureGitHub(profile("manager", "active"))).toBe(false);
    expect(canConfigureGitHub(profile("employee", "active"))).toBe(false);
  });

  it("denies inactive and suspended admins privileged operations", () => {
    expect(canConfigureGitHub(profile("admin", "inactive"))).toBe(false);
    expect(canConfigureGitHub(profile("super_admin", "suspended"))).toBe(false);
    expect(canManageGitHubIdentityMappings(profile("admin", "suspended"))).toBe(
      false,
    );
    expect(canRetryGitHubDeliveries(profile("admin", "inactive"))).toBe(false);
  });

  it("allows managers read-only monitoring, never configuration", () => {
    expect(canMonitorGitHub(profile("manager", "active"))).toBe(true);
    expect(canMonitorGitHub(profile("admin", "active"))).toBe(true);
    expect(canManageGitHubIdentityMappings(profile("manager", "active"))).toBe(
      false,
    );
    expect(canRetryGitHubDeliveries(profile("manager", "active"))).toBe(false);
    expect(canMonitorGitHub(profile("employee", "active"))).toBe(false);
    expect(canMonitorGitHub(profile("manager", "inactive"))).toBe(false);
    expect(canMonitorGitHub(null)).toBe(false);
    expect(canConfigureGitHub(undefined)).toBe(false);
  });
});

describe("session bypass paths", () => {
  it("bypasses only the signature/secret-verified machine endpoints", () => {
    expect(isSessionBypassPath("/api/github/webhook")).toBe(true);
    expect(isSessionBypassPath("/api/github/cron/reconcile")).toBe(true);
    // The installation callback requires a signed-in admin.
    expect(isSessionBypassPath("/api/github/callback")).toBe(false);
    expect(isSessionBypassPath("/admin/github")).toBe(false);
    expect(isSessionBypassPath("/dashboard")).toBe(false);
  });

  it("does not weaken public-path handling", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/github/webhook")).toBe(false);
    expect(safeNextPath("/admin/github")).toBe("/admin/github");
    expect(safeNextPath("//evil.example")).toBe("/dashboard");
  });
});
