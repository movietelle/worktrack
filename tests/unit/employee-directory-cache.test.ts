import { describe, expect, it } from "vitest";
import {
  ACTIVE_EMPLOYEE_IDS_CACHE_KEY,
  EMPLOYEE_LIST_CACHE_TTL_SECONDS,
} from "@/modules/employees/employee-directory-cache";

describe("employee directory cache keys", () => {
  it("namespaces active employee ids under worktrack:cache", () => {
    expect(ACTIVE_EMPLOYEE_IDS_CACHE_KEY).toBe(
      "worktrack:cache:active_employee_ids",
    );
  });

  it("uses a five-minute TTL for list caches", () => {
    expect(EMPLOYEE_LIST_CACHE_TTL_SECONDS).toBe(300);
  });
});
