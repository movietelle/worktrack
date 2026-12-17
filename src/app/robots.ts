import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo/site";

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
        "/onboarding",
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
