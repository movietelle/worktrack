import type { NextConfig } from "next";

// Protected app routes (kept literal here because next.config.ts cannot
// import from src/; keep in sync when adding routes).
const noindexSources = [
  "/onboarding",
  "/dashboard",
  "/employees",
  "/profile",
  "/attendance",
  "/analytics",
  "/github",
  "/admin",
  "/api",
].flatMap((prefix) => [prefix, `${prefix}/:path*`]);

const baselineSecurityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
] as const;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...baselineSecurityHeaders],
      },
      ...noindexSources.map((source) => ({
        source,
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noimageindex" },
        ],
      })),
    ];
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
