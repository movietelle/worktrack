import { type CookieOptions, createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./env";

type CookieToSet = { name: string; value: string; options?: CookieOptions };

export const PUBLIC_PATHS = ["/login"] as const;

export const SESSION_BYPASS_PREFIXES = [
  "/api/github/webhook",
  "/api/github/cron",
] as const;

export function isSessionBypassPath(pathname: string): boolean {
  return SESSION_BYPASS_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

export const METADATA_PATHS = [
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/opengraph-image",
  "/twitter-image",
  "/apple-icon",
  "/favicon.ico",
] as const;

export function isMetadataPath(pathname: string): boolean {
  return (METADATA_PATHS as readonly string[]).includes(pathname);
}

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

export function safeNextPath(
  raw: string | null | undefined,
  fallback = "/dashboard",
): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\"))
    return fallback;
  if (isPublicPath(raw)) return fallback;
  return raw;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  // Machine endpoints authenticate by signature/shared secret, never by
  // session cookie — skip the session refresh (a network call) for them.
  if (
    isSessionBypassPath(request.nextUrl.pathname) ||
    isMetadataPath(request.nextUrl.pathname)
  ) {
    return response;
  }

  if (!isSupabaseConfigured()) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl()!, supabaseAnonKey()!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // IMPORTANT: do not run code between createServerClient and getClaims().
  // getClaims() verifies locally (cached JWKS) or refreshes an expired token first.
  const { data, error } = await supabase.auth.getClaims();
  const user = !error && data?.claims?.sub ? { id: data.claims.sub } : null;

  const { pathname } = request.nextUrl;

  if (!user && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set(
      "next",
      safeNextPath(pathname + request.nextUrl.search, "/dashboard"),
    );
    return NextResponse.redirect(url);
  }

  if (user && isPublicPath(pathname)) {
    const next = safeNextPath(request.nextUrl.searchParams.get("next"));
    const url = request.nextUrl.clone();
    url.pathname = next;
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}
