import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

type Variant = "primary" | "secondary" | "danger" | "ghost";

type Size = "sm" | "md";

// Flat professional controls: one solid primary, outlined secondaries, a
// quiet ghost. State is a background step only; nothing lifts or sinks.
const variantClasses: Record<Variant, string> = {
  primary:
    "border border-accent-edge bg-accent text-accent-ink hover:bg-accent-deep active:bg-accent-edge focus-visible:outline-focus",
  secondary:
    "border border-rule-2 bg-paper text-ink hover:bg-paper-2 active:bg-paper-3 focus-visible:outline-focus",
  danger:
    "border border-error-deep bg-error text-accent-ink hover:bg-error-deep active:bg-error-deep focus-visible:outline-error",
  ghost:
    "text-ink-2 hover:bg-paper-3 active:bg-paper-3 focus-visible:outline-focus",
};

const sizeClasses: Record<Size, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-10 px-4 text-sm",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-input font-medium whitespace-nowrap transition-colors duration-[var(--dur-micro)] ease-[var(--ease-out)]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}
