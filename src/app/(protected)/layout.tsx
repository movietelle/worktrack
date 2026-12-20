import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { EmployeeLayout } from "@/components/layout/employee-layout";
import { ManagementLayout } from "@/components/layout/management-layout";
import { Skeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { canAccessManagement } from "@/lib/permissions/roles";
import { NOINDEX_ROBOTS } from "@/lib/seo/site";
import { logoutAction } from "@/modules/auth/actions";
import { getCurrentProfile } from "@/modules/auth/queries";

export const metadata: Metadata = { robots: NOINDEX_ROBOTS };

// instant = false: unauthenticated validation renders hit the redirect
// below instead of {children}, so the layout opt-out alone does not exempt
// child segments. New protected pages must do the same.
export const instant = false;

async function ProtectedContent({ children }: { children: ReactNode }) {
  // Gate behind io(): cookies() can resolve during runtime prerendering,
  // after which sync reads in auth helpers trip blocking-prerender errors.
  await io();
  const result = await getCurrentProfile();

  if (result.status === "configured" || result.status === "unauthenticated") {
    redirect("/login");
  }

  if (result.status === "missing_profile" || !result.profile) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-paper-2 px-4">
        <Card className="w-full max-w-md">
          <CardBody className="flex flex-col gap-3">
            <h1 className="max-w-none text-base font-semibold text-ink">
              Profile not provisioned
            </h1>
            <p className="text-sm text-ink-2">
              Your sign-in account exists, but no employee profile is linked to
              it yet. Ask an administrator to provision your profile, then sign
              in again.
            </p>
            <form action={logoutAction}>
              <Button type="submit" variant="secondary">
                Sign out
              </Button>
            </form>
          </CardBody>
        </Card>
      </main>
    );
  }

  if (result.status === "inactive") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-paper-2 px-4">
        <Card className="w-full max-w-md">
          <CardBody className="flex flex-col gap-3">
            <h1 className="max-w-none text-base font-semibold text-ink">
              Account access restricted
            </h1>
            <p className="text-sm text-ink-2">
              Your employment status is{" "}
              <strong>{result.profile.employment_status}</strong>, so WorkTrack
              access is disabled. Contact your administrator if you believe this
              is a mistake.
            </p>
            <form action={logoutAction}>
              <Button type="submit" variant="secondary">
                Sign out
              </Button>
            </form>
          </CardBody>
        </Card>
      </main>
    );
  }

  // Active but first/last name not set yet: finish onboarding first.
  // (/onboarding lives outside this group, so this cannot loop.)
  if (result.status === "incomplete") {
    redirect("/onboarding");
  }

  const profile = result.profile;
  return canAccessManagement(profile) ? (
    <ManagementLayout profile={profile}>{children}</ManagementLayout>
  ) : (
    <EmployeeLayout profile={profile}>{children}</EmployeeLayout>
  );
}

function ProtectedFallback() {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex min-h-screen">
      <Skeleton className="hidden h-screen w-64 shrink-0 rounded-none md:block" />
      <div className="flex-1 px-4 py-6 sm:px-6">
        <Skeleton className="mb-4 h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}

export default function ProtectedLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ProtectedFallback />}>
      <ProtectedContent>{children}</ProtectedContent>
    </Suspense>
  );
}
