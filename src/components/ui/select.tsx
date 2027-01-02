"use client";

import {
  Children,
  isValidElement,
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils/cn";

interface OptionItem {
  value: string;
  label: string;
  disabled?: boolean;
}

function parseOptions(children: ReactNode): OptionItem[] {
  const items: OptionItem[] = [];
  Children.forEach(children, (child) => {
    if (
      !isValidElement<{
        value?: string | number;
        children?: ReactNode;
        disabled?: boolean;
      }>(child)
    ) {
      return;
    }
    if (child.type === "option") {
      const label =
        typeof child.props.children === "string" ||
        typeof child.props.children === "number"
          ? String(child.props.children)
          : String(child.props.value ?? "");
      items.push({
        value:
          child.props.value !== undefined ? String(child.props.value) : label,
        label,
        disabled: Boolean(child.props.disabled),
      });
    }
  });
  return items;
}

export function Select({
  className,
  children,
  id,
  name,
  value: controlledValue,
  defaultValue,
  disabled,
  required,
  onChange,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const options = useMemo(() => parseOptions(children), [children]);
  const isControlled = controlledValue !== undefined;
  const [internalValue, setInternalValue] = useState<string>(() => {
    if (defaultValue !== undefined) return String(defaultValue);
    return options[0]?.value ?? "";
  });
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selectedValue = isControlled ? String(controlledValue) : internalValue;
  const selectedOption =
    options.find((opt) => opt.value === selectedValue) ?? options[0];

  useEffect(() => {
    if (!isControlled && defaultValue !== undefined) {
      setInternalValue(String(defaultValue));
    }
  }, [isControlled, defaultValue]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function selectOption(nextValue: string) {
    if (!isControlled) setInternalValue(nextValue);
    setOpen(false);
    if (onChange) {
      const syntheticEvent = {
        target: { value: nextValue, name: name ?? "" },
        currentTarget: { value: nextValue, name: name ?? "" },
      } as React.ChangeEvent<HTMLSelectElement>;
      onChange(syntheticEvent);
    }
  }

  return (
    <div
      ref={rootRef}
      className={cn("relative w-full min-w-0 max-w-full", className)}
    >
      {name ? (
        <input
          type="hidden"
          name={name}
          value={selectedValue}
          required={required}
          disabled={disabled}
        />
      ) : null}

      <button
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-10 w-full min-w-0 max-w-full cursor-pointer items-center justify-between gap-2 rounded-input border border-muted bg-paper px-3 text-left text-sm text-ink",
          "transition-[border-color,background-color] duration-[var(--dur-micro)] ease-[var(--ease-out)]",
          "hover:border-ink-2 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus",
          "disabled:cursor-not-allowed disabled:bg-paper-3 disabled:text-muted disabled:opacity-55",
        )}
      >
        <span className="truncate">{selectedOption?.label ?? "Select…"}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn(
            "h-4 w-4 shrink-0 text-muted transition-transform duration-[160ms] ease-[var(--ease-out)]",
            open && "rotate-180 text-ink",
          )}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-labelledby={ariaLabelledBy ?? id}
          className={cn(
            "absolute inset-x-0 top-[calc(100%+4px)] z-50 max-h-60 overflow-y-auto overscroll-contain rounded-input border border-rule bg-paper p-1",
            "shadow-[0_8px_24px_-4px_rgb(15_23_42/0.12),0_2px_6px_-2px_rgb(15_23_42/0.06)]",
          )}
        >
          {options.map((opt) => {
            const active = opt.value === selectedValue;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={active}
                aria-disabled={opt.disabled || undefined}
                onClick={() => {
                  if (!opt.disabled) selectOption(opt.value);
                }}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-[calc(var(--radius-input)-2px)] px-2.5 py-2 text-sm",
                  "transition-colors duration-[120ms] ease-[var(--ease-out)]",
                  active
                    ? "bg-accent-wash font-medium text-accent-deep"
                    : "text-ink hover:bg-paper-2",
                  opt.disabled &&
                    "cursor-not-allowed opacity-50 hover:bg-transparent",
                )}
              >
                <span className="min-w-0 break-words">{opt.label}</span>
                {active ? (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-3.5 w-3.5 shrink-0 text-accent"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
