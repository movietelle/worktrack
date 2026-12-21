import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { getSiteUrl } from "@/lib/seo/site";
import { isMetadataPath } from "@/lib/supabase/middleware";

describe("getSiteUrl", () => {
  it("strips trailing slash and path from NEXT_PUBLIC_SITE_URL", () => {
    expect(
      getSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://example.com/app/" }),
    ).toBe("https://example.com");
  });

  it("falls back to VERCEL_URL when NEXT_PUBLIC_SITE_URL is unset", () => {
    expect(getSiteUrl({ VERCEL_URL: "preview.example.com" })).toBe(
      "https://preview.example.com",
    );
  });

  it("falls back to localhost for missing or invalid values", () => {
    expect(getSiteUrl({})).toBe("http://localhost:3000");
    expect(getSiteUrl({ NEXT_PUBLIC_SITE_URL: "not a url" })).toBe(
      "http://localhost:3000",
    );
    expect(getSiteUrl({ NEXT_PUBLIC_SITE_URL: "ftp://example.com" })).toBe(
      "http://localhost:3000",
    );
  });
});

describe("robots and sitemap", () => {
  it("allows only /login (and crawl assets) and disallows the app", () => {
    const result = robots();
    const rule = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rule?.allow).toContain("/login");
    expect(rule?.disallow).toContain("/");
    expect(rule?.disallow).toContain("/api/");
    expect(result.sitemap).toContain("/sitemap.xml");
  });

  it("metadata routes bypass the login redirect in the proxy", () => {
    expect(isMetadataPath("/robots.txt")).toBe(true);
    expect(isMetadataPath("/sitemap.xml")).toBe(true);
    expect(isMetadataPath("/manifest.webmanifest")).toBe(true);
    expect(isMetadataPath("/icon")).toBe(true);
    expect(isMetadataPath("/dashboard")).toBe(false);
    expect(isMetadataPath("/login")).toBe(false);
  });

  it("sitemap lists only the public login page", () => {
    const entries = sitemap();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.url).toMatch(/\/login$/);
  });
});
