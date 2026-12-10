import { CircleCheck, Eye } from "lucide-react";
import type { Movie } from "../lib/types";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { useUserData } from "../lib/userdata-context";
import { ICON_PILL } from "./Pill";

/** Mark as watched / unwatched. For seasons and series, watched = nothing left to play. */
export function WatchedButton({
  movie,
  variant = "action",
  scope = "item",
  pill = false,
  className,
  tabIndex,
}: {
  movie: Movie;
  /**
   * `round`: icon-only pill for the details page row; `icon`: dark round button over
   * artwork; `outline`: bordered round button (hover card).
   */
  variant?: "action" | "round" | "icon" | "outline";
  scope?: "item" | "season";
  pill?: boolean;
  className?: string;
  tabIndex?: number;
}) {
  const { t } = useI18n();
  const { flags, setPlayed, pending } = useUserData();
  const state = flags(movie);
  const watched = state.played || state.unplayedCount === 0;
  const busy = pending(movie.id);
  const label =
    scope === "season"
      ? watched
        ? t("markSeasonUnwatched")
        : t("markSeasonWatched")
      : watched
        ? t("markUnwatched")
        : t("markWatched");

  if (variant === "round") {
    return (
      <button
        type="button"
        disabled={busy}
        aria-pressed={watched}
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          void setPlayed(movie, !watched);
        }}
        className={cn(ICON_PILL, watched ? "text-accent" : "text-text", className)}
      >
        <span className="relative grid h-5 w-5 place-items-center">
          <CircleCheck size={20} className={`icon-swap absolute ${watched ? "icon-swap-on" : "icon-swap-off"}`} />
          <Eye size={20} className={`icon-swap absolute ${watched ? "icon-swap-off" : "icon-swap-on"}`} />
        </span>
      </button>
    );
  }

  if (variant !== "action") {
    return (
      <button
        type="button"
        tabIndex={tabIndex}
        disabled={busy}
        aria-pressed={watched}
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          void setPlayed(movie, !watched);
        }}
        className={cn(
          "btn-press relative grid place-items-center rounded-full text-white disabled:opacity-60 after:absolute after:top-1/2 after:left-1/2 after:h-10 after:w-10 after:-translate-x-1/2 after:-translate-y-1/2",
          variant === "outline"
            ? "h-9 w-9 shadow-[0_0_0_1px_oklch(1_0_0_/_0.22)] hover:shadow-[0_0_0_1px_oklch(1_0_0_/_0.55)]"
            : "h-9 w-9 bg-black/60 backdrop-blur-sm hover:bg-black/80",
          className,
        )}
      >
        <span className="relative grid h-4 w-4 place-items-center">
          <CircleCheck size={16} strokeWidth={1.75} className={`icon-swap absolute text-accent ${watched ? "icon-swap-on" : "icon-swap-off"}`} />
          <Eye size={16} strokeWidth={1.75} className={`icon-swap absolute ${watched ? "icon-swap-off" : "icon-swap-on"}`} />
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={watched}
      onClick={(e) => {
        e.stopPropagation();
        void setPlayed(movie, !watched);
      }}
      className={cn(
        "btn-press inline-flex h-10 items-center gap-2 rounded-pill bg-white/[0.09] pr-4 pl-3.5 text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255_/_0.07),0_0_0_1px_rgb(255_255_255_/_0.06)] hover:bg-white/[0.15] disabled:opacity-60",
        pill && "rounded-pill",
        watched && "text-accent",
        className,
      )}
    >
      <span className="relative grid h-5 w-5 place-items-center">
        <CircleCheck size={20} className={`icon-swap absolute ${watched ? "icon-swap-on" : "icon-swap-off"}`} />
        <Eye size={20} className={`icon-swap absolute ${watched ? "icon-swap-off" : "icon-swap-on"}`} />
      </span>
      {watched ? t("watched") : t("markWatched")}
    </button>
  );
}
