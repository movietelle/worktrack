import { cn } from "@/lib/utils/cn";

export function StatTile({
  label,
  value,
  detail,
  size = "default",
}: {
  label: string;
  value: number | string;
  detail?: string;
  size?: "default" | "lg";
}) {
  return (
    <div className="border-l-2 border-rule-2 pl-3 py-0.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd
        className={cn(
          "mt-0.5 text-ink tabular-nums",
          size === "lg" ? "text-xl font-semibold" : "text-base font-medium",
        )}
      >
        {value}
      </dd>
      {detail ? <p className="mt-0.5 text-xs text-muted">{detail}</p> : null}
    </div>
  );
}
