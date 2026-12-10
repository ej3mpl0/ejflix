import { useEffect, useMemo, useState } from "react";
import { Link2, Magnet, Settings2, SlidersHorizontal, X, Zap } from "lucide-react";
import type { AddonStream, Movie } from "../lib/types";
import { api } from "../lib/api";
import { cn, episodeCode } from "../lib/format";
import { formatSize, isTorrentOnly, streamView, type StreamView } from "../lib/addons";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { useSettings } from "../lib/settings-context";
import { useBackNavigation } from "../lib/use-back";
import { Chip } from "./Chip";
import { KebabMenu, type MenuAction } from "./KebabMenu";
import { Select } from "./Select";
import { Shimmer } from "./Shimmer";
import { Dialog } from "./Dialog";

/** Resolutions from best to worst, so the filter reads like a quality ladder. */
const QUALITY_ORDER = ["2160p", "1440p", "1080p", "720p", "576p", "480p", "360p"];

function byQuality(a: string, b: string): number {
  const rank = (q: string) => {
    const index = QUALITY_ORDER.indexOf(q.toLowerCase());
    return index < 0 ? QUALITY_ORDER.length : index;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
}

type SortMode = "default" | "quality" | "size" | "seeders";

/** Seeders as most torrent addons print them in the description ("👤 123"). */
function seedersOf(stream: AddonStream): number {
  const match = /👤\s*(\d+)/u.exec(stream.title ?? "");
  return match ? Number(match[1]) : -1;
}

/** Size in bytes: the addon's field, else "💾 1.4 GB" in the description. */
function sizeOf(stream: AddonStream): number {
  if (stream.videoSize) return stream.videoSize;
  const match = /💾\s*([\d.,]+)\s*(TB|GB|MB)/iu.exec(stream.title ?? "");
  if (!match) return -1;
  const value = Number(match[1].replace(",", "."));
  const unit = match[2].toUpperCase();
  return value * 1024 ** (unit === "TB" ? 4 : unit === "GB" ? 3 : 2);
}

/** The source last played for each title ("the one I always use"), per title id. */
const PREFERRED_KEY = "ejflix.preferredSource";
type Preferred = { addonUrl: string; bingeGroup: string | null };

function readPreferred(metaId: string): Preferred | null {
  try {
    const all = JSON.parse(localStorage.getItem(PREFERRED_KEY) ?? "{}") as Record<string, Preferred>;
    return all[metaId] ?? null;
  } catch {
    return null;
  }
}

function savePreferred(metaId: string, stream: AddonStream) {
  try {
    const all = JSON.parse(localStorage.getItem(PREFERRED_KEY) ?? "{}") as Record<string, Preferred>;
    // Re-inserted, so a title played again moves to the recent end.
    delete all[metaId];
    all[metaId] = { addonUrl: stream.addonUrl, bingeGroup: stream.bingeGroup };
    // Keep the most recent 300 titles.
    const entries = Object.entries(all).slice(-300);
    localStorage.setItem(PREFERRED_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

function isPreferred(stream: AddonStream, preferred: Preferred | null): boolean {
  if (!preferred || stream.addonUrl !== preferred.addonUrl) return false;
  return preferred.bingeGroup ? stream.bingeGroup === preferred.bingeGroup : false;
}

/** Clipboard, with the old command as a fallback when WebView2 refuses the async API. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * Sheet listing the online sources (Stremio addon streams) of a title. A row plays and
 * the three-dot menu copies the link; sources mpv cannot open are listed but disabled.
 * Bare torrents play through the built-in engine; with that switched off they fold
 * into one notice per addon that offers to turn it on or to set up a debrid key in
 * the addon, which is what turns them into plain links.
 */
export function StreamPicker({
  movie,
  onClose,
  onPlay,
  onToast,
}: {
  movie: Movie;
  onClose: () => void;
  onPlay: (movie: Movie, stream: AddonStream) => void;
  onToast: (message: string, action?: { label: string; run: () => void }) => void;
}) {
  const { t } = useI18n();
  const { settings, update: updateSettings } = useSettings();
  const torrentsOn = settings.torrents.enabled;
  const [streams, setStreams] = useState<AddonStream[] | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [quality, setQuality] = useState("");
  const [availability, setAvailability] = useState("");
  const [language, setLanguage] = useState("");
  const [sort, setSort] = useState<SortMode>("default");
  const [error, setError] = useState("");
  /** Manifest URL -> the addon's settings page, for the torrent-only notices. */
  const [configure, setConfigure] = useState<Record<string, string>>({});
  const ext = movie.external;

  useBackNavigation(onClose);

  useEffect(() => {
    let alive = true;
    api
      .addonsList()
      .then((list) => {
        if (!alive) return;
        const map: Record<string, string> = {};
        for (const addon of list) if (addon.configureUrl) map[addon.url] = addon.configureUrl;
        setConfigure(map);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ext) return;
    let alive = true;
    setStreams(null);
    api
      .addonStreams(ext.type, ext.videoId)
      .then((list) => {
        if (alive) setStreams(list);
      })
      .catch((err) => {
        if (alive) setError(errorText(t, err));
      });
    return () => {
      alive = false;
    };
  }, [ext?.type, ext?.videoId]);

  const all = useMemo(
    () =>
      (streams ?? []).map((stream) => {
        const view = streamView(stream);
        return { ...view, size: sizeOf(stream), seeders: seedersOf(stream) };
      }),
    [streams],
  );
  const views = useMemo(
    () => all.filter((v) => torrentsOn || !isTorrentOnly(v.stream)),
    [all, torrentsOn],
  );
  /** With torrents off: one notice per addon that answered with bare torrents. */
  const notices = useMemo(() => {
    if (torrentsOn) return [];
    const map = new Map<string, { name: string; url: string; count: number }>();
    for (const view of all) {
      if (!isTorrentOnly(view.stream)) continue;
      const entry = map.get(view.stream.addonUrl) ?? { name: view.stream.addonName, url: view.stream.addonUrl, count: 0 };
      entry.count += 1;
      map.set(view.stream.addonUrl, entry);
    }
    return [...map.values()];
  }, [all, torrentsOn]);

  const qualities = useMemo(
    () => [...new Set(views.map((v) => v.label.resolution).filter((q): q is string => Boolean(q)))].sort(byQuality),
    [views],
  );
  const languages = useMemo(
    () => [...new Set(views.flatMap((v) => v.meta.languages))].sort((a, b) => a.localeCompare(b)),
    [views],
  );
  const preferred = useMemo(() => (ext ? readPreferred(ext.metaId) : null), [ext?.metaId]);
  const filtered = useMemo(() => {
    const list = views.filter((view) => {
      if (quality && view.label.resolution !== quality) return false;
      if (availability === "instant" && !view.label.cached) return false;
      if (availability === "fetch" && view.label.cached) return false;
      if (language && !view.meta.languages.includes(language)) return false;
      return true;
    });
    const rank = (view: (typeof all)[number]): number => {
      if (sort === "quality") {
        const q = view.label.resolution ? QUALITY_ORDER.indexOf(view.label.resolution.toLowerCase()) : -1;
        return q < 0 ? QUALITY_ORDER.length : q;
      }
      if (sort === "size") return -view.size;
      if (sort === "seeders") return -view.seeders;
      return 0;
    };
    // The usual source first, then the chosen order (stable: the addon's own order breaks ties).
    list.sort(
      (a, b) =>
        Number(isPreferred(b.stream, preferred)) - Number(isPreferred(a.stream, preferred)) || rank(a) - rank(b),
    );
    return list;
  }, [views, quality, availability, language, sort, preferred]);
  const filtering = Boolean(quality || availability || language);
  const activeFilters = [quality, availability, language].filter(Boolean).length;
  const canFilter = views.length > 0;

  // Grouped by quality, best first: the first thing to decide is usually "4K or 1080p".
  const { groups, groupOrder } = useMemo(() => {
    const map = new Map<string, StreamView[]>();
    for (const view of filtered) {
      const key = view.label.resolution ?? "";
      const list = map.get(key) ?? [];
      list.push(view);
      map.set(key, list);
    }
    const order = [...map.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : byQuality(a, b)));
    return { groups: map, groupOrder: order };
  }, [filtered]);
  const addonCount = useMemo(() => new Set(views.map((v) => v.stream.addonUrl)).size, [views]);

  if (!ext) return null;

  const isEpisode = movie.kind === "Episode";
  const heading = isEpisode ? (movie.seriesName ?? movie.name) : movie.name;
  const sub = isEpisode ? [episodeCode(movie, t("episodeCode")), movie.name].filter(Boolean).join(" ") : null;
  /** "2160p" reads as 4K on a disc box; everything else keeps its own name. */
  const qualityName = (q: string) => (!q ? t("otherQuality") : q.toLowerCase() === "2160p" ? "4K" : q);

  const copy = async (link: string) => {
    onToast((await copyText(link)) ? t("linkCopied") : t("copyFailed"));
  };

  const actionsFor = (view: StreamView): MenuAction[] => {
    const stream = view.stream;
    const actions: MenuAction[] = [];
    if (view.label.failed) return actions;
    const link = stream.url ?? stream.externalUrl;
    if (link) {
      actions.push({ id: "copy", label: t("copyLink"), icon: <Link2 size={15} />, onSelect: () => void copy(link) });
    }
    return actions;
  };

  return (
    // Escape and the mouse back button already close it through useBackNavigation.
    <Dialog
      z="z-[60]"
      side
      labelledBy="stream-picker-title"
      onBackdrop={onClose}
      className="flex w-[min(540px,100vw)] flex-col bg-surface shadow-[-30px_0_60px_rgb(0_0_0_/_0.45)]"
    >
      <div className="flex items-start gap-4 px-7 pt-7 pb-2">
        <div className="min-w-0 flex-1">
          <h2 id="stream-picker-title" className="text-[24px] font-bold tracking-[-0.01em]">
            {t("chooseSource")}
          </h2>
          <p className="mt-1 truncate text-[14px] text-muted">
            {[heading, sub].filter(Boolean).join(": ")}
            {views.length ? (
              <span className="tabular">
                {", "}
                {addonCount > 1
                  ? t("sourcesFromAddons", { count: String(views.length), addons: String(addonCount) })
                  : views.length === 1
                    ? t("sourceCountOne")
                    : t("sourceCount", { count: String(views.length) })}
              </span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("close")}
          className="icon-hit grid h-10 w-10 shrink-0 place-items-center rounded-full bg-panel text-white/80 hover:bg-line"
        >
          <X size={18} />
        </button>
      </div>
      {views.length ? (
        <div className="px-7 pt-3 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            {qualities.length > 1 ? (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("filterQuality")}>
                <Chip role="radio" aria-checked={!quality} selected={!quality} onClick={() => setQuality("")}>
                  {t("allQualities")}
                </Chip>
                {qualities.map((q) => (
                  <Chip key={q} role="radio" aria-checked={quality === q} selected={quality === q} onClick={() => setQuality(q)}>
                    {qualityName(q)}
                  </Chip>
                ))}
              </div>
            ) : null}
            {canFilter ? (
              <button
                type="button"
                aria-expanded={showFilters}
                aria-label={t("filters")}
                onClick={() => setShowFilters((v) => !v)}
                className={cn(
                  "ml-auto inline-flex h-9 items-center gap-1.5 rounded-pill px-3 text-[13px] transition-colors duration-150",
                  showFilters || filtering ? "bg-white/12 text-text" : "text-muted hover:bg-white/8 hover:text-text",
                )}
              >
                <SlidersHorizontal size={15} />
                {t("filters")}
                {activeFilters ? (
                  <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-on-accent tabular">
                    {activeFilters}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
          {canFilter && showFilters ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Select<SortMode>
                label={t("sortBy")}
                value={sort}
                onChange={setSort}
                className="h-9 min-w-[150px] text-[13px]"
                options={[
                  { value: "default", label: t("sortRecommended") },
                  { value: "quality", label: t("sortQuality") },
                  { value: "size", label: t("sortSize") },
                  { value: "seeders", label: t("sortSeeders") },
                ]}
              />
              <Select
                label={t("filterAvailability")}
                value={availability}
                onChange={setAvailability}
                className="h-9 min-w-[150px] text-[13px]"
                options={[
                  { value: "", label: t("anyAvailability") },
                  { value: "instant", label: t("streamInstant") },
                  { value: "fetch", label: t("streamNeedsFetch") },
                ]}
              />
              {languages.length > 1 ? (
                <Select
                  label={t("filterLanguage")}
                  value={language}
                  onChange={setLanguage}
                  className="h-9 min-w-[140px] text-[13px]"
                  options={[{ value: "", label: t("allLanguages") }, ...languages.map((l) => ({ value: l, label: l }))]}
                />
              ) : null}
              {filtering ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuality("");
                    setAvailability("");
                    setLanguage("");
                  }}
                  className="h-9 rounded-pill px-3 text-[13px] text-muted hover:bg-white/8 hover:text-text"
                >
                  {t("filterClear")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7">
        {error ? <p className="py-6 text-center text-sm text-muted">{error}</p> : null}
        {streams == null && !error ? (
          <div className="space-y-2 pt-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <Shimmer key={i} className="h-[86px] rounded-xl" delay={i * 80} />
            ))}
            <p className="pt-2 text-center text-[13px] text-dim">{t("loadingStreams")}</p>
          </div>
        ) : null}
        {streams && !views.length && !notices.length ? (
          <div className="py-10 text-center">
            <p className="text-[15px] font-medium">{t("noStreams")}</p>
            <p className="mt-1 text-[13px] text-dim">{t("noStreamsHint")}</p>
          </div>
        ) : null}
        {views.length > 0 && !filtered.length ? (
          <p className="py-10 text-center text-[13px] text-dim">{t("noSourcesMatch")}</p>
        ) : null}
        {groupOrder.map((key) => {
          const list = groups.get(key) ?? [];
          return (
            <section key={key || "other"} className="pt-5">
              <h3 className="mb-2.5 flex items-baseline gap-2.5">
                <span className="text-[26px] leading-none font-bold">{qualityName(key)}</span>
                <span className="text-[13px] text-dim tabular">
                  {list.length === 1 ? t("sourceCountOne") : t("sourceCount", { count: String(list.length) })}
                </span>
              </h3>
              <div className="space-y-2">
                {list.map((view, i) => {
                  const stream = view.stream;
                  const size = formatSize(stream.videoSize);
                  const actions = actionsFor(view);
                  const failed = view.label.failed;
                  const torrent = isTorrentOnly(stream);
                  const plays = stream.playable || (torrent && torrentsOn);
                  const enabled = failed ? false : plays;
                  const usual = isPreferred(stream, preferred);
                  const seeders = seedersOf(stream);
                  const chips = view.chips.filter((chip) => chip !== view.label.resolution);
                  return (
                    <div
                      key={`${key}:${i}`}
                      className={cn(
                        "group/st relative flex items-start rounded-xl bg-panel transition-[background-color,box-shadow] duration-150",
                        enabled ? "hover:bg-line" : "opacity-50",
                        usual && "shadow-[inset_0_0_0_2px_var(--color-text)]",
                      )}
                    >
                      <button
                        type="button"
                        disabled={!enabled}
                        onClick={() => {
                          if (!enabled) return;
                          if (ext && stream.bingeGroup) savePreferred(ext.metaId, stream);
                          onPlay(movie, stream);
                        }}
                        className="min-w-0 flex-1 px-4 py-3.5 text-left"
                      >
                        <span className="flex flex-wrap items-center gap-1.5">
                          {usual ? (
                            <span className="inline-flex h-[22px] items-center rounded-md bg-accent px-2 text-[11.5px] font-bold text-on-accent">
                              {t("usualSource")}
                            </span>
                          ) : null}
                          {view.label.cached ? (
                            <span className="inline-flex h-[22px] items-center gap-1 rounded-md bg-amber/16 px-2 text-[11.5px] font-bold text-amber">
                              <Zap size={11} fill="currentColor" />
                              {t("streamInstant")}
                            </span>
                          ) : view.label.pending ? (
                            <span
                              title={t("streamNeedsFetchHint")}
                              className="inline-flex h-[22px] items-center rounded-md bg-white/8 px-2 text-[11.5px] font-semibold text-muted"
                            >
                              {t("streamNeedsFetch")}
                            </span>
                          ) : null}
                          {torrent ? (
                            <span className="inline-flex h-[22px] items-center gap-1 rounded-md bg-white/12 px-2 text-[11.5px] font-bold text-text">
                              <Magnet size={11} />
                              {t("torrentBadge")}
                            </span>
                          ) : null}
                          {chips.map((chip) => (
                            <span key={chip} className="inline-flex h-[22px] items-center rounded-md bg-line px-2 text-[11.5px] font-bold text-text">
                              {chip}
                            </span>
                          ))}
                        </span>
                        <span className="mt-2 block truncate text-[13px] text-muted">
                          {failed
                            ? stream.title || t("streamFailed")
                            : !plays
                              ? t("streamUnsupported")
                              : view.parsed
                                ? view.title
                                : (stream.title || view.raw).split("\n")[0]}
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-text">
                          <span className="text-muted">{view.label.addon ?? stream.addonName}</span>
                          {size ? <span className="tabular">{size}</span> : null}
                          {view.meta.languages.length ? <span>{view.meta.languages.join(", ")}</span> : null}
                          {seeders >= 0 ? <span className="tabular">{t("seedersCount", { n: seeders })}</span> : null}
                        </span>
                      </button>
                      {actions.length ? <KebabMenu actions={actions} label={t("moreOptions")} className="mt-2.5 mr-2" /> : null}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
        {notices.map((notice) => {
          const page = configure[notice.url];
          return (
            <div key={notice.url} className={cn("flex items-start gap-3 rounded-xl bg-panel px-4 py-3.5", views.length ? "mt-5" : "my-6")}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-text">
                <Magnet size={15} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-text">
                  {t("torrentOnlyTitle", { addon: notice.name, count: String(notice.count) })}
                </p>
                <p className="mt-0.5 text-[12.5px] leading-[1.45] text-muted">{t("torrentOnlyText")}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void updateSettings({ torrents: { enabled: true } })}
                    className="inline-flex h-8 items-center gap-1.5 rounded-pill bg-accent px-3 text-[12.5px] font-semibold text-on-accent hover:bg-accent-hover"
                  >
                    <Magnet size={13} />
                    {t("torrentsEnable")}
                  </button>
                  {page ? (
                    <button
                      type="button"
                      onClick={() => void api.openExternal(page).catch(() => undefined)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-pill bg-white/10 px-3 text-[12.5px] font-medium text-text hover:bg-white/16"
                    >
                      <Settings2 size={13} />
                      {t("configureAddon")}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
