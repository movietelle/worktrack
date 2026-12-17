/**
 * Hand-maintained Database types matching supabase/migrations.
 * Regenerate with `supabase gen types` after schema changes and replace this file.
 */
export type AppRole = "super_admin" | "admin" | "manager" | "employee";
export type EmploymentStatus = "active" | "inactive" | "suspended";
export type AttendanceMethod = "manual";
export type AttendanceStatus = "in_progress" | "completed" | "incomplete" | "corrected";
export type AttendanceAdjustmentStatus = "pending" | "approved" | "rejected";
export type GitHubInstallationStatus = "active" | "suspended" | "removed";
export type GitHubDeliveryStatus =
  | "received"
  | "processing"
  | "processed"
  | "failed"
  | "ignored";
export type GitHubSyncStatus =
  | "never"
  | "running"
  | "succeeded"
  | "failed"
  | "partial";
export type GitHubSyncKind = "repositories" | "reconciliation" | "manual";
export type GitHubActivityType =
  | "commit"
  | "pull_request"
  | "pull_request_review"
  | "issue"
  | "issue_comment"
  | "release";
export type GitHubActivitySource = "webhook" | "reconciliation";

export interface OrganizationSettingsRow {
  id: number;
  name: string;
  timezone: string;
  workday_start_time: string;
  workday_end_time: string;
  work_hours_enforced: boolean;
  clock_in_early_minutes: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProfileRow {
  id: string;
  employee_number: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  job_title: string | null;
  avatar_url: string | null;
  role: AppRole;
  employment_status: EmploymentStatus;
  hired_on: string | null;
  created_at: string;
  updated_at: string;
}

/** Restricted identity view for managers (no email/phone/avatar/contact fields). */
export interface EmployeeDirectoryRow {
  id: string;
  employee_number: string;
  first_name: string;
  last_name: string;
  job_title: string | null;
  role: AppRole;
  employment_status: EmploymentStatus;
}

export interface AttendanceRecordRow {
  id: string;
  employee_id: string;
  work_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  clock_in_method: AttendanceMethod;
  clock_out_method: AttendanceMethod | null;
  status: AttendanceStatus;
  notes: string | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceBreakRow {
  id: string;
  attendance_id: string;
  break_type: string;
  break_start_at: string;
  break_end_at: string | null;
  created_at: string;
}

export interface AttendanceAdjustmentRow {
  id: string;
  attendance_id: string;
  requested_by: string;
  reviewed_by: string | null;
  requested_clock_in: string | null;
  requested_clock_out: string | null;
  original_clock_in: string | null;
  original_clock_out: string | null;
  reason: string;
  status: AttendanceAdjustmentStatus;
  reviewer_comments: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GitHubInstallationRow {
  id: string;
  github_installation_id: number;
  github_app_id: number | null;
  account_id: number;
  account_login: string;
  account_type: string;
  status: GitHubInstallationStatus;
  app_slug: string | null;
  suspended_at: string | null;
  removed_at: string | null;
  last_synced_at: string | null;
  last_sync_error: string | null;
  last_sync_status: GitHubSyncStatus;
  created_at: string;
  updated_at: string;
}

export interface GitHubRepositoryRow {
  id: string;
  github_repository_id: number;
  installation_id: string;
  name: string;
  full_name: string;
  owner_login: string;
  owner_github_id: number | null;
  default_branch: string | null;
  visibility: string | null;
  is_archived: boolean;
  sync_enabled: boolean;
  removed_at: string | null;
  last_synced_at: string | null;
  last_activity_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RepositoryDirectoryRow {
  github_repository_id: number;
  full_name: string;
}

export interface GitHubIdentityRow {
  github_user_id: number;
  username: string;
  avatar_url: string | null;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface EmployeeGitHubIdentityRow {
  id: string;
  employee_id: string;
  github_user_id: number;
  github_username: string;
  linked_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GitHubWebhookDeliveryRow {
  id: string;
  delivery_id: string;
  event_type: string;
  action: string | null;
  github_installation_id: number | null;
  github_repository_id: number | null;
  payload: Record<string, unknown>;
  payload_hash: string;
  status: GitHubDeliveryStatus;
  attempts: number;
  last_error: string | null;
  received_at: string;
  processed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GitHubActivityRow {
  id: string;
  dedupe_key: string;
  activity_type: GitHubActivityType;
  action: string | null;
  repository_id: string | null;
  github_repository_id: number | null;
  github_installation_id: number | null;
  github_actor_id: number | null;
  github_username: string | null;
  employee_id: string | null;
  external_ref_type: string | null;
  external_ref_id: number | null;
  external_ref_number: number | null;
  external_ref_url: string | null;
  title: string | null;
  occurred_at: string;
  source: GitHubActivitySource;
  webhook_delivery_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface GitHubSyncRunRow {
  id: string;
  installation_id: string | null;
  kind: GitHubSyncKind;
  status: GitHubSyncStatus;
  actor_id: string | null;
  started_at: string;
  finished_at: string | null;
  error: string | null;
  stats: Record<string, unknown>;
  created_at: string;
}

export interface GitHubInstallStateRow {
  id: string;
  state_hash: string;
  initiated_by: string;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

export interface AuditLogRow {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface Database {
  public: {
    Tables: {
      organization_settings: {
        Row: OrganizationSettingsRow;
        Insert: Omit<OrganizationSettingsRow, "created_at" | "updated_at"> & {
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<OrganizationSettingsRow>;
        Relationships: [];
      };
      profiles: {
        Row: ProfileRow;
        Insert: Omit<ProfileRow, "created_at" | "updated_at"> & {
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<ProfileRow>;
        Relationships: [];
      };
      audit_logs: {
        Row: AuditLogRow;
        Insert: Omit<AuditLogRow, "id" | "created_at"> & { id?: string; created_at?: string };
        Update: Partial<AuditLogRow>;
        Relationships: [];
      };
      attendance_records: {
        Row: AttendanceRecordRow;
        Insert: Omit<AttendanceRecordRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<AttendanceRecordRow>;
        Relationships: [];
      };
      attendance_breaks: {
        Row: AttendanceBreakRow;
        Insert: Omit<AttendanceBreakRow, "id" | "created_at"> & { id?: string; created_at?: string };
        Update: Partial<AttendanceBreakRow>;
        Relationships: [];
      };
      attendance_adjustments: {
        Row: AttendanceAdjustmentRow;
        Insert: Omit<AttendanceAdjustmentRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<AttendanceAdjustmentRow>;
        Relationships: [];
      };
      github_installations: {
        Row: GitHubInstallationRow;
        Insert: Omit<GitHubInstallationRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<GitHubInstallationRow>;
        Relationships: [];
      };
      github_repositories: {
        Row: GitHubRepositoryRow;
        Insert: Omit<GitHubRepositoryRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<GitHubRepositoryRow>;
        Relationships: [];
      };
      github_identities: {
        Row: GitHubIdentityRow;
        Insert: Omit<GitHubIdentityRow, "created_at" | "updated_at"> & {
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<GitHubIdentityRow>;
        Relationships: [];
      };
      employee_github_identities: {
        Row: EmployeeGitHubIdentityRow;
        Insert: Omit<EmployeeGitHubIdentityRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<EmployeeGitHubIdentityRow>;
        Relationships: [];
      };
      github_webhook_deliveries: {
        Row: GitHubWebhookDeliveryRow;
        Insert: Omit<GitHubWebhookDeliveryRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<GitHubWebhookDeliveryRow>;
        Relationships: [];
      };
      github_activities: {
        Row: GitHubActivityRow;
        Insert: Omit<GitHubActivityRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<GitHubActivityRow>;
        Relationships: [];
      };
      github_sync_runs: {
        Row: GitHubSyncRunRow;
        Insert: Omit<GitHubSyncRunRow, "id" | "created_at"> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<GitHubSyncRunRow>;
        Relationships: [];
      };
      github_install_states: {
        Row: GitHubInstallStateRow;
        Insert: Omit<GitHubInstallStateRow, "id" | "created_at"> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<GitHubInstallStateRow>;
        Relationships: [];
      };
    };
    Views: {
      employee_directory: {
        Row: EmployeeDirectoryRow;
        Relationships: [];
      };
      repository_directory: {
        Row: RepositoryDirectoryRow;
        Relationships: [];
      };
    };
    Functions: Record<string, never>;
    Enums: {
      app_role: AppRole;
      employment_status: EmploymentStatus;
      attendance_method: AttendanceMethod;
      attendance_status: AttendanceStatus;
      attendance_adjustment_status: AttendanceAdjustmentStatus;
      github_installation_status: GitHubInstallationStatus;
      github_delivery_status: GitHubDeliveryStatus;
      github_sync_status: GitHubSyncStatus;
      github_sync_kind: GitHubSyncKind;
      github_activity_type: GitHubActivityType;
      github_activity_source: GitHubActivitySource;
    };
    CompositeTypes: Record<string, never>;
  };
}
