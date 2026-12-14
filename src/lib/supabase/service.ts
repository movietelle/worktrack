import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import {
  isSupabaseConfigured,
  supabaseServiceRoleKey,
  supabaseUrl,
} from "./env";

/**
 * Privileged service-role client. SERVER ONLY — bypasses RLS.
 * Never import this from a Client Component. Use only for server actions
 * that have already performed their own authorization checks.
 */
export function createServiceClient() {
  if (!isSupabaseConfigured()) return null;
  return createSupabaseClient(supabaseUrl()!, supabaseServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
