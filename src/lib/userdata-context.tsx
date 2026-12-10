import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "./api";
import { libraryEntryOf, libraryToMovie } from "./addons";
import type { LibraryEntry, Movie } from "./types";
import { useI18n } from "./locale-context";
import { CustomListsProvider } from "./lists-context";

export type ItemFlags = {
  favorite: boolean;
  played: boolean;
  unplayedCount: number | null;
  playedPercentage: number;
  playbackPositionTicks: number;
};

type UserDataContextValue = {
  /** Movie values overlaid with the optimistic overrides of this session. */
  flags: (movie: Movie) => ItemFlags;
  setFavorite: (movie: Movie, favorite: boolean) => Promise<void>;
  setPlayed: (movie: Movie, played: boolean) => Promise<void>;
  /** Take a title out of "Continue watching" without marking it watched. */
  removeProgress: (movie: Movie) => Promise<void>;
  /** True while a request for that id is in flight (buttons disable themselves). */
  pending: (id: string) => boolean;
  /** Bumps after every successful mutation; Home refreshes its data on it. */
  version: number;
  /** Drop the overrides once fresh server data has been loaded. */
  clearOverrides: () => void;
  /** Online titles saved to "My list", newest first. */
  onlineList: Movie[];
};

const UserDataContext = createContext<UserDataContextValue | null>(null);

