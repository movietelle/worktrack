/**
 * Hand-maintained Database types matching supabase/migrations.
 * Regenerate with `supabase gen types` after schema changes and replace this file.
 */
export type AppRole = "super_admin" | "admin" | "manager" | "employee";
export type EmploymentStatus = "active" | "inactive" | "suspended";

export interface OrganizationSettingsRow {
  id: number;
  name: string;
  timezone: string;
  workday_start_time: string;
  workday_end_time: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DepartmentRow {
  id: string;
  name: string;
  code: string;
  description: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProfileRow {
  id: string;
  employee_number: string;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string | null;
  phone: string | null;
  job_title: string | null;
  avatar_url: string | null;
  department_id: string | null;
  role: AppRole;
  employment_status: EmploymentStatus;
  hired_on: string | null;
  created_at: string;
  updated_at: string;
}

export interface DepartmentManagerRow {
  id: string;
  department_id: string;
  profile_id: string;
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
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
      departments: {
        Row: DepartmentRow;
        Insert: Omit<DepartmentRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<DepartmentRow>;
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
      department_managers: {
        Row: DepartmentManagerRow;
        Insert: Omit<DepartmentManagerRow, "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<DepartmentManagerRow>;
        Relationships: [];
      };
      audit_logs: {
        Row: AuditLogRow;
        Insert: Omit<AuditLogRow, "id" | "created_at"> & { id?: string; created_at?: string };
        Update: Partial<AuditLogRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: {
      app_role: AppRole;
      employment_status: EmploymentStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
