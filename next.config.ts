import type { NextConfig } from "next";

// Private app: authenticated pages and API routes stay out of search results.
// Mirrors PROTECTED_PREFIXES in src/lib/seo/site.ts (kept literal here because
// next.config.ts is loaded before the app alias config).
const noindexSources = [
  "/dashboard",
  "/employees",
  "/profile",
  "/attendance",
  "/github",
  "/admin",
  "/api",
].flatMap((prefix) => [prefix, `${prefix}/:path*`]);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return noindexSources.map((source) => ({
      source,
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow, noimageindex" },
      ],
    }));
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
