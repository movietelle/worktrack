"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import {
  completeOnboardingAction,
  type ProfileState,
} from "@/modules/auth/actions";
import type { ProfileRow } from "@/types/database";

const initialState: ProfileState = {};

export function OnboardingForm({ profile }: { profile: ProfileRow }) {
  const [state, formAction, pending] = useActionState(
    completeOnboardingAction,
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="first_name" required>
            First name
          </Label>
          <Input
            id="first_name"
            name="first_name"
            required
            maxLength={100}
            defaultValue={profile.first_name}
            autoComplete="given-name"
          />
        </div>
        <div>
          <Label htmlFor="last_name" required>
            Last name
          </Label>
          <Input
            id="last_name"
            name="last_name"
            required
            maxLength={100}
            defaultValue={profile.last_name}
            autoComplete="family-name"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="phone">Phone (optional)</Label>
        <Input
          id="phone"
          name="phone"
          type="tel"
          maxLength={30}
          defaultValue={profile.phone ?? ""}
          autoComplete="tel"
        />
      </div>

      <p className="text-xs text-muted">
        Your name appears on attendance records and Daily Time Records. You can
        update these details later from your profile.
      </p>

      <div>
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Saving…" : "Save and continue"}
        </Button>
      </div>
    </form>
  );
}
