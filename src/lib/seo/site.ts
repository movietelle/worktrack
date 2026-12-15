import type { Metadata } from "next";

export const SITE_NAME = "WorkTrack";

export const SITE_DESCRIPTION =
  "WorkTrack is an internal attendance and Daily Time Record system for a single organization: clock-in/out, breaks, corrections, and GitHub activity reporting.";

const LOCAL_URL = "http://localhost:3000";

/**
 * Absolute origin used for metadataBase, canonical URLs, Open Graph,
 * robots.txt, and sitemap.xml. Production must set NEXT_PUBLIC_SITE_URL;
 * Vercel preview deployments fall back to VERCEL_URL, local dev to localhost.
 */
export function getSiteUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = env.NEXT_PUBLIC_SITE_URL?.trim();
  const candidate =
    configured || (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : LOCAL_URL);
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return LOCAL_URL;
    }
    return url.origin;
  } catch {
    return LOCAL_URL;
  }
}

export const siteUrl = getSiteUrl();

/** WorkTrack is private: every authenticated surface stays out of search results. */
export const NOINDEX_ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  googleBot: {
    index: false,
    follow: false,
    noimageindex: true,
  },
};

/** First path segments that require a session. Keep in sync with `next.config.ts` headers. */
export const PROTECTED_PREFIXES = [
  "/dashboard",
  "/employees",
  "/profile",
  "/attendance",
  "/github",
  "/admin",
  "/api",
] as const;
