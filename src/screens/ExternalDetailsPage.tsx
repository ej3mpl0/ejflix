import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCheck, Clapperboard, ListPlus, ListVideo, Play, RotateCcw, Shuffle } from "lucide-react";
import type { AddonMetaFull, Movie, PersonRef, ResumeEntry } from "../lib/types";
import type { DetailsRoute } from "../lib/view-stack";
import { api } from "../lib/api";
import { cn, episodeCode, isNewlyAired } from "../lib/format";
import { metaFullToMovie, metahubLogoUrl, seriesStartVideo, sortedVideos, videoToMovie } from "../lib/addons";
import { TitleLogo } from "../components/TitleLogo";
import { useDominantColor } from "../lib/dominant-color";
import { useBackNavigation } from "../lib/use-back";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { isParentalBlocked } from "../lib/parental";
import { RestrictedNotice } from "../components/RestrictedNotice";
import { useSettings } from "../lib/settings-context";
import { IconPill, Pill } from "../components/Pill";
import { MetaChips } from "../components/MetaChips";
import { CastRow } from "../components/CastRow";
import { FavoriteButton } from "../components/FavoriteButton";
import { WatchedButton } from "../components/WatchedButton";
import { OnlineSimilarRail } from "../components/OnlineSimilarRail";
import { ProductionInfo } from "../components/ProductionInfo";
import { DetailsSkeleton, EpisodeListSkeleton } from "../components/Skeletons";
import { SeasonChips } from "../components/SeasonChips";
import { TrailerDialog, playableTrailer } from "../components/TrailerDialog";
import { useUserData } from "../lib/userdata-context";
import { TrailerBackdrop, TrailerMuteButton, type TrailerPhase } from "../components/TrailerBackdrop";
import { useTrailerGate } from "../lib/trailer-autoplay";
import { useLocalizedInfo } from "../lib/localized";
import { useOpenListPicker } from "../lib/lists-context";
import { startShuffle } from "../lib/play-queue";
import { WatchTogetherButton } from "../components/PartyButton";
import { ProgressTrack } from "../components/ProgressTrack";
import { personRef } from "../lib/people";

/**
 * Details of an online title (Stremio addon metadata). Playing anything opens the
 * stream picker through `onPlay` (Home decides), so no Jellyfin state is involved.
 */
