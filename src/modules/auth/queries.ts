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

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { status: "unauthenticated", profile: null };

    const { data: profile, error } = await supabase
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", user.id)
      .maybeSingle();

    if (error || !profile) return { status: "missing_profile", profile: null };

    // "incomplete" = active employment but blank first/last name. The
    // protected layout sends these users to /onboarding, and every
    // status === "active" guard blocks them from actions/queries meanwhile.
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

/** Defense in depth when a protected page re-reads the profile outside the layout gate. */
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
    redirect("/dashboard");
  }
  if (result.status !== "active") {
    redirect("/login");
  }
  return result.profile;
}
