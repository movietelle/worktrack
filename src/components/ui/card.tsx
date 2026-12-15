import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export function Card({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-md border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="border-b border-stone-200 px-5 py-4 dark:border-stone-700">
      <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-50">
        {title}
      </h2>
      {description ? (
        <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
          {description}
        </p>
      ) : null}
    </div>
  );
}

export function CardBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("px-5 py-4", className)}>{children}</div>;
}
