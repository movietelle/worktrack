import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { BrandMark } from "@/components/ui/icons";
import { NOINDEX_ROBOTS } from "@/lib/seo/site";
import { logoutAction } from "@/modules/auth/actions";
import { OnboardingForm } from "@/modules/auth/components/onboarding-form";
import { getCurrentProfile } from "@/modules/auth/queries";

export const metadata: Metadata = {
  title: "Welcome to WorkTrack",
  robots: NOINDEX_ROBOTS,
};

// instant = false: same cookie-read opt-out as the protected layout; this
// page resolves the current profile before deciding to render or redirect.
export const instant = false;

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-paper-2 px-4 py-10">
          <div className="w-full max-w-md">
            <Skeleton className="h-80 w-full" />
          </div>
        </main>
      }
    >
      <OnboardingContent />
    </Suspense>
  );
}

async function OnboardingContent() {
  await io();
  const result = await getCurrentProfile();

  if (result.status === "configured" || result.status === "unauthenticated") {
    redirect("/login");
  }

  // Anyone who is not an active-but-nameless profile belongs elsewhere:
  // complete users go to the app, and inactive/missing profiles get the
  // protected layout's restricted/provisioning screens via /dashboard.
  if (result.status !== "incomplete" || !result.profile) {
    redirect("/dashboard");
  }

  const profile = result.profile;

  return (
    <main className="flex min-h-screen items-center justify-center bg-paper-2 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark className="mb-3 h-10 w-10" />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            Welcome to WorkTrack
          </h1>
          <p className="mt-1 text-xs text-muted">
            Attendance &amp; Daily Time Record
          </p>
        </div>

        <Card>
          <CardHeader
            title="Complete your profile"
            description={`Signed in as ${profile.email}. Add your name to continue.`}
          />
          <CardBody className="flex flex-col gap-5">
            <OnboardingForm profile={profile} />
            <div className="border-t border-rule pt-4">
              <form action={logoutAction}>
                <Button type="submit" variant="secondary" className="w-full">
                  Sign out
                </Button>
              </form>
            </div>
          </CardBody>
        </Card>
      </div>
    </main>
  );
}
