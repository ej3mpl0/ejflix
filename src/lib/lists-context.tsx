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
import { errorText } from "./errors";
import { useI18n } from "./locale-context";
import { emptyMovie, libraryToMovie } from "./addons";
import type { CustomList, ListItem, Movie } from "./types";
import { ListPickerDialog } from "../components/ListPickerDialog";
import { useParental } from "./parental";

/** Ids `get_items_by_ids` resolves per call (it ignores the rest). */
const ITEMS_PER_CALL = 200;

/** Identity of a title inside a custom list; null for what cannot be listed (channels). */
export function listKeyOf(movie: Movie): string | null {
  if (movie.live) return null;
  if (movie.external) return movie.external.videoId;
  return `jf:${movie.id}`;
}

/** What a custom list keeps of a title: enough to draw its card and to open it. */
export function listItemOf(movie: Movie): Omit<ListItem, "addedMs"> | null {
  const key = listKeyOf(movie);
  if (!key) return null;
  const ext = movie.external;
  return {
    key,
    source: ext ? "online" : "jellyfin",
    type: ext ? ext.type : movie.kind,
    itemId: ext ? null : movie.id,
    metaId: ext ? ext.metaId : null,
    name: movie.name,
    seriesName: movie.seriesName,
    poster: movie.posterUrl,
    year: movie.year,
    season: ext ? ext.season : movie.seasonNumber,
    episode: ext ? ext.episode : movie.episodeNumber,
    imdb: ext ? ext.imdb : (movie.providerIds.Imdb ?? null),
  };
}

/** Card item from what the list stored (a Jellyfin item until the server answers). */
function snapshotMovie(item: ListItem): Movie {
  if (item.source === "online") {
    return libraryToMovie({
      key: item.key,
      type: item.type,
      metaId: item.metaId ?? item.key,
      name: item.name,
      seriesName: item.seriesName,
      poster: item.poster,
      background: null,
      logo: null,
      year: item.year,
      season: item.season,
      episode: item.episode,
      imdb: item.imdb,
      saved: false,
      watched: false,
      updatedMs: item.addedMs,
    });
  }
  return {
    ...emptyMovie(item.itemId ?? item.key, item.type, item.name),
    seriesName: item.seriesName,
    seasonNumber: item.season,
    episodeNumber: item.episode,
    year: item.year,
    posterUrl: item.poster,
    backdropUrl: item.poster,
  };
}

type ListsContextValue = {
  lists: CustomList[];
  /** The list's titles as cards, newest first (Jellyfin items with fresh server data). */
  moviesOf: (list: CustomList) => Movie[];
  /** Ids of the lists that hold this title. */
  listsWith: (movie: Movie) => string[];
  create: (name: string) => Promise<CustomList | null>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setItem: (id: string, movie: Movie, on: boolean) => Promise<void>;
  /** Opens the "Add to a list" dialog for a title. */
  openPicker: (movie: Movie) => void;
};

const ListsContext = createContext<ListsContextValue | null>(null);
const ListPickerActionContext = createContext<((movie: Movie) => void) | null>(null);
const EMPTY_LIST_IDS: string[] = [];
const EMPTY_LIST_MOVIES: Movie[] = [];

