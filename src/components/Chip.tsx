import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/format";

/** Pill-shaped chip; `selected` turns it white (season pickers, genre filters). */
export function Chip({
  selected = false,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      {...rest}
      className={cn(
        "btn-press relative inline-flex h-9 shrink-0 items-center gap-2 rounded-pill text-[14px] font-medium whitespace-nowrap before:content-[''] before:absolute before:-inset-y-0.5 before:inset-x-0",
        icon ? "pl-3.5 pr-4" : "px-4",
        selected
          ? "bg-accent font-semibold text-on-accent"
          : "bg-white/[0.06] text-muted shadow-[0_0_0_1px_rgb(255_255_255_/_0.06)] hover:bg-white/[0.11] hover:text-text",
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}
