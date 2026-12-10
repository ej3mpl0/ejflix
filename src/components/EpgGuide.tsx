import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bell, History } from "lucide-react";
import type { Channel, Programme } from "../lib/types";
import { api } from "../lib/api";
import { canCatchup, channelInitials, formatTime, reminderKey } from "../lib/iptv";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { ProgrammeDialog } from "./ProgrammeDialog";
import { findScrollParent } from "./VirtualGrid";

const HOUR_PX = 280;
const SPAN_HOURS = 6;
/** How far back the guide goes when a channel on screen has catch-up. */
const CATCHUP_HOURS = 24;
const ROW_H = 60;
const NAME_W = 190;
const MAX_CHANNELS = 500;
const ROW_OVERSCAN = 6;

const EpgChannelRow = memo(function EpgChannelRow({
  channel,
  allProgrammes,
  origin,
  end,
  liveOrigin,
  now,
  locale,
  reminders,
  onPlay,
  onOpenProgramme,
}: {
  channel: Channel;
  allProgrammes: Programme[] | undefined;
  origin: number;
  end: number;
  liveOrigin: number;
  now: number;
  locale: string;
  reminders: Set<string>;
  onPlay: (channel: Channel) => void;
  onOpenProgramme: (channel: Channel, programme: Programme) => void;
}) {
  const { t } = useI18n();
  const x = (seconds: number) => ((seconds - origin) / 3600) * HOUR_PX;
  const programmes = useMemo(
    () => (allProgrammes ? allProgrammes.filter((p) => p.stop > origin && p.start < end) : []),
    [allProgrammes, origin, end],
  );

  return (
    <div className="flex" style={{ height: ROW_H }}>
      <button
        type="button"
        onClick={() => onPlay(channel)}
        className="sticky left-0 z-10 flex shrink-0 items-center gap-3 bg-base px-3 text-left transition-colors duration-150 hover:bg-surface"
        style={{ width: NAME_W }}
        title={
          (channel.catchupDays ?? 0) > 0
            ? `${channel.name} · ${t("catchupDays", { n: channel.catchupDays ?? 0 })}`
            : channel.name
        }
      >
        <span className="img-outline grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-panel p-1">
          {channel.logo ? (
            <img src={channel.logo} alt="" loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-[11px] font-bold text-white/70">{channelInitials(channel.name)}</span>
          )}
        </span>
        <span className="min-w-0 truncate text-[14px] font-semibold">{channel.name}</span>
        {(channel.catchupDays ?? 0) > 0 ? <History size={16} strokeWidth={1.75} className="ml-auto shrink-0 text-dim" aria-hidden /> : null}
      </button>
      <div className="relative flex-1">
        {allProgrammes && !programmes.length ? (
          <span
            className="absolute inset-y-0 flex items-center text-[12px] text-dim"
            style={{ left: x(liveOrigin) + 12 }}
          >
            {t("guideNoData")}
          </span>
        ) : null}
        {programmes.map((p) => {
          const left = Math.max(0, x(p.start));
          const width = Math.max(4, x(Math.min(p.stop, end)) - left - 2);
          const live = p.start <= now && now < p.stop;
          const past = p.stop <= now;
          const archived = past && canCatchup(channel, p);
          const reminded = reminders.has(reminderKey(channel.id, p.start));
          const status = archived ? t("catchupAvailable") : reminded ? t("reminderHasOne") : "";
          const startLabel = formatTime(p.start, locale);
          const stopLabel = formatTime(p.stop, locale);
          return (
            <button
              key={`${p.start}:${p.title}`}
              type="button"
              onClick={() => (live ? onPlay(channel) : onOpenProgramme(channel, p))}
              title={`${startLabel}–${stopLabel} · ${p.title}${status ? ` · ${status}` : ""}${p.desc ? `\n${p.desc}` : ""}`}
              className={cn(
                "absolute top-1.5 bottom-1.5 overflow-hidden rounded-lg px-2.5 text-left transition-[background-color,opacity] duration-150",
                live
                  ? "bg-panel hover:bg-line"
                  : past && !archived
                    ? "bg-surface opacity-50 hover:opacity-80"
                    : "bg-surface hover:bg-panel",
              )}
              style={{ left: left + 1, width }}
            >
              <span className="flex items-center gap-1.5">
                {archived ? <History size={14} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden /> : null}
                {reminded ? <Bell size={14} strokeWidth={1.75} className="shrink-0 fill-current text-accent" aria-hidden /> : null}
                <span className="block truncate text-[13px] font-semibold text-text">{p.title}</span>
              </span>
              <span className="block truncate text-[11px] text-dim tabular">
                {startLabel} – {stopLabel}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

/**
 * Programme guide: the channels on screen (those with a guide) against a six-hour
 * timeline that starts half an hour ago, with a line on "now". When a channel has
 * catch-up the timeline also reaches a day back (scrolled to "now" on open), and its
 * past programmes can be played again. A click on the programme on air or on a channel
 * plays that channel; any other programme opens its details (reminder, catch-up).
 */
export function EpgGuide({
  channels,
  onPlay,
  reminders,
  onToggleReminder,
  onCatchup,
}: {
  channels: Channel[];
  onPlay: (channel: Channel) => void;
  /** `reminderKey`s of the programmes with a reminder. */
  reminders: Set<string>;
  onToggleReminder: (channel: Channel, programme: Programme, on: boolean) => void;
  onCatchup: (channel: Channel, programme: Programme) => void;
}) {
  const { t, locale } = useI18n();
  const withGuide = useMemo(() => channels.filter((c) => c.epg).slice(0, MAX_CHANNELS), [channels]);
  const [guide, setGuide] = useState<Record<string, Programme[]>>({});
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [open, setOpen] = useState<{ channel: Channel; programme: Programme } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [rowRange, setRowRange] = useState<{ start: number; end: number }>({ start: 0, end: 24 });
  const guideRef = useRef(guide);
  guideRef.current = guide;
  const inFlight = useRef<Set<string>>(new Set());
  const hasCatchup = useMemo(() => withGuide.some((c) => (c.catchupDays ?? 0) > 0), [withGuide]);
  // "Now" origin: the last half hour boundary before "now - 30 min". It follows the
  // clock, so a guide left open does not watch "now" slide off its end. With catch-up the
  // timeline starts a day before the first one (fixed, so the past does not shift while
  // browsing it) and opens scrolled to "now".
  const liveOrigin = Math.floor((now - 1800) / 1800) * 1800;
  const firstOrigin = useMemo(() => Math.floor((Date.now() / 1000 - 1800) / 1800) * 1800, []);
  const origin = hasCatchup ? firstOrigin - CATCHUP_HOURS * 3600 : liveOrigin;
  const end = liveOrigin + SPAN_HOURS * 3600;
  const x = (seconds: number) => ((seconds - origin) / 3600) * HOUR_PX;

  const hours = useMemo(
    () => Array.from({ length: Math.round((end - origin) / 1800) }, (_, i) => origin + i * 1800),
    [origin, end],
  );

  const openProgramme = useCallback((channel: Channel, programme: Programme) => {
    setOpen({ channel, programme });
  }, []);

  useEffect(() => {
    const handle = window.setInterval(() => setNow(Date.now() / 1000), 30_000);
    return () => window.clearInterval(handle);
  }, []);

  // Opens on "now" (the catch-up day sits to the left, reached by scrolling back).
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = ((liveOrigin - origin) / 3600) * HOUR_PX;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCatchup]);

  // Virtualize vertical rows against the page scroll container so large playlists stay fluid.
  useLayoutEffect(() => {
    const el = rowsRef.current;
    if (!el || !withGuide.length) return;
    const parent = findScrollParent(el);
    let raf = 0;

    const measure = () => {
      raf = 0;
      const node = rowsRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (rect.width === 0) return;
      let viewTop = 0;
      let viewHeight = window.innerHeight;
      if (parent instanceof HTMLElement) {
        const pRect = parent.getBoundingClientRect();
        viewTop = pRect.top;
        viewHeight = pRect.height;
      }
      const offset = viewTop - rect.top;
      const start = Math.max(0, Math.floor(offset / ROW_H) - ROW_OVERSCAN);
      const end = Math.min(withGuide.length, Math.max(0, Math.ceil((offset + viewHeight) / ROW_H) + ROW_OVERSCAN));
      setRowRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    const schedule = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(measure);
    };

    measure();
    parent.addEventListener("scroll", schedule, { passive: true });
    let resizeObs: ResizeObserver | null = null;
    if (parent instanceof HTMLElement) {
      resizeObs = new ResizeObserver(schedule);
      resizeObs.observe(parent);
    } else {
      window.addEventListener("resize", schedule, { passive: true });
    }
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      parent.removeEventListener("scroll", schedule);
      resizeObs?.disconnect();
      if (!(parent instanceof HTMLElement)) {
        window.removeEventListener("resize", schedule);
      }
    };
  }, [withGuide.length]);

  const startRow = Math.min(rowRange.start, withGuide.length);
  const endRow = Math.min(rowRange.end, withGuide.length);
  const visibleChannels = useMemo(() => withGuide.slice(startRow, endRow), [withGuide, startRow, endRow]);

  // Fetch the guide only for visible (and overscan) channels, caching results in state.
  useEffect(() => {
    let alive = true;
    const missing = visibleChannels.filter((c) => !guideRef.current[c.id] && !inFlight.current.has(c.id));
    if (!missing.length) return;
    missing.forEach((c) => inFlight.current.add(c.id));
    void (async () => {
      try {
        for (let i = 0; i < missing.length; i += 6) {
          const batch = missing.slice(i, i + 6);
          const results = await Promise.all(batch.map((c) => api.iptvEpgChannel(c.id).catch(() => [] as Programme[])));
          batch.forEach((c) => inFlight.current.delete(c.id));
          if (!alive) return;
          setGuide((current) => {
            const next = { ...current };
            batch.forEach((c, k) => (next[c.id] = results[k]));
            return next;
          });
        }
      } finally {
        missing.forEach((c) => inFlight.current.delete(c.id));
      }
    })();
    return () => {
      alive = false;
    };
  }, [visibleChannels]);

  if (!withGuide.length) {
    return <p className="rounded-card bg-surface px-6 py-10 text-center text-[14px] text-muted">{t("guideEmpty")}</p>;
  }

  const topSpacer = startRow * ROW_H;
  const bottomSpacer = Math.max(0, (withGuide.length - endRow) * ROW_H);

  return (
    <>
      <div ref={scroller} className="overflow-x-auto">
        <div className="relative" style={{ width: NAME_W + ((end - origin) / 3600) * HOUR_PX }}>
          {/* Time ruler */}
          <div className="sticky top-0 z-20 flex h-9 bg-base">
            <div className="sticky left-0 z-10 shrink-0 bg-base" style={{ width: NAME_W }} />
            <div className="relative flex-1">
              {hours.map((h) => (
                <span
                  key={h}
                  className="absolute top-0 flex h-full items-center pl-1 text-[13px] text-muted tabular"
                  style={{ left: x(h) }}
                >
                  {formatTime(h, locale)}
                </span>
              ))}
            </div>
          </div>
          {/* "Now" line */}
          {now > origin && now < end ? (
            <div
              className="pointer-events-none absolute top-7 bottom-0 z-10 w-0.5 bg-live before:absolute before:-top-1 before:-left-[4px] before:h-2.5 before:w-2.5 before:rounded-full before:bg-live"
              style={{ left: NAME_W + x(now) }}
              aria-hidden
            />
          ) : null}
          <div ref={rowsRef}>
            {topSpacer > 0 ? <div style={{ height: topSpacer }} aria-hidden /> : null}
            {visibleChannels.map((channel) => (
              <EpgChannelRow
                key={channel.id}
                channel={channel}
                allProgrammes={guide[channel.id]}
                origin={origin}
                end={end}
                liveOrigin={liveOrigin}
                now={now}
                locale={locale}
                reminders={reminders}
                onPlay={onPlay}
                onOpenProgramme={openProgramme}
              />
            ))}
            {bottomSpacer > 0 ? <div style={{ height: bottomSpacer }} aria-hidden /> : null}
          </div>
        </div>
      </div>
      {open ? (
        <ProgrammeDialog
          channel={open.channel}
          programme={open.programme}
          reminded={reminders.has(reminderKey(open.channel.id, open.programme.start))}
          onToggleReminder={(on) => onToggleReminder(open.channel, open.programme, on)}
          onPlayLive={() => {
            setOpen(null);
            onPlay(open.channel);
          }}
          onCatchup={() => {
            setOpen(null);
            onCatchup(open.channel, open.programme);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
