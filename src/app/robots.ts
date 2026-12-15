import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo/site";

/**
 * WorkTrack is a private, single-organization app. The only crawlable page
 * is /login; everything else (authenticated pages and /api/*) is disallowed.
 * The longer Allow match for /login wins over Disallow: / for that path.
 */
export default function robots(): MetadataRoute.Robots {
  const base = getSiteUrl();
  return {
    rules: {
      userAgent: "*",
      allow: [
        "/login",
        "/sitemap.xml",
        "/favicon.ico",
        "/manifest.webmanifest",
        "/opengraph-image",
        "/twitter-image",
        "/apple-icon",
      ],
      disallow: [
        "/",
        "/dashboard",
        "/employees",
        "/profile",
        "/attendance/",
        "/github/",
        "/admin/",
        "/api/",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
