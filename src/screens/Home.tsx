import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Puzzle, RotateCcw, WifiOff } from "lucide-react";
import { GlassHeader, libraryView, type NavView } from "../components/GlassHeader";
import { Feed } from "../components/Feed";
import { HeroSkeleton, RowSkeleton } from "../components/Skeletons";
import type { SettingsSectionId } from "./Settings";
import { resumeToMovie } from "../lib/addons";
import { api } from "../lib/api";
import {
  hasServer as sessionHasServer,
  type HomeData,
  type IptvSource,
  type Library,
  type Movie,
  type PersonRef,
  type SavedServer,
  type Session,
} from "../lib/types";
import { sessionAvatar } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { useSettings } from "../lib/settings-context";
import { useUserData } from "../lib/userdata-context";
import { useBackNavigation } from "../lib/use-back";
import { routeFor, routeForPerson, type DetailsRoute } from "../lib/view-stack";
import { mixFeatured, useAddonFeatured } from "../hooks/useAddonFeatured";
import { EmptyState } from "../components/EmptyState";
import { SeeAllContext, type SeeAllRequest } from "../lib/see-all-context";
import { handlePosterArrows } from "../lib/poster-nav";
import { Shimmer } from "../components/Shimmer";
import { TrailerGate } from "../lib/trailer-autoplay";
import { useSpatialNavigation } from "../lib/spatial-nav";
import { clearSettingsIntent, requestSettingsIntent } from "../lib/settings-intent";
import { useCalendar } from "../lib/calendar";
import { usePartyGuest } from "../hooks/usePartyGuest";
import { PartyButton } from "../components/PartyButton";
import { DialogLayer } from "../components/Dialog";

const Settings = lazy(() => import("./Settings").then((m) => ({ default: m.Settings })));
const SearchPage = lazy(() => import("./SearchPage").then((m) => ({ default: m.SearchPage })));
const Discover = lazy(() => import("./Discover").then((m) => ({ default: m.Discover })));
const LiveTv = lazy(() => import("./LiveTv").then((m) => ({ default: m.LiveTv })));
const DetailsPage = lazy(() => import("./DetailsPage").then((m) => ({ default: m.DetailsPage })));
const ExternalDetailsPage = lazy(() =>
  import("./ExternalDetailsPage").then((m) => ({ default: m.ExternalDetailsPage })),
);
const PersonPage = lazy(() => import("./PersonPage").then((m) => ({ default: m.PersonPage })));
const SeeAllPage = lazy(() => import("./SeeAllPage").then((m) => ({ default: m.SeeAllPage })));
const CalendarPage = lazy(() => import("./CalendarPage").then((m) => ({ default: m.CalendarPage })));
const LocalPlayer = lazy(() => import("./LocalPlayer").then((m) => ({ default: m.LocalPlayer })));
const MyListPage = lazy(() => import("./MyListPage").then((m) => ({ default: m.MyListPage })));
const StreamPicker = lazy(() => import("../components/StreamPicker").then((m) => ({ default: m.StreamPicker })));
const CommandPalette = lazy(() => import("../components/CommandPalette").then((m) => ({ default: m.CommandPalette })));
const ShortcutsHelp = lazy(() => import("../components/ShortcutsHelp").then((m) => ({ default: m.ShortcutsHelp })));
const PartyDialog = lazy(() => import("../components/PartyDialog").then((m) => ({ default: m.PartyDialog })));

const PAGE_EXIT_MS = 250;

/** Home without a server: every row comes from the addons. */
const EMPTY_HOME: HomeData = { featured: [], resume: [], nextUp: [], latest: [], genres: [], all: [] };
const EMPTY_MOVIES: Movie[] = [];

const HISTORY_MAX = 10;

/** The page that answers back navigation: the last one not already leaving. */
function topIndexOf(stack: DetailsRoute[]): number {
  for (let i = stack.length - 1; i >= 0; i--) if (!stack[i].leaving) return i;
  return -1;
}

