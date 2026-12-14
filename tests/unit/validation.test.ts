import { describe, expect, it } from "vitest";
import { loginSchema, ownProfileUpdateSchema } from "@/lib/validation/auth";
import { adminProfileUpdateSchema, setEmploymentStatusSchema } from "@/lib/validation/employees";
import { assignManagerSchema, departmentCreateSchema } from "@/lib/validation/departments";

describe("loginSchema", () => {
  it("accepts a valid email/password and normalizes email", () => {
    const result = loginSchema.safeParse({ email: "  User@Example.COM ", password: "secret" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.email).toBe("user@example.com");
  });

  it("rejects invalid emails and empty passwords", () => {
    expect(loginSchema.safeParse({ email: "not-an-email", password: "x" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.com", password: "" }).success).toBe(false);
  });
});

describe("ownProfileUpdateSchema (employee self-service)", () => {
  const base = { first_name: "Ana", last_name: "Santos" };

  it("accepts editable fields", () => {
    expect(ownProfileUpdateSchema.safeParse(base).success).toBe(true);
  });

  it.each([
    ["role", "admin"],
    ["department_id", "20000000-0000-4000-8000-000000000001"],
    ["employee_number", "EMP-00001"],
    ["employment_status", "active"],
    ["email", "attacker@example.com"],
    ["id", "10000000-0000-4000-8000-000000000099"],
  ])("rejects privileged field %s", (field, value) => {
    const result = ownProfileUpdateSchema.safeParse({ ...base, [field]: value });
    expect(result.success).toBe(false);
  });
});

describe("admin schemas", () => {
  it("adminProfileUpdateSchema validates role/status/department", () => {
    const ok = adminProfileUpdateSchema.safeParse({
      profile_id: "10000000-0000-4000-8000-000000000004",
      role: "manager",
      employment_status: "active",
      department_id: "",
    });
    expect(ok.success).toBe(true);

    const bad = adminProfileUpdateSchema.safeParse({
      profile_id: "10000000-0000-4000-8000-000000000004",
      role: "root",
      employment_status: "active",
    });
    expect(bad.success).toBe(false);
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

describe("department schemas", () => {
  it("uppercases department codes", () => {
    const result = departmentCreateSchema.safeParse({ name: "Engineering", code: "eng" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.code).toBe("ENG");
  });

  it("rejects codes with spaces/symbols", () => {
    expect(departmentCreateSchema.safeParse({ name: "X", code: "E N G!" }).success).toBe(false);
  });

  it("assignManagerSchema requires UUIDs", () => {
    expect(
      assignManagerSchema.safeParse({
        department_id: "20000000-0000-4000-8000-000000000001",
        profile_id: "10000000-0000-4000-8000-000000000003",
      }).success,
    ).toBe(true);
    expect(assignManagerSchema.safeParse({ department_id: "nope", profile_id: "nope" }).success).toBe(false);
  });
});
