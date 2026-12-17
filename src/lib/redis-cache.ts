import { createRedisClient } from "@/lib/redis";

export const REDIS_KEY_PREFIX = "worktrack";

/** Builds a namespaced Redis key under `worktrack:cache:…`. */
export function redisCacheKey(...parts: string[]): string {
  return [REDIS_KEY_PREFIX, "cache", ...parts].join(":");
}

const DEFAULT_TTL_SECONDS = 300;

/** Reads JSON from Redis. Returns null when Redis is unset, missing, or errors. */
export async function readRedisJsonCache<T>(key: string): Promise<T | null> {
  const redis = createRedisClient();
  if (!redis) return null;
  try {
    const value = await redis.get<T>(key);
    return value ?? null;
  } catch {
    return null;
  }
}

/** Writes JSON to Redis with TTL. No-op when Redis is unset or errors. */
export async function writeRedisJsonCache<T>(
  key: string,
  value: T,
  ttlSeconds: number = DEFAULT_TTL_SECONDS,
): Promise<void> {
  const redis = createRedisClient();
  if (!redis) return;
  try {
    await redis.set(key, value, { ex: ttlSeconds });
  } catch {
    // fail open
  }
}

/** Deletes a cache key. No-op when Redis is unset or errors. */
export async function deleteRedisCacheKey(key: string): Promise<void> {
  const redis = createRedisClient();
  if (!redis) return;
  try {
    await redis.del(key);
  } catch {
    // fail open
  }
}
