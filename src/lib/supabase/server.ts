import { type CookieOptions, createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./env";

type CookieToSet = { name: string; value: string; options?: CookieOptions };

/**
 * Server client bound to the request cookies (Server Components, Actions,
 * Route Handlers). RLS applies with the signed-in user's identity.
 * Returns null when Supabase env vars are missing so pages can render a
 * configuration error instead of crashing at build/request time.
 *
 * Memoized with React cache(): one client per request, however many query
 * helpers ask for it.
 */
export const createClient = cache(async () => {
  if (!isSupabaseConfigured()) return null;
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl()!, supabaseAnonKey()!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component render: session refresh is handled
          // by the proxy, so failures here are safe to ignore.
        }
      },
    },
  });
});