export function CustomListsProvider({
  version,
  onError,
  children,
}: {
  /** Bumps after every watched / favourite change: server data is fetched again. */
  version: number;
  onError: (message: string) => void;
  children: ReactNode;
}) {
  const [lists, setLists] = useState<CustomList[]>([]);
  /** Fresh Jellyfin items by id; missing ones fall back to what the list stored. */
  const [resolved, setResolved] = useState<Record<string, Movie>>({});
  /** Ids the server was asked about: one it did not return is gone or above the age limit. */
  const [asked, setAsked] = useState<Set<string>>(() => new Set());
  const parental = useParental();
  const [picker, setPicker] = useState<Movie | null>(null);
  const onErrorRef = useRef(onError);
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  onErrorRef.current = onError;

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .customListsGet()
        .then((next) => {
          if (alive) setLists(next);
        })
        .catch(() => undefined);
    void load();
    // The account brought lists from another PC.
    const unlisten = api.onAccountSynced((report) => {
      if (report.pulled.includes("lists")) void load();
    });
    return () => {
      alive = false;
      void unlisten.then((fn) => fn());
    };
  }, []);

  const jellyfinIds = useMemo(() => {
    const ids = new Set<string>();
    for (const list of lists) for (const item of list.items) if (item.source === "jellyfin" && item.itemId) ids.add(item.itemId);
    return [...ids].sort();
  }, [lists]);
  const idsKey = jellyfinIds.join(",");

  useEffect(() => {
    if (!jellyfinIds.length) return;
    let alive = true;
    // Without a server (or another one linked) the stored cards stay as they are.
    // Rust answers at most ITEMS_PER_CALL ids per call: ask in batches, or the rest would
    // count as gone (and a restricted profile would lose them).
    const batches: string[][] = [];
    for (let i = 0; i < jellyfinIds.length; i += ITEMS_PER_CALL) batches.push(jellyfinIds.slice(i, i + ITEMS_PER_CALL));
    Promise.all(batches.map((ids) => api.getItemsByIds(ids)))
      .then((pages) => pages.flat())
      .then((items) => {
        if (!alive) return;
        setResolved(Object.fromEntries(items.map((movie) => [movie.id, movie])));
        setAsked(new Set(jellyfinIds));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, version]);

  const run = useCallback(async (job: Promise<CustomList[]>) => {
    try {
      const next = await job;
      setLists(next);
      return next;
    } catch (err) {
      onErrorRef.current(errorText(tRef.current, err));
      return null;
    }
  }, []);

  const listsByKey = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const list of lists) {
      for (const item of list.items) {
        const ids = map.get(item.key);
        if (ids) ids.push(list.id);
        else map.set(item.key, [list.id]);
      }
    }
    return map;
  }, [lists]);

  const moviesByListId = useMemo(() => {
    const map = new Map<string, Movie[]>();
    for (const list of lists) {
      map.set(
        list.id,
        list.items.flatMap((item) => {
          // A restricted profile sees what the rest of the app lets it see: server items the
          // server filtered out stay hidden, and online entries (no rating) follow "hide unrated".
          if (parental?.active) {
            if (item.source === "online" ? parental.hideUnrated : item.itemId && asked.has(item.itemId) && !resolved[item.itemId]) {
              return [];
            }
          }
          return [(item.itemId && resolved[item.itemId]) || snapshotMovie(item)];
        }),
      );
    }
    return map;
  }, [lists, resolved, asked, parental]);

  const value = useMemo<ListsContextValue>(
    () => ({
      lists,
      moviesOf: (list) => moviesByListId.get(list.id) ?? EMPTY_LIST_MOVIES,
      listsWith: (movie) => {
        const key = listKeyOf(movie);
        return key ? (listsByKey.get(key) ?? EMPTY_LIST_IDS) : EMPTY_LIST_IDS;
      },
      create: async (name) => {
        const before = new Set(lists.map((list) => list.id));
        const next = await run(api.customListCreate(name));
        return next?.find((list) => !before.has(list.id)) ?? null;
      },
      rename: async (id, name) => {
        await run(api.customListRename(id, name));
      },
      remove: async (id) => {
        await run(api.customListDelete(id));
      },
      setItem: async (id, movie, on) => {
        const item = listItemOf(movie);
        if (!item) return;
        if (!movie.external) setResolved((current) => ({ ...current, [movie.id]: movie }));
        await run(api.customListSetItem(id, item, on));
      },
      openPicker: setPicker,
    }),
    [lists, listsByKey, moviesByListId, run],
  );

  return (
    <ListPickerActionContext.Provider value={setPicker}>
      <ListsContext.Provider value={value}>
        {children}
        {picker ? <ListPickerDialog movie={picker} onClose={() => setPicker(null)} /> : null}
      </ListsContext.Provider>
    </ListPickerActionContext.Provider>
  );
}

export function useCustomLists(): ListsContextValue {
  const ctx = useContext(ListsContext);
  if (!ctx) throw new Error("useCustomLists requires CustomListsProvider");
  return ctx;
}

/** Stable `openPicker` action without subscribing to custom-list data updates. */
export function useOpenListPicker(): (movie: Movie) => void {
  const fn = useContext(ListPickerActionContext);
  if (!fn) throw new Error("useOpenListPicker requires CustomListsProvider");
  return fn;
}
