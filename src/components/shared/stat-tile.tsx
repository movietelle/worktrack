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
    <div className="rounded-input bg-paper-2 px-3.5 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd
        className={cn(
          "mt-1 text-ink tabular-nums",
          size === "lg" ? "text-xl font-semibold" : "font-medium",
        )}
      >
        {value}
      </dd>
      {detail ? <p className="mt-0.5 text-xs text-muted">{detail}</p> : null}
    </div>
  );
}
