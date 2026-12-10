import { Check, Heart, Plus } from "lucide-react";
import type { Movie } from "../lib/types";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { useUserData } from "../lib/userdata-context";
import { ICON_PILL } from "./Pill";

/**
 * "My list" toggle. `action`: labelled pill for heroes; `round`: icon-only pill for the
 * details page row; `icon`: round heart for card hover overlays; `outline`: bordered round
 * button (hover card).
 */
export function FavoriteButton({
  movie,
  variant = "action",
  pill = false,
  className,
  tabIndex,
}: {
  movie: Movie;
  variant?: "action" | "round" | "icon" | "outline";
  pill?: boolean;
  className?: string;
  tabIndex?: number;
}) {
  const { t } = useI18n();
  const { flags, setFavorite, pending } = useUserData();
  const favorite = flags(movie).favorite;
  const busy = pending(movie.id);
  const label = favorite ? t("removeFromList") : t("addToList");

  if (variant === "round") {
    return (
      <button
        type="button"
        disabled={busy}
        aria-pressed={favorite}
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          void setFavorite(movie, !favorite);
        }}
        className={cn(ICON_PILL, favorite ? "text-accent" : "text-text", className)}
      >
        <span className="relative grid h-5 w-5 place-items-center">
          <Check size={20} className={`icon-swap absolute ${favorite ? "icon-swap-on" : "icon-swap-off"}`} />
          <Plus size={20} className={`icon-swap absolute ${favorite ? "icon-swap-off" : "icon-swap-on"}`} />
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
        aria-pressed={favorite}
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          void setFavorite(movie, !favorite);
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
          <Heart size={16} fill="currentColor" className={`icon-swap absolute text-accent ${favorite ? "icon-swap-on" : "icon-swap-off"}`} />
          <Heart size={16} strokeWidth={1.75} className={`icon-swap absolute ${favorite ? "icon-swap-off" : "icon-swap-on"}`} />
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={favorite}
      onClick={(e) => {
        e.stopPropagation();
        void setFavorite(movie, !favorite);
      }}
      className={cn(
        "btn-press inline-flex h-10 items-center gap-2 rounded-pill bg-white/[0.09] pr-4 pl-3.5 text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255_/_0.07),0_0_0_1px_rgb(255_255_255_/_0.06)] hover:bg-white/[0.15] disabled:opacity-60",
        pill && "rounded-pill",
        className,
      )}
    >
      <span className="relative grid h-5 w-5 place-items-center">
        <Check size={20} className={`icon-swap absolute ${favorite ? "icon-swap-on" : "icon-swap-off"}`} />
        <Plus size={20} className={`icon-swap absolute ${favorite ? "icon-swap-off" : "icon-swap-on"}`} />
      </span>
      {favorite ? t("inList") : t("myList")}
    </button>
  );
}
