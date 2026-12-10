import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bell, Clock, Grid2x2, Play, Plus, RefreshCw, Search, Settings as SettingsIcon, Star, Tv, X } from "lucide-react";
import type { Channel, ChannelGroup, IptvSource, Movie, Programme, Reminder } from "../lib/types";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import {
  MULTIVIEW_MAX,
  catchupToMovie,
  channelInitials,
  channelToMovie,
  formatWhen,
  multiviewToMovie,
  reminderChannel,
  reminderKey,
  reminderOf,
} from "../lib/iptv";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { ChannelCard } from "../components/ChannelCard";
import { Shimmer } from "../components/Shimmer";
import { EmptyState } from "../components/EmptyState";
import { LoadMoreButton } from "../components/LoadMoreButton";
import { Select } from "../components/Select";
import { useEpgNow } from "../hooks/useEpgNow";
import { LiveSpotlight } from "../components/LiveSpotlight";
import { EpgGuide } from "../components/EpgGuide";
import { SegmentedControl } from "../components/settings/SegmentedControl";
import { Pill } from "../components/Pill";
import { VirtualGrid } from "../components/VirtualGrid";

const PAGE = 120;

type Selection =
  | { type: "all" }
  | { type: "favorites" }
  | { type: "recent" }
  | { type: "reminders" }
  | { type: "group"; name: string; sourceId: string };

/**
 * TV tab: channels of every IPTV source of the profile, grouped as in the playlist,
 * with the programme on air from the guide, favorites and recently watched channels.
 */
