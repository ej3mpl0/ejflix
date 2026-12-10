import type { ReactNode } from "react";
import { cn } from "../../lib/format";

/**
 * Radio group drawn as concentric pills (r_inner 18px + 4px pad = r_outer 22px).
 * One stop in the Tab order (the checked option); the arrows move and select,
 * like a native radio group. Wraps onto a second line when narrow.
 */
export function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; dot?: string; leading?: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
}) {
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-0.5 rounded-[22px] bg-white/[0.05] p-1 shadow-[inset_0_1px_2px_rgb(0_0_0_/_0.32),0_0_0_1px_rgb(255_255_255_/_0.06)]"
      onKeyDown={(e) => {
        const step =
          e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!step || !options.length) return;
        e.preventDefault();
        const next = (selectedIndex + step + options.length) % options.length;
        onChange(options[next].value);
        const group = e.currentTarget;
        requestAnimationFrame(() => group.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus());
      }}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={index === selectedIndex ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              "btn-press tabular relative inline-flex h-9 items-center gap-1.5 rounded-pill text-[13px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow,transform] duration-150 ease-std",
              // Extend vertical hit area to 44px without overlapping adjacent options.
              "before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0",
              option.dot || option.leading ? "pl-3 pr-3.5" : "px-3.5",
              active
                ? "bg-accent font-semibold text-on-accent shadow-[0_1px_3px_rgb(0_0_0_/_0.35)]"
                : "text-white/60 hover:bg-white/[0.06] hover:text-white/95",
            )}
          >
            {option.dot ? (
              <span
                aria-hidden
                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/25"
                style={{ backgroundColor: option.dot }}
              />
            ) : null}
            {option.leading}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
