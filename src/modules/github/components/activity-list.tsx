import { Badge } from "@/components/ui/badge";
import type { GitHubActivityRow } from "@/types/database";
import { activityTypeLabel, formatManilaDateTime } from "../format";

export function ActivityList({
  activities,
  employeeLabels,
}: {
  activities: GitHubActivityRow[];
  employeeLabels: Map<string, string>;
}) {
  return (
    <ul className="divide-y divide-stone-200 dark:divide-stone-700">
      {activities.map((activity) => {
        const employeeName = activity.employee_id
          ? (employeeLabels.get(activity.employee_id) ?? "Linked employee")
          : null;
        return (
          <li key={activity.id} className="px-5 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-stone-900 dark:text-stone-50">
                  {activity.title ??
                    `${activityTypeLabel(activity.activity_type)} activity`}
                  {activity.external_ref_number
                    ? ` (#${activity.external_ref_number})`
                    : ""}
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {formatManilaDateTime(activity.occurred_at)}
                  {activity.github_repository_id
                    ? ` · repo #${activity.github_repository_id}`
                    : ""}
                  {activity.action ? ` · ${activity.action}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge>{activityTypeLabel(activity.activity_type)}</Badge>
                {employeeName ? (
                  <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                    {employeeName}
                  </Badge>
                ) : (
                  <Badge className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                    Unattributed
                    {activity.github_username
                      ? ` · @${activity.github_username}`
                      : ""}
                  </Badge>
                )}
              </div>
            </div>
            {activity.external_ref_url ? (
              <a
                href={activity.external_ref_url}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-xs font-medium text-stone-700 underline-offset-4 hover:underline dark:text-stone-200"
              >
                View on GitHub
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