export function UserDataProvider({
  onError,
  children,
}: {
  onError: (message: string) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [overrides, setOverrides] = useState<Record<string, Partial<ItemFlags>>>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [version, setVersion] = useState(0);
  // Online titles have no server behind them: their two flags live in the app's store.
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const tRef = useRef(t);
  tRef.current = t;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .addonLibraryList()
        .then((list) => {
          if (alive) setLibrary(list);
        })
        .catch(() => undefined);
    void load();
    // The account pulled My list from another PC.
    const unlisten = api.onAccountSynced((report) => {
      if (report.pulled.includes("lists")) void load();
    });
    // A Trakt import filled My list and the watched marks (online and on the server).
    const unlistenTrakt = api.onTraktImported(() => {
      void load();
      setVersion((n) => n + 1);
    });
    // A new parental limit changes what every row may show.
    const unlistenParental = api.onParentalChanged(() => {
      void load();
      setVersion((n) => n + 1);
    });
    // The player marked something watched on stop (past the threshold or in the credits).
    const watched = api.onPlayerWatched((target) => {
      if (target.key) void load();
      const itemId = target.itemId;
      if (itemId) {
        setOverrides((current) => ({
          ...current,
          [itemId]: { ...(current[itemId] ?? {}), played: true, playedPercentage: 0, playbackPositionTicks: 0 },
        }));
      }
      setVersion((n) => n + 1);
    });
    return () => {
      alive = false;
      void unlisten.then((fn) => fn());
      void unlistenTrakt.then((fn) => fn());
      void unlistenParental.then((fn) => fn());
      void watched.then((fn) => fn());
    };
  }, []);

  const patch = useCallback((id: string, value: Partial<ItemFlags> | null) => {
    setOverrides((current) => {
      const next = { ...current };
      if (value) next[id] = { ...(current[id] ?? {}), ...value };
      else delete next[id];
      return next;
    });
  }, []);

  const mark = useCallback((id: string, busy: boolean) => {
    setPendingIds((current) => {
      const next = new Set(current);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  /** Saves one flag of an online title; returns false when there was nothing to save. */
  const setOnlineFlag = useCallback(
    async (movie: Movie, flags: { saved?: boolean; watched?: boolean }, errorKey: "favoriteError" | "watchedError") => {
      const entry = libraryEntryOf(movie);
      if (!entry) return false;
      mark(movie.id, true);
      try {
        setLibrary(await api.addonLibrarySet({ entry, ...flags }));
        setVersion((n) => n + 1);
      } catch {
        onErrorRef.current(tRef.current(errorKey));
      } finally {
        mark(movie.id, false);
      }
      return true;
    },
    [mark],
  );

  const setFavorite = useCallback(
    async (movie: Movie, favorite: boolean) => {
      if (await setOnlineFlag(movie, { saved: favorite }, "favoriteError")) return;
      const previous = overridesRef.current[movie.id];
      patch(movie.id, { favorite });
      mark(movie.id, true);
      try {
        const confirmed = await api.setFavorite(movie.id, favorite);
        patch(movie.id, { favorite: confirmed });
        setVersion((n) => n + 1);
      } catch {
        patch(movie.id, previous ?? null);
        onErrorRef.current(tRef.current("favoriteError"));
      } finally {
        mark(movie.id, false);
      }
    },
    [patch, mark, setOnlineFlag],
  );

  const setPlayed = useCallback(
    async (movie: Movie, played: boolean) => {
      if (await setOnlineFlag(movie, { watched: played }, "watchedError")) return;
      const previous = overridesRef.current[movie.id];
      patch(
        movie.id,
        played
          ? { played: true, playedPercentage: 0, playbackPositionTicks: 0, unplayedCount: 0 }
          : { played: false, playedPercentage: 0, playbackPositionTicks: 0, unplayedCount: null },
      );
      mark(movie.id, true);
      try {
        const confirmed = await api.setPlayed(movie.id, played);
        patch(movie.id, { played: confirmed });
        setVersion((n) => n + 1);
      } catch {
        patch(movie.id, previous ?? null);
        onErrorRef.current(tRef.current("watchedError"));
      } finally {
        mark(movie.id, false);
      }
    },
    [patch, mark, setOnlineFlag],
  );

  const removeProgress = useCallback(
    async (movie: Movie) => {
      const key = movie.external?.videoId;
      if (!key) {
        // Jellyfin keeps the position on the item: clearing the played state resets it.
        await setPlayed(movie, false);
        return;
      }
      try {
        await api.addonProgressRemove(key);
        setVersion((n) => n + 1);
      } catch {
        onErrorRef.current(tRef.current("watchedError"));
      }
    },
    [setPlayed],
  );

  const clearOverrides = useCallback(() => setOverrides({}), []);

  const libraryByKey = useMemo(() => {
    const map = new Map<string, LibraryEntry>();
    for (const entry of library) map.set(entry.key, entry);
    return map;
  }, [library]);

  const onlineList = useMemo(
    () => library.filter((entry) => entry.saved).map(libraryToMovie),
    [library],
  );

  const value = useMemo<UserDataContextValue>(
    () => ({
      flags: (movie) => {
        const entry = movie.external ? libraryByKey.get(movie.external.videoId) ?? null : null;
        return {
          favorite: entry ? entry.saved : movie.favorite,
          played: entry ? entry.watched : movie.played,
          unplayedCount: movie.unplayedCount,
          playedPercentage: movie.playedPercentage,
          playbackPositionTicks: movie.playbackPositionTicks,
          ...(movie.external ? {} : (overrides[movie.id] ?? {})),
        };
      },
      setFavorite,
      setPlayed,
      removeProgress,
      pending: (id) => pendingIds.has(id),
      version,
      clearOverrides,
      onlineList,
    }),
    [overrides, pendingIds, version, setFavorite, setPlayed, removeProgress, clearOverrides, libraryByKey, onlineList],
  );

  // Custom lists live next to My list: same profile, same lifetime.
  return (
    <UserDataContext.Provider value={value}>
      <CustomListsProvider version={version} onError={onError}>
        {children}
      </CustomListsProvider>
    </UserDataContext.Provider>
  );
}

export function useUserData(): UserDataContextValue {
  const ctx = useContext(UserDataContext);
  if (!ctx) throw new Error("useUserData requires UserDataProvider");
  return ctx;
}

/** Flags of one item with the session's optimistic overrides applied. */
export function useItemFlags(movie: Movie): ItemFlags {
  return useUserData().flags(movie);
}
