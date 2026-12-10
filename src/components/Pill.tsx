import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/format";

type Variant = "primary" | "tonal" | "ghost" | "danger" | "danger-tonal";

/**
 * Button primitive: accent-filled `primary`, translucent `tonal`, borderless `ghost`, and
 * `danger` for destructive actions (never the accent: a white or green accent reads as "ok").
 * Primary is white like the letters of the wordmark; red is never a button colour.
 */
export function Pill({
  variant = "tonal",
  pill: _pill = false,
  size = "md",
  icon,
  className,
  children,
  ...rest
}: ComponentProps<"button"> & {
  variant?: Variant;
  pill?: boolean;
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "btn-press inline-flex shrink-0 items-center justify-center gap-2 font-semibold whitespace-nowrap disabled:opacity-[var(--opacity-disabled)] disabled:active:scale-100",
        size === "sm" && (icon ? "h-9 pl-3.5 pr-4 text-[13px]" : "h-9 px-4 text-[13px]"),
        size === "md" && (icon ? "h-10 pl-3.5 pr-4 text-[14px]" : "h-10 px-4.5 text-[14px]"),
        size === "lg" && (icon ? "h-12 pl-6 pr-7 text-[15px]" : "h-12 px-7 text-[15px]"),
        "rounded-pill",
        variant === "primary" && "bg-accent text-on-accent hover:bg-accent-hover",
        variant === "tonal" && "bg-white/[0.09] text-text shadow-[inset_0_1px_0_rgb(255_255_255_/_0.07),0_0_0_1px_rgb(255_255_255_/_0.06)] hover:bg-white/[0.15]",
        variant === "ghost" && "bg-transparent text-white/75 hover:bg-white/[0.08] hover:text-text",
        variant === "danger" && "bg-danger text-white hover:bg-[color-mix(in_oklab,var(--color-danger)_88%,white)]",
        variant === "danger-tonal" && "bg-danger/12 text-danger shadow-[inset_0_0_0_1px_rgb(255_107_107_/_0.2)] hover:bg-danger/20",
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * Icon-only round action for the row next to a details page's Play button, the size of a
 * `lg` pill. The label is its accessible name and its tooltip.
 */
export function IconPill({
  label,
  icon,
  className,
  ...rest
}: Omit<ComponentProps<"button">, "children"> & { label: string; icon: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cn(ICON_PILL, "text-text", className)}
    >
      {icon}
    </button>
  );
}

/** Shared with the toggles that draw their own round button (My list, watched); no text colour, each sets its own. */
export const ICON_PILL =
  "btn-press grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/12 hover:bg-white/18 disabled:opacity-[var(--opacity-disabled)] disabled:active:scale-100";
