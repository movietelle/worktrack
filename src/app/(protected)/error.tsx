"use client";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export default function ProtectedError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="max-w-none font-display text-xl font-semibold text-ink">
        Something went wrong
      </h1>
      <Alert tone="error">
        This page could not be loaded. If the problem persists, contact an
        administrator.
      </Alert>
      <div>
        <Button type="button" variant="secondary" onClick={reset}>
          Try again
        </Button>
      </div>
    </div>
  );
}