export function LiveTv({
  sources,
  refreshToken = 0,
  onPlay,
  onError,
  onSettings,
  onToast,
  onAddSource,
}: {
  sources: IptvSource[];
  /** Bumped after playback: reloads the page (the Recent list changed). */
  refreshToken?: number;
  onPlay: (movie: Movie) => void;
  onError: (message: string) => void;
  /** Opens Settings › IPTV. */
  onSettings: () => void;
  /** Short confirmation (reminder set / removed). */
  onToast?: (message: string) => void;
  /** Opens Settings › IPTV with the "add a list" form up. */
  onAddSource?: () => void;
}) {
  const { t, locale } = useI18n();
  const enabled = useMemo(() => sources.filter((s) => s.enabled), [sources]);
  const [sourceId, setSourceId] = useState<string>("");
  const [groups, setGroups] = useState<ChannelGroup[]>([]);
  const [groupFilter, setGroupFilter] = useState("");
  const [selection, setSelection] = useState<Selection>({ type: "all" });
  /** Channel tiles or the programme guide. */
  const [layout, setLayout] = useState<"grid" | "guide">("guide");
  /** The channel at the top: the one last pointed at, else the first on screen. */
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Channel[]>([]);
  const [visibleRange, setVisibleRange] = useState<{ start: number; end: number }>({ start: 0, end: 48 });
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const request = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const anyLoading = sources.some((s) => s.loading);
  const ready = enabled.some((s) => s.channelCount > 0);
  const names = useMemo(() => new Map(sources.map((s) => [s.id, s.name])), [sources]);

  // Debounced search.
  useEffect(() => {
    const handle = window.setTimeout(() => setQuery(search.trim()), 200);
    return () => window.clearTimeout(handle);
  }, [search]);

  // A source filter that no longer exists falls back to "all".
  useEffect(() => {
    if (sourceId && !enabled.some((s) => s.id === sourceId)) setSourceId("");
  }, [enabled, sourceId]);

  const loadGroups = useCallback(async () => {
    try {
      setGroups(await api.iptvGroups(sourceId || null));
    } catch {
      setGroups([]);
    }
  }, [sourceId]);

  const loadChannels = useCallback(
    async (first: boolean) => {
      // A next page while the first one of a new filter loads would land on the old list.
      if (!first && loading) return;
      const id = ++request.current;
      if (selection.type === "reminders") {
        // The reminders view lists programmes, not channels.
        setItems([]);
        setTotal(0);
        setLoading(false);
        return;
      }
      if (first) setLoading(true);
      else setLoadingMore(true);
      try {
        const page = await api.iptvChannels({
          sourceId: selection.type === "group" ? selection.sourceId : sourceId || null,
          group: selection.type === "group" ? selection.name : null,
          search: query || null,
          favorites: selection.type === "favorites",
          recent: selection.type === "recent",
          offset: first ? 0 : items.length,
          limit: PAGE,
        });
        if (id !== request.current) return;
        setItems((previous) => (first ? page.items : [...previous, ...page.items]));
        setTotal(page.total);
      } catch (err) {
        if (id === request.current) onErrorRef.current(errorText(t, err));
      } finally {
        if (id === request.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selection, sourceId, query, items.length, loading],
  );

  // Reload when the playlists change (refresh finished) or the filters do.
  const channelsKey = `${selection.type}|${selection.type === "group" ? `${selection.sourceId}|${selection.name}` : ""}|${sourceId}|${query}`;
  const dataVersion = sources.map((s) => `${s.id}:${s.updatedMs}:${s.enabled}`).join(",");
  useEffect(() => {
    void loadGroups();
    void loadChannels(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelsKey, dataVersion, refreshToken]);

  // Selected group vanished (source removed or refreshed without it): back to all.
  useEffect(() => {
    if (selection.type !== "group" || !groups.length) return;
    if (!groups.some((g) => g.name === selection.name && g.sourceId === selection.sourceId)) setSelection({ type: "all" });
  }, [groups, selection]);

  const spotlight = items.find((c) => c.id === spotlightId) ?? items[0] ?? null;

  const handleVisibleRange = useCallback((start: number, end: number) => {
    setVisibleRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  // Only query "now playing" EPG for the visible channel tiles (plus the spotlight),
  // instead of all loaded pages. In guide layout EpgGuide loads full schedules lazily.
  const epgTargets = useMemo(() => {
    if (layout === "guide") return spotlight ? [spotlight] : [];
    const slice = items.slice(visibleRange.start, visibleRange.end);
    if (spotlight && !slice.some((c) => c.id === spotlight.id)) return [spotlight, ...slice];
    return slice;
  }, [layout, items, visibleRange.start, visibleRange.end, spotlight]);
  const epg = useEpgNow(epgTargets);

  const namesRef = useRef(names);
  namesRef.current = names;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const tRef = useRef(t);
  tRef.current = t;

  const play = useCallback(
    (channel: Channel) => {
      onPlay(channelToMovie(channel, namesRef.current.get(channel.sourceId) ?? ""));
    },
    [onPlay],
  );

  // ---- reminders (per profile, announced by Rust a minute before the start) ----

  const [reminders, setReminders] = useState<Reminder[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => {
      api
        .iptvReminders()
        .then((list) => {
          if (alive) setReminders(list);
        })
        .catch(() => undefined);
    };
    load();
    const unlisten = api.onIptvReminders(load);
    return () => {
      alive = false;
      void unlisten.then((fn) => fn());
    };
  }, []);
  const reminderKeys = useMemo(() => new Set(reminders.map((r) => reminderKey(r.channelId, r.start))), [reminders]);

  const toggleReminder = async (channel: Channel, programme: Programme, on: boolean) => {
    try {
      const list = on
        ? await api.iptvReminderSet(reminderOf(channel, programme))
        : await api.iptvReminderRemove(channel.id, programme.start);
      setReminders(list);
      onToast?.(on ? t("reminderSet", { title: programme.title }) : t("reminderRemoved"));
    } catch (err) {
      onErrorRef.current(errorText(t, err));
    }
  };

  const cancelReminder = (reminder: Reminder) => {
    setReminders((list) => list.filter((r) => r !== reminder));
    api.iptvReminderRemove(reminder.channelId, reminder.start).then(setReminders, (err: unknown) => {
      onErrorRef.current(errorText(t, err));
    });
  };

  const playCatchup = (channel: Channel, programme: Programme) => {
    onPlay(catchupToMovie(channel, names.get(channel.sourceId) ?? "", programme));
  };

  // ---- multi-view: 2–4 channels picked here, composed by mpv ----

  const [mosaic, setMosaic] = useState<Channel[]>([]);
  const mosaicIds = useMemo(() => new Set(mosaic.map((c) => c.id)), [mosaic]);
  const toggleMosaic = useCallback((channel: Channel) => {
    setMosaic((current) => {
      if (current.some((c) => c.id === channel.id)) {
        return current.filter((c) => c.id !== channel.id);
      }
      if (current.length >= MULTIVIEW_MAX) {
        onToastRef.current?.(tRef.current("multiviewFull"));
        return current;
      }
      return [...current, channel];
    });
  }, []);
  const watchMosaic = () => {
    if (mosaic.length < 2) return;
    onPlay(multiviewToMovie(mosaic, names.get(mosaic[0].sourceId) ?? ""));
  };

  const favorite = useCallback((channel: Channel, on: boolean) => {
    setItems((list) => list.map((c) => (c.id === channel.id ? { ...c, favorite: on } : c)));
    void api.iptvFavorite(channel.id, on).then(
      () => {
        if (selectionRef.current.type === "favorites" && !on) {
          setItems((list) => list.filter((c) => c.id !== channel.id));
          setTotal((n) => Math.max(0, n - 1));
        }
      },
      (err: unknown) => {
        setItems((list) => list.map((c) => (c.id === channel.id ? { ...c, favorite: !on } : c)));
        onErrorRef.current(errorText(tRef.current, err));
      },
    );
  }, []);

  const refresh = () => {
    api.iptvRefresh(sourceId || null).catch((err) => onErrorRef.current(errorText(t, err)));
  };

  const visibleGroups = useMemo(() => {
    const needle = groupFilter.trim().toLowerCase();
    return needle ? groups.filter((g) => g.name.toLowerCase().includes(needle)) : groups;
  }, [groups, groupFilter]);
  const channelTotal = enabled.reduce((n, s) => n + s.channelCount, 0);
  const groupTotal = groups.length;
  const multiSource = enabled.length > 1 && !sourceId;

  const sideButton = (label: string, active: boolean, onClick: () => void, extra?: string, icon?: ReactNode) => (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "btn-press relative inline-flex h-9 max-w-[240px] shrink-0 items-center gap-2 rounded-pill text-[14px] whitespace-nowrap after:absolute after:-inset-y-0.5 after:inset-x-0",
        icon ? "pl-3.5 pr-4" : "px-4",
        active ? "bg-accent font-semibold text-on-accent" : "bg-surface font-medium text-muted hover:bg-panel hover:text-text",
      )}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {extra ? <span className="shrink-0 text-[12px] opacity-70 tabular">{extra}</span> : null}
    </button>
  );

  const grid = "grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4";

  if (!sources.length) {
    return (
      <div className="page-enter px-page pt-24 pb-16">
        <EmptyState
          large
          icon={<Tv size={24} strokeWidth={1.75} />}
          title={t("iptvNoSources")}
          hint={t("iptvNoSourcesHint")}
          action={{ label: t("iptvAddList"), icon: <Plus size={16} />, onClick: onAddSource ?? onSettings }}
        />
      </div>
    );
  }

  return (
    <div className="page-enter px-page pt-24 pb-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[40px] leading-none font-extrabold tracking-[-0.025em]">{t("liveTv")}</h1>
          <p className="tabular mt-2 text-[14px] text-muted">
            {anyLoading && !ready
              ? t("iptvLoading")
              : `${channelTotal === 1 ? t("iptvChannelsOne") : t("iptvChannels", { n: channelTotal })}, ${groupTotal === 1 ? t("iptvGroupsOne") : t("iptvGroups", { n: groupTotal })}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex items-center">
            <span className="sr-only">{t("searchChannels")}</span>
            <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 text-dim" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchChannels")}
              className="field-own-focus h-10 w-[240px] max-w-full rounded-pill bg-white/6 pr-9 pl-9 text-[13px] text-text outline-none placeholder:text-dim hover:bg-white/8 focus:bg-white/10 focus-visible:ring-2 focus-visible:ring-accent/50"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label={t("close")}
                className="btn-press absolute right-2 grid h-6 w-6 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-text after:absolute after:-inset-2"
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            ) : null}
          </label>
          <SegmentedControl
            label={t("guideLayout")}
            value={layout}
            onChange={setLayout}
            options={[
              { value: "grid", label: t("guideChannels") },
              { value: "guide", label: t("guideTitle") },
            ]}
          />
          {enabled.length > 1 ? (
            <Select
              label={t("iptvSource")}
              value={sourceId}
              onChange={(next) => {
                setSourceId(next);
                setSelection({ type: "all" });
              }}
              variant="pill"
              options={[{ value: "", label: t("iptvAllSources") }, ...enabled.map((s) => ({ value: s.id, label: s.name }))]}
            />
          ) : null}
          <button
            type="button"
            onClick={refresh}
            disabled={anyLoading}
            aria-label={t("iptvRefresh")}
            title={t("iptvRefresh")}
            className="icon-hit grid h-10 w-10 place-items-center rounded-full bg-white/6 text-text hover:bg-white/10 disabled:opacity-60"
          >
            <RefreshCw size={16} className={anyLoading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={onSettings}
            aria-label={t("iptv")}
            title={t("iptv")}
            className="icon-hit grid h-10 w-10 place-items-center rounded-full bg-white/6 text-text hover:bg-white/10"
          >
            <SettingsIcon size={16} />
          </button>
        </div>
      </div>

      {enabled.some((s) => s.error) ? (
        <div className="mb-6 rounded-card bg-danger/12 px-5 py-3 text-[13px] text-danger">
          {enabled
            .filter((s) => s.error)
            .map((s) => `${s.name}: ${s.error}`)
            .join(", ")}
        </div>
      ) : null}

      {spotlight ? (
        <LiveSpotlight
          channel={spotlight}
          epg={epg[spotlight.id]}
          sourceName={multiSource ? names.get(spotlight.sourceId) : undefined}
          onPlay={play}
          onFavorite={(c, on) => void favorite(c, on)}
          multiview={{ active: mosaic.some((c) => c.id === spotlight.id), onToggle: toggleMosaic }}
        />
      ) : null}

      <div>
        <nav aria-label={t("iptvGroupsLabel")} className="mb-6 flex items-center gap-2">
          <div className="flex shrink-0 gap-2">
            {sideButton(t("allChannels"), selection.type === "all", () => setSelection({ type: "all" }), String(channelTotal), <Tv size={16} strokeWidth={1.75} />)}
            {sideButton(t("favorites"), selection.type === "favorites", () => setSelection({ type: "favorites" }), undefined, <Star size={16} strokeWidth={1.75} />)}
            {sideButton(t("recent"), selection.type === "recent", () => setSelection({ type: "recent" }), undefined, <Clock size={16} strokeWidth={1.75} />)}
            {sideButton(
              t("reminders"),
              selection.type === "reminders",
              () => setSelection({ type: "reminders" }),
              reminders.length ? String(reminders.length) : undefined,
              <Bell size={16} strokeWidth={1.75} />,
            )}
          </div>
          {!groups.length && (loading || (anyLoading && !ready)) ? (
            <div className="flex gap-2" aria-hidden>
              {Array.from({ length: 6 }).map((_, i) => (
                <Shimmer key={i} className="h-9 w-24 rounded-pill" delay={i * 60} />
              ))}
            </div>
          ) : groups.length ? (
            <>
              <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-line" />
              {groups.length > 20 ? (
                <input
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  placeholder={t("filterGroups")}
                  aria-label={t("filterGroups")}
                  className="field-own-focus h-9 w-[150px] shrink-0 rounded-pill bg-surface px-4 text-[13px] text-text outline-none placeholder:text-dim focus:bg-panel focus-visible:ring-2 focus-visible:ring-accent/50"
                />
              ) : null}
              <div className="no-scrollbar row-mask flex min-w-0 gap-2 overflow-x-auto">
                {visibleGroups.map((g) => {
                  const active = selection.type === "group" && selection.name === g.name && selection.sourceId === g.sourceId;
                  const label = g.name || t("noGroup");
                  return <Fragment key={`${g.sourceId}:${g.name}`}>{sideButton(
                    multiSource ? `${label}, ${names.get(g.sourceId) ?? ""}` : label,
                    active,
                    () => setSelection({ type: "group", name: g.name, sourceId: g.sourceId }),
                    String(g.count),
                  )}</Fragment>;
                })}
              </div>
            </>
          ) : null}
        </nav>

        <div className="min-w-0">
          {selection.type === "reminders" ? (
            reminders.length ? (
              <ul className="space-y-2">
                {reminders.map((reminder) => (
                  <li
                    key={reminderKey(reminder.channelId, reminder.start)}
                    className="card-depth flex items-center gap-3 rounded-2xl bg-surface p-3 pr-4"
                  >
                    <span className="img-outline grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-white/6 p-1">
                      {reminder.logo ? (
                        <img src={reminder.logo} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
                      ) : (
                        <span className="text-[11px] font-bold text-white/70">{channelInitials(reminder.channelName)}</span>
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{reminder.title}</p>
                      <p className="truncate text-[12px] text-dim">
                        <span className="tabular">{formatWhen(reminder.start, locale)}</span>, {reminder.channelName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => play(reminderChannel(reminder))}
                      aria-label={`${t("watchLive")} ${reminder.channelName}`}
                      title={t("watchLive")}
                      className="btn-play btn-press grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/6 text-text hover:bg-white/12"
                    >
                      <Play size={16} fill="currentColor" />
                    </button>
                    <button
                      type="button"
                      onClick={() => cancelReminder(reminder)}
                      aria-label={`${t("reminderCancel")}: ${reminder.title}`}
                      title={t("reminderCancel")}
                      className="btn-press grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/6 text-muted hover:bg-white/12 hover:text-text"
                    >
                      <X size={16} strokeWidth={1.75} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Bell size={24} strokeWidth={1.75} />} title={t("remindersEmpty")} hint={t("remindersEmptyHint")} />
            )
          ) : (loading || (anyLoading && selection.type === "all" && !query)) && !items.length ? (
            <div className={grid}>
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i}>
                  <Shimmer className="aspect-video rounded-poster" delay={i * 40} />
                  <Shimmer className="mt-2 h-3.5 w-3/4 rounded" delay={i * 40} />
                </div>
              ))}
            </div>
          ) : items.length && layout === "guide" ? (
            <>
              <EpgGuide
                channels={items}
                onPlay={play}
                reminders={reminderKeys}
                onToggleReminder={(channel, programme, on) => void toggleReminder(channel, programme, on)}
                onCatchup={playCatchup}
              />
              {items.length < total ? (
                <LoadMoreButton
                  loading={loading || loadingMore}
                  onLoad={() => void loadChannels(false)}
                  remaining={total - items.length}
                />
              ) : null}
            </>
          ) : items.length ? (
            <>
              <VirtualGrid
                items={items}
                getKey={(channel) => channel.id}
                minItemWidth={200}
                gapX={16}
                gapY={16}
                aspectRatio={16 / 9}
                extraHeight={76}
                onVisibleRangeChange={handleVisibleRange}
                renderItem={(channel, i) => (
                  <div onMouseEnter={() => setSpotlightId(channel.id)} onFocus={() => setSpotlightId(channel.id)}>
                    <ChannelCard
                      channel={channel}
                      epg={epg[channel.id]}
                      onPlay={play}
                      onFavorite={favorite}
                      inMultiview={mosaicIds.has(channel.id)}
                      onToggleMultiview={toggleMosaic}
                      delay={Math.min(i, 24) * 15}
                    />
                  </div>
                )}
              />
              {items.length < total ? (
                <LoadMoreButton
                  loading={loading || loadingMore}
                  onLoad={() => void loadChannels(false)}
                  remaining={total - items.length}
                />
              ) : null}
            </>
          ) : (
            <EmptyState
              title={
                selection.type === "favorites"
                  ? t("noFavoriteChannels")
                  : selection.type === "recent"
                    ? t("noRecentChannels")
                    : anyLoading
                      ? t("iptvLoading")
                      : t("noChannels")
              }
              hint={selection.type === "favorites" ? t("noFavoriteChannelsHint") : undefined}
            />
          )}
        </div>
      </div>

      {mosaic.length ? (
        <div
          role="region"
          aria-label={t("multiview")}
          className="toast-enter fixed bottom-6 left-1/2 z-40 flex w-[min(720px,calc(100vw-48px))] -translate-x-1/2 flex-wrap items-center gap-3 rounded-2xl bg-panel/95 p-3 shadow-[0_16px_40px_rgb(0_0_0_/_0.5),0_0_0_1px_rgb(255_255_255_/_0.08)] backdrop-blur-md"
        >
          <div className="flex min-w-0 items-center gap-2 pl-1">
            <Grid2x2 size={16} className="shrink-0 text-accent" aria-hidden />
            <span className="text-[13px] font-semibold">{t("multiview")}</span>
            <span className="text-[12px] text-dim tabular">
              {mosaic.length}/{MULTIVIEW_MAX}
            </span>
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {mosaic.map((channel) => (
              <span key={channel.id} className="inline-flex h-8 max-w-[180px] items-center gap-1 rounded-pill bg-white/8 pr-1 pl-3 text-[12px]">
                <span className="truncate">{channel.name}</span>
                <button
                  type="button"
                  onClick={() => toggleMosaic(channel)}
                  aria-label={`${t("multiviewRemove")}: ${channel.name}`}
                  className="btn-press relative grid h-6 w-6 shrink-0 place-items-center rounded-full text-dim hover:bg-white/10 hover:text-text after:absolute after:-inset-x-1 after:-inset-y-2"
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              </span>
            ))}
            {mosaic.length < 2 ? <span className="self-center text-[12px] text-dim">{t("multiviewHint")}</span> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Pill size="sm" variant="ghost" onClick={() => setMosaic([])}>
              {t("multiviewClear")}
            </Pill>
            <Pill
              size="sm"
              variant="primary"
              className="btn-play"
              disabled={mosaic.length < 2}
              icon={<Play size={14} fill="currentColor" />}
              onClick={watchMosaic}
            >
              {t("multiviewWatch")}
            </Pill>
          </div>
        </div>
      ) : null}
    </div>
  );
}
