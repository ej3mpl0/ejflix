import { useEffect, useRef, useState } from "react";
import { Info, Pause, Play } from "lucide-react";
import type { Movie } from "../lib/types";
import { cn, formatRuntime } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { Pill } from "./Pill";
import { FavoriteButton } from "./FavoriteButton";
import { QualityBadges } from "./QualityBadge";
import { TrailerBackdrop, TrailerMuteButton, type TrailerPhase } from "./TrailerBackdrop";
import { useTrailerGate, useTrailerUrl } from "../lib/trailer-autoplay";
import { useSettings } from "../lib/settings-context";
import { useReducedMotion } from "../lib/motion";
import { useLocalizedInfo } from "../lib/localized";
import { metahubLogoUrl } from "../lib/addons";
import { TitleLogo } from "./TitleLogo";

const AUTO_ADVANCE_MS = 8000;
const DRAG_THRESHOLD = 60;
const FADE_MS = 700;
/** The actions of a slide that just came in by itself are still fading in: a click this soon was aimed at the one before. */
const CLICK_GUARD_MS = 600;

/**
 * Full-bleed hero carousel (Nuvio style): cross-fading backdrops with scroll parallax,
 * logo or title, meta line, actions and stretchy page dots. Auto-advances every 8 s
 * unless paused, focused by keyboard or gamepad, the mouse is on its buttons or dots,
 * hidden or the user prefers reduced motion. After a few seconds on a slide its trailer
 * (when it has one) plays muted behind it, holding the rotation until it ends.
 */
