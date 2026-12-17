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

const statusToneClasses: Record<string, string> = {
  completed: "border-success bg-success-wash text-success-deep",
  corrected: "border-accent bg-accent-wash text-accent-deep",
  incomplete: "border-warning bg-warning-wash text-warning-deep",
};

type AttendanceRow = AttendanceWithBreaks & {
  hasApprovedAdjustment?: boolean;
  hasPendingAdjustment?: boolean;
};

function StatusBadges({ row }: { row: AttendanceRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Badge className={statusToneClasses[row.status] ?? undefined}>
        {attendanceStatusLabel(row.status)}
      </Badge>
      {row.hasApprovedAdjustment ? (
        <Badge className="border-accent bg-accent-wash text-accent-deep">
          Correction applied
        </Badge>
      ) : null}
      {row.hasPendingAdjustment ? (
        <Badge className="border-warning bg-warning-wash text-warning-deep">
          Correction pending
        </Badge>
      ) : null}
    </span>
  );
}

function AcknowledgementCell({
  row,
  timezone,
  canAcknowledge,
  currentEmployeeId,
  acknowledgerNames,
}: {
  row: AttendanceRow;
  timezone: string;
  canAcknowledge: boolean;
  currentEmployeeId?: string;
  acknowledgerNames?: Map<string, string>;
}) {
  if (row.acknowledged_at) {
    return (
      <div className="flex flex-col gap-1">
        <span>
          <Badge className="border-success bg-success-wash text-success-deep">
            Acknowledged
          </Badge>
        </span>
        <span className="text-xs text-muted">
          {row.acknowledged_by
            ? `${acknowledgerNames?.get(row.acknowledged_by) ?? "Manager/admin"} · `
            : ""}
          {formatDateTimeInTimezone(row.acknowledged_at, timezone, {
            hour: undefined,
            minute: undefined,
          })}
        </span>
      </div>
    );
  }
  if (
    canAcknowledge &&
    (row.status === "completed" || row.status === "corrected") &&
    row.employee_id !== currentEmployeeId
  ) {
    return <AcknowledgeButton attendanceId={row.id} />;
  }
  return <span className="text-ink-2">—</span>;
}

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
  rows: AttendanceRow[];
  timezone: string;
  asOf: Date;
  showEmployee?: boolean;
  employeeNames?: Map<string, string>;
  showAcknowledgement?: boolean;
  canAcknowledge?: boolean;
  currentEmployeeId?: string;
  acknowledgerNames?: Map<string, string>;
}) {
  const showAckColumn = showAcknowledgement || canAcknowledge;

  return (
    <>
      <ul className="divide-y divide-rule md:hidden print:hidden">
        {rows.map((r) => {
          const { worked, breaks } = workedAndBreakMinutes(r, r.breaks, asOf);
          const employeeLabel =
            showEmployee && employeeNames
              ? (employeeNames.get(r.employee_id) ?? r.employee_id)
              : null;
          return (
            <li key={r.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm font-semibold text-ink">
                  {formatDate(`${r.work_date}T12:00:00Z`, timezone)}
                </p>
                <StatusBadges row={r} />
              </div>
              {employeeLabel ? (
                <p className="mt-1 text-sm text-ink-2">{employeeLabel}</p>
              ) : null}
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm tabular-nums">
                <div>
                  <dt className="text-xs text-muted">Clock in</dt>
                  <dd className="font-medium text-ink">
                    {timeOrDash(r.clock_in_at, timezone)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Clock out</dt>
                  <dd className="font-medium text-ink">
                    {timeOrDash(r.clock_out_at, timezone)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Break</dt>
                  <dd className="text-ink-2">{formatDuration(breaks)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Worked</dt>
                  <dd className="font-medium text-ink">
                    {formatDuration(worked)}
                  </dd>
                </div>
              </dl>
              {showAckColumn ? (
                <div className="mt-3 border-t border-rule pt-3 text-sm">
                  <p className="mb-1 text-xs font-medium text-muted">
                    Acknowledgement
                  </p>
                  <AcknowledgementCell
                    row={r}
                    timezone={timezone}
                    canAcknowledge={canAcknowledge}
                    currentEmployeeId={currentEmployeeId}
                    acknowledgerNames={acknowledgerNames}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="hidden overflow-x-auto md:block print:block">
        <table className="w-full min-w-[780px] text-left text-sm tabular-nums">
          <thead>
            <tr className="border-b border-rule bg-paper-2/60 text-xs font-medium text-muted">
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 font-medium"
              >
                Work date
              </th>
              {showEmployee ? (
                <th
                  scope="col"
                  className="whitespace-nowrap px-4 py-2.5 font-medium"
                >
                  Employee
                </th>
              ) : null}
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 font-medium"
              >
                Clock in
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 font-medium"
              >
                Clock out
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 font-medium"
              >
                Break
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 font-medium"
              >
                Worked
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 font-medium"
              >
                Status
              </th>
              {showAckColumn ? (
                <th
                  scope="col"
                  className="whitespace-nowrap px-4 py-2.5 font-medium"
                >
                  Acknowledgement
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {rows.map((r) => {
              const { worked, breaks } = workedAndBreakMinutes(
                r,
                r.breaks,
                asOf,
              );
              return (
                <tr
                  key={r.id}
                  className="transition-colors hover:bg-paper-2/50"
                >
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                    {formatDate(`${r.work_date}T12:00:00Z`, timezone)}
                  </td>
                  {showEmployee ? (
                    <td className="whitespace-nowrap px-4 py-3 text-ink-2">
                      {employeeNames?.get(r.employee_id) ?? r.employee_id}
                    </td>
                  ) : null}
                  <td className="whitespace-nowrap px-4 py-3 text-ink-2">
                    {timeOrDash(r.clock_in_at, timezone)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-2">
                    {timeOrDash(r.clock_out_at, timezone)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-2">
                    {formatDuration(breaks)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                    {formatDuration(worked)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <StatusBadges row={r} />
                  </td>
                  {showAckColumn ? (
                    <td className="px-4 py-2.5 text-ink-2">
                      <AcknowledgementCell
                        row={r}
                        timezone={timezone}
                        canAcknowledge={canAcknowledge}
                        currentEmployeeId={currentEmployeeId}
                        acknowledgerNames={acknowledgerNames}
                      />
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
