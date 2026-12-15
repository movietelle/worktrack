import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import {
  isSupabaseConfigured,
  supabaseServiceRoleKey,
  supabaseUrl,
} from "./env";

export function createServiceClient() {
  if (!isSupabaseConfigured()) return null;
  return createSupabaseClient(supabaseUrl()!, supabaseServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
