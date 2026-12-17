import { redirect } from "next/navigation";
import { cache } from "react";
import { hasCompletedOnboarding, isActive } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import type { ProfileRow } from "@/types/database";

const PROFILE_COLUMNS =
  "id, employee_number, email, first_name, last_name, phone, job_title, role, employment_status, created_at, updated_at";

type CurrentProfileResult =
  | {
      status: "configured" | "unauthenticated" | "missing_profile";
      profile: null;
    }
  | { status: "active" | "incomplete" | "inactive"; profile: ProfileRow };

export const getCurrentProfile = cache(
  async (): Promise<CurrentProfileResult> => {
    const supabase = await createClient();
    if (!supabase) return { status: "configured", profile: null };

    // Proxy already refreshed the session via getClaims(); avoid a second Auth
    // HTTP round trip on every protected navigation (getUser always hits Auth).
    const { data: claimsData, error: claimsError } =
      await supabase.auth.getClaims();
    const userId =
      !claimsError && claimsData?.claims?.sub ? claimsData.claims.sub : null;
    if (!userId) return { status: "unauthenticated", profile: null };

    const { data: profile, error } = await supabase
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", userId)
      .maybeSingle();

    if (error || !profile) return { status: "missing_profile", profile: null };

    return {
      status: !isActive(profile)
        ? "inactive"
        : hasCompletedOnboarding(profile)
          ? "active"
          : "incomplete",
      profile: profile as ProfileRow,
    };
  },
);

export async function requireActiveProfile(): Promise<ProfileRow | null> {
  const result = await getCurrentProfile();
  return result.profile && result.status === "active" ? result.profile : null;
}

export async function requireActiveProfileOrRedirect(): Promise<ProfileRow> {
  const result = await getCurrentProfile();
  if (result.status === "configured" || result.status === "unauthenticated") {
    redirect("/login");
  }
  if (result.status === "incomplete") {
    redirect("/onboarding");
  }
  if (
    result.status === "missing_profile" ||
    result.status === "inactive" ||
    !result.profile
  ) {
    // Protected layout normally renders a blocking card for these states.
    // A stale client navigation can hit a page segment first; send to login
    // instead of /dashboard so a refreshed session can load the intended route.
    redirect("/login");
  }
  if (result.status !== "active") {
    redirect("/login");
  }
  return result.profile;
}
