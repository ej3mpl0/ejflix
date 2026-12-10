import { useEffect, useRef, useState } from "react";
import { Compass, History, Search, SearchX, Server, X } from "lucide-react";
import type { AddonCatalog, AddonMeta, GenreRow, Movie } from "../lib/types";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { useSettings } from "../lib/settings-context";
import {
  clearSearchHistory,
  loadSearchHistory,
  pushSearchHistory,
  removeSearchHistory,
} from "../lib/search-history";
import { PosterCard } from "../components/PosterCard";
import { PosterRow } from "../components/PosterRow";
import { VirtualGrid } from "../components/VirtualGrid";
import { Chip } from "../components/Chip";
import { PosterGridItemsSkeleton } from "../components/Skeletons";
import { CINEMETA_SEARCH_CATALOGS, metaToMovie, pickSearchCatalogs } from "../lib/addons";
import { EmptyState } from "../components/EmptyState";
import { Pill } from "../components/Pill";
import { SegmentedControl } from "../components/settings/SegmentedControl";

const MAX_SEARCH_CATALOGS = 4;
const DEBOUNCE_MS = 180;
/**
 * Short window so Cinemeta's movie + series responses (~40ms each) paint together in one
 * frame while never waiting on a slow third-party addon.
 */
const FIRST_PAINT_MS = 80;
const MAX_PER_KIND = 30;

/** Searchable catalogs of the last addon set, so coming back to the page searches at once. */
let knownCatalogs: { key: string; list: AddonCatalog[] } | null = null;

const sameCatalogs = (a: AddonCatalog[], b: AddonCatalog[]) =>
  a.length === b.length && a.every((c, i) => c.addonUrl === b[i].addonUrl && c.type === b[i].type && c.id === b[i].id);

/** Accents, case and punctuation dropped, so "Juego de Tronos" answers "juego de tronos". */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const LEADING_ARTICLE = /^(the|a|an|el|la|los|las|un|una|le|les|des|der|die|das)\s+/;
const NOISE_SUBTITLE = /\b(making of|behind the curtain|the phenomenon|especial|documentary|minisodes|o jogo)\b/;

/** Used only to decide whether Películas or Series sits on top — never drops translated hits. */
function matchStrength(name: string, query: string): number {
  const raw = fold(name);
  const stripped = raw.replace(LEADING_ARTICLE, "");
  const wanted = fold(query);
  const wantedStripped = wanted.replace(LEADING_ARTICLE, "");
  if (!wanted) return 0;
  let score = 0;
  if (raw === wanted || stripped === wantedStripped) score = 3;
  else if (raw.startsWith(wanted) || stripped.startsWith(wantedStripped)) score = 2;
  else if (wantedStripped.split(" ").every((word) => stripped.split(" ").includes(word))) score = 1;
  if (NOISE_SUBTITLE.test(raw)) score -= 3;
  return score;
}

/**
 * Merges online results by type (Movies / Series) while preserving each catalog's own
 * search-engine rank order (multi-language AKAs + popularity). Never drops titles whose
 * English name differs from a localized query (e.g. "el padrino" -> "The Godfather").
 */
