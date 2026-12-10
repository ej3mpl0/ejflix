import { LockOpen } from "lucide-react";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";

/**
 * Covers the video while the controls are locked. Clicking anywhere shows the unlock
 * circle for a moment; clicking the circle unlocks.
 */
export function LockScreen({
  hint,
  onUnlock,
  onHint,
}: {
  hint: boolean;
  onUnlock: () => void;
  onHint: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      className="absolute inset-0 z-40 cursor-default"
      onClick={(e) => {
        if (e.target === e.currentTarget) onHint();
      }}
      onMouseMove={onHint}
    >
      <div
        className={cn(
          "absolute inset-0 grid place-items-center transition-opacity duration-200",
          hint ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <button
          type="button"
          onClick={onUnlock}
          aria-label={t("unlock")}
          className="btn-press group flex flex-col items-center gap-3 text-white"
        >
          <span className="grid h-20 w-20 place-items-center rounded-full bg-black/60 shadow-[0_12px_32px_rgb(0_0_0_/_0.5),0_0_0_1px_oklch(1_0_0_/_0.18)] backdrop-blur-md transition-colors duration-150 group-hover:bg-black/75">
            <LockOpen size={32} strokeWidth={2} />
          </span>
          <span className="rounded-full bg-black/60 px-3 py-1 text-[13px] font-medium shadow-[0_4px_16px_rgb(0_0_0_/_0.4),0_0_0_1px_oklch(1_0_0_/_0.1)] backdrop-blur-md">
            {t("tapToUnlock")}
          </span>
        </button>
      </div>
    </div>
  );
}
