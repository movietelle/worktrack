import { type CookieOptions, createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./env";

type CookieToSet = { name: string; value: string; options?: CookieOptions };

export const PUBLIC_PATHS = ["/login"] as const;

/**
 * Machine endpoints that must never be redirected to /login: GitHub
 * webhooks carry no user session and authenticate by HMAC signature;
 * the cron endpoint authenticates with a shared secret. Both verify
 * their own credentials server-side. Note the installation callback is
 * deliberately absent — it requires a signed-in administrator.
 */
export const SESSION_BYPASS_PREFIXES = [
  "/api/github/webhook",
  "/api/github/cron",
] as const;

export function isSessionBypassPath(pathname: string): boolean {
  return SESSION_BYPASS_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

/**
 * Public metadata routes (robots.txt, sitemap, manifest, generated images).
 * They must be served without a session and without a redirect to /login:
 * crawlers, link previewers, and browsers fetch them directly. Unlike
 * PUBLIC_PATHS, logged-in users are not redirected away from these either.
 */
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

/** Only allow internal continuation paths (no open redirects). */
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

/**
 * Refreshes the Supabase session (rotating cookies) and performs optimistic
 * route protection. Real authorization is enforced in the protected layout
 * and by RLS — never trust this layer alone.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  // Machine endpoints authenticate by signature/shared secret, never by
  // session cookie — skip the session refresh (a network call to Supabase
  // Auth) entirely for them. Metadata routes are public and must never be
  // redirected to /login either.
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
  // This layer is optimistic routing only — the protected layout re-verifies
  // with getUser() and RLS enforces identity on every query. getClaims()
  // verifies the JWT signature/expiry locally (cached JWKS) for projects on
  // asymmetric signing keys instead of a network round-trip to Supabase Auth
  // on every request/prefetch; for symmetric-secret projects it falls back
  // to the same server verification getUser() performs. An expired access
  // token is refreshed first (rotating cookies via setAll above).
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
