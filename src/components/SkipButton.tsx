import { SkipForward, X } from "lucide-react";
import { useI18n } from "../lib/locale-context";
import { SKIP_PROMPT_SECONDS } from "../hooks/useSkipPrompt";

/**
 * "Skip intro" prompt: a white pill with the label and an accent ring that empties
 * around the icon while the prompt is on screen, plus a small dismiss button. Mount it
 * with a `key` that changes on every show so the enter animation and the ring restart.
 */
export function SkipButton({
  label,
  onSkip,
  onDismiss,
  shifted = false,
}: {
  label: string;
  onSkip: () => void;
  onDismiss: () => void;
  /** A side panel is open: sit to its left instead of under it. */
  shifted?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-live="polite"
      className={`absolute right-8 bottom-[176px] z-30 transition-transform duration-300 ease-std ${
        shifted ? "-translate-x-[420px]" : "translate-x-0"
      }`}
    >
      <div className="skip-in flex items-center gap-2">
        <button
          type="button"
          onClick={onSkip}
          className="skip-pill btn-press group inline-flex h-12 items-center gap-3 rounded-pill bg-white/[0.94] pr-6 pl-1.5 text-[15px] font-semibold text-black shadow-[0_12px_32px_rgb(0_0_0_/_0.55),0_0_0_1px_rgb(255_255_255_/_0.4)] hover:bg-white"
        >
          <span
            className="skip-ring relative grid h-9 w-9 place-items-center rounded-full"
            style={{ animationDuration: `${SKIP_PROMPT_SECONDS}s` }}
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-white text-black">
              <SkipForward size={16} fill="currentColor" className="translate-x-px" />
            </span>
          </span>
          {label}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("close")}
          className="btn-press grid h-10 w-10 place-items-center rounded-full bg-black/55 text-white/80 shadow-[0_0_0_1px_oklch(1_0_0_/_0.15)] backdrop-blur-md hover:bg-black/75 hover:text-white"
        >
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
