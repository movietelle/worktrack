import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/shared/states";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { safeNextPath } from "@/lib/supabase/middleware";
import { LoginForm } from "@/modules/auth/components/login-form";

export const metadata: Metadata = { title: "Sign in · WorkTrack" };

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
            <code className="font-mono text-xs">.env.example</code> to{" "}
            <code className="font-mono text-xs">.env.local</code> and set the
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
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <p className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            WorkTrack
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Attendance, accomplishments, and progress — in one place.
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