function mergeOnline(lists: (AddonMeta[] | null)[], server: Movie[]): { movies: Movie[]; series: Movie[] } {
  const knownImdb = new Set(server.map((m) => m.providerIds.Imdb).filter(Boolean));
  const movieLists: Movie[][] = [];
  const seriesLists: Movie[][] = [];
  for (const list of lists) {
    if (!list?.length) continue;
    const m: Movie[] = [];
    const s: Movie[] = [];
    for (const meta of list) {
      const movie = metaToMovie(meta);
      if (movie.kind === "Series") s.push(movie);
      else m.push(movie);
    }
    if (m.length) movieLists.push(m);
    if (s.length) seriesLists.push(s);
  }
  const interleave = (groups: Movie[][]): Movie[] => {
    const seenId = new Set<string>();
    const seenImdb = new Set(knownImdb);
    const seenTitle = new Set<string>();
    const out: Movie[] = [];
    const maxLen = Math.max(...groups.map((g) => g.length), 0);
    for (let rank = 0; rank < maxLen && out.length < MAX_PER_KIND; rank++) {
      for (const group of groups) {
        const movie = group[rank];
        if (!movie) continue;
        const imdb = movie.external?.imdb;
        const titleKey = `${fold(movie.name)}|${movie.year ?? ""}`;
        if (seenId.has(movie.id) || (imdb && seenImdb.has(imdb)) || seenTitle.has(titleKey)) continue;
        seenId.add(movie.id);
        if (imdb) seenImdb.add(imdb);
        seenTitle.add(titleKey);
        out.push(movie);
        if (out.length >= MAX_PER_KIND) break;
      }
    }
    return out;
  };
  return { movies: interleave(movieLists), series: interleave(seriesLists) };
}

/**
 * Search across the server and the addon catalogs that support it. The box itself
 * lives in the header, so this only renders what it types: results while there is a
 * query, recent searches and genres while there is not. Results stay on screen while
 * the next query loads and fill in as each source answers; the history only remembers
 * what was actually opened.
 */