export function Home({
  session,
  server,
  version,
  hidden = false,
  refreshToken = 0,
  playFailed = 0,
  onPlay,
  onToast,
  onSessionChange,
  onSwitchProfile,
  onLogout,
}: {
  session: Session;
  server: SavedServer | null;
  version: string | null;
  /** Keep the screen mounted but out of the way while the player runs. */
  hidden?: boolean;
  /** Bump to refresh the data in the background (e.g. after playback). */
  refreshToken?: number;
  /** Bumped when the player failed to start: bring the sources sheet back. */
  playFailed?: number;
  onPlay: (movie: Movie) => void;
  onToast: (message: string, action?: { label: string; run: () => void }) => void;
  /** The account changed (profile edited, server linked or unlinked). */
  onSessionChange: (session: Session) => void;
  onSwitchProfile: () => void;
  onLogout: () => void;
}) {
  const { t } = useI18n();
  const { version: userDataVersion, clearOverrides, onlineList } = useUserData();
  const hasServer = sessionHasServer(session);
  const [data, setData] = useState<HomeData | null>(null);
  const [favorites, setFavorites] = useState<Movie[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<NavView>("home");
  /** The header owns the search box; the search view only renders what it types. */
  const [search, setSearch] = useState("");
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId | undefined>(undefined);
  /** Counts deep links into Settings (palette, empty screens), even to the section already asked for. */
  const [settingsRequest, setSettingsRequest] = useState(0);
  /** IPTV lists of the profile (the TV tab shows up when there is at least one). */
  const [tvSources, setTvSources] = useState<IptvSource[]>([]);
  const history = useRef<NavView[]>([]);
  /** Details pages stacked over the current tab (a "More like this" click adds one). */
  const [stack, setStack] = useState<DetailsRoute[]>([]);
  /** Online title waiting for a stream to be chosen. */
  const [picker, setPicker] = useState<Movie | null>(null);
  /** The sheet a stream was launched from, so a failed start can reopen it. */
  const lastPicker = useRef<Movie | null>(null);
  const [onlineResume, setOnlineResume] = useState<Movie[]>([]);
  const [scrolled, setScrolled] = useState(false);
  const scrolledRef = useRef(false);
  /** Scrolled past the top, per page over the view (route key, or "seeAll"): the header follows the top one. */
  const [pageScrolled, setPageScrolled] = useState<Record<string, boolean>>({});
  /** Dialogs mount here, above the header and out of the pages. */
  const [dialogLayer, setDialogLayer] = useState<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const scrollOf = useRef(new Map<NavView, number>());
  /** A row opened as a full grid, over the current view. */
  const [seeAll, setSeeAll] = useState<SeeAllRequest | null>(null);
  const firstRefresh = useRef(true);
  const { featured: addonFeatured, catalogs: addonCatalogs } = useAddonFeatured();
  /** Ctrl+K command palette and the "?" shortcuts sheet. */
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  /** Episodes aired since the calendar was last opened: a counter on its tab. */
  const { fresh: newEpisodes } = useCalendar(hasServer, session.userId);
  /** Watch party: its dialog, and (as a guest) opening what the host plays. */
  const [partyOpen, setPartyOpen] = useState(false);
  const party = usePartyGuest({
    hasServer,
    onPlay,
    onPick: (movie) => {
      lastPicker.current = null;
      setPicker(movie);
    },
    onToast,
    onOpened: () => setPartyOpen(false),
  });

  // The player could not start: put the user back in front of the other sources.
  useEffect(() => {
    if (!playFailed) return;
    const movie = lastPicker.current;
    lastPicker.current = null;
    if (movie) setPicker(movie);
  }, [playFailed]);

  // Libraries: everything on the server, and the ids the user pinned to the header
  // (persisted with the profile settings).
  const { settings, update: updateSettings } = useSettings();
  const [libraries, setLibraries] = useState<Library[]>([]);
  const added = settings.library.pinned;
  const [libData, setLibData] = useState<Record<string, HomeData>>({});
  const staleLibs = useRef(new Set<string>());
  const [libLoading, setLibLoading] = useState<string | null>(null);
  const [libError, setLibError] = useState("");
  const tRef = useRef(t);
  tRef.current = t;
  const viewRef = useRef(view);
  viewRef.current = view;
  const addedRef = useRef(added);
  addedRef.current = added;

  const load = useCallback(async (silent = false) => {
    if (!hasServer) {
      setData(EMPTY_HOME);
      setError("");
      setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      setData(await api.getHome());
      if (silent) setError("");
    } catch (err) {
      if (!silent) setError(errorText(tRef.current, err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [hasServer]);

  const loadFavorites = useCallback(async () => {
    const [favRes, resumeRes] = await Promise.allSettled([
      hasServer ? api.getFavorites() : Promise.resolve(EMPTY_MOVIES),
      api.addonProgressList(),
    ]);
    if (favRes.status === "fulfilled") setFavorites(favRes.value);
    if (resumeRes.status === "fulfilled") setOnlineResume(resumeRes.value.map(resumeToMovie));
  }, [hasServer]);

  const loadLibrary = useCallback(async (library: Library, silent = false) => {
    if (!silent) {
      setLibLoading(library.id);
      setLibError("");
    }
    try {
      const next = await api.getHome(library);
      staleLibs.current.delete(library.id);
      setLibData((map) => ({ ...map, [library.id]: next }));
    } catch (err) {
      if (!silent) setLibError(errorText(tRef.current, err));
    } finally {
      if (!silent) setLibLoading((current) => (current === library.id ? null : current));
    }
  }, []);

  useEffect(() => {
    void load();
    void loadFavorites();
    if (hasServer) {
      api
        .getLibraries()
        .then(setLibraries)
        .catch(() => undefined);
    } else {
      setLibraries([]);
      setLibData({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadFavorites, hasServer, session.serverUrl]);

  // IPTV: sources with their loaded state, kept fresh while playlists download.
  useEffect(() => {
    let alive = true;
    const load = () => {
      api
        .iptvStatus()
        .then((status) => {
          if (alive) setTvSources(status.sources);
        })
        .catch(() => {
          if (alive) setTvSources([]);
        });
    };
    load();
    const unlisten = api.onIptvChanged(load);
    return () => {
      alive = false;
      void unlisten.then((fn) => fn());
    };
  }, [session.userId]);

  const pinned = useMemo(
    () => added.map((id) => libraries.find((lib) => lib.id === id)).filter((lib): lib is Library => Boolean(lib)),
    [added, libraries],
  );
  const activeLibrary = view.startsWith("lib:")
    ? pinned.find((lib) => libraryView(lib.id) === view) ?? null
    : null;
  const activeData = activeLibrary ? libData[activeLibrary.id] : undefined;

  useEffect(() => {
    if (!activeLibrary) return;
    if (!libData[activeLibrary.id]) {
      void loadLibrary(activeLibrary);
    } else if (staleLibs.current.has(activeLibrary.id)) {
      staleLibs.current.delete(activeLibrary.id);
      void loadLibrary(activeLibrary, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLibrary?.id]);

  // Server tabs vanish when the server goes away (unlinked): fall back to Home.
  useEffect(() => {
    if (!hasServer && (view === "myserver" || view.startsWith("lib:"))) setView("home");
  }, [hasServer, view]);

  // The TV tab disappears with the last IPTV list.
  useEffect(() => {
    if (view === "tv" && !tvSources.length) setView("home");
  }, [tvSources.length, view]);

  // Background refresh (keeps current data, scroll and view): continue-watching
  // progress changes after every playback, favorites/watched after every toggle.
  // Inactive pinned libraries are marked stale and refreshed lazily when revisited.
  const activeLibraryRef = useRef(activeLibrary);
  activeLibraryRef.current = activeLibrary;
  const libDataRef = useRef(libData);
  libDataRef.current = libData;
  const refreshAll = useCallback(async () => {
    const jobs: Promise<unknown>[] = [load(true), loadFavorites()];
    const activeId = activeLibraryRef.current?.id ?? null;
    for (const id of Object.keys(libDataRef.current)) {
      if (id === activeId && activeLibraryRef.current) {
        jobs.push(loadLibrary(activeLibraryRef.current, true));
      } else {
        staleLibs.current.add(id);
      }
    }
    await Promise.allSettled(jobs);
  }, [load, loadFavorites, loadLibrary]);

  useEffect(() => {
    if (firstRefresh.current) {
      firstRefresh.current = false;
      return;
    }
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  useEffect(() => {
    if (userDataVersion === 0) return;
    const handle = window.setTimeout(() => {
      void refreshAll().then(clearOverrides);
    }, 300);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userDataVersion]);

  // Lists or progress pulled from another PC by the account: refresh in the background.
  const refreshRef = useRef(refreshAll);
  refreshRef.current = refreshAll;
  useEffect(() => {
    const unlisten = api.onAccountSynced((report) => {
      if (report.pulled.some((kind) => kind === "progress" || kind === "lists")) void refreshRef.current();
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  const hero = useMemo(() => mixFeatured(data?.featured ?? [], addonFeatured), [data, addonFeatured]);

  /** "My list" is the server's favourites plus the online titles saved locally. */
  const myList = useMemo(() => [...onlineList, ...(favorites ?? [])], [onlineList, favorites]);

  /** Push the current view on the back stack together with where it was scrolled to. */
  const remember = useCallback(() => {
    const current = viewRef.current;
    history.current = [...history.current.slice(-(HISTORY_MAX - 1)), current];
    scrollOf.current.set(current, scroller.current?.scrollTop ?? 0);
  }, []);

  const openView = useCallback(
    (next: NavView) => {
      setStack([]);
      setSeeAll(null);
      if (next !== "settings") {
        setSettingsSection(undefined);
        clearSettingsIntent();
      }
      // Leaving the search view empties the box, so the header stops showing a stale query.
      if (next !== "search") setSearch("");
      if (next === viewRef.current) {
        scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      remember();
      setView(next);
      scroller.current?.scrollTo({ top: 0 });
    },
    [remember],
  );

  const back = useCallback(() => {
    const previous = history.current.pop() ?? "home";
    if (previous !== "search") setSearch("");
    // A deep link into Settings (e.g. TV › configure) only holds for that visit.
    setSettingsSection(undefined);
    clearSettingsIntent();
    setView(previous);
    const top = scrollOf.current.get(previous) ?? 0;
    // Wait for the previous view to render before putting it back where it was.
    requestAnimationFrame(() => requestAnimationFrame(() => scroller.current?.scrollTo({ top })));
  }, []);

  /** Switching to the search view without wiping what is being typed. */
  const openSearch = useCallback(() => {
    // The header stays up over the pages: searching from one leaves it.
    setStack((current) => (current.length ? [] : current));
    setSeeAll(null);
    if (viewRef.current === "search") return;
    setSettingsSection(undefined);
    clearSettingsIntent();
    remember();
    setView("search");
    scroller.current?.scrollTo({ top: 0 });
  }, [remember]);

  /** Settings opened on a given section (e.g. the TV tab's "configure IPTV"). */
  const openSettings = useCallback(
    (section: SettingsSectionId) => {
      setSettingsSection(section);
      setSettingsRequest((n) => n + 1);
      if (viewRef.current === "settings") return;
      remember();
      setSeeAll(null);
      setStack([]);
      setView("settings");
      scroller.current?.scrollTo({ top: 0 });
    },
    [remember],
  );

  const openDetails = useCallback((movie: Movie) => {
    const route = routeFor(movie);
    setStack((current) => {
      const topRoute = current[current.length - 1];
      // Re-opening the page that is already on top just keeps it.
      if (topRoute && topRoute.id === route.id && !topRoute.leaving) return current;
      return [...current, route];
    });
  }, []);

  /** A name in a cast or a director: their page goes on top like a title's. */
  const openPerson = useCallback((person: PersonRef, origin: { x: number; y: number } | null) => {
    const route = routeForPerson(person, origin);
    setStack((current) => {
      const topRoute = current[current.length - 1];
      if (topRoute && topRoute.id === route.id && !topRoute.leaving) return current;
      return [...current, route];
    });
  }, []);

  const popDetails = useCallback(() => {
    // A second back while the top page is still leaving pops the one under it too.
    let popped: number | null = null;
    setStack((current) => {
      const index = topIndexOf(current);
      if (index < 0) return current;
      popped = current[index].key;
      return current.map((route, i) => (i === index ? { ...route, leaving: true } : route));
    });
    window.setTimeout(() => {
      setStack((current) => current.filter((route) => !(route.leaving && route.key === popped)));
    }, PAGE_EXIT_MS);
  }, []);

  const hasStack = stack.length > 0;
  const topIndex = topIndexOf(stack);
  const topPage = topIndex >= 0 ? String(stack[topIndex].key) : seeAll ? "seeAll" : null;
  const reportScroll = (page: string) => (value: boolean) =>
    setPageScrolled((current) => (current[page] === value ? current : { ...current, [page]: value }));
  // Forget closed pages: the next "see all" opens at the top again.
  useEffect(() => {
    const open = new Set(stack.map((route) => String(route.key)));
    if (seeAll) open.add("seeAll");
    setPageScrolled((current) => {
      const kept = Object.entries(current).filter(([page]) => open.has(page));
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept);
    });
  }, [stack, seeAll]);
  useBackNavigation(hasStack || picker || seeAll || view === "home" ? null : back);

  // Arrow keys / gamepad across the whole window, and the accent that follows the artwork,
  // while Home is on screen (the player has its own keys).
  useSpatialNavigation(!hidden);

  // Ctrl+K: command palette (even from a text field); "?": the shortcuts sheet.
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShortcuts(false);
        setPalette((open) => !open);
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      // Not over a dialog: its Escape would close both.
      const modal = document.querySelector('[role="dialog"][aria-modal="true"]');
      if (e.key === "?" && !typing && !modal && !e.ctrlKey && !e.metaKey && !e.altKey && !e.defaultPrevented) {
        e.preventDefault();
        setShortcuts(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden]);

  useEffect(() => {
    if (hidden) {
      setPalette(false);
      setShortcuts(false);
    }
  }, [hidden]);

  /** Settings › Addons with the import panel up (empty screens, palette). */
  const importAddons = useCallback(() => {
    requestSettingsIntent("addons-import");
    openSettings("addons");
  }, [openSettings]);
  /** Settings › IPTV with the "add a list" form open. */
  const addIptvList = useCallback(() => {
    requestSettingsIntent("iptv-add");
    openSettings("iptv");
  }, [openSettings]);

  const play = useCallback(
    (movie: Movie) => {
      // Only a start from the sources sheet may bring it back on failure.
      lastPicker.current = null;
      if (movie.live) {
        onPlay(movie);
        return;
      }
      if (movie.external) {
        if (movie.external.stream) {
          onPlay(movie);
        } else if (movie.kind === "Series") {
          openDetails(movie);
        } else {
          setPicker(movie);
        }
        return;
      }
      if (movie.kind === "Series") {
        // Play on a series: resume the next episode Jellyfin suggests, else the first one.
        api
          .getSeriesNextUp(movie.id)
          .then((episode) => {
            if (episode) onPlay(episode);
            else onToast(tRef.current("noEpisodes"));
          })
          .catch((err) => onToast(errorText(tRef.current, err)));
        return;
      }
      onPlay(movie);
    },
    [onPlay, onToast, openDetails],
  );

  const removeLibrary = useCallback(
    (id: string) => {
      void updateSettings({ library: { pinned: addedRef.current.filter((item) => item !== id) } });
      staleLibs.current.delete(id);
      setLibData((map) => {
        const { [id]: _dropped, ...rest } = map;
        return rest;
      });
      if (viewRef.current === libraryView(id)) setView("home");
    },
    [updateSettings],
  );

  const badges = useMemo(() => ({ calendar: newEpisodes.length }), [newEpisodes.length]);
  const personal = useMemo(() => ({ userId: session.userId, hasServer }), [session.userId, hasServer]);

  const retry = (
    <div className="grid h-full place-items-center px-6">
      <EmptyState
        large
        icon={<WifiOff size={24} strokeWidth={1.75} />}
        title={t("cannotConnect")}
        hint={error || libError}
        action={{
          label: t("retry"),
          icon: <RotateCcw size={16} />,
          onClick: () => (activeLibrary ? void loadLibrary(activeLibrary) : void load()),
        }}
      />
    </div>
  );

  // Nothing at all to show (online profile without addons): point at Settings › Addons.
  const noAddons = (
    <div className="px-page pt-16">
      <EmptyState
        large
        icon={<Puzzle size={24} strokeWidth={1.75} />}
        title={t("noAddonsYet")}
        hint={t("noAddonsYetHint")}
        action={{ label: t("importAddons"), icon: <Download size={16} />, onClick: importAddons }}
      />
    </div>
  );

  const skeleton = (
    <>
      <HeroSkeleton />
      <RowSkeleton />
      <RowSkeleton />
    </>
  );

  // Muted trailers: none while the player runs, the sources sheet or the palette is up;
  // the hero's also stops under a page or a grid.
  const trailerGate = useMemo(
    () => ({ hero: !hidden && !hasStack && !seeAll && !picker && !palette, pages: !hidden && !picker && !palette }),
    [hidden, hasStack, seeAll, picker, palette],
  );

  // Online-only profiles: wait for the addon list so the hero does not flash empty.
  const homeLoading = loading || (!hasServer && addonCatalogs == null);

  return (
    <div className={`h-full bg-base text-text ${hidden ? "invisible" : ""}`} aria-hidden={hidden}>
      <DialogLayer.Provider value={dialogLayer}>
      <GlassHeader
        userName={session.userName}
        avatarUrl={sessionAvatar(session)}
        mode={session.mode}
        hasServer={hasServer}
        hasTv={tvSources.length > 0}
        badges={badges}
        view={view}
        onView={openView}
        libraries={pinned}
        onRemoveLibrary={removeLibrary}
        search={search}
        onSearch={(query) => {
          setSearch(query);
          if (query) openSearch();
        }}
        onSearchFocus={openSearch}
        scrolled={topPage ? pageScrolled[topPage] ?? false : scrolled}
        onBack={topIndex >= 0 ? popDetails : seeAll ? () => setSeeAll(null) : undefined}
        onSwitchProfile={onSwitchProfile}
        onLogout={onLogout}
        actions={<PartyButton status={party.status} onClick={() => setPartyOpen(true)} />}
      />
      <TrailerGate.Provider value={trailerGate}>
      <SeeAllContext.Provider value={setSeeAll}>
      <div
        ref={scroller}
        data-scroll-root
        // Settings is sized against the window and its right padding may sit under the scrollbar.
        className={view === "settings" ? "h-full overflow-x-hidden overflow-y-auto" : "h-full overflow-y-auto"}
        inert={hasStack || seeAll != null}
        onKeyDown={(e) => handlePosterArrows(e, scroller.current)}
        onScroll={(e) => {
          const next = e.currentTarget.scrollTop > 24;
          if (next !== scrolledRef.current) {
            scrolledRef.current = next;
            setScrolled(next);
          }
        }}
      >
        <Suspense fallback={null}>
        {view === "settings" ? (
          <Settings
            session={session}
            server={server}
            version={version}
            initialSection={settingsSection}
            sectionRequest={settingsRequest}
            onSessionChange={onSessionChange}
            onSwitchProfile={onSwitchProfile}
            onLogout={onLogout}
            onBack={back}
            onToast={onToast}
          />
        ) : view === "tv" ? (
          <LiveTv
            sources={tvSources}
            refreshToken={refreshToken}
            onPlay={play}
            onError={onToast}
            onToast={onToast}
            onSettings={() => openSettings("iptv")}
            onAddSource={addIptvList}
          />
        ) : view === "search" ? (
          <SearchPage
            userId={session.userId}
            query={search}
            onQuery={setSearch}
            hasServer={hasServer}
            genres={data?.genres ?? []}
            onOpen={openDetails}
            onPlay={play}
            onError={onToast}
            onDiscover={() => openView("discover")}
          />
        ) : view === "discover" ? (
          <Discover hasServer={hasServer} onOpen={openDetails} onPlay={play} onError={onToast} onImportAddons={importAddons} />
        ) : view === "calendar" ? (
          <CalendarPage userId={session.userId} hasServer={hasServer} onOpen={openDetails} onPlay={play} />
        ) : view === "player" ? (
          <LocalPlayer userId={session.userId} onError={onToast} onPlay={play} />
        ) : error ? (
          retry
        ) : homeLoading && view === "mylist" ? (
          // "My list" is a grid: its placeholder is one too.
          <div className="px-page pt-24 pb-16">
            <Shimmer className="mb-6 h-7 w-40 rounded" />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--poster-min),1fr))] gap-rail">
              {Array.from({ length: 12 }).map((_, i) => (
                <Shimmer key={i} className="aspect-[2/3] rounded-poster" delay={i * 40} />
              ))}
            </div>
          </div>
        ) : homeLoading ? (
          skeleton
        ) : view === "mylist" ? (
          <MyListPage items={myList} hasServer={hasServer} onOpen={openDetails} onPlay={play} onExplore={() => openView("discover")} />
        ) : view === "myserver" && data ? (
          <Feed key="myserver" data={data} tv={false} myList={favorites ?? EMPTY_MOVIES} onOpen={openDetails} onPlay={play} />
        ) : activeLibrary ? (
          activeData ? (
            <Feed
              key={activeLibrary.id}
              data={activeData}
              tv={activeLibrary.collectionType === "tvshows"}
              onOpen={openDetails}
              onPlay={play}
            />
          ) : libError && libLoading !== activeLibrary.id ? (
            retry
          ) : (
            skeleton
          )
        ) : data ? (
          <Feed
            key="home"
            data={data}
            tv={false}
            featured={hero}
            myList={favorites ?? EMPTY_MOVIES}
            onlineResume={onlineResume}
            showAddons
            personal={personal}
            calendarFresh={newEpisodes}
            empty={noAddons}
            onOpen={openDetails}
            onPlay={play}
          />
        ) : null}
        </Suspense>
      </div>
      </SeeAllContext.Provider>
      <Suspense fallback={null}>
      {seeAll ? (
        <SeeAllPage
          key={seeAll.title}
          request={seeAll}
          top={!hasStack && !picker}
          hasServer={hasServer}
          onScrolled={reportScroll("seeAll")}
          onBack={() => setSeeAll(null)}
          onOpen={openDetails}
          onPlay={play}
        />
      ) : null}
      {stack.map((route, i) =>
        route.person ? (
          <PersonPage
            key={route.key}
            route={route}
            top={i === topIndex && !picker}
            hasServer={hasServer}
            onScrolled={reportScroll(String(route.key))}
            onBack={popDetails}
            onOpen={openDetails}
            onPlay={play}
            onSearch={(query) => {
              setSearch(query);
              openSearch();
            }}
          />
        ) : route.seed?.external ? (
          <ExternalDetailsPage
            key={route.key}
            route={route}
            top={i === topIndex && !picker}
            refreshToken={refreshToken}
            onScrolled={reportScroll(String(route.key))}
            onBack={popDetails}
            onOpen={openDetails}
            onPerson={openPerson}
            onPlay={play}
          />
        ) : (
          <DetailsPage
            key={route.key}
            route={route}
            top={i === topIndex && !picker}
            refreshToken={refreshToken}
            onScrolled={reportScroll(String(route.key))}
            onBack={popDetails}
            onPush={openDetails}
            onPerson={openPerson}
            onPlay={play}
            onOnline={(movie) => setPicker(movie)}
          />
        ),
      )}
      {picker ? (
        <StreamPicker
          movie={picker}
          onToast={onToast}
          onClose={() => setPicker(null)}
          onPlay={(movie, stream) => {
            lastPicker.current = picker;
            setPicker(null);
            if (!movie.external) return;
            onPlay({ ...movie, external: { ...movie.external, stream } });
          }}
        />
      ) : null}
      </Suspense>
      </TrailerGate.Provider>
      <Suspense fallback={null}>
      {palette ? (
        <CommandPalette
          userId={session.userId}
          hasServer={hasServer}
          hasTv={tvSources.length > 0}
          onClose={() => setPalette(false)}
          onView={openView}
          onSettings={openSettings}
          onOpen={openDetails}
          onSearch={(query) => {
            setSearch(query);
            openSearch();
          }}
          onSwitchProfile={onSwitchProfile}
          onShortcuts={() => setShortcuts(true)}
          onParty={() => setPartyOpen(true)}
        />
      ) : null}
      {shortcuts ? <ShortcutsHelp app onClose={() => setShortcuts(false)} /> : null}
      {partyOpen && !hidden ? (
        <PartyDialog status={party.status} onClose={() => setPartyOpen(false)} onOpenTitle={party.openTitle} />
      ) : null}
      </Suspense>
      </DialogLayer.Provider>
      <div ref={setDialogLayer} />
    </div>
  );
}
