import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../lib/format";

/** Finds the nearest vertically scrollable ancestor, falling back to `window`. */
export function findScrollParent(el: HTMLElement | null): HTMLElement | Window {
  let node = el?.parentElement ?? null;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
      return node;
    }
    node = node.parentElement;
  }
  return window;
}

function readPosterMin(): number {
  if (typeof window === "undefined") return 150;
  const parsed = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--poster-min"));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 150;
}

export function VirtualGrid<T>({
  items,
  getKey,
  renderItem,
  minItemWidth,
  gapX = 16,
  gapY = 16,
  aspectRatio,
  extraHeight = 0,
  overscanRows = 3,
  threshold = 36,
  className,
  ariaBusy,
  trailing,
  onVisibleRangeChange,
}: {
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  /** Minimum track width in px, or `"poster"` to follow `--poster-min`. */
  minItemWidth: number | "poster";
  gapX?: number;
  gapY?: number;
  /** Media box width / height (e.g. `2 / 3` for posters, `16 / 9` for channels). */
  aspectRatio: number;
  /** Fixed pixel height below the media box (title lines, channel footer). */
  extraHeight?: number;
  overscanRows?: number;
  /** Small lists render directly as a plain CSS grid with zero virtualization overhead. */
  threshold?: number;
  className?: string;
  ariaBusy?: boolean;
  /** Optional content placed after the final row (e.g. "loading more" skeletons). */
  trailing?: ReactNode;
  /** Reports the `[start, end)` item indices currently rendered (including overscan). */
  onVisibleRangeChange?: (start: number, end: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [posterMin, setPosterMin] = useState(() => (minItemWidth === "poster" ? readPosterMin() : 0));
  const [width, setWidth] = useState(0);
  const [range, setRange] = useState<{ start: number; end: number }>({ start: 0, end: 8 });
  const virtualize = items.length >= threshold;

  useEffect(() => {
    if (minItemWidth !== "poster") return;
    setPosterMin(readPosterMin());
    const observer = new MutationObserver(() => setPosterMin(readPosterMin()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-poster-size"] });
    return () => observer.disconnect();
  }, [minItemWidth]);

  const resolvedMin = minItemWidth === "poster" ? posterMin : minItemWidth;

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const syncWidth = () => {
      const next = el.clientWidth;
      // Ignore 0 while the parent screen is hidden (e.g. Home behind the active player).
      if (next > 0) setWidth((prev) => (Math.abs(prev - next) >= 1 ? next : prev));
    };
    syncWidth();
    const observer = new ResizeObserver(syncWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [virtualize]);

  const columns = width > 0 ? Math.max(1, Math.floor((width + gapX) / (resolvedMin + gapX))) : 1;
  const itemWidth = width > 0 ? (width - gapX * (columns - 1)) / columns : resolvedMin;
  const rowHeight = itemWidth / aspectRatio + extraHeight;
  const rowStride = rowHeight + gapY;
  const totalRows = Math.ceil(items.length / columns);

  useLayoutEffect(() => {
    if (!virtualize || width <= 0 || totalRows === 0) return;
    const el = containerRef.current;
    if (!el) return;
    const scroller = findScrollParent(el);
    let raf = 0;

    const measure = () => {
      raf = 0;
      const node = containerRef.current;
      if (!node) return;
      const gridRect = node.getBoundingClientRect();
      // Element hidden (display: none): keep the last valid slice.
      if (gridRect.width === 0) return;
      let viewTop = 0;
      let viewHeight = window.innerHeight;
      if (scroller instanceof HTMLElement) {
        const sRect = scroller.getBoundingClientRect();
        viewTop = sRect.top;
        viewHeight = sRect.height;
      }
      const offsetIntoGrid = viewTop - gridRect.top;
      const start = Math.max(0, Math.floor(offsetIntoGrid / rowStride) - overscanRows);
      const end = Math.min(totalRows, Math.max(0, Math.ceil((offsetIntoGrid + viewHeight) / rowStride) + overscanRows));
      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    const schedule = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(measure);
    };

    measure();
    scroller.addEventListener("scroll", schedule, { passive: true });
    let resizeObs: ResizeObserver | null = null;
    if (scroller instanceof HTMLElement) {
      resizeObs = new ResizeObserver(schedule);
      resizeObs.observe(scroller);
    } else {
      window.addEventListener("resize", schedule, { passive: true });
    }
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", schedule);
      resizeObs?.disconnect();
      if (!(scroller instanceof HTMLElement)) {
        window.removeEventListener("resize", schedule);
      }
    };
  }, [virtualize, width, totalRows, rowStride, overscanRows]);

  const activeVirtual = virtualize && width > 0;
  const startRow = activeVirtual ? Math.min(range.start, totalRows) : 0;
  const endRow = activeVirtual ? Math.min(range.end, totalRows) : totalRows;
  const startIdx = activeVirtual ? startRow * columns : 0;
  const endIdx = activeVirtual ? Math.min(items.length, endRow * columns) : items.length;

  const onVisibleRef = useRef(onVisibleRangeChange);
  onVisibleRef.current = onVisibleRangeChange;
  const lastReported = useRef<{ start: number; end: number } | null>(null);
  useEffect(() => {
    if (!onVisibleRef.current) return;
    if (lastReported.current?.start === startIdx && lastReported.current?.end === endIdx) return;
    lastReported.current = { start: startIdx, end: endIdx };
    onVisibleRef.current(startIdx, endIdx);
  }, [startIdx, endIdx]);

  if (!activeVirtual) {
    return (
      <div
        ref={containerRef}
        className={cn("grid", className)}
        aria-busy={ariaBusy}
        style={{
          gridTemplateColumns:
            minItemWidth === "poster"
              ? "repeat(auto-fill, minmax(var(--poster-min), 1fr))"
              : `repeat(auto-fill, minmax(${minItemWidth}px, 1fr))`,
          columnGap: gapX,
          rowGap: gapY,
        }}
      >
        {items.map((item, index) => (
          <Fragment key={getKey(item, index)}>{renderItem(item, index)}</Fragment>
        ))}
        {trailing}
      </div>
    );
  }

  if (startIdx >= endIdx) {
    const totalHeight = totalRows > 0 ? totalRows * rowHeight + (totalRows - 1) * gapY : 0;
    return <div ref={containerRef} className={className} aria-busy={ariaBusy} style={{ height: totalHeight }} />;
  }

  const paddingTop = startRow * rowStride;
  const paddingBottom = Math.max(0, (totalRows - endRow) * rowStride);

  return (
    <div
      ref={containerRef}
      className={cn("grid", className)}
      aria-busy={ariaBusy}
      style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        columnGap: gapX,
        rowGap: gapY,
        paddingTop: paddingTop > 0 ? paddingTop : undefined,
        paddingBottom: paddingBottom > 0 ? paddingBottom : undefined,
      }}
    >
      {items.slice(startIdx, endIdx).map((item, offset) => {
        const index = startIdx + offset;
        return <Fragment key={getKey(item, index)}>{renderItem(item, index)}</Fragment>;
      })}
      {endRow >= totalRows ? trailing : null}
    </div>
  );
}
