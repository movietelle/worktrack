import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

type Variant = "primary" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md";

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-emerald-800 text-white hover:bg-emerald-700 focus-visible:outline-emerald-800 dark:bg-emerald-700 dark:text-white dark:hover:bg-emerald-600",
  secondary:
    "border border-stone-300 bg-white text-stone-900 hover:bg-stone-50 focus-visible:outline-emerald-800 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800",
  danger:
    "bg-red-700 text-white hover:bg-red-600 focus-visible:outline-red-700",
  ghost:
    "text-stone-700 hover:bg-stone-100 focus-visible:outline-emerald-800 dark:text-stone-200 dark:hover:bg-stone-800",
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
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}
