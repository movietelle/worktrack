import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/shared/states";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { BrandMark } from "@/components/ui/icons";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { safeNextPath } from "@/lib/supabase/middleware";
import { LoginForm } from "@/modules/auth/components/login-form";

const LOGIN_DESCRIPTION =
  "Sign in to WorkTrack, your organization's attendance and Daily Time Record system.";

export const metadata: Metadata = {
  title: "Sign in",
  description: LOGIN_DESCRIPTION,
  // The only public page. Canonical consolidates /login?next=... variants.
  alternates: { canonical: "/login" },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  openGraph: {
    type: "website",
    siteName: "WorkTrack",
    title: "Sign in · WorkTrack",
    description: LOGIN_DESCRIPTION,
    url: "/login",
    locale: "en_PH",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "WorkTrack",
      },
    ],
  },
};

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = safeNextPath(rawNext);
  const configured = isSupabaseConfigured();

  return (
    <Card>
      <CardHeader
        title="Sign in"
        description="Use your organization account."
      />
      <CardBody>
        {!configured ? (
          <Alert tone="error">
            Supabase is not configured. Copy{" "}
            <code className="font-outlier text-xs">.env.example</code> to{" "}
            <code className="font-outlier text-xs">.env.local</code> and set the
            project URL and anon key.
          </Alert>
        ) : (
          <LoginForm nextPath={nextPath} />
        )}
      </CardBody>
    </Card>
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper-2 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark className="mb-3 h-10 w-10" />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            WorkTrack
          </h1>
          <p className="mt-1 text-xs text-muted">
            Attendance &amp; Daily Time Record
          </p>
        </div>
        <Suspense
          fallback={
            <Card>
              <CardBody>
                <Skeleton className="h-64 w-full" />
              </CardBody>
            </Card>
          }
        >
          <LoginContent searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
