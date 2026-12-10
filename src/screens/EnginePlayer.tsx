import { useEffect, useRef, useState } from "react";
import { StartCover } from "../components/StartCover";
import { api } from "../lib/api";
import type { Movie, TorrentStatus } from "../lib/types";
import { episodeCode, ticksToSeconds } from "../lib/format";
import { nextVideoOf, pickStream, resumeEntryOf, videoToMovie } from "../lib/addons";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { useSettings } from "../lib/settings-context";
import { isParentalBlocked } from "../lib/parental";

/**
 * Main-window playback host: starts and stops mpv, handles torrent resolution and
 * renders the loading/error cover behind the transparent overlay window.
 *
 * Unlike `Player` (which runs in the `player-overlay` window), this never subscribes
 * to high-frequency `player://state` ticks or mounts any overlay controls.
 */
export function EnginePlayer({
  movie,
  onExit,
  onError,
}: {
  movie: Movie;
  onExit: () => void;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [startHint, setStartHint] = useState("");
  const [startError, setStartError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [torrentHash, setTorrentHash] = useState<string | null>(null);
  const [torrent, setTorrent] = useState<TorrentStatus | null>(null);

  const mounted = useRef(true);
  /** Pending stop of the previous item; the next start waits for it. */
  const stopping = useRef<Promise<void> | null>(null);
  const tRef = useRef(t);
  tRef.current = t;

  const live = movie.live ?? null;
  const isEpisode = movie.kind === "Episode";
  const code = isEpisode ? episodeCode(movie, t("episodeCode")) : "";
  const heading = isEpisode ? (movie.seriesName ?? movie.name) : movie.name;
  const subheading = isEpisode ? [code, movie.name].filter(Boolean).join(" · ") : live?.group ?? "";

  // Declared before the start effect so that, on unmount, its cleanup runs first and
  // the stop below knows whether the player is closing or just switching items.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    /** Start command in flight: a stop must wait for it, or the file would load after it. */
    let starting: Promise<unknown> | null = null;

    // Not remounted per item: forget the previous start's leftovers.
    setStartHint("");
    setStartError(null);
    setTorrentHash(null);
    const start = ticksToSeconds(movie.playbackPositionTicks);
    const title = isEpisode
      ? [movie.seriesName, episodeCode(movie, "S{s}:E{e}"), movie.name].filter(Boolean).join(" · ")
      : movie.name;

    const begin = async () => {
      // Commands run concurrently on the backend: make sure the previous item's
      // stop has finished before loading the next one, or it could stop the new file.
      try {
        await stopping.current;
      } catch {
        /* the previous stop failing does not block the new start */
      }
      if (cancelled) return;
      try {
        if (movie.localFile) {
          const request = api.playerStartFile({ path: movie.localFile.path, title });
          starting = request;
          await request;
          if (cancelled) return;
          void api.openPlayer(movie);
          return;
        }
        if (movie.live?.multiview?.length) {
          const cells = movie.live.multiview;
          const request = api.iptvMultiview(cells.map((c) => c.channelId));
          starting = request;
          const started = await request;
          if (cancelled) return;
          const shown = started.ids.flatMap((id) => cells.filter((c) => c.channelId === id));
          void api.openPlayer({ ...movie, live: { ...movie.live, multiview: shown } });
          return;
        }
        if (movie.live?.catchup) {
          const { start: from, stop, title: programme } = movie.live.catchup;
          const request = api.iptvPlayCatchup(movie.live.channelId, from, stop, programme);
          starting = request;
          await request;
          if (cancelled) return;
          void api.openPlayer(movie);
          return;
        }
        if (movie.live) {
          const request = api.iptvPlay(movie.live.channelId);
          starting = request;
          await request;
          if (cancelled) return;
          void api.openPlayer(movie);
          return;
        }
        if (movie.external) {
          // Online title: resolve the stream (chosen in the picker, or auto-picked when
          // chaining episodes), work out the next episode in parallel and start by URL.
          const ext = movie.external;
          const torrents = settingsRef.current.torrents.enabled;
          const metaJob =
            ext.type === "series" ? api.addonMeta("series", ext.metaId).catch(() => null) : Promise.resolve(null);
          let stream = ext.stream ?? null;
          if (!stream) {
            stream = pickStream(await api.addonStreams(ext.type, ext.videoId), ext.prefer ?? null, torrents);
          }
          if (cancelled) return;
          let url = stream?.url ?? null;
          if (!url && stream?.infoHash && torrents) {
            setStartHint(tRef.current("torrentConnecting"));
            setTorrentHash(stream.infoHash);
            const resolved = await api.torrentResolve({
              infoHash: stream.infoHash,
              fileIdx: stream.fileIdx,
              sources: stream.sources,
            });
            if (cancelled) return;
            setStartHint("");
            url = resolved.url;
          }
          if (!stream || !url) throw new Error(tRef.current("noStreams"));
          const prefer = { addonUrl: stream.addonUrl, bingeGroup: stream.bingeGroup };
          let nextMovie: Movie | null = null;
          let episodeCount: number | null = null;
          const meta = await metaJob;
          if (cancelled) return;
          if (meta) {
            const season = movie.seasonNumber;
            if (season != null) episodeCount = meta.videos.filter((v) => v.season === season).length || null;
            const nextVideo = nextVideoOf(meta, ext.videoId);
            if (nextVideo) {
              const candidate = videoToMovie(meta, nextVideo);
              nextMovie = { ...candidate, external: { ...candidate.external!, prefer } };
            }
          }
          const full: Movie = { ...movie, external: { ...ext, stream, prefer, next: nextMovie } };
          const entry = resumeEntryOf(full);
          if (!entry) throw new Error(tRef.current("playerStartError"));
          const request = api.playerStartUrl({
            url,
            title,
            headers: stream.headers,
            startSeconds: start > 5 ? start : 0,
            entry,
            year: movie.year,
            episodeCount,
          });
          starting = request;
          await request;
          if (cancelled) return;
          setTorrentHash(null);
          void api.openPlayer(full);
          return;
        }
        const request = api.playerStart({
          itemId: movie.id,
          title,
          startSeconds: start > 5 ? start : 0,
          mediaSourceId: movie.mediaSourceId,
        });
        starting = request;
        await request;
        if (cancelled) return;
        void api.openPlayer(movie);
      } catch (err) {
        if (cancelled) return;
        setStartHint("");
        const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
        setStartError(
          isParentalBlocked(err)
            ? tRef.current("parentalBlockedTitle")
            : message
              ? errorText(tRef.current, message)
              : tRef.current("playerStartError"),
        );
      }
    };
    void begin();

    return () => {
      cancelled = true;
      // Still mounted here means the movie prop changed (next episode): keep the window.
      const switching = mounted.current;
      const pending = starting ? starting.catch(() => undefined) : Promise.resolve();
      stopping.current = pending.then(() => api.playerStop(switching));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movie, attempt]);

  // Live peers / speed of the torrent while it opens.
  useEffect(() => {
    if (!torrentHash) {
      setTorrent(null);
      return;
    }
    let alive = true;
    const load = () => {
      api
        .torrentStatus(torrentHash)
        .then((status) => {
          if (alive) setTorrent(status);
        })
        .catch(() => undefined);
    };
    load();
    const handle = window.setInterval(load, 1000);
    return () => {
      alive = false;
      window.clearInterval(handle);
    };
  }, [torrentHash]);

  return (
    <StartCover
      movie={movie}
      heading={heading}
      subheading={subheading}
      hint={startHint}
      torrent={torrent}
      error={startError}
      onCancel={onExit}
      onRetry={() => {
        setStartError(null);
        setAttempt((n) => n + 1);
      }}
      onOtherSource={
        movie.external
          ? () => {
              onError(startError ?? t("playerStartError"));
              onExit();
            }
          : undefined
      }
    />
  );
}
