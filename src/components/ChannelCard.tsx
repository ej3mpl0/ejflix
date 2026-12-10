import { memo, useState } from "react";
import { Grid2x2Check, Grid2x2Plus, History, Play, Star } from "lucide-react";
import type { Channel, EpgNow } from "../lib/types";
import { cn } from "../lib/format";
import { channelInitials, formatRange, formatTime, programmeProgress } from "../lib/iptv";
import { useI18n } from "../lib/locale-context";
import { ProgressTrack } from "./ProgressTrack";

/**
 * Channel tile: logo on a dark 16:9 plate, name, programme on air with its progress
 * (or the group when there is no guide) and a star to keep it in Favorites.
 *
 * Every tile has the same height: the plate is a fixed 16:9 box whose content is
 * absolutely positioned (a tall logo cannot stretch it), logos share one bounding box
 * so small and large images look alike, and the text block is two single lines.
 */
export const ChannelCard = memo(function ChannelCard({
  channel,
  epg,
  onPlay,
  onFavorite,
  inMultiview = false,
  onToggleMultiview,
  delay = 0,
}: {
  channel: Channel;
  epg?: EpgNow;
  onPlay: (channel: Channel) => void;
  onFavorite: (channel: Channel, on: boolean) => void;
  /** "Add to multi-view" toggle (live channels only). */
  inMultiview?: boolean;
  onToggleMultiview?: (channel: Channel) => void;
  delay?: number;
}) {
  const { t, locale } = useI18n();
  const [broken, setBroken] = useState(false);
  const now = epg?.now ?? null;
  const next = epg?.next ?? null;
  const progress = now ? programmeProgress(now) : 0;
  const line = "block overflow-hidden text-ellipsis whitespace-nowrap";

  return (
    <div className="group relative" style={delay > 0 ? { animationDelay: `${delay}ms` } : undefined} data-item-id={`live:${channel.id}`}>
      <button
        type="button"
        onClick={() => onPlay(channel)}
        className="card-depth block w-full overflow-hidden rounded-poster bg-surface text-left transition-colors duration-150 hover:bg-panel"
        aria-label={`${t("play")} ${channel.name}`}
      >
        <div className="relative aspect-video w-full overflow-hidden bg-[radial-gradient(120%_100%_at_50%_0%,rgb(255_255_255_/_0.07),transparent_70%)]">
          {channel.logo && !broken ? (
            <img
              src={channel.logo}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setBroken(true)}
              className="absolute inset-0 m-auto h-[56%] w-[68%] rounded-md object-contain drop-shadow-[0_4px_12px_rgb(0_0_0_/_0.5)]"
            />
          ) : (
            <span className="absolute inset-0 m-auto grid h-14 w-14 place-items-center rounded-2xl bg-white/8 text-[20px] font-bold tracking-wide text-white/80">
              {channelInitials(channel.name)}
            </span>
          )}
          {channel.number != null ? (
            <span className="absolute top-2 left-2 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white/85 tabular">
              {channel.number}
            </span>
          ) : null}
          {channel.kind === "movie" ? (
            <span className="absolute bottom-2 left-2 rounded-[4px] bg-white/10 px-1.5 py-0.5 text-[11px] font-bold text-white/70">
              VOD
            </span>
          ) : (channel.catchupDays ?? 0) > 0 ? (
            <span
              className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-[4px] bg-white/10 px-1.5 py-0.5 text-[11px] font-bold text-white/70"
              title={t("catchupDays", { n: channel.catchupDays ?? 0 })}
            >
              <History size={12} strokeWidth={1.75} aria-hidden />
              {t("catchup")}
            </span>
          ) : null}
          <span className="btn-play absolute top-1/2 left-1/2 grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-black opacity-0 shadow-[0_6px_20px_rgb(0_0_0_/_0.45)] transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
            <Play size={20} fill="currentColor" />
          </span>
          {now ? (
<ProgressTrack percent={progress} size="sm" />
          ) : null}
        </div>
        <div className="h-[76px] px-3 py-2.5">
          <span className={cn(line, "text-[14px] leading-[19px] font-medium tracking-[-0.01em] text-white/92 group-hover:text-white")} title={channel.name}>
            {channel.name}
          </span>
          {now ? (
            <span className={cn(line, "text-[12px] leading-[17px] font-normal tracking-normal text-white/55")} title={now.title}>
              <span className="tabular">{formatRange(now, locale)}</span>
              <span>, </span>
              <span>{now.title}</span>
            </span>
          ) : (
            <span className={cn(line, "text-[12px] leading-[17px] font-normal tracking-normal text-white/55")}>{channel.group || t("noGroup")}</span>
          )}
          {next ? (
            <span className={cn(line, "text-[12px] leading-[17px] font-normal tracking-normal text-white/55")} title={next.title}>
              {t("upNext")} <span className="tabular">{formatTime(next.start, locale)}</span> {next.title}
            </span>
          ) : null}
        </div>
      </button>
      <button
        type="button"
        onClick={() => onFavorite(channel, !channel.favorite)}
        aria-label={channel.favorite ? t("removeFavorite") : t("addFavorite")}
        aria-pressed={channel.favorite}
        title={channel.favorite ? t("removeFavorite") : t("addFavorite")}
        className={cn(
          // Not `icon-hit`: that class sets position: relative and would pull the star out of the card.
          "btn-press absolute top-2 right-2 z-10 grid h-10 w-10 place-items-center rounded-full bg-black/70 text-white/85 hover:bg-black/85 hover:text-white",
          channel.favorite ? "text-star opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
      >
        <span className="relative grid h-4 w-4 place-items-center">
          <Star size={16} strokeWidth={1.75} fill="currentColor" className={`icon-swap absolute text-star ${channel.favorite ? "icon-swap-on" : "icon-swap-off"}`} />
          <Star size={16} strokeWidth={1.75} className={`icon-swap absolute ${channel.favorite ? "icon-swap-off" : "icon-swap-on"}`} />
        </span>
      </button>
      {onToggleMultiview && channel.kind === "live" ? (
        <button
          type="button"
          onClick={() => onToggleMultiview(channel)}
          aria-label={inMultiview ? t("multiviewRemove") : t("multiviewAdd")}
          aria-pressed={inMultiview}
          title={inMultiview ? t("multiviewRemove") : t("multiviewAdd")}
          className={cn(
            "btn-press absolute top-2 right-[52px] z-10 grid h-10 w-10 place-items-center rounded-full bg-black/70 text-white/85 hover:bg-black/85 hover:text-white",
            inMultiview ? "text-accent opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
          )}
        >
          <span className="relative grid h-4 w-4 place-items-center">
            <Grid2x2Check size={16} strokeWidth={1.75} className={`icon-swap absolute ${inMultiview ? "icon-swap-on" : "icon-swap-off"}`} />
            <Grid2x2Plus size={16} strokeWidth={1.75} className={`icon-swap absolute ${inMultiview ? "icon-swap-off" : "icon-swap-on"}`} />
          </span>
        </button>
      ) : null}
    </div>
  );
});
