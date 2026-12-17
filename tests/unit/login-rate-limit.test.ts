import { describe, expect, it, vi } from "vitest";
import { isLoginRateLimited } from "@/modules/auth/login-rate-limit";

describe("isLoginRateLimited", () => {
  it("allows when no limiter is configured", async () => {
    await expect(
      isLoginRateLimited(null, { ip: "1.2.3.4", email: "a@b.com" }),
    ).resolves.toBe(false);
  });

  it("limits by IP and normalized email when both are checked", async () => {
    const limit = vi
      .fn<(key: string) => Promise<{ success: boolean }>>()
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false });
    const blocked = await isLoginRateLimited(
      { limit },
      { ip: "1.2.3.4", email: "A@B.COM" },
    );
    expect(blocked).toBe(true);
    expect(limit).toHaveBeenNthCalledWith(1, "ip:1.2.3.4");
    expect(limit).toHaveBeenNthCalledWith(2, "email:a@b.com");
  });

  it("limits by email only when IP is missing", async () => {
    const limit = vi
      .fn<(key: string) => Promise<{ success: boolean }>>()
      .mockResolvedValue({ success: false });
    await expect(
      isLoginRateLimited({ limit }, { email: "user@test.com" }),
    ).resolves.toBe(true);
    expect(limit).toHaveBeenCalledOnce();
    expect(limit).toHaveBeenCalledWith("email:user@test.com");
  });
});
