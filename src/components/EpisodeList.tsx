import { useState } from "react";
import { Globe, Play } from "lucide-react";
import type { Movie } from "../lib/types";
import { episodeCode, formatRuntime, isNewlyAired } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { useItemFlags } from "../lib/userdata-context";
import { FavoriteButton } from "./FavoriteButton";
import { WatchedButton } from "./WatchedButton";
import { WatchedBadge } from "./WatchedBadge";
import { ProgressTrack } from "./ProgressTrack";

function EpisodeRow({
  episode,
  onPlay,
  onOnline,
}: {
  episode: Movie;
  onPlay: (movie: Movie) => void;
  onOnline?: (movie: Movie) => void;
}) {
  const { t } = useI18n();
  const flags = useItemFlags(episode);
  const runtime = formatRuntime(episode.runtimeTicks);
  const progress = flags.playedPercentage || 0;
  const number = episode.episodeNumber != null ? `${episode.episodeNumber}. ` : "";
  const [open, setOpen] = useState(false);
  const long = (episode.overview?.length ?? 0) > 150;

  return (
    <div className="group/ep relative flex w-full items-start gap-4 rounded-2xl p-2 transition-colors duration-150 hover:bg-white/5">
      <button
        type="button"
        onClick={() => onPlay(episode)}
        className="img-outline relative aspect-video w-[200px] shrink-0 overflow-hidden rounded-poster bg-panel text-left"
        aria-label={`${t("play")} ${episodeCode(episode, t("episodeCode"))} ${episode.name}`}
      >
        {episode.thumbUrl ? (
          <img src={episode.thumbUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        ) : null}
        <div className="absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity duration-150 group-hover/ep:opacity-100">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-black">
            <Play size={20} fill="currentColor" className="translate-x-px" />
          </span>
        </div>
        <WatchedBadge movie={episode} className="absolute top-1.5 right-1.5" />
        {!flags.played && isNewlyAired(episode.premiereDate) ? (
          <span className="pointer-events-none absolute top-1.5 left-1.5 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent shadow-[0_2px_8px_rgb(0_0_0_/_0.5)]">
            {t("newBadge")}
          </span>
        ) : null}
        {progress > 0 ? (
<ProgressTrack percent={progress} size="sm" />
        ) : null}
      </button>
      <div className="min-w-0 flex-1 py-1">
        <button type="button" onClick={() => onPlay(episode)} className="block w-full text-left">
          <div className="flex items-baseline justify-between gap-3 pr-32">
            <p className="truncate text-[15px] font-medium tracking-[-0.01em] text-white/92">
              {number ? <span className="tabular">{number}</span> : null}
              {episode.name}
            </p>
            {runtime ? <span className="shrink-0 text-[12px] font-normal tracking-normal text-white/55 tabular">{runtime}</span> : null}
          </div>
          {episode.overview ? (
            <p className={`mt-1 text-[13px] leading-[1.5] text-muted ${open ? "" : "line-clamp-2"}`}>{episode.overview}</p>
          ) : null}
        </button>
        {long ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="mt-1 inline-flex min-h-9 items-center text-[12px] font-semibold text-text/80 hover:text-text hover:underline"
          >
            {open ? t("less") : t("more")}
          </button>
        ) : null}
      </div>
      <div className="absolute top-2 right-2 flex gap-2 opacity-0 transition-opacity duration-150 group-hover/ep:opacity-100 focus-within:opacity-100">
        {onOnline ? (
          <button
            type="button"
            aria-label={t("onlineSources")}
            title={t("onlineSources")}
            onClick={(e) => {
              e.stopPropagation();
              onOnline(episode);
            }}
            className="btn-press relative grid h-9 w-9 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80 after:absolute after:top-1/2 after:left-1/2 after:h-10 after:w-10 after:-translate-x-1/2 after:-translate-y-1/2"
          >
            <Globe size={16} strokeWidth={1.75} />
          </button>
        ) : null}
        <WatchedButton movie={episode} variant="icon" />
        <FavoriteButton movie={episode} variant="icon" />
      </div>
    </div>
  );
}

export function EpisodeList({
  episodes,
  onPlay,
  onOnline,
}: {
  episodes: Movie[];
  onPlay: (movie: Movie) => void;
  onOnline?: (movie: Movie) => void;
}) {
  return (
    <div className="space-y-1">
      {episodes.map((episode) => (
        <EpisodeRow key={episode.id} episode={episode} onPlay={onPlay} onOnline={onOnline} />
      ))}
    </div>
  );
}
