"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import {
  type GitHubActionState,
  linkGitHubIdentityAction,
  retryGitHubDeliveryAction,
  setRepositorySyncEnabledAction,
  unlinkGitHubIdentityAction,
} from "@/modules/github/actions";

const initialState: GitHubActionState = {};

export function RepositorySyncToggleForm({
  repositoryId,
  syncEnabled,
}: {
  repositoryId: string;
  syncEnabled: boolean;
}) {
  const [state, action, pending] = useActionState(
    setRepositorySyncEnabledAction,
    initialState,
  );
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="repository_id" value={repositoryId} />
      <input type="hidden" name="sync_enabled" value={String(!syncEnabled)} />
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Saving…" : syncEnabled ? "Disable sync" : "Enable sync"}
      </Button>
      {state.error ? (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}

export function RetryDeliveryForm({ deliveryUuid }: { deliveryUuid: string }) {
  const [state, action, pending] = useActionState(
    retryGitHubDeliveryAction,
    initialState,
  );
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="delivery_uuid" value={deliveryUuid} />
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Retrying…" : "Retry"}
      </Button>
      {state.error ? (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {state.error}
        </span>
      ) : null}
      {state.success ? (
        <span role="status" className="text-xs text-emerald-600">
          {state.success}
        </span>
      ) : null}
    </form>
  );
}

export function LinkIdentityForm({ employeeId }: { employeeId: string }) {
  const [state, action, pending] = useActionState(
    linkGitHubIdentityAction,
    initialState,
  );
  const userIdField = `github-user-id-${employeeId}`;
  const usernameField = `github-username-${employeeId}`;
  return (
    <form action={action} className="flex flex-col gap-2">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}
      <input type="hidden" name="employee_id" value={employeeId} />
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <Label htmlFor={userIdField}>GitHub user ID</Label>
          <Input
            id={userIdField}
            name="github_user_id"
            type="number"
            min="1"
            required
            placeholder="Immutable numeric ID"
          />
        </div>
        <div>
          <Label htmlFor={usernameField}>GitHub username</Label>
          <Input
            id={usernameField}
            name="github_username"
            required
            placeholder="octocat"
          />
        </div>
      </div>
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Linking…" : "Link GitHub identity"}
        </Button>
      </div>
    </form>
  );
}

export function UnlinkIdentityForm({ employeeId }: { employeeId: string }) {
  const [state, action, pending] = useActionState(
    unlinkGitHubIdentityAction,
    initialState,
  );
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="employee_id" value={employeeId} />
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Unlinking…" : "Unlink"}
      </Button>
      {state.error ? (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
