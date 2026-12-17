import { Redis } from "@upstash/redis";

export function upstashRedisRestUrl(): string | undefined {
  return process.env.UPSTASH_REDIS_REST_URL;
}

export function upstashRedisRestToken(): string | undefined {
  return process.env.UPSTASH_REDIS_REST_TOKEN;
}

export function isRedisConfigured(): boolean {
  return Boolean(upstashRedisRestUrl() && upstashRedisRestToken());
}

/** Server-only Upstash Redis client (HTTP REST). Returns null when env is unset. */
export function createRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null;
  return Redis.fromEnv();
}
