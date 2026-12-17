import { clientIpFromHeaders } from "@/lib/request-ip";

export const LOGIN_RATE_LIMIT_MESSAGE =
  "Too many sign-in attempts. Wait a few minutes and try again.";

export type LoginRateLimiter = {
  limit: (identifier: string) => Promise<{ success: boolean }>;
};

export async function isLoginRateLimited(
  limiter: LoginRateLimiter | null,
  input: { ip?: string; email: string },
): Promise<boolean> {
  if (!limiter) return false;

  const emailKey = `email:${input.email.trim().toLowerCase()}`;
  const keys = input.ip ? [`ip:${input.ip}`, emailKey] : [emailKey];

  for (const key of keys) {
    const { success } = await limiter.limit(key);
    if (!success) return true;
  }
  return false;
}

export async function isLoginRateLimitedForRequest(
  limiter: LoginRateLimiter | null,
  headers: Headers,
  email: string,
): Promise<boolean> {
  return isLoginRateLimited(limiter, {
    ip: clientIpFromHeaders(headers),
    email,
  });
}
