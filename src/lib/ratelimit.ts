import { Ratelimit } from "@upstash/ratelimit";
import { createRedisClient } from "@/lib/redis";

let loginRateLimiter: Ratelimit | null | undefined;

/** Sliding-window limiter for sign-in attempts; null when Redis env is unset. */
export function getLoginRateLimiter(): Ratelimit | null {
  if (loginRateLimiter !== undefined) return loginRateLimiter;
  const redis = createRedisClient();
  if (!redis) {
    loginRateLimiter = null;
    return null;
  }
  loginRateLimiter = new Ratelimit({
    redis,
    prefix: "worktrack:login",
    limiter: Ratelimit.slidingWindow(10, "15 m"),
    analytics: true,
  });
  return loginRateLimiter;
}
