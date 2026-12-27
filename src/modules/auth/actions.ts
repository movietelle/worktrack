"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLoginRateLimiter } from "@/lib/ratelimit";
import { safeNextPath } from "@/lib/supabase/middleware";
import { loginSchema, ownProfileUpdateSchema } from "@/lib/validation/auth";
import { invalidateEmployeeListCaches } from "@/modules/employees/employee-directory-cache";
import {
  isLoginRateLimitedForRequest,
  LOGIN_RATE_LIMIT_MESSAGE,
} from "./login-rate-limit";
import {
  persistOwnProfileUpdate,
  signInWithPassword,
  signOutCurrentUser,
} from "./model";
import { getCurrentProfile } from "./queries";

export interface LoginState {
  error?: string;
  email?: string;
}

export async function loginAction(
  _prevState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: "Enter a valid email address and password." };
  }

  const headerList = await headers();
  if (
    await isLoginRateLimitedForRequest(
      getLoginRateLimiter(),
      headerList,
      parsed.data.email,
    )
  ) {
    return { error: LOGIN_RATE_LIMIT_MESSAGE, email: parsed.data.email };
  }

  const result = await signInWithPassword(parsed.data);
  if (result.status === "unconfigured") {
    return {
      error:
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see .env.example).",
    };
  }
  if (result.status === "error") {
    // Generic message: never reveal whether the email or password was wrong.
    return { error: "Invalid email or password.", email: parsed.data.email };
  }

  const nextRaw = formData.get("next");
  const next = safeNextPath(typeof nextRaw === "string" ? nextRaw : null);
  redirect(next);
}

export async function logoutAction(): Promise<void> {
  await signOutCurrentUser();
  revalidatePath("/", "layout");
  redirect("/login");
}

export interface ProfileState {
  error?: string;
  success?: string;
}

export async function updateOwnProfileAction(
  _prevState: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const parsed = ownProfileUpdateSchema.safeParse({
    first_name: formData.get("first_name"),
    last_name: formData.get("last_name"),
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      error: first
        ? `${first.path.join(".")}: ${first.message}`
        : "Invalid profile details.",
    };
  }

  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") {
    return { error: "Your session is not active. Please sign in again." };
  }

  const v = parsed.data;
  const result = await persistOwnProfileUpdate({
    profileId: current.profile.id,
    role: current.profile.role,
    firstName: v.first_name,
    lastName: v.last_name,
    phone: v.phone,
  });
  if (result.status === "unconfigured") {
    return { error: "Supabase is not configured." };
  }
  if (result.status === "error") {
    return {
      error: "Could not save your profile. Some fields may not be editable.",
    };
  }

  await invalidateEmployeeListCaches();
  revalidatePath("/profile");
  revalidatePath("/", "layout");
  return { success: "Profile updated." };
}

export async function completeOnboardingAction(
  _prevState: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const parsed = ownProfileUpdateSchema.safeParse({
    first_name: formData.get("first_name"),
    last_name: formData.get("last_name"),
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      error: first
        ? `${first.path.join(".")}: ${first.message}`
        : "Invalid profile details.",
    };
  }

  const current = await getCurrentProfile();
  if (
    !current.profile ||
    (current.status !== "active" && current.status !== "incomplete")
  ) {
    return { error: "Your session is not active. Please sign in again." };
  }

  const v = parsed.data;
  const result = await persistOwnProfileUpdate({
    profileId: current.profile.id,
    role: current.profile.role,
    firstName: v.first_name,
    lastName: v.last_name,
    phone: v.phone,
  });
  if (result.status === "unconfigured") {
    return { error: "Supabase is not configured." };
  }
  if (result.status === "error") {
    return {
      error: "Could not save your profile. Some fields may not be editable.",
    };
  }

  await invalidateEmployeeListCaches();
  revalidatePath("/profile");
  revalidatePath("/", "layout");
  redirect("/dashboard");
}
