import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

type Tone = "error" | "success" | "info";

const toneClasses: Record<Tone, string> = {
  error: "border-error bg-error-wash text-error-deep",
  success: "border-success bg-success-wash text-success-deep",
  info: "border-rule bg-paper-2 text-ink",
};

export function Alert({
  tone = "info",
  children,
  className,
  ...props
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "min-w-0 rounded-input border px-3 py-2.5 text-sm [overflow-wrap:anywhere]",
        toneClasses[tone],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
