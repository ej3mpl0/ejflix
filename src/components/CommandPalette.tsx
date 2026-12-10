import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Clapperboard,
  Clock,
  CalendarDays,
  Command,
  Compass,
  FileVideo,
  Film,
  Heart,
  Home as HomeIcon,
  Keyboard,
  Moon,
  Palette,
  PartyPopper,
  Play,
  Puzzle,
  Search,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Tv,
  Users,
} from "lucide-react";
import type { AddonCatalog, Movie } from "../lib/types";
import { api } from "../lib/api";
import { CINEMETA_SEARCH_CATALOGS, metaToMovie, pickSearchCatalogs } from "../lib/addons";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { DiscordIcon } from "./DiscordIcon";
import { isParentalBlocked, useParental } from "../lib/parental";
import { useSettings } from "../lib/settings-context";
import type { MessageKey } from "../lib/i18n";
import type { NavView } from "./GlassHeader";
import type { SettingsSectionId } from "../screens/Settings";
import { Dialog } from "./Dialog";
import { Shimmer } from "./Shimmer";

const RECENT_KEY = "ejflix.palette.recent";
const RECENT_MAX = 6;
const TITLE_MAX = 8;
const DEBOUNCE_MS = 150;
/** Online catalogs asked per query (the palette is a quick jump, not the full search). */
const MAX_CATALOGS = 3;

type Recent = { kind: "title"; movie: Movie } | { kind: "command"; id: string };

type Entry = {
  id: string;
  group: "recent" | "titles" | "go" | "settings" | "actions";
  label: string;
  hint?: string;
  icon: ReactNode;
  /** Extra words the filter matches (e.g. the Spanish and English names of a section). */
  keywords?: string;
  run: () => void;
  /** A title entry, remembered as such. */
  movie?: Movie;
};

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** A title as it is kept in the recent list: without the heavy parts a details page reloads anyway. */
function slim(movie: Movie): Movie {
  return { ...movie, cast: [], mediaSources: [], chapters: [], trickplay: null, overview: movie.overview?.slice(0, 200) ?? null };
}

function loadRecent(userId: string): Recent[] {
  try {
    const raw = localStorage.getItem(`${RECENT_KEY}.${userId}`);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? (list as Recent[]).filter((item) => item && (item.kind === "title" || item.kind === "command")) : [];
  } catch {
    return [];
  }
}