export function ExternalDetailsPage({
  route,
  top,
  refreshToken = 0,
  onScrolled,
  onBack,
  onOpen,
  onPerson,
  onPlay,
}: {
  route: DetailsRoute;
  top: boolean;
  /** Bumped after playback: the remembered positions moved. */
  refreshToken?: number;
  /** Past the top of the page (the header turns to glass). */
  onScrolled?: (scrolled: boolean) => void;
  onBack: () => void;
  /** Opening another title from the "more like this" rail. */
  onOpen: (movie: Movie) => void;
  /** A name in the cast or a director: their page. */
  onPerson: (person: PersonRef, origin: { x: number; y: number } | null) => void;
  onPlay: (movie: Movie) => void;
}) {
  const { t, locale } = useI18n();
  const { settings } = useSettings();
  const seed = route.seed;
  const ext = seed?.external ?? null;
  const [meta, setMeta] = useState<AddonMetaFull | null>(null);
  const [progress, setProgress] = useState<ResumeEntry[]>([]);
  const [season, setSeason] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  /** Above the open profile's age limit. */
  const [blocked, setBlocked] = useState(false);
  const [reload, setReload] = useState(0);
  const [showTrailer, setShowTrailer] = useState(false);
  const [markingSeason, setMarkingSeason] = useState(false);
  const { setPlayed, flags } = useUserData();
  const openPicker = useOpenListPicker();
  const [shuffling, setShuffling] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const parallax = useRef<HTMLDivElement>(null);
  const movie = useMemo(() => (meta ? metaFullToMovie(meta) : seed), [meta, seed]);
  const tint = useDominantColor(movie?.backdropUrl);
  const tintValue = settings.appearance.amoled ? null : tint;
  const trailerGate = useTrailerGate();
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPhase, setTrailerPhase] = useState<TrailerPhase>("idle");
  const localized = useLocalizedInfo(movie);

  useBackNavigation(top && !route.leaving ? onBack : null);

  useEffect(() => {
    if (!ext) return;
    let alive = true;
    setError("");
    const loadMeta = async () => {
      try {
        return await api.addonMeta(ext.type, ext.metaId);
      } catch (err) {
        if (isParentalBlocked(err)) throw err;
        // If a catalog id (e.g. tmdb:...) failed, fall back to its IMDb id (Cinemeta).
        if (ext.imdb && ext.imdb !== ext.metaId) {
          return await api.addonMeta(ext.type, ext.imdb);
        }
        throw err;
      }
    };
    loadMeta()
      .then((full) => {
        if (alive) setMeta(full);
      })
      .catch((err) => {
        if (alive && isParentalBlocked(err)) setBlocked(true);
        else if (alive) setError(errorText(t, err));
      });
    return () => {
      alive = false;
    };
  }, [ext?.type, ext?.metaId, ext?.imdb, reload]);

  useEffect(() => {
    if (!ext) return;
    let alive = true;
    api
      .addonProgressList()
      .then((list) => {
        if (alive) setProgress(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ext?.metaId, reload, refreshToken]);

  const videos = useMemo(() => (meta ? sortedVideos(meta.videos) : []), [meta]);
  const seasons = useMemo(() => {
    const set = new Set<number>();
    for (const v of videos) set.add(v.season ?? 0);
    return [...set].sort((a, b) => (a === 0 ? Infinity : a) - (b === 0 ? Infinity : b));
  }, [videos]);
  const progressByKey = useMemo(() => {
    const map = new Map<string, ResumeEntry>();
    for (const entry of progress) map.set(entry.key, entry);
    return map;
  }, [progress]);
  const seasonCounts = useMemo(() => {
    const total = new Map<number, number>();
    const unplayed = new Map<number, number>();
    if (!meta) return { total, unplayed };
    const now = Date.now();
    for (const v of videos) {
      const s = v.season ?? 0;
      total.set(s, (total.get(s) ?? 0) + 1);
      const aired = v.released ? Date.parse(v.released) : NaN;
      if ((!Number.isFinite(aired) || aired <= now) && !flags(videoToMovie(meta, v)).played) {
        unplayed.set(s, (unplayed.get(s) ?? 0) + 1);
      }
    }
    return { total, unplayed };
  }, [meta, videos, flags]);
  const releaseFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
    [locale],
  );
  const episodes = useMemo(
    () => (meta && season != null ? videos.filter((v) => (v.season ?? 0) === season) : []),
    [meta, videos, season],
  );
  const isSeries = ext?.type === "series" && videos.length > 0;

  const startVideo = useMemo(() => {
    if (!ext || !meta) return null;
    return seriesStartVideo(
      videos,
      progress.filter((p) => p.metaId === ext.metaId),
      (v) => flags(videoToMovie(meta, v)).played,
    );
  }, [ext, meta, videos, progress, flags]);

  useEffect(() => {
    if (season != null || !seasons.length) return;
    const preferred = startVideo?.season ?? seasons.find((s) => s !== 0) ?? seasons[0];
    setSeason(preferred);
  }, [seasons, season, startVideo]);

  const retryBar = error ? (
    <div className="card-depth flex flex-wrap items-center gap-4 rounded-card bg-surface px-5 py-4">
      <p className="min-w-0 flex-1 text-sm text-muted">
        {t("cannotLoadDetails")} <span className="text-dim">· {error}</span>
      </p>
      <Pill variant="tonal" icon={<RotateCcw size={16} strokeWidth={1.75} />} onClick={() => setReload((n) => n + 1)}>
        {t("retry")}
      </Pill>
    </div>
  ) : null;

  if (blocked) return <RestrictedNotice leaving={route.leaving} top={top} onBack={onBack} />;

  // Without a seed there is nothing to draw until the addon answers; the header's back
  // arrow still leaves the page.
  if (!ext || !movie) {
    return (
      <div className={cn("absolute inset-0 z-30 overflow-hidden bg-base text-text", route.leaving ? "page-exit" : "page-enter")} aria-hidden={!top}>
        {ext && !error ? (
          <div className="absolute inset-0 overflow-y-auto">
            <DetailsSkeleton />
          </div>
        ) : (
          <div className="grid h-full place-items-center px-6 text-center">
            <div>
              <p className="mb-4 text-lg">{t("cannotLoadDetails")}</p>
              {error ? <p className="mb-6 text-sm text-muted">{error}</p> : null}
              <div className="flex justify-center gap-3">
                {ext ? (
                  <Pill variant="primary" icon={<RotateCcw size={16} strokeWidth={1.75} />} onClick={() => setReload((n) => n + 1)}>
                    {t("retry")}
                  </Pill>
                ) : null}
                <Pill variant="tonal" onClick={onBack}>
                  {t("back")}
                </Pill>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Addons send release dates as UTC midnight: read them in UTC, or west of Greenwich
  // every episode would come out a day early.
  const releaseLabel = (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : releaseFormat.format(date);
  };

  /** Where a name was clicked: its IMDb id picks the right person among namesakes. */
  const from = { imdb: ext.imdb ?? (ext.metaId.startsWith("tt") ? ext.metaId : null), title: movie.name };
  const positionOf = (videoId: string) => progressByKey.get(videoId) ?? null;
  const withPosition = (item: Movie): Movie => {
    const entry = positionOf(item.external?.videoId ?? "");
    return entry ? { ...item, playbackPositionTicks: Math.round(entry.positionSeconds * 10_000_000) } : item;
  };

  const startItem: Movie | null = isSeries && meta
    ? startVideo
      ? withPosition(videoToMovie(meta, startVideo))
      : null
    : withPosition(movie);
  const startCode = startItem?.kind === "Episode" ? episodeCode(startItem, t("episodeCode")) : "";
  const playLabel = startItem?.kind === "Episode" && startCode
    ? startItem.playbackPositionTicks > 0
      ? t("resumeEpisode", { code: startCode })
      : t("playEpisode", { code: startCode })
    : startItem && startItem.playbackPositionTicks > 0
      ? t("resume")
      : t("playOnline");
  // In the content language when TMDB has one; none until that is known (no double start).
  const trailer = localized === undefined ? null : playableTrailer(localized?.trailers ?? []) ?? playableTrailer(movie.remoteTrailers);
  const overview = localized?.overview ?? movie.overview;
  const resumes = Boolean(startItem && startItem.playbackPositionTicks > 0);
  /** Play all starts at the first regular episode; the usual chaining carries on from there. */
  const firstVideo = videos.find((v) => (v.season ?? 0) !== 0) ?? videos[0] ?? null;
  const shuffle = () => {
    if (!meta || shuffling) return;
    setShuffling(true);
    startShuffle(movie, meta)
      .then((episode) => {
        if (episode) onPlay(episode);
      })
      .catch(() => undefined)
      .finally(() => setShuffling(false));
  };

  return (
    <div
      ref={root}
      className={cn("absolute inset-0 z-30 overflow-hidden bg-base text-text", route.leaving ? "page-exit" : "page-enter")}
      style={{
        ["--details-tint" as string]: tintValue ?? "var(--color-base)",
        ["--page-scale" as string]: route.origin ? 0.94 : 1,
        transformOrigin: route.origin ? `${route.origin.x}px ${route.origin.y}px` : "50% 50%",
      }}
      aria-hidden={!top}
    >
      <div
        className="absolute inset-0 overflow-y-auto"
        onScroll={(e) => {
          const y = e.currentTarget.scrollTop;
          if (parallax.current) {
            const clamped = Math.min(y, 900);
            parallax.current.style.transform = clamped > 0 ? `translate3d(0, ${clamped * 0.5}px, 0)` : "";
          }
          onScrolled?.(y > 24);
        }}
      >
        {(
          <>
            {/* Grows with its content instead of clipping it on a short window. */}
            <section className="relative flex min-h-[max(72vh,520px)] w-full items-end overflow-hidden">
              <div ref={parallax} className="absolute inset-0 will-change-transform">
                {movie.backdropUrl ? (
                  <img src={movie.backdropUrl} alt="" className="fade-in absolute inset-0 h-full w-full scale-[1.08] object-cover" />
                ) : (
                  <div className="absolute inset-0 bg-surface" />
                )}
                <TrailerBackdrop
                  url={trailer}
                  active={top && !route.leaving && !showTrailer && trailerGate.pages}
                  muted={trailerMuted}
                  loop
                  onPhase={setTrailerPhase}
                />
              </div>
              <div className="pointer-events-none absolute inset-x-0 top-0 h-[120px] bg-gradient-to-b from-black/50 to-transparent" />
              <div className="pointer-events-none absolute inset-y-0 left-0 w-[70%] bg-[linear-gradient(90deg,var(--details-tint)_4%,color-mix(in_oklab,var(--details-tint)_62%,transparent)_40%,transparent_100%)]" />
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[320px]"
                style={{
                  background:
                    "linear-gradient(180deg, transparent 0%, color-mix(in oklab, var(--details-tint) 40%, transparent) 45%, color-mix(in oklab, var(--details-tint) 85%, transparent) 80%, var(--details-tint) 100%)",
                }}
              />
              {/* The gutter sits outside the width cap: inside it, a wide window's gutter ate the column. */}
              <div className="relative w-full px-page pt-28 pb-10">
                <div className="max-w-[680px]">
                  <TitleLogo
                    key={movie.id}
                    name={movie.name}
                    urls={[localized?.logo, movie.logoUrl, metahubLogoUrl(ext.imdb)]}
                    imgClassName="enter mb-6 max-h-[110px] max-w-[min(420px,65%)] object-contain object-left drop-shadow-[0_4px_16px_rgb(0_0_0_/_0.5)]"
                    headingClassName="enter mb-3 text-[clamp(36px,5vw,64px)] leading-[1.02] font-extrabold tracking-[-0.02em] [text-wrap:balance]"
                  />
                  <MetaChips
                    movie={movie}
                    seasons={isSeries ? seasons.filter((s) => s !== 0).length : undefined}
                    className="enter enter-d1 mb-3"
                  />
                  {overview ? (
                    <div className="enter enter-d1 mb-6 max-w-[56ch]">
                      <p className={cn("text-[15px] font-normal leading-[1.6] tracking-normal text-white/75", !expanded && "line-clamp-3")}>{overview}</p>
                      {overview.length > 240 ? (
                        <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="mt-0.5 inline-flex min-h-10 items-center text-[13px] font-semibold text-text hover:underline">
                          {expanded ? t("less") : t("more")}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {/* Play keeps its label; the rest are icons (named by their tooltip), always one row. */}
                  <div className="enter enter-d2 flex items-center gap-3">
                    <Pill
                      variant="primary"
                      pill
                      size="lg"
                      className="btn-play"
                      icon={<Play size={20} fill="currentColor" />}
                      disabled={!startItem}
                      onClick={() => startItem && onPlay(startItem)}
                    >
                      {playLabel}
                    </Pill>
                    {resumes && startItem ? (
                      <IconPill
                        label={t("startOver")}
                        icon={<RotateCcw size={20} strokeWidth={1.75} />}
                        onClick={() => onPlay({ ...startItem, playbackPositionTicks: 0 })}
                      />
                    ) : null}
                    <WatchTogetherButton onPlay={() => startItem && onPlay(startItem)} disabled={!startItem} />
                    <FavoriteButton movie={movie} variant="round" />
                    <IconPill label={t("listsButton")} icon={<ListPlus size={20} strokeWidth={1.75} />} onClick={() => openPicker(movie)} />
                    <WatchedButton movie={movie} variant="round" />
                    {isSeries && meta && firstVideo ? (
                      <>
                        <IconPill
                          label={t("playAll")}
                          title={`${t("playAll")}: ${t("playAllHint")}`}
                          icon={<ListVideo size={20} strokeWidth={1.75} />}
                          onClick={() => onPlay(withPosition(videoToMovie(meta, firstVideo)))}
                        />
                        <IconPill
                          label={t("shuffle")}
                          title={`${t("shuffle")}: ${t("shuffleHint")}`}
                          icon={<Shuffle size={20} strokeWidth={1.75} />}
                          disabled={shuffling}
                          onClick={shuffle}
                        />
                      </>
                    ) : null}
                    {trailer ? (
                      <IconPill label={t("trailer")} icon={<Clapperboard size={20} strokeWidth={1.75} />} onClick={() => setShowTrailer(true)} />
                    ) : null}
                  </div>
                </div>
              </div>
              {trailerPhase === "playing" ? (
                <TrailerMuteButton
                  muted={trailerMuted}
                  onToggle={() => setTrailerMuted((v) => !v)}
                  className="absolute right-page bottom-8"
                />
              ) : null}
            </section>

            <div
              className="relative space-y-10 px-page pt-6 pb-16"
              style={{
                background:
                  "linear-gradient(180deg, var(--details-tint) 0%, color-mix(in oklab, var(--details-tint) 30%, var(--color-base)) 320px, var(--color-base) 720px)",
              }}
            >
              {retryBar}

              {ext.type === "series" ? (
                <section>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                    <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-white/95">{t("episodes")}</h2>
                    {meta && episodes.length ? (
                      <Pill
                        variant="tonal"
                        size="md"
                        disabled={markingSeason}
                        icon={<CheckCheck size={16} strokeWidth={1.75} />}
                        onClick={() => {
                          // One entry per episode in the local list, one after another.
                          setMarkingSeason(true);
                          void (async () => {
                            for (const video of episodes) await setPlayed(videoToMovie(meta, video), true);
                          })().finally(() => setMarkingSeason(false));
                        }}
                      >
                        {t("markSeasonWatched")}
                      </Pill>
                    ) : null}
                  </div>
                  <div className="mb-4 empty:hidden">
                    <SeasonChips
                      seasons={seasons.map((s) => ({
                        id: String(s),
                        name: s === 0 ? t("specials") : t("seasonNumber", { n: s }),
                        childCount: seasonCounts.total.get(s) ?? 0,
                        unplayedCount: seasonCounts.unplayed.get(s) ?? 0,
                      }))}
                      value={season == null ? null : String(season)}
                      onChange={(id) => setSeason(Number(id))}
                    />
                  </div>
                  {!meta && error ? null : !meta ? (
                    <EpisodeListSkeleton />
                  ) : episodes.length ? (
                    <div className="space-y-1">
                      {episodes.map((video) => {
                        const item = withPosition(videoToMovie(meta, video));
                        const entry = positionOf(video.id);
                        const pct = entry && entry.durationSeconds > 0 ? Math.min(100, (entry.positionSeconds / entry.durationSeconds) * 100) : 0;
                        return (
                          <button
                            key={video.id}
                            type="button"
                            onClick={() => onPlay(item)}
                            className="group/ep flex w-full items-start gap-4 rounded-2xl p-2 text-left transition-colors duration-150 hover:bg-white/5"
                          >
                            <div className="img-outline relative aspect-video w-[200px] shrink-0 overflow-hidden rounded-poster bg-panel">
                              {video.thumbnail ? <img src={video.thumbnail} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : null}
                              <div className="absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity duration-150 group-hover/ep:opacity-100">
                                <span className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-black">
                                  <Play size={20} fill="currentColor" className="translate-x-px" />
                                </span>
                              </div>
                              {flags(item).played ? (
                                <span className="absolute top-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white">
                                  <CheckCheck size={14} strokeWidth={2} />
                                </span>
                              ) : isNewlyAired(video.released) ? (
                                <span className="pointer-events-none absolute top-1.5 left-1.5 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent shadow-[0_2px_8px_rgb(0_0_0_/_0.5)]">
                                  {t("newBadge")}
                                </span>
                              ) : null}
                              {pct > 0 ? (
<ProgressTrack percent={pct} size="sm" />
                              ) : null}
                            </div>
                            <div className="min-w-0 flex-1 py-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <p className="truncate text-[15px] font-medium tracking-[-0.01em] text-white/92">
                                  {video.episode != null ? <span className="tabular">{video.episode}. </span> : ""}
                                  {video.title}
                                </p>
                                {video.released ? <span className="shrink-0 text-[12px] font-normal tracking-normal text-white/55 tabular">{releaseLabel(video.released)}</span> : null}
                              </div>
                              {video.overview ? <p className="mt-1 line-clamp-2 text-[13px] leading-[1.5] text-muted">{video.overview}</p> : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-muted">{t("noEpisodes")}</p>
                  )}
                </section>
              ) : null}

              <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(240px,320px)]">
                <div className="min-w-0">
                  <CastRow people={movie.cast} onPerson={(person, origin) => onPerson(personRef(person, from), origin)} />
                </div>
                <ProductionInfo
                  movie={movie}
                  aside
                  onPerson={(name, origin) => onPerson(personRef({ name, imageUrl: null, role: null }, from), origin)}
                />
              </div>
              <div className="-mx-page">
                <OnlineSimilarRail meta={meta} movie={movie} onOpen={onOpen} onPlay={onPlay} />
              </div>
            </div>
          </>
        )}
      </div>
      {showTrailer && trailer ? <TrailerDialog url={trailer} title={movie.name} onClose={() => setShowTrailer(false)} /> : null}
    </div>
  );
}
