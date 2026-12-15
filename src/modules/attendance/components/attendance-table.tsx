import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTimeInTimezone } from "@/lib/dates/timezone";
import {
  attendanceStatusLabel,
  formatDuration,
  workedAndBreakMinutes,
} from "@/modules/attendance/calculations";
import { AcknowledgeButton } from "@/modules/attendance/components/acknowledge-button";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";

function timeOrDash(iso: string | null, timezone: string): string {
  return iso
    ? formatDateTimeInTimezone(iso, timezone, {
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
}

/** Shared attendance rows table (history + DTR reuse the same presentation). */
export function AttendanceTable({
  rows,
  timezone,
  asOf,
  showEmployee = false,
  employeeNames,
  showAcknowledgement = false,
  canAcknowledge = false,
  currentEmployeeId,
  acknowledgerNames,
}: {
  rows: Array<
    AttendanceWithBreaks & {
      hasApprovedAdjustment?: boolean;
      hasPendingAdjustment?: boolean;
    }
  >;
  timezone: string;
  /** Request time supplied by the parent Server Component (after `await io()`)
   * so duration math never reads the clock in the prerendered shell. */
  asOf: Date;
  showEmployee?: boolean;
  employeeNames?: Map<string, string>;
  /** Render the Acknowledgement column (badge/status for viewers). */
  showAcknowledgement?: boolean;
  /** Render Acknowledge buttons where eligible (never on own records). */
  canAcknowledge?: boolean;
  currentEmployeeId?: string;
  acknowledgerNames?: Map<string, string>;
}) {
  const showAckColumn = showAcknowledgement || canAcknowledge;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-stone-200 text-xs text-stone-500 dark:border-stone-700 dark:text-stone-400">
            <th scope="col" className="px-4 py-2 font-medium">
              Work date
            </th>
            {showEmployee ? (
              <th scope="col" className="px-4 py-2 font-medium">
                Employee
              </th>
            ) : null}
            <th scope="col" className="px-4 py-2 font-medium">
              Clock in
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Clock out
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Break
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Worked
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Status
            </th>
            {showAckColumn ? (
              <th scope="col" className="px-4 py-2 font-medium">
                Acknowledgement
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const { worked, breaks } = workedAndBreakMinutes(r, r.breaks, asOf);
            return (
              <tr
                key={r.id}
                className="border-b border-stone-100 dark:border-stone-800"
              >
                <td className="px-4 py-2.5 font-medium text-stone-900 dark:text-stone-50">
                  {formatDate(`${r.work_date}T12:00:00Z`, timezone)}
                </td>
                {showEmployee ? (
                  <td className="px-4 py-2.5 text-stone-700 dark:text-stone-200">
                    {employeeNames?.get(r.employee_id) ?? r.employee_id}
                  </td>
                ) : null}
                <td className="px-4 py-2.5 text-stone-700 dark:text-stone-200">
                  {timeOrDash(r.clock_in_at, timezone)}
                </td>
                <td className="px-4 py-2.5 text-stone-700 dark:text-stone-200">
                  {timeOrDash(r.clock_out_at, timezone)}
                </td>
                <td className="px-4 py-2.5 text-stone-700 dark:text-stone-200">
                  {formatDuration(breaks)}
                </td>
                <td className="px-4 py-2.5 text-stone-700 dark:text-stone-200">
                  {formatDuration(worked)}
                </td>
                <td className="px-4 py-2.5">
                  <span className="flex flex-wrap gap-1">
                    <Badge>{attendanceStatusLabel(r.status)}</Badge>
                    {r.hasApprovedAdjustment ? <Badge>Corrected</Badge> : null}
                    {r.hasPendingAdjustment ? (
                      <Badge>Correction pending</Badge>
                    ) : null}
                  </span>
                </td>
                {showAckColumn ? (
                  <td className="px-4 py-2.5 text-stone-700 dark:text-stone-200">
                    {r.acknowledged_at ? (
                      <div className="flex flex-col gap-1">
                        <span>
                          <Badge>Acknowledged</Badge>
                        </span>
                        <span className="text-xs text-stone-500 dark:text-stone-400">
                          {r.acknowledged_by
                            ? `${acknowledgerNames?.get(r.acknowledged_by) ?? "Manager/admin"} · `
                            : ""}
                          {formatDateTimeInTimezone(
                            r.acknowledged_at,
                            timezone,
                            {
                              hour: undefined,
                              minute: undefined,
                            },
                          )}
                        </span>
                      </div>
                    ) : canAcknowledge &&
                      (r.status === "completed" || r.status === "corrected") &&
                      r.employee_id !== currentEmployeeId ? (
                      <AcknowledgeButton attendanceId={r.id} />
                    ) : (
                      "—"
                    )}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
