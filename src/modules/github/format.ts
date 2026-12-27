const MANILA_FORMATTER = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function githubHealthLabel(overview: {
  appConfigured: boolean;
  installation: { status: string; last_synced_at: string | null } | null;
}): string {
  if (!overview.appConfigured) return "Not configured";
  if (!overview.installation) return "Not installed";
  if (overview.installation.status !== "active") {
    return `Installation ${overview.installation.status}`;
  }
  return overview.installation.last_synced_at
    ? "Connected"
    : "Connected — never synced";
}

export function formatManilaDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${MANILA_FORMATTER.format(date)} (Asia/Manila)`;
}

export function activityTypeLabel(activityType: string): string {
  switch (activityType) {
    case "commit":
      return "Commit";
    case "pull_request":
      return "Pull request";
    case "pull_request_review":
      return "PR review";
    case "issue":
      return "Issue";
    case "issue_comment":
      return "Issue comment";
    case "release":
      return "Release";
    default:
      return activityType;
  }
}