function saveRecent(userId: string, list: Recent[]) {
  try {
    localStorage.setItem(`${RECENT_KEY}.${userId}`, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    /* storage unavailable */
  }
}

const SECTIONS: Array<{ id: SettingsSectionId; label: MessageKey; icon: ReactNode }> = [
  { id: "appearance", label: "general", icon: <Palette size={16} strokeWidth={1.75} /> },
  { id: "playback", label: "playback", icon: <Play size={16} strokeWidth={1.75} /> },
  { id: "addons", label: "addons", icon: <Puzzle size={16} strokeWidth={1.75} /> },
  { id: "torrents", label: "torrentsTitle", icon: <Film size={16} strokeWidth={1.75} /> },
  { id: "iptv", label: "iptv", icon: <Tv size={16} strokeWidth={1.75} /> },
  { id: "jellyfin", label: "jellyfinTitle", icon: <Server size={16} strokeWidth={1.75} /> },
  { id: "discord", label: "discord", icon: <DiscordIcon size={16} /> },
  { id: "account", label: "account", icon: <Users size={16} strokeWidth={1.75} /> },
  { id: "parental", label: "parentalTitle", icon: <ShieldCheck size={16} strokeWidth={1.75} /> },
  { id: "trakt", label: "traktTitle", icon: <Clapperboard size={16} strokeWidth={1.75} /> },
  { id: "updates", label: "updates", icon: <Sparkles size={16} strokeWidth={1.75} /> },
  { id: "about", label: "about", icon: <SettingsIcon size={16} strokeWidth={1.75} /> },
];

/**
 * Ctrl+K palette: titles (the same search the Search page uses, server and online),
 * the app's views, every Settings section and quick actions, all from the keyboard.
 * What was run last comes back first as "Recent".
 */
export function CommandPalette({
  userId,
  hasServer,
  hasTv,
  onClose,
  onView,
  onSettings,
  onOpen,
  onSearch,
  onSwitchProfile,
  onShortcuts,
  onParty,
}: {
  userId: string;
  hasServer: boolean;
  hasTv: boolean;
  onClose: () => void;
  onView: (view: NavView) => void;
  onSettings: (section: SettingsSectionId) => void;
  onOpen: (movie: Movie) => void;
  /** Full results for the query in the Search view. */
  onSearch: (query: string) => void;
  onSwitchProfile: () => void;
  onShortcuts: () => void;
  /** Watch party dialog (join with a code, or the party in progress). */
  onParty?: () => void;
}) {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [titles, setTitles] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(false);
  const [catalogs, setCatalogs] = useState<AddonCatalog[]>(() =>
    settings.addons.cinemeta ? CINEMETA_SEARCH_CATALOGS : [],
  );
  const [recent, setRecent] = useState<Recent[]>(() => loadRecent(userId));
  const parental = useParental();
  // Recent titles wait for the parental check: one remembered before a limit was set
  // (or tightened) must not show up, not even for a moment.
  const [recentChecked, setRecentChecked] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const trimmed = query.trim();

  useEffect(() => {
    let alive = true;
    api
      .addonsList()
      .then((addons) => {
        if (!alive) return;
        const next = pickSearchCatalogs(addons, MAX_CATALOGS);
        setCatalogs((current) =>
          current.length === next.length &&
          current.every((c, i) => c.addonUrl === next[i].addonUrl && c.type === next[i].type && c.id === next[i].id)
            ? current
            : next,
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // Re-validates the recent titles with the same checks their details page makes; the
  // ones now refused are forgotten. Other failures (offline, gone) keep them.
  useEffect(() => {
    if (!parental) return;
    if (!parental.active) {
      setRecentChecked(true);
      return;
    }
    let alive = true;
    setRecentChecked(false);
    const movies = loadRecent(userId).flatMap((item) => (item.kind === "title" ? [item.movie] : []));
    const allowed = async (movie: Movie) => {
      if (movie.live) return true;
      try {
        if (movie.external) await api.addonMeta(movie.external.type, movie.external.metaId);
        else await api.getItem(movie.id);
        return true;
      } catch (err) {
        return !isParentalBlocked(err);
      }
    };
    void Promise.all(movies.map(async (movie) => ((await allowed(movie)) ? null : movie.id))).then((ids) => {
      if (!alive) return;
      const blocked = new Set(ids.filter((id): id is string => id != null));
      if (blocked.size) {
        setRecent((list) => {
          const next = list.filter((item) => !(item.kind === "title" && blocked.has(item.movie.id)));
          saveRecent(userId, next);
          return next;
        });
      }
      setRecentChecked(true);
    });
    return () => {
      alive = false;
    };
  }, [parental, userId]);

  // Titles: server first, then online ones it does not have, painted as sources answer.
  useEffect(() => {
    const id = ++request.current;
    if (trimmed.length < 2) {
      setTitles([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const handle = window.setTimeout(() => {
      let server: Movie[] = [];
      const lists: (Movie[] | null)[] = catalogs.map(() => null);
      let pending = catalogs.length + (hasServer ? 1 : 0);
      const paint = () => {
        if (id !== request.current) return;
        const known = new Set(server.map((m) => m.providerIds.Imdb).filter(Boolean));
        const seen = new Set<string>();
        const extra: Movie[] = [];
        const groups = lists.filter((list): list is Movie[] => Boolean(list?.length));
        const maxLen = Math.max(...groups.map((g) => g.length), 0);
        // Interleave by rank across catalogs so top movies and top series both surface.
        for (let rank = 0; rank < maxLen && extra.length < TITLE_MAX; rank++) {
          for (const group of groups) {
            const movie = group[rank];
            if (!movie) continue;
            const imdb = movie.external?.imdb;
            if (seen.has(movie.id) || (imdb && known.has(imdb))) continue;
            seen.add(movie.id);
            extra.push(movie);
            if (extra.length >= TITLE_MAX) break;
          }
        }
        setTitles([...server, ...extra].slice(0, TITLE_MAX));
        setLoading(pending > 0);
      };
      if (pending === 0) {
        paint();
        return;
      }
      const done = () => {
        pending--;
        paint();
      };
      if (hasServer) {
        api
          .searchItems(trimmed)
          .then((list) => {
            server = list;
          })
          .catch(() => {
            server = [];
          })
          .finally(done);
      }
      catalogs.forEach((c, i) => {
        api
          .addonCatalog({ addonUrl: c.addonUrl, type: c.type, id: c.id, search: trimmed })
          .then(
            (metas) => {
              lists[i] = metas.map(metaToMovie);
            },
            () => {
              lists[i] = [];
            },
          )
          .finally(done);
      });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [trimmed, hasServer, catalogs]);

  const remember = (item: Recent) => {
    const key = (r: Recent) => (r.kind === "title" ? `t:${r.movie.id}` : `c:${r.id}`);
    const next = [item, ...recent.filter((r) => key(r) !== key(item))].slice(0, RECENT_MAX);
    setRecent(next);
    saveRecent(userId, next);
  };

  const titleEntry = (movie: Movie, group: Entry["group"]): Entry => ({
    id: `title:${movie.id}`,
    group,
    label: movie.name,
    hint: [movie.kind === "Series" ? t("seriesOne") : t("movie"), movie.year ? String(movie.year) : null, movie.external ? t("online") : null]
      .filter(Boolean)
      .join(" · "),
    icon: movie.posterUrl ? (
      <img src={movie.posterUrl} alt="" className="img-outline h-9 w-6 rounded-[3px] object-cover" />
    ) : (
      <Film size={16} strokeWidth={1.75} />
    ),
    movie,
    run: () => onOpen(movie),
  });

  const commands: Entry[] = useMemo(() => {
    const go = (view: NavView, label: string, icon: ReactNode, keywords = ""): Entry => ({
      id: `go:${view}`,
      group: "go",
      label,
      hint: t("paletteGoTo"),
      icon,
      keywords,
      run: () => onView(view),
    });
    return [
      go("home", t("home"), <HomeIcon size={16} strokeWidth={1.75} />, "inicio home"),
      go("discover", t("discover"), <Compass size={16} strokeWidth={1.75} />, "descubrir discover explore"),
      go("mylist", t("myList"), <Heart size={16} strokeWidth={1.75} />, "mi lista my list favoritos favorites"),
      go("calendar", t("calendar"), <CalendarDays size={16} strokeWidth={1.75} />, "calendario calendar estrenos upcoming episodios episodes"),
      go("player", t("playerTab"), <FileVideo size={16} strokeWidth={1.75} />, "reproductor player archivo file local video arrastrar drop"),
      ...(hasTv ? [go("tv", t("liveTv"), <Tv size={16} strokeWidth={1.75} />, "tv iptv canales channels directo live")] : []),
      ...(hasServer ? [go("myserver", t("myServer"), <Film size={16} strokeWidth={1.75} />, "jellyfin servidor server")] : []),
      go("settings", t("settings"), <SettingsIcon size={16} strokeWidth={1.75} />, "ajustes settings preferencias"),
      ...SECTIONS.map(
        (section): Entry => ({
          id: `settings:${section.id}`,
          group: "settings",
          label: t(section.label),
          hint: t("settings"),
          icon: section.icon,
          keywords: `ajustes settings ${section.id}`,
          run: () => onSettings(section.id),
        }),
      ),
      {
        id: "action:switch-profile",
        group: "actions",
        label: t("switchProfile"),
        icon: <Users size={16} strokeWidth={1.75} />,
        keywords: "perfil profile usuario user",
        run: onSwitchProfile,
      },
      {
        id: "action:amoled",
        group: "actions",
        label: settings.appearance.amoled ? t("paletteAmoledOff") : t("paletteAmoledOn"),
        icon: <Moon size={16} strokeWidth={1.75} />,
        keywords: "tema theme amoled negro black oscuro dark",
        run: () => void update({ appearance: { amoled: !settings.appearance.amoled } }),
      },
      {
        id: "action:trailers",
        group: "actions",
        label: settings.appearance.autoplayTrailers ? t("paletteTrailersOff") : t("paletteTrailersOn"),
        icon: <Film size={16} strokeWidth={1.75} />,
        keywords: "trailer trailers tráiler autoplay",
        run: () => void update({ appearance: { autoplayTrailers: !settings.appearance.autoplayTrailers } }),
      },
      {
        id: "action:shortcuts",
        group: "actions",
        label: t("keyboardShortcuts"),
        icon: <Keyboard size={16} strokeWidth={1.75} />,
        keywords: "atajos shortcuts teclado keyboard mando gamepad",
        run: onShortcuts,
      },
      ...(onParty
        ? [
            {
              id: "action:party",
              group: "actions" as const,
              label: t("partyJoinTitle"),
              hint: "Beta",
              icon: <PartyPopper size={16} strokeWidth={1.75} />,
              keywords: "party watch together grupo juntos sesión código code unirse join",
              run: onParty,
            },
          ]
        : []),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, settings.appearance, hasServer, hasTv]);

  const entries: Entry[] = useMemo(() => {
    const needle = fold(trimmed);
    if (!needle) {
      const byId = new Map(commands.map((entry) => [entry.id, entry]));
      const recents = recent
        .map((item) =>
          item.kind === "title"
            ? recentChecked
              ? titleEntry(item.movie, "recent")
              : null
            : byId.has(item.id)
              ? { ...byId.get(item.id)!, group: "recent" as const }
              : null,
        )
        .filter((entry): entry is Entry => entry != null);
      const shown = new Set(recents.map((entry) => entry.id));
      return [...recents, ...commands.filter((entry) => !shown.has(entry.id))];
    }
    const matching = commands.filter((entry) => fold(`${entry.label} ${entry.keywords ?? ""}`).includes(needle));
    const search: Entry = {
      id: "action:search",
      group: "titles",
      label: t("paletteSearchAll", { query: trimmed }),
      icon: <Search size={16} strokeWidth={1.75} />,
      run: () => onSearch(trimmed),
    };
    return [...titles.map((movie) => titleEntry(movie, "titles")), search, ...matching];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, titles, commands, recent, recentChecked]);

  useEffect(() => setActive(0), [trimmed]);
  const current = Math.min(active, Math.max(0, entries.length - 1));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const run = (entry: Entry) => {
    remember(entry.movie ? { kind: "title", movie: slim(entry.movie) } : { kind: "command", id: entry.id });
    onClose();
    entry.run();
  };

  const groupLabel: Record<Entry["group"], string> = {
    recent: t("recent"),
    titles: t("paletteTitles"),
    go: t("paletteGo"),
    settings: t("settings"),
    actions: t("paletteActions"),
  };

  return (
    <Dialog
      labelledBy="palette-title"
      onEscape={onClose}
      onBackdrop={onClose}
      z="z-[80]"
      className="mt-[12vh] w-[min(640px,94vw)] self-start overflow-hidden rounded-2xl bg-panel shadow-[0_24px_80px_rgb(0_0_0_/_0.6),0_0_0_1px_rgb(255_255_255_/_0.08)]"
    >
      <h2 id="palette-title" className="sr-only">
        {t("paletteTitle")}
      </h2>
      <div className="flex items-center gap-3 border-b border-white/8 px-4">
        <Command size={16} strokeWidth={1.75} className="shrink-0 text-dim" aria-hidden />
        <input
          data-autofocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActive((entries.length ? (current + step + entries.length) % entries.length : 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const entry = entries[current];
              if (entry) run(entry);
            } else if (e.key === "Home" && !query) {
              setActive(0);
            } else if (e.key === "End" && !query) {
              setActive(entries.length - 1);
            }
          }}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={entries[current] ? `palette-${current}` : undefined}
          aria-label={t("paletteTitle")}
          placeholder={t("palettePlaceholder")}
          className="field-own-focus h-14 min-w-0 flex-1 bg-transparent text-[15px] text-text outline-none placeholder:text-dim"
        />
        <kbd className="hidden h-6 items-center rounded-md bg-white/8 px-1.5 text-[11px] font-semibold text-muted shadow-[0_0_0_1px_oklch(1_0_0_/_0.14)] sm:inline-flex">
          Esc
        </kbd>
      </div>
      <div ref={listRef} id="palette-list" role="listbox" aria-label={t("paletteTitle")} className="max-h-[min(460px,60vh)] overflow-y-auto p-2">
        {loading && !titles.length ? (
          <div className="space-y-1 px-1 pb-1" aria-hidden>
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-2 py-1.5">
                <Shimmer className="h-9 w-6 rounded-[3px]" delay={i * 80} />
                <Shimmer className="h-3.5 w-2/5 rounded" delay={i * 80} />
              </div>
            ))}
          </div>
        ) : null}
        {entries.map((entry, i) => (
          <div key={`${entry.group}:${entry.id}`}>
            {i === 0 || entries[i - 1].group !== entry.group ? (
              <p className="px-3 pt-2.5 pb-1 text-[13px] font-semibold text-muted">
                {entry.group === "recent" ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={14} />
                    {groupLabel.recent}
                  </span>
                ) : (
                  groupLabel[entry.group]
                )}
              </p>
            ) : null}
            <div
              id={`palette-${i}`}
              data-index={i}
              role="option"
              aria-selected={i === current}
              onMouseMove={() => setActive(i)}
              onClick={() => run(entry)}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 transition-colors duration-100",
                i === current ? "bg-accent-soft text-text" : "text-text/90",
              )}
            >
              <span className={cn("grid w-6 shrink-0 place-items-center", i === current ? "text-accent" : "text-dim")}>{entry.icon}</span>
              <span className="min-w-0 flex-1 truncate text-[14px]">{entry.label}</span>
              {entry.hint ? <span className="tabular shrink-0 truncate text-[12px] text-dim">{entry.hint}</span> : null}
              {i === current ? <ArrowRight size={14} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden /> : null}
            </div>
          </div>
        ))}
        {!entries.length && !loading ? <p className="px-3 py-6 text-center text-[13px] text-dim">{t("noResults")}</p> : null}
      </div>
      <div className="flex items-center gap-4 border-t border-white/8 px-4 py-2 text-[11px] text-dim">
        <span>↑ ↓ {t("paletteNavigate")}</span>
        <span>Enter {t("paletteRun")}</span>
        <span className="ml-auto">Ctrl K</span>
      </div>
    </Dialog>
  );
}
