import { createBrowserClient } from "@supabase/ssr";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./env";

/**
 * Browser client (anon key, RLS-enforced). Returns null when Supabase is not configured.
 * Note: the Database generic is intentionally not passed — query results are
 * cast to the row types in `@/types/database` at module boundaries. Regenerating
 * types with `supabase gen types` (npm run db:types) restores full inference.
 */
export function createClient() {
  if (!isSupabaseConfigured()) return null;
  return createBrowserClient(supabaseUrl()!, supabaseAnonKey()!);
}
