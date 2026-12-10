import { cn } from "../../lib/format";

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-7 w-12 shrink-0 rounded-full transition-[background-color,box-shadow,transform] duration-200 ease-std active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-[var(--opacity-disabled)] disabled:active:scale-100",
        // Extend desktop hit area to 44x56px without enlarging the visual track.
        "before:content-[''] before:absolute before:-inset-x-1 before:-inset-y-2",
        checked
          ? "bg-accent shadow-[inset_0_1px_0_rgb(255_255_255_/_0.35)]"
          : "bg-white/[0.11] shadow-[inset_0_1px_2px_rgb(0_0_0_/_0.4),0_0_0_1px_rgb(255_255_255_/_0.07)] hover:bg-white/[0.16]",
      )}
    >
      <span
        className={cn(
          "pointer-events-none absolute top-1 left-1 grid h-5 w-5 place-items-center rounded-full shadow-[0_1px_3px_rgb(0_0_0_/_0.45)] transition-transform duration-200 ease-std",
          checked ? "translate-x-5 bg-on-accent" : "translate-x-0 bg-white/75",
        )}
      >
        {/* On is alive: the knob carries the red dot. */}
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full bg-live transition-opacity duration-200",
            checked ? "opacity-100" : "opacity-0",
          )}
        />
      </span>
    </button>
  );
}
