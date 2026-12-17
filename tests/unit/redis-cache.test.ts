import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteRedisCacheKey,
  readRedisJsonCache,
  redisCacheKey,
  writeRedisJsonCache,
} from "@/lib/redis-cache";

const createRedisClient = vi.fn<() => unknown>();

vi.mock("@/lib/redis", () => ({
  createRedisClient: () => createRedisClient(),
}));

describe("redisCacheKey", () => {
  it("namespaces under worktrack:cache", () => {
    expect(redisCacheKey("organization_settings")).toBe(
      "worktrack:cache:organization_settings",
    );
  });
});

describe("readRedisJsonCache", () => {
  beforeEach(() => {
    createRedisClient.mockReset();
  });

  it("returns null when Redis is not configured", async () => {
    createRedisClient.mockReturnValue(null);
    await expect(readRedisJsonCache("k")).resolves.toBeNull();
  });

  it("returns stored JSON when present", async () => {
    const get = vi
      .fn<(key: string) => Promise<unknown>>()
      .mockResolvedValue({ timezone: "Asia/Manila" });
    createRedisClient.mockReturnValue({ get });
    await expect(readRedisJsonCache("k")).resolves.toEqual({
      timezone: "Asia/Manila",
    });
    expect(get).toHaveBeenCalledWith("k");
  });

  it("returns null on Redis errors", async () => {
    createRedisClient.mockReturnValue({
      get: vi
        .fn<(key: string) => Promise<unknown>>()
        .mockRejectedValue(new Error("network")),
    });
    await expect(readRedisJsonCache("k")).resolves.toBeNull();
  });
});

describe("writeRedisJsonCache", () => {
  beforeEach(() => {
    createRedisClient.mockReset();
  });

  it("no-ops when Redis is not configured", async () => {
    createRedisClient.mockReturnValue(null);
    await writeRedisJsonCache("k", { a: 1 });
    expect(createRedisClient).toHaveBeenCalledOnce();
  });

  it("sets JSON with TTL", async () => {
    const set = vi
      .fn<
        (key: string, value: unknown, opts: { ex: number }) => Promise<string>
      >()
      .mockResolvedValue("OK");
    createRedisClient.mockReturnValue({ set });
    await writeRedisJsonCache("k", { a: 1 }, 120);
    expect(set).toHaveBeenCalledWith("k", { a: 1 }, { ex: 120 });
  });
});

describe("deleteRedisCacheKey", () => {
  beforeEach(() => {
    createRedisClient.mockReset();
  });

  it("deletes the key when Redis is configured", async () => {
    const del = vi.fn<(key: string) => Promise<number>>().mockResolvedValue(1);
    createRedisClient.mockReturnValue({ del });
    await deleteRedisCacheKey("k");
    expect(del).toHaveBeenCalledWith("k");
  });
});