export function SearchPage({
  userId,
  query,
  onQuery,
  hasServer,
  genres,
  onOpen,
  onPlay,
  onError,
  onDiscover,
}: {
  userId: string;
  /** What the header's search box holds. */
  query: string;
  onQuery: (query: string) => void;
  hasServer: boolean;
  genres: GenreRow[];
  onOpen: (movie: Movie) => void;
  onPlay: (movie: Movie) => void;
  onError: (message: string) => void;
  /** Browse Discover instead (offered when a search finds nothing). */
  onDiscover?: () => void;
}) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const addonsKey = `${settings.addons.urls.join("|")}|${settings.addons.cinemeta}|${settings.addons.peerflix}|${settings.addons.disabled.join("|")}`;
  const [results, setResults] = useState<Movie[]>([]);
  const [onlineMovies, setOnlineMovies] = useState<Movie[]>([]);
  const [onlineSeries, setOnlineSeries] = useState<Movie[]>([]);
  const [searched, setSearched] = useState("");
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<string[]>(() => loadSearchHistory(userId));
  const [genre, setGenre] = useState<string | null>(null);
  /** Movies / series filter over the results (both sources). */
  const [kind, setKind] = useState<"all" | "Movie" | "Series">("all");
  /** Starts with Cinemeta right away (when enabled) so searching never waits for manifests. */
  const [catalogs, setCatalogs] = useState<AddonCatalog[] | null>(() =>
    knownCatalogs?.key === addonsKey
      ? knownCatalogs.list
      : settings.addons.cinemeta
        ? CINEMETA_SEARCH_CATALOGS
        : null,
  );
  const request = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const lastError = useRef("");

  // Searchable addon catalogs, resolved once instead of on every keystroke.
  useEffect(() => {
    let alive = true;
    api
      .addonsList()
      .then((addons) => {
        if (!alive) return;
        // One movie + one series catalog per addon, keeping Cinemeta in the mix so fast
        // results still arrive if a custom addon is slow or unreachable.
        const searchable = pickSearchCatalogs(addons, MAX_SEARCH_CATALOGS);
        knownCatalogs = { key: addonsKey, list: searchable };
        // The same list again would restart the search already under way.
        setCatalogs((current) => (current && sameCatalogs(current, searchable) ? current : searchable));
      })
      .catch(() => {
        if (alive) setCatalogs((current) => current ?? []);
      });
    return () => {
      alive = false;
    };
  }, [addonsKey]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      request.current++;
      setResults([]);
      setOnlineMovies([]);
      setOnlineSeries([]);
      setSearched("");
      setLoading(false);
      return;
    }
    const id = ++request.current;
    setLoading(true);
    if (!catalogs) return;
    const timers: number[] = [];
    timers.push(
      window.setTimeout(() => {
        let server: Movie[] | null = hasServer ? null : [];
        const lists: (AddonMeta[] | null)[] = catalogs.map(() => null);
        let pending = catalogs.length + (hasServer ? 1 : 0);
        let eager = false;
        const paint = () => {
          if (id !== request.current) return;
          const merged = mergeOnline(lists, server ?? []);
          setResults(server ?? []);
          setOnlineMovies(merged.movies);
          setOnlineSeries(merged.series);
          setSearched(trimmed);
          setLoading(pending > 0);
        };
        const found = () => Boolean(server?.length || lists.some((list) => list?.length));
        // Every source in paints at once. Past the first moment, each one that finds
        // something paints as it answers; the previous results stay until then.
        const answered = () => {
          pending--;
          if (pending === 0 || (eager && found())) paint();
        };
        if (pending === 0) {
          paint();
          return;
        }
        timers.push(
          window.setTimeout(() => {
            eager = true;
            if (found()) paint();
          }, FIRST_PAINT_MS),
        );
        if (hasServer) {
          api
            .searchItems(trimmed)
            .then((list) => {
              lastError.current = "";
              server = list;
            })
            .catch((err) => {
              // Never complain about a missing Jellyfin session; otherwise once per streak.
              if (String(err ?? "") !== "err:noSession") {
                const message = errorText(t, err);
                if (message !== lastError.current) onErrorRef.current(message);
                lastError.current = message;
              }
              server = [];
            })
            .finally(answered);
        }
        catalogs.forEach((c, i) => {
          api
            .addonCatalog({ addonUrl: c.addonUrl, type: c.type, id: c.id, search: trimmed })
            .then(
              (metas) => {
                lists[i] = metas;
              },
              () => {
                lists[i] = [];
              },
            )
            .finally(answered);
        });
      }, DEBOUNCE_MS),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [query, hasServer, catalogs]);

  const remember = () => {
    const trimmed = query.trim();
    if (trimmed.length >= 2) setHistory(pushSearchHistory(userId, trimmed));
  };
  const open = (movie: Movie) => {
    remember();
    onOpen(movie);
  };
  const play = (movie: Movie) => {
    remember();
    onPlay(movie);
  };

  const active = genre ? genres.find((row) => row.id === genre) : null;
  const showDiscover = query.trim().length < 2;
  const grid = "grid grid-cols-[repeat(auto-fill,minmax(var(--poster-min),1fr))] gap-rail";
  const hasMovies = onlineMovies.length > 0 || results.some((m) => m.kind === "Movie");
  const hasSeries = onlineSeries.length > 0 || results.some((m) => m.kind === "Series");
  const canFilter = hasMovies && hasSeries;
  // The filter only applies while it is on screen: a query with one kind shows everything.
  const shownKind = canFilter ? kind : "all";
  const ofKind = (list: Movie[]) => (shownKind === "all" ? list : list.filter((movie) => movie.kind === shownKind));
  const shownResults = ofKind(results);
  const shownMovies = shownKind === "Series" ? [] : onlineMovies;
  const shownSeries = shownKind === "Movie" ? [] : onlineSeries;
  const totalShown = shownResults.length + shownMovies.length + shownSeries.length;
  const nothing = searched && !loading && totalShown === 0;
  // Results of an earlier query, waiting for this one (not this one's still filling in).
  const stale = Boolean(searched) && searched !== query.trim();
  const seriesFirst =
    shownMovies.length > 0 &&
    shownSeries.length > 0 &&
    matchStrength(shownSeries[0].name, searched || query) > matchStrength(shownMovies[0].name, searched || query);
  const splitRows = shownKind === "all" && shownMovies.length > 0 && shownSeries.length > 0;
  // Nothing found: earlier searches, a shorter query and the genres to try instead.
  const shorter = searched.split(/\s+/).length > 1 ? searched.split(/\s+/).slice(0, -1).join(" ") : "";
  const suggestions = nothing
    ? [
        ...(shorter.length >= 2 ? [{ label: shorter, icon: <Search size={16} strokeWidth={1.75} />, run: () => onQuery(shorter) }] : []),
        ...history
          .filter((item) => item.toLowerCase() !== searched.toLowerCase() && item !== shorter)
          .slice(0, 4)
          .map((item) => ({ label: item, icon: <History size={16} strokeWidth={1.75} />, run: () => onQuery(item) })),
        ...genres.slice(0, 5).map((row) => ({
          label: row.name,
          icon: undefined,
          run: () => {
            onQuery("");
            setGenre(row.id);
          },
        })),
      ]
    : [];

  return (
    <div className="page-enter px-page pt-24 pb-16">
      {showDiscover ? (
        <h1 className="mb-6 text-[22px] font-semibold tracking-[-0.02em] text-white/95">{t("search")}</h1>
      ) : (
        <h1 className="sr-only">{t("resultsFor", { query: searched || query })}</h1>
      )}
      {showDiscover ? (
        <>
          {history.length ? (
            <section className="mb-8">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[20px] font-semibold tracking-[-0.02em] text-white/95">
                  <History size={20} strokeWidth={1.75} className="text-dim" />
                  {t("recentSearches")}
                </h2>
                <Pill variant="ghost" onClick={() => setHistory(clearSearchHistory(userId))}>
                  {t("clearHistory")}
                </Pill>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.map((item) => (
                  <span
                    key={item}
                    className="inline-flex h-10 items-stretch overflow-hidden rounded-pill bg-white/6 shadow-[0_0_0_1px_rgb(255_255_255_/_0.06)]"
                  >
                    <button
                      type="button"
                      onClick={() => onQuery(item)}
                      className="btn-press inline-flex items-center pl-4 pr-2 text-[13px] font-medium text-text/80 hover:bg-white/8 hover:text-text"
                    >
                      {item}
                    </button>
                    <button
                      type="button"
                      aria-label={`${t("removeFromHistory")}: ${item}`}
                      title={t("removeFromHistory")}
                      onClick={() => setHistory(removeSearchHistory(userId, item))}
                      className="btn-press grid w-10 place-items-center text-dim hover:bg-white/12 hover:text-text"
                    >
                      <X size={14} strokeWidth={1.75} />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          ) : null}
          {genres.length ? (
            <section>
              <h2 className="mb-3 text-[20px] font-semibold tracking-[-0.02em] text-white/95">{t("genres")}</h2>
              <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto pb-1">
                {genres.map((row) => (
                  <Chip key={row.id} selected={genre === row.id} onClick={() => setGenre(genre === row.id ? null : row.id)}>
                    {row.name}
                  </Chip>
                ))}
              </div>
              {active ? (
                <VirtualGrid
                  items={active.items}
                  getKey={(movie) => movie.id}
                  minItemWidth="poster"
                  gapX={14}
                  gapY={14}
                  aspectRatio={2 / 3}
                  extraHeight={48}
                  renderItem={(movie, i) => (
                    <PosterCard movie={movie} onOpen={onOpen} onPlay={onPlay} layout="grid" delay={Math.min(i, 24) * 20} />
                  )}
                />
              ) : null}
            </section>
          ) : null}
        </>
      ) : (
        <section className={cn("transition-opacity duration-200", stale && "opacity-70")}>
          {/* Announced to screen readers once a search settles. */}
          <p className="sr-only" role="status" aria-live="polite">
            {searched && !loading ? (totalShown === 1 ? t("resultsCountOne") : t("resultsCount", { n: totalShown })) : ""}
          </p>
          {canFilter || loading ? (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
              {canFilter ? (
                <SegmentedControl
                  label={t("filterType")}
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: "all", label: t("sourceAll") },
                    { value: "Movie", label: t("movies") },
                    { value: "Series", label: t("series") },
                  ]}
                />
              ) : <span />}
              {loading ? (
                <span role="status" aria-label={t("searching")} className="shimmer relative h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-white/10" />
              ) : null}
            </div>
          ) : null}
          {!searched && loading ? (
            <div className={grid}>
              <PosterGridItemsSkeleton count={12} titles />
            </div>
          ) : null}
          {shownResults.length ? (
            <div className={cn(shownMovies.length + shownSeries.length > 0 && "mb-10")}>
              <h2 className="mb-4 flex items-center gap-2 text-[20px] font-semibold tracking-[-0.02em] text-white/95">
                <Server size={20} strokeWidth={1.75} className="text-dim" />
                {t("myServer")}
                <span className="text-[13px] font-normal tracking-normal text-white/55 tabular">{shownResults.length}</span>
              </h2>
              <VirtualGrid
                items={shownResults}
                getKey={(movie) => movie.id}
                minItemWidth="poster"
                gapX={14}
                gapY={14}
                aspectRatio={2 / 3}
                extraHeight={48}
                renderItem={(movie, i) => (
                  <PosterCard movie={movie} onOpen={open} onPlay={play} layout="grid" delay={Math.min(i, 24) * 20} />
                )}
              />
            </div>
          ) : null}
          {splitRows ? (
            <div className="-mx-page space-y-2">
              {(seriesFirst
                ? [
                    { key: "series", title: t("series"), items: shownSeries },
                    { key: "movies", title: t("movies"), items: shownMovies },
                  ]
                : [
                    { key: "movies", title: t("movies"), items: shownMovies },
                    { key: "series", title: t("series"), items: shownSeries },
                  ]
              ).map((section) => (
                <PosterRow
                  key={section.key}
                  title={section.title}
                  items={section.items}
                  seeAll={{ title: `${section.title} · ${searched}`, items: section.items }}
                  onOpen={open}
                  onPlay={play}
                />
              ))}
            </div>
          ) : shownMovies.length || shownSeries.length ? (
            <>
              <h2 className="mb-4 flex items-center gap-2 text-[20px] font-semibold tracking-[-0.02em] text-white/95">
                {shownMovies.length ? t("movies") : t("series")}
                <span className="text-[13px] font-normal tracking-normal text-white/55 tabular">
                  {shownMovies.length || shownSeries.length}
                </span>
              </h2>
              <VirtualGrid
                items={shownMovies.length ? shownMovies : shownSeries}
                getKey={(movie) => movie.id}
                minItemWidth="poster"
                gapX={14}
                gapY={14}
                aspectRatio={2 / 3}
                extraHeight={48}
                renderItem={(movie, i) => (
                  <PosterCard movie={movie} onOpen={open} onPlay={play} layout="grid" delay={Math.min(i, 24) * 20} />
                )}
              />
            </>
          ) : null}
          {nothing ? (
            <EmptyState
              icon={<SearchX size={24} strokeWidth={1.75} />}
              title={t("noResults")}
              hint={t("noResultsHint")}
              large
              action={onDiscover ? { label: t("exploreAction"), icon: <Compass size={16} />, onClick: onDiscover } : undefined}
            >
              {suggestions.length ? (
                <div className="mt-6">
                  <p className="mb-2 text-[13px] font-semibold text-muted">{t("searchSuggestions")}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {suggestions.map((item, i) => (
                      // A past search can be named like a genre: the label alone is not unique.
                      <Chip key={`${i}:${item.label}`} icon={item.icon} onClick={item.run}>
                        {item.label}
                      </Chip>
                    ))}
                  </div>
                </div>
              ) : null}
            </EmptyState>
          ) : null}
        </section>
      )}
    </div>
  );
}
