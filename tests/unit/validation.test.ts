import { describe, expect, it } from "vitest";
import { loginSchema, ownProfileUpdateSchema } from "@/lib/validation/auth";
import {
  adminProfileUpdateSchema,
  setEmploymentStatusSchema,
} from "@/lib/validation/employees";

describe("loginSchema", () => {
  it("accepts a valid email/password and normalizes email", () => {
    const result = loginSchema.safeParse({
      email: "  User@Example.COM ",
      password: "secret",
    });
    expect(result.success).toBe(true);
    if (!result.success) throw new Error("expected loginSchema to succeed");
    expect(result.data.email).toBe("user@example.com");
  });

  it("rejects invalid emails and empty passwords", () => {
    expect(
      loginSchema.safeParse({ email: "not-an-email", password: "x" }).success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({ email: "a@b.com", password: "" }).success,
    ).toBe(false);
  });
});

describe("ownProfileUpdateSchema (employee self-service)", () => {
  const base = { first_name: "Ana", last_name: "Santos" };

  it("accepts editable fields", () => {
    expect(ownProfileUpdateSchema.safeParse(base).success).toBe(true);
  });

  it("rejects blank or whitespace-only names (the onboarding gate)", () => {
    expect(
      ownProfileUpdateSchema.safeParse({ first_name: "", last_name: "Santos" })
        .success,
    ).toBe(false);
    expect(
      ownProfileUpdateSchema.safeParse({ first_name: "Ana", last_name: "  " })
        .success,
    ).toBe(false);
  });

  it("allows an omitted or blank phone, but requires both names", () => {
    expect(
      ownProfileUpdateSchema.safeParse({ ...base, phone: "" }).success,
    ).toBe(true);
    expect(
      ownProfileUpdateSchema.safeParse({ ...base, phone: "09171234567" })
        .success,
    ).toBe(true);
  });

  it.each([
    ["role", "admin"],
    ["employee_number", "EMP-00001"],
    ["employment_status", "active"],
    ["email", "attacker@example.com"],
    ["job_title", "Manager"],
    ["id", "10000000-0000-4000-8000-000000000099"],
  ])("rejects privileged field %s", (field, value) => {
    const result = ownProfileUpdateSchema.safeParse({
      ...base,
      [field]: value,
    });
    expect(result.success).toBe(false);
  });
});

describe("admin schemas", () => {
  it("adminProfileUpdateSchema validates role/status", () => {
    const ok = adminProfileUpdateSchema.safeParse({
      profile_id: "10000000-0000-4000-8000-000000000004",
      role: "manager",
      employment_status: "active",
    });
    expect(ok.success).toBe(true);

    const bad = adminProfileUpdateSchema.safeParse({
      profile_id: "10000000-0000-4000-8000-000000000004",
      role: "root",
      employment_status: "active",
    });
    expect(bad.success).toBe(false);

    const withJobTitle = adminProfileUpdateSchema.safeParse({
      profile_id: "10000000-0000-4000-8000-000000000004",
      role: "manager",
      employment_status: "active",
      job_title: "Manager",
    });
    expect(withJobTitle.success).toBe(false);
  });

  it("setEmploymentStatusSchema only accepts known statuses", () => {
    expect(
      setEmploymentStatusSchema.safeParse({
        profile_id: "10000000-0000-4000-8000-000000000004",
        employment_status: "inactive",
      }).success,
    ).toBe(true);
    expect(
      setEmploymentStatusSchema.safeParse({
        profile_id: "10000000-0000-4000-8000-000000000004",
        employment_status: "fired",
      }).success,
    ).toBe(false);
  });
});
