import { cache } from "react";
import { isAdmin } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import { requireActiveProfile } from "@/modules/auth/queries";
import type {
  EmployeeGitHubIdentityRow,
  GitHubActivityRow,
  GitHubIdentityRow,
  GitHubInstallationRow,
  GitHubRepositoryRow,
  GitHubSyncRunRow,
  GitHubWebhookDeliveryRow,
} from "@/types/database";
import { getGitHubConfig, isGitHubAppConfigured } from "./config";
import { canMonitorGitHub } from "./permissions";
import { RECENT_COMMIT_LIMIT } from "./types";

/**
 * RLS-scoped reads for the GitHub pages. The signed-in user's client is
 * used throughout, so the database (not these functions) decides what
 * each role can see; the profile checks below only gate the queries
 * for pointless work and shape empty states.
 */

export interface GitHubOverview {
  appConfigured: boolean;
  webhookConfigured: boolean;
  installation: GitHubInstallationRow | null;
  repositoriesTotal: number;
  repositoriesSyncEnabled: number;
  activitiesTotal: number;
  unattributedActivities: number;
  failedDeliveries: number;
  lastSyncRun: GitHubSyncRunRow | null;
}

export async function getGitHubOverview(): Promise<GitHubOverview | null> {
  const profile = await requireActiveProfile();
  if (!profile || !canMonitorGitHub(profile)) return null;
  const supabase = await createClient();
  const config = getGitHubConfig();
  const base: GitHubOverview = {
    appConfigured: isGitHubAppConfigured(config),
    webhookConfigured: Boolean(config.webhookSecret),
    installation: null,
    repositoriesTotal: 0,
    repositoriesSyncEnabled: 0,
    activitiesTotal: 0,
    unattributedActivities: 0,
    failedDeliveries: 0,
    lastSyncRun: null,
  };
  if (!supabase) return base;

  const [
    installation,
    repoCount,
    repoEnabled,
    actCount,
    unattributed,
    failed,
    lastRun,
  ] = await Promise.all([
    supabase
      .from("github_installations")
      .select(
        "id, status, account_login, account_type, last_synced_at, last_sync_status, last_sync_error",
      )
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("github_repositories")
      .select("id", { count: "exact", head: true })
      .is("removed_at", null),
    supabase
      .from("github_repositories")
      .select("id", { count: "exact", head: true })
      .is("removed_at", null)
      .eq("sync_enabled", true),
    supabase
      .from("github_activities")
      .select("id", { count: "exact", head: true }),
    supabase
      .from("github_activities")
      .select("id", { count: "exact", head: true })
      .is("employee_id", null)
      .not("github_actor_id", "is", null),
    supabase
      .from("github_webhook_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed"),
    supabase
      .from("github_sync_runs")
      .select("id, kind, status, started_at, error")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  return {
    ...base,
    installation: (installation.data as GitHubInstallationRow | null) ?? null,
    repositoriesTotal: repoCount.count ?? 0,
    repositoriesSyncEnabled: repoEnabled.count ?? 0,
    activitiesTotal: actCount.count ?? 0,
    unattributedActivities: unattributed.count ?? 0,
    failedDeliveries: failed.count ?? 0,
    lastSyncRun: (lastRun.data as GitHubSyncRunRow | null) ?? null,
  };
}

export async function listGitHubRepositories(
  limit = 200,
): Promise<GitHubRepositoryRow[]> {
  const profile = await requireActiveProfile();
  if (!profile || !canMonitorGitHub(profile)) return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("github_repositories")
    .select(
      "id, full_name, default_branch, visibility, is_archived, sync_enabled, removed_at, last_synced_at",
    )
    .order("full_name", { ascending: true })
    .limit(limit);
  return (data ?? []) as GitHubRepositoryRow[];
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * IDs of profiles with role=employee visible to the caller (via the
 * restricted directory view). Managers/admins do no GitHub work, so
 * activity feeds only include commits attributed to these employees
 * (plus unattributed commits, which may belong to not-yet-linked staff).
 */
export interface GitHubEmployeeDirectoryEntry {
  id: string;
  label: string;
}

/**
 * One directory fetch serves both the employee-id set (commit filtering)
 * and the display labels (dropdown options, activity attribution) —
 * previously each page fetched the whole directory twice per request.
 */
export const listGitHubEmployeeDirectory = cache(
  async (): Promise<GitHubEmployeeDirectoryEntry[]> => {
    const profile = await requireActiveProfile();
    if (!profile) return [];
    const supabase = await createClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from("employee_directory")
      .select("id, first_name, last_name, employee_number")
      .eq("role", "employee");
    const entries: GitHubEmployeeDirectoryEntry[] = [];
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const id = String(row.id ?? "");
      if (!UUID_RE.test(id)) continue;
      const label =
        [row.first_name, row.last_name].filter(Boolean).join(" ").trim() ||
        String(row.employee_number ?? id);
      entries.push({ id, label });
    }
    return entries;
  },
);

export const listGitHubEmployeeIds = cache(async (): Promise<string[]> => {
  const directory = await listGitHubEmployeeDirectory();
  return directory.map((entry) => entry.id);
});

function employeeOrUnattributedFilter(employeeIds: string[]): string {
  if (employeeIds.length === 0) return "employee_id.is.null";
  const quoted = employeeIds.map((id) => `"${id}"`).join(",");
  return `employee_id.is.null,employee_id.in.(${quoted})`;
}

const ACTIVITY_COLUMNS =
  "id, activity_type, action, github_repository_id, github_username, employee_id, external_ref_number, external_ref_url, title, occurred_at";

type SupabaseServerClient = NonNullable<
  Awaited<ReturnType<typeof createClient>>
>;

/**
 * "Attributed to a role=employee profile, or unattributed" feed.
 *
 * The previous shape inlined every employee UUID into an `.or()` URL filter
 * — one full directory scan plus a URL that grows past safe lengths as the
 * organization grows. For administrators (the profiles RLS policy lets
 * admins read every profile, so the embedded profiles join can evaluate
 * role=employee; managers keep the UUID-list path below because their
 * profiles visibility is self-only) the same predicate is expressed as two
 * indexed, partitioned queries merged in memory: top-N of each partition
 * always covers the global top-N because the partitions are disjoint. If
 * the embedded join is unavailable the function falls back to the UUID-list
 * filter, preserving the previous behavior.
 */
async function listEmployeeOrUnattributedActivities(
  supabase: SupabaseServerClient,
  opts: { limit: number; activityType?: string },
): Promise<GitHubActivityRow[]> {
  let unattributed = supabase
    .from("github_activities")
    .select(ACTIVITY_COLUMNS)
    .is("employee_id", null)
    .order("occurred_at", { ascending: false })
    .limit(opts.limit);
  if (opts.activityType)
    unattributed = unattributed.eq("activity_type", opts.activityType);
  let attributed = supabase
    .from("github_activities")
    .select(`${ACTIVITY_COLUMNS}, profiles!employee_id!inner(role)`)
    .not("employee_id", "is", null)
    .eq("profiles.role", "employee")
    .order("occurred_at", { ascending: false })
    .limit(opts.limit);
  if (opts.activityType)
    attributed = attributed.eq("activity_type", opts.activityType);

  const partitioned = await Promise.all([unattributed, attributed]);
  const failed = partitioned.find((r) => r.error);
  if (!failed) {
    const merged = [
      ...((partitioned[0].data ?? []) as unknown as GitHubActivityRow[]),
      ...((partitioned[1].data ?? []) as unknown as GitHubActivityRow[]),
    ];
    merged.sort(
      (a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at),
    );
    return merged.slice(0, opts.limit);
  }

  const employeeIds = await listGitHubEmployeeIds();
  let query = supabase
    .from("github_activities")
    .select(ACTIVITY_COLUMNS)
    .or(employeeOrUnattributedFilter(employeeIds))
    .order("occurred_at", { ascending: false });
  if (opts.activityType) query = query.eq("activity_type", opts.activityType);
  const { data } = await query.limit(opts.limit);
  return (data ?? []) as GitHubActivityRow[];
}

export async function listRecentGitHubActivities(
  limit = 50,
): Promise<GitHubActivityRow[]> {
  const profile = await requireActiveProfile();
  if (!profile) return [];
  const supabase = await createClient();
  if (!supabase) return [];
  if (isAdmin(profile)) {
    return listEmployeeOrUnattributedActivities(supabase, { limit });
  }
  const employeeIds = await listGitHubEmployeeIds();
  const { data } = await supabase
    .from("github_activities")
    .select(ACTIVITY_COLUMNS)
    .or(employeeOrUnattributedFilter(employeeIds))
    .order("occurred_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as GitHubActivityRow[];
}

/**
 * Most recent commits only, filtered in the database so at most `limit`
 * rows are transferred (used by the GitHub Activity page).
 */
export async function listRecentGitHubCommits(
  limit = RECENT_COMMIT_LIMIT,
  employeeId?: string,
): Promise<GitHubActivityRow[]> {
  const profile = await requireActiveProfile();
  if (!profile) return [];
  const supabase = await createClient();
  if (!supabase) return [];
  if (employeeId) {
    const employeeIds = await listGitHubEmployeeIds();
    if (!employeeIds.includes(employeeId)) return [];
    const { data } = await supabase
      .from("github_activities")
      .select(ACTIVITY_COLUMNS)
      .eq("activity_type", "commit")
      .eq("employee_id", employeeId)
      .order("occurred_at", { ascending: false })
      .limit(limit);
    return (data ?? []) as GitHubActivityRow[];
  }
  if (isAdmin(profile)) {
    return listEmployeeOrUnattributedActivities(supabase, {
      limit,
      activityType: "commit",
    });
  }
  const employeeIds = await listGitHubEmployeeIds();
  const { data } = await supabase
    .from("github_activities")
    .select(ACTIVITY_COLUMNS)
    .eq("activity_type", "commit")
    .or(employeeOrUnattributedFilter(employeeIds))
    .order("occurred_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as GitHubActivityRow[];
}

/** Display columns only — deliberately excludes the raw `payload` JSONB. */
export async function listRecentGitHubDeliveries(
  limit = 25,
): Promise<GitHubWebhookDeliveryRow[]> {
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("github_webhook_deliveries")
    .select(
      "id, delivery_id, event_type, action, status, attempts, last_error, received_at",
    )
    .order("received_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as GitHubWebhookDeliveryRow[];
}

export async function listGitHubSyncRuns(
  limit = 10,
): Promise<GitHubSyncRunRow[]> {
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("github_sync_runs")
    .select("id, kind, status, started_at, error")
    .order("started_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as GitHubSyncRunRow[];
}

export interface EmployeeGitHubLinkRow {
  employeeId: string;
  employeeLabel: string;
  mapping: EmployeeGitHubIdentityRow | null;
}

/** Admin-only: every profile plus its current GitHub link (if any). */
export async function listEmployeeGitHubLinks(): Promise<
  EmployeeGitHubLinkRow[]
> {
  const supabase = await createClient();
  if (!supabase) return [];
  const [{ data: profiles }, { data: mappings }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, employee_number, first_name, last_name")
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true }),
    supabase
      .from("employee_github_identities")
      .select("id, employee_id, github_user_id, github_username"),
  ]);
  const byEmployee = new Map<string, EmployeeGitHubIdentityRow>();
  for (const m of (mappings ?? []) as EmployeeGitHubIdentityRow[]) {
    byEmployee.set(m.employee_id, m);
  }
  return ((profiles ?? []) as Array<Record<string, unknown>>).map((p) => {
    const id = String(p.id);
    const label =
      [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
      String(p.employee_number ?? id);
    return {
      employeeId: id,
      employeeLabel: label,
      mapping: byEmployee.get(id) ?? null,
    };
  });
}

export interface UnmappedActorRow {
  githubUserId: number;
  githubUsername: string;
  lastSeenAt: string;
  activityCount: number;
}

/** Distinct GitHub actors with unattributed activity (admin/manager RLS). */
export async function listUnmappedGitHubActors(
  limit = 200,
): Promise<UnmappedActorRow[]> {
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("github_activities")
    .select("github_actor_id, github_username, occurred_at")
    .is("employee_id", null)
    .not("github_actor_id", "is", null)
    .order("occurred_at", { ascending: false })
    .limit(limit);
  const grouped = new Map<number, UnmappedActorRow>();
  for (const row of (data ?? []) as Array<Record<string, unknown>>) {
    const id = Number(row.github_actor_id);
    const existing = grouped.get(id);
    if (existing) {
      existing.activityCount += 1;
    } else {
      grouped.set(id, {
        githubUserId: id,
        githubUsername: String(row.github_username ?? ""),
        lastSeenAt: String(row.occurred_at ?? ""),
        activityCount: 1,
      });
    }
  }
  return [...grouped.values()];
}

export const getMyGitHubIdentity = cache(
  async (): Promise<EmployeeGitHubIdentityRow | null> => {
    const profile = await requireActiveProfile();
    if (!profile) return null;
    const supabase = await createClient();
    if (!supabase) return null;
    const { data } = await supabase
      .from("employee_github_identities")
      .select("id, employee_id, github_user_id, github_username")
      .eq("employee_id", profile.id)
      .maybeSingle();
    return (data as EmployeeGitHubIdentityRow | null) ?? null;
  },
);

/**
 * Identity labels via the restricted directory (manager-safe). Pass the
 * employee ids actually being displayed to fetch only those rows instead
 * of the whole directory; omit to fetch every visible identity.
 */
export const listGitHubIdentityLabels = cache(
  async (employeeIds?: string[]): Promise<Map<string, string>> => {
    if (employeeIds && employeeIds.length === 0) return new Map();
    const supabase = await createClient();
    if (!supabase) return new Map();
    let query = supabase
      .from("employee_directory")
      .select("id, first_name, last_name, employee_number");
    if (employeeIds) query = query.in("id", employeeIds);
    const { data } = await query;
    const labels = new Map<string, string>();
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const name =
        [row.first_name, row.last_name].filter(Boolean).join(" ").trim() ||
        String(row.employee_number ?? "");
      if (name) labels.set(String(row.id), name);
    }
    return labels;
  },
);

export type { GitHubIdentityRow };