export function HeroCarousel({
  items,
  onPlay,
  onDetails,
}: {
  items: Movie[];
  onPlay: (movie: Movie) => void;
  onDetails: (movie: Movie) => void;
}) {
  const { t } = useI18n();
  /**
   * The title on screen, and where it sat: Home rebuilds the list when it refetches, and the
   * carousel stays on that title (or on its old position when the new list lost it).
   */
  const [at, setAt] = useState<{ id: string | null; index: number }>(() => ({ id: items[0]?.id ?? null, index: 0 }));
  const [previous, setPrevious] = useState<Movie | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  /** Keyboard or gamepad focus inside the hero pauses it (WCAG 2.2.2), and so does the pause button. */
  const [focused, setFocused] = useState(false);
  const [paused, setPaused] = useState(false);
  /**
   * The mouse is on the actions or the dots, so what it is about to click stays put. The rest
   * of the hero does not count: it fills most of the screen and the mouse rests there.
   */
  const [aiming, setAiming] = useState(false);
  const held = focused || paused || aiming;
  const dragStart = useRef<number | null>(null);
  const dragged = useRef(false);
  /** When the last slide came in by itself (timer or trailer over), for CLICK_GUARD_MS. */
  const autoAt = useRef(Number.NEGATIVE_INFINITY);
  const root = useRef<HTMLElement>(null);
  const parallax = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const count = items.length;
  const byId = at.id ? items.findIndex((item) => item.id === at.id) : -1;
  const safeIndex = byId >= 0 ? byId : count ? at.index % count : 0;
  const current = items[safeIndex];
  const { settings } = useSettings();
  const gate = useTrailerGate();
  const trailer = useTrailerUrl(current, gate.hero && settings.appearance.autoplayTrailers && !reduced);
  const localized = useLocalizedInfo(current);
  const overview = localized?.overview ?? current?.overview ?? null;
  const [trailerPhase, setTrailerPhase] = useState<TrailerPhase>("idle");
  const [muted, setMuted] = useState(true);
  const trailerBusy = trailerPhase === "loading" || trailerPhase === "playing";

  const goTo = (target: number, delta: 1 | -1 = target > safeIndex ? 1 : -1) => {
    if (target === safeIndex || count < 2) return;
    setPrevious(items[safeIndex]);
    setDir(delta);
    setAt({ id: items[target].id, index: target });
  };

  const go = (delta: 1 | -1) => goTo((safeIndex + delta + count) % count, delta);

  const autoAdvance = () => {
    autoAt.current = performance.now();
    go(1);
  };
  // The timer calls the latest one: the list it reads may have been rebuilt since it started.
  const autoAdvanceRef = useRef(autoAdvance);
  autoAdvanceRef.current = autoAdvance;

  // Direct element parallax on scroll (avoids setting an inherited CSS var on the whole app).
  useEffect(() => {
    const scroller = root.current?.closest<HTMLElement>("[data-scroll-root]");
    const layer = parallax.current;
    if (!scroller || !layer) return;
    let last = -1;
    const sync = () => {
      const y = Math.min(scroller.scrollTop, 900);
      if (y === last) return;
      last = y;
      layer.style.transform = y > 0 ? `translate3d(0, ${y * 0.3}px, 0)` : "";
    };
    sync();
    scroller.addEventListener("scroll", sync, { passive: true });
    return () => scroller.removeEventListener("scroll", sync);
  }, []);

  // Drop the outgoing backdrop once the cross-fade is over.
  useEffect(() => {
    if (!previous) return;
    const handle = window.setTimeout(() => setPrevious(null), FADE_MS);
    return () => window.clearTimeout(handle);
  }, [previous]);

  // safeIndex restarts the 8 s after every change of slide, whoever made it.
  useEffect(() => {
    if (count < 2 || held || trailerBusy || reduced) return;
    const handle = window.setInterval(() => {
      // Also still while Home sits invisible behind the player or the first-run setup, and mid-drag.
      if (document.hidden || dragStart.current != null) return;
      if (root.current && getComputedStyle(root.current).visibility === "hidden") return;
      autoAdvanceRef.current();
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(handle);
  }, [count, held, trailerBusy, reduced, safeIndex]);

  if (!current) return null;

  const endDrag = () => {
    dragStart.current = null;
  };

  const resume = current.playbackPositionTicks > 10_000_000 * 30;
  const typeLabel = current.kind === "Series" ? t("seriesOne") : current.kind === "Episode" ? t("episode") : t("movie");
  const meta = [typeLabel, current.genres[0] ?? null, current.year ? String(current.year) : null].filter(Boolean);
  const runtime = formatRuntime(current.runtimeTicks);

  return (
    <section
      ref={root}
      className="relative h-[min(78vh,720px)] min-h-[min(480px,70vh)] w-full overflow-hidden rounded-b-[var(--radius-hero)] bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
      tabIndex={0}
      aria-roledescription="carousel"
      aria-label={t("featured")}
      onFocus={(e) => {
        // Focus from a click leaves the rotation alone. The gamepad focuses from script,
        // which :focus-visible does not count after a click, so its input mode does.
        const byKeys = e.currentTarget.matches(":focus-visible, :has(:focus-visible)");
        if (byKeys || document.documentElement.dataset.input === "pad") setFocused(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      onKeyDown={(e) => {
        // Keys pressed in here: the hero is being used from the keyboard now, however the focus got in.
        setFocused(true);
        // Only on the carousel itself or its dots: on the action buttons the arrows move focus.
        const own = e.target === e.currentTarget || (e.target as HTMLElement).closest("[data-hero-dots]");
        if (!own || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
        e.preventDefault();
        go(e.key === "ArrowRight" ? 1 : -1);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        dragStart.current = e.clientX;
        dragged.current = false;
      }}
      onPointerMove={(e) => {
        if (dragStart.current == null) return;
        // The button came up where the hero never saw it (outside the window): no drag any more.
        if (!e.buttons) {
          endDrag();
          return;
        }
        const dx = e.clientX - dragStart.current;
        if (Math.abs(dx) >= DRAG_THRESHOLD) {
          dragStart.current = null;
          dragged.current = true;
          go(dx < 0 ? 1 : -1);
        }
      }}
      // The backdrop and the logo are images: a native drag of one would take the pointer
      // away (pointercancel) before the swipe got anywhere.
      onDragStart={(e) => e.preventDefault()}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => {
        endDrag();
        setAiming(false);
      }}
      onClickCapture={(e) => {
        // A drag is not a click, and neither is one on the actions of a slide that just came
        // in under the pointer (they are still fading in: it was aimed at the one before).
        const early = performance.now() - autoAt.current < CLICK_GUARD_MS && (e.target as Element).closest("[data-hero-actions]");
        if (dragged.current || early) {
          e.stopPropagation();
          dragged.current = false;
        }
      }}
    >
      {/* Backdrops: the wrapper carries the scroll parallax, each image its own fade. */}
      <div ref={parallax} className="absolute inset-0 will-change-transform">
        {previous?.backdropUrl ? (
          <img
            key={`prev-${previous.id}`}
            src={previous.backdropUrl}
            alt=""
            className="absolute inset-0 h-full w-full scale-[1.14] object-cover"
          />
        ) : null}
        {current.backdropUrl ? (
          <img
            key={current.id}
            src={current.backdropUrl}
            alt=""
            className={cn("hero-in absolute inset-0 h-full w-full object-cover", reduced && "!animate-none")}
            style={{ ["--hero-dx" as string]: dir > 0 ? "3%" : "-3%" }}
          />
        ) : null}
        <TrailerBackdrop
          key={`trailer-${current.id}`}
          url={trailer}
          active={gate.hero}
          muted={muted}
          onPhase={(phase) => {
            setTrailerPhase(phase);
            // Played to the end: on to the next slide instead of sitting on its last frame.
            // Unless something holds the rotation: then the backdrop comes back and waits.
            if (phase === "ended" && !held) autoAdvance();
          }}
        />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-base)_2%,transparent)_0%,color-mix(in_oklab,var(--color-base)_12%,transparent)_40%,color-mix(in_oklab,var(--color-base)_34%,transparent)_70%,color-mix(in_oklab,var(--color-base)_78%,transparent)_100%)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[220px] bg-gradient-to-t from-base to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[66%] bg-[linear-gradient(90deg,var(--color-base)_4%,color-mix(in_oklab,var(--color-base)_80%,transparent)_45%,transparent_100%)]" />

      <div key={current.id} className="absolute bottom-16 left-page max-w-[min(640px,60%)]">
        <TitleLogo
          name={current.name}
          urls={[
            localized?.logo,
            current.logoUrl,
            metahubLogoUrl(current.external?.imdb ?? current.providerIds?.Imdb),
          ]}
          imgClassName="enter mb-5 max-h-[112px] max-w-[min(420px,68%)] object-contain object-left drop-shadow-[0_4px_16px_rgb(0_0_0_/_0.5)]"
          headingClassName="enter mb-5 text-[clamp(40px,6vw,72px)] leading-[0.98] font-extrabold tracking-[-0.03em] [text-wrap:balance]"
        />
        {/* Spacing, not separator dots: the dot belongs to what is live. */}
        <div className="enter enter-d1 tabular mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] font-medium text-text/80">
          {meta.map((part, i) => (
            <span key={`${part}-${i}`}>{part}</span>
          ))}
          {runtime ? <span className="tabular">{runtime}</span> : null}
          {current.communityRating ? (
            <span className="text-star tabular">★ {current.communityRating.toFixed(1)}</span>
          ) : null}
          <QualityBadges badges={current.badges.slice(0, 3)} className="ml-1" />
        </div>
        {overview ? (
          <p className="enter enter-d2 mb-6 line-clamp-3 max-w-[46ch] text-[15px] font-normal leading-[1.6] tracking-normal text-white/75">
            {overview}
          </p>
        ) : null}
        <div
          className="enter enter-d3 flex flex-wrap items-center gap-3"
          data-hero-actions
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") setAiming(true);
          }}
          onPointerLeave={() => setAiming(false)}
        >
          <Pill variant="primary" pill size="lg" className="btn-play" icon={<Play size={20} fill="currentColor" />} onClick={() => onPlay(current)}>
            {resume ? t("resume") : t("play")}
          </Pill>
          <Pill variant="tonal" pill size="lg" className="backdrop-blur-md" icon={<Info size={20} strokeWidth={1.75} />} onClick={() => onDetails(current)}>
            {t("viewDetails")}
          </Pill>
          {current.external ? null : <FavoriteButton movie={current} pill className="h-12 pr-7 pl-6 text-[15px] backdrop-blur-md" />}
        </div>
      </div>

      {count > 1 || trailerPhase === "playing" ? (
        <div
          className="absolute right-page bottom-14 flex items-center gap-0.5"
          data-hero-dots
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") setAiming(true);
          }}
          onPointerLeave={() => setAiming(false)}
        >
          {trailerPhase === "playing" ? (
            <TrailerMuteButton muted={muted} onToggle={() => setMuted((v) => !v)} className="mr-2" />
          ) : null}
          {reduced || count < 2 ? null : (
            // Always in sight: it is the one way to stop the rotation with a mouse or a finger.
            <button
              type="button"
              onClick={() => setPaused((v) => !v)}
              aria-label={paused ? t("playSlides") : t("pauseSlides")}
              aria-pressed={paused}
              className="btn-press relative mr-1.5 grid h-8 w-8 place-items-center rounded-full bg-black/40 text-white/80 opacity-75 transition-[opacity,transform,background-color,color] duration-150 hover:bg-black/60 hover:text-white hover:opacity-100 focus-visible:opacity-100 data-[paused=true]:opacity-100 after:absolute after:top-1/2 after:left-1/2 after:h-10 after:w-10 after:-translate-x-1/2 after:-translate-y-1/2"
              data-paused={paused}
            >
              <span className="relative grid h-3.5 w-3.5 place-items-center">
                <Play size={14} fill="currentColor" className={`icon-swap absolute translate-x-px ${paused ? "icon-swap-on" : "icon-swap-off"}`} />
                <Pause size={14} fill="currentColor" className={`icon-swap absolute ${paused ? "icon-swap-off" : "icon-swap-on"}`} />
              </span>
            </button>
          )}
          {count < 2 ? null : items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              aria-current={i === safeIndex ? "true" : undefined}
              aria-label={t("slide", { n: i + 1 })}
              onClick={() => goTo(i)}
              className="grid h-10 w-6 place-items-center"
            >
              <span
                className={cn(
                  "block h-1.5 w-1.5 rounded-full transition-[background-color,box-shadow] duration-[var(--duration-normal)] ease-std",
                  i === safeIndex ? "bg-live shadow-[0_0_12px_rgb(242_35_47_/_0.7)]" : "bg-white/30 hover:bg-white/70",
                )}
              />
            </button>
          ))}
          {count < 2 ? null : (
            <span className="ml-2 text-[12px] text-muted tabular">{t("slideOf", { n: safeIndex + 1, total: count })}</span>
          )}
        </div>
      ) : null}
    </section>
  );
}
