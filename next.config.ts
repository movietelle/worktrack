import type { NextConfig } from "next";

// Mirrors PROTECTED_PREFIXES in src/lib/seo/site.ts (kept literal here because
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
