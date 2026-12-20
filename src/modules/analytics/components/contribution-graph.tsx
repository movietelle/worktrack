import { formatDate } from "@/lib/dates/timezone";
import type { ContributionGrid } from "../calculations";

const LEVEL_CLASSES = [
  "border border-rule bg-paper-2",
  "bg-accent/25",
  "bg-accent/50",
  "bg-accent/75",
  "bg-accent",
] as const;

function cellTitle(date: string, count: number, timezone: string): string {
  const label = formatDate(`${date}T12:00:00.000Z`, timezone);
  if (count === 0) return `No commits on ${label}`;
  return `${count} ${count === 1 ? "commit" : "commits"} on ${label}`;
}

function monthLabel(isoDate: string, timezone: string): string {
  return new Date(`${isoDate}T12:00:00.000Z`).toLocaleDateString("en-PH", {
    month: "short",
    timeZone: timezone,
  });
}

export function ContributionGraph({
  grid,
  timezone,
}: {
  grid: ContributionGrid;
  timezone: string;
}) {
  return (
    <div>
      <span className="sr-only">
        {grid.total} {grid.total === 1 ? "commit" : "commits"} in the last 30
        days
      </span>
      <div className="pb-1">
        <div
          className="mx-auto w-full"
          style={{ maxWidth: `${grid.weeks.length * 22}px` }}
        >
          <div
            className="hidden gap-[2px] px-1 pb-1.5 sm:flex"
            aria-hidden="true"
          >
            {grid.weeks.map((week, i) => {
              const label = monthLabel(week.weekStart, timezone);
              const previous = grid.weeks[i - 1];
              const show =
                !previous || label !== monthLabel(previous.weekStart, timezone);
              return (
                <span
                  key={week.weekStart}
                  className="min-w-0 flex-1 truncate text-[10px] leading-3 text-muted"
                >
                  {show ? label : ""}
                </span>
              );
            })}
          </div>
          <div className="flex gap-[2px] px-1">
            {grid.weeks.map((week) => (
              <div
                key={week.weekStart}
                className="flex min-w-0 flex-1 flex-col gap-[2px]"
              >
                {week.days.map((day) =>
                  day.blank ? (
                    <span key={day.date} className="aspect-square w-full" />
                  ) : (
                    <span
                      key={day.date}
                      className={`aspect-square w-full rounded-[2px] ${LEVEL_CLASSES[day.level]}`}
                      title={cellTitle(day.date, day.count, timezone)}
                    />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted">
        <span>
          {grid.total} {grid.total === 1 ? "commit" : "commits"} in the last 30
          days
        </span>
        <span className="flex items-center gap-1">
          Less
          {LEVEL_CLASSES.map((classes, i) => (
            <span
              key={classes}
              className={`h-3 w-3 rounded-[2px] ${classes}`}
              aria-hidden="true"
              data-level={i}
            />
          ))}
          More
        </span>
      </div>
    </div>
  );
}
