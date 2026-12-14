import { describe, expect, it } from "vitest";
import { isPublicPath, safeNextPath } from "@/lib/supabase/middleware";
import { isActive } from "@/lib/permissions/roles";
import type { ProfileRow } from "@/types/database";

/**
 * Integration tests for session/route-resolution logic that can run without a
 * live Supabase instance. Database-level RLS behavior is covered by the
 * pgTAP suite in supabase/tests/rls_policies.sql (`supabase test db`).
 */

describe("safeNextPath", () => {
  it("allows internal paths", () => {
    expect(safeNextPath("/employees")).toBe("/employees");
    expect(safeNextPath("/profile?tab=security")).toBe("/profile?tab=security");
  });

  it("falls back for missing or external targets (no open redirects)", () => {
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath("")).toBe("/dashboard");
    expect(safeNextPath("https://evil.example/phish")).toBe("/dashboard");
    expect(safeNextPath("//evil.example/phish")).toBe("/dashboard");
    expect(safeNextPath("/\\evil.example")).toBe("/dashboard");
    expect(safeNextPath("/login")).toBe("/dashboard");
  });
});

describe("isPublicPath", () => {
  it("treats /login as public and everything else as protected", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/dashboard")).toBe(false);
    expect(isPublicPath("/employees")).toBe(false);
    expect(isPublicPath("/")).toBe(false);
  });
});

describe("profile resolution states", () => {
  const base: ProfileRow = {
    id: "10000000-0000-4000-8000-000000000004",
    employee_number: "EMP-00004",
    email: "employee@worktrack.test",
    first_name: "Eve",
    last_name: "Emp",
    display_name: null,
    phone: null,
    job_title: null,
    avatar_url: null,
    department_id: null,
    role: "employee",
    employment_status: "active",
    hired_on: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };

  it("only active profiles pass the active gate used by the protected layout", () => {
    expect(isActive(base)).toBe(true);
    expect(isActive({ ...base, employment_status: "inactive" })).toBe(false);
    expect(isActive({ ...base, employment_status: "suspended" })).toBe(false);
  });
});
