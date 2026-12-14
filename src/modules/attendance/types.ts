import type {
  AttendanceAdjustmentRow,
  AttendanceBreakRow,
  AttendanceRecordRow,
} from "@/types/database";

export type { AttendanceAdjustmentRow, AttendanceBreakRow, AttendanceRecordRow };

export interface AttendanceWithBreaks extends AttendanceRecordRow {
  breaks: AttendanceBreakRow[];
}

export interface AttendanceFilters {
  employeeId?: string;
  departmentId?: string;
  status?: string;
  from?: string; // YYYY-MM-DD inclusive (work_date)
  to?: string; // YYYY-MM-DD inclusive (work_date)
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
