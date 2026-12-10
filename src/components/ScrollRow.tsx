import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";

/**
 * Horizontal strip without a scrollbar (cast, chapters, seasons) plus small arrows at the
 * ends while there is more to see, so a mouse without Shift+wheel can still get there.
 */
export function ScrollRow({
  children,
  className,
  gap = "gap-4",
  arrowClass,
  headroom = "md",
  ...aria
}: {
  children: ReactNode;
  /** Classes of the scroller (padding, snapping). */
  className?: string;
  gap?: string;
  /** Vertical placement override for the left/right arrows (defaults to centered). */
  arrowClass?: string;
  /** Top headroom inside the scroll box so hover scales/rings never clip ("lg" for PosterCard rows). */
  headroom?: "md" | "lg";
  role?: string;
  "aria-label"?: string;
}) {
  const { t } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const start = el.scrollLeft <= 2;
    const end = el.scrollLeft >= max - 2;
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  const scheduleMeasure = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      measure();
    });
  }, [measure]);

  useEffect(() => {
    measure();
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [measure, scheduleMeasure]);

  const scrollBy = (dir: -1 | 1) => {
    const el = scroller.current;
    el?.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  const arrow = (dir: -1 | 1, hidden: boolean) => (
    <button
      type="button"
      aria-label={dir < 0 ? t("previous") : t("next")}
      tabIndex={-1}
      onClick={() => scrollBy(dir)}
      className={cn(
        "btn-press absolute z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/70 text-white shadow-[0_6px_18px_rgb(0_0_0_/_0.5),0_0_0_1px_oklch(1_0_0_/_0.15)] backdrop-blur-md transition-[opacity,transform,background-color] duration-150 hover:bg-black/85",
        arrowClass ?? "top-1/2",
        dir < 0 ? "-left-3" : "-right-3",
        hidden ? "pointer-events-none opacity-0" : "opacity-0 group-hover/strip:opacity-100",
      )}
    >
      {dir < 0 ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
    </button>
  );

  return (
    <div className="group/strip relative">
      {/* Negative margin + matching padding gives hover scales, rings and focus outlines headroom inside overflow-x-auto. */}
      <div
        ref={scroller}
        onScroll={scheduleMeasure}
        className={cn(
          "no-scrollbar -mx-3 flex overflow-x-auto px-3 scroll-px-3",
          headroom === "lg" ? "-mt-4 pt-4" : "-mt-2.5 pt-2.5",
          gap,
          !edges.end && "row-mask",
          className,
        )}
        {...aria}
      >
        {children}
      </div>
      {arrow(-1, edges.start)}
      {arrow(1, edges.end)}
    </div>
  );
}
