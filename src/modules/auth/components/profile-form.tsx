"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import {
  type ProfileState,
  updateOwnProfileAction,
} from "@/modules/auth/actions";
import type { ProfileRow } from "@/types/database";

const initialState: ProfileState = {};

export function ProfileForm({ profile }: { profile: ProfileRow }) {
  const [state, formAction, pending] = useActionState(
    updateOwnProfileAction,
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}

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
        <Label htmlFor="display_name">Display name</Label>
        <Input
          id="display_name"
          name="display_name"
          maxLength={100}
          defaultValue={profile.display_name ?? ""}
          placeholder="Optional"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="phone">Phone</Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            maxLength={30}
            defaultValue={profile.phone ?? ""}
            autoComplete="tel"
          />
        </div>
        <div>
          <Label htmlFor="job_title">Job title</Label>
          <Input
            id="job_title"
            name="job_title"
            maxLength={100}
            defaultValue={profile.job_title ?? ""}
          />
        </div>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Email, employee number, role, and employment status are managed by an
        administrator and cannot be changed here.
      </p>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
