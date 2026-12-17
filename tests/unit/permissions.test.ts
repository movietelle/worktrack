import { describe, expect, it } from "vitest";
import type { ProfileSummary } from "@/lib/permissions/roles";
import {
  canAccessManagement,
  canActivate,
  canAdministrateProfile,
  hasCompletedOnboarding,
  hasRoleAtLeast,
  isActive,
  isAdmin,
  isSuperAdmin,
  jobTitleForRole,
} from "@/lib/permissions/roles";
import type { AppRole } from "@/types/database";

function profile(
  role: AppRole,
  status: "active" | "inactive" | "suspended" = "active",
  id = "user-1",
): ProfileSummary {
  return { id, role, employment_status: status };
}

describe("role hierarchy", () => {
  it("orders employee < manager < admin < super_admin", () => {
    expect(hasRoleAtLeast(profile("super_admin"), "admin")).toBe(true);
    expect(hasRoleAtLeast(profile("admin"), "manager")).toBe(true);
    expect(hasRoleAtLeast(profile("manager"), "manager")).toBe(true);
    expect(hasRoleAtLeast(profile("employee"), "manager")).toBe(false);
    expect(hasRoleAtLeast(null, "employee")).toBe(false);
  });

  it("isAdmin includes super_admin", () => {
    expect(isAdmin(profile("admin"))).toBe(true);
    expect(isAdmin(profile("super_admin"))).toBe(true);
    expect(isAdmin(profile("manager"))).toBe(false);
    expect(isSuperAdmin(profile("super_admin"))).toBe(true);
  });

  it("management access starts at manager", () => {
    expect(canAccessManagement(profile("manager"))).toBe(true);
    expect(canAccessManagement(profile("employee"))).toBe(false);
  });
});

describe("hasCompletedOnboarding", () => {
  it("requires both first and last name to be non-blank", () => {
    expect(
      hasCompletedOnboarding({ first_name: "Ana", last_name: "Santos" }),
    ).toBe(true);
    expect(
      hasCompletedOnboarding({ first_name: "", last_name: "Santos" }),
    ).toBe(false);
    expect(hasCompletedOnboarding({ first_name: "Ana", last_name: "" })).toBe(
      false,
    );
    expect(hasCompletedOnboarding({ first_name: "", last_name: "" })).toBe(
      false,
    );
  });

  it("treats whitespace-only names as incomplete and handles nullish profiles", () => {
    expect(
      hasCompletedOnboarding({ first_name: "  ", last_name: "Santos" }),
    ).toBe(false);
    expect(
      hasCompletedOnboarding({ first_name: "Ana", last_name: " \t" }),
    ).toBe(false);
    expect(hasCompletedOnboarding(null)).toBe(false);
    expect(hasCompletedOnboarding(undefined)).toBe(false);
  });
});

describe("jobTitleForRole", () => {
  it("is IT Intern for employees and Manager for manager/admin roles", () => {
    expect(jobTitleForRole("employee")).toBe("IT Intern");
    expect(jobTitleForRole("manager")).toBe("Manager");
    expect(jobTitleForRole("admin")).toBe("Manager");
    expect(jobTitleForRole("super_admin")).toBe("Manager");
  });
});

describe("activity and administration guards", () => {
  it("treats inactive/suspended profiles as inactive", () => {
    expect(isActive(profile("employee"))).toBe(true);
    expect(isActive(profile("employee", "inactive"))).toBe(false);
    expect(isActive(profile("employee", "suspended"))).toBe(false);
    expect(isActive(null)).toBe(false);
  });

  it("inactive admins cannot administer", () => {
    expect(canActivate(profile("admin", "inactive"))).toBe(false);
    expect(canActivate(profile("admin"))).toBe(true);
    expect(canActivate(profile("manager"))).toBe(false);
  });

  it("admins cannot administer super_admin profiles", () => {
    const target = profile("super_admin", "active", "boss");
    expect(canAdministrateProfile(profile("admin"), target)).toBe(false);
    expect(canAdministrateProfile(profile("super_admin"), target)).toBe(true);
  });

  it("only super_admins can grant the super_admin role", () => {
    const target = profile("employee", "active", "new-hire");
    expect(
      canAdministrateProfile(profile("admin"), target, "super_admin"),
    ).toBe(false);
    expect(
      canAdministrateProfile(profile("super_admin"), target, "super_admin"),
    ).toBe(true);
    expect(canAdministrateProfile(profile("admin"), target, "manager")).toBe(
      true,
    );
  });

  it("managers and employees cannot administer profiles", () => {
    const target = profile("employee", "active", "someone");
    expect(canAdministrateProfile(profile("manager"), target)).toBe(false);
    expect(canAdministrateProfile(profile("employee"), target)).toBe(false);
    expect(canAdministrateProfile(profile("admin", "suspended"), target)).toBe(
      false,
    );
  });
});
