import { Fragment, type ReactNode } from "react";
import type { Movie } from "../lib/types";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { originOfEvent } from "../lib/people";

/**
 * Crew, studios and the technical line-up of the file. `aside` is the narrow column
 * beside the synopsis, where the two-column list would not fit. With `onPerson`, the
 * directors open their page.
 */
export function ProductionInfo({
  movie,
  aside = false,
  onPerson,
}: {
  movie: Movie;
  aside?: boolean;
  onPerson?: (name: string, origin: { x: number; y: number } | null) => void;
}) {
  const { t } = useI18n();
  const directors: ReactNode =
    onPerson && movie.directors.length
      ? movie.directors.map((name, i) => (
          <Fragment key={name}>
            {i > 0 ? ", " : null}
            <button
              type="button"
              onClick={(e) => onPerson(name, originOfEvent(e))}
              aria-label={`${name}: ${t("personOpen")}`}
              className="text-left underline decoration-white/25 underline-offset-[3px] transition-colors duration-150 hover:decoration-text"
            >
              {name}
            </button>
          </Fragment>
        ))
      : movie.directors.join(", ");
  const rows: { label: string; value: ReactNode }[] = [
    { label: t("genres"), value: movie.genres.join(", ") },
    { label: t("director"), value: directors },
    { label: t("writers"), value: movie.writers.join(", ") },
    { label: t("studios"), value: movie.studios.join(", ") },
    { label: t("video"), value: movie.videoLabel ?? "" },
    { label: t("audio"), value: movie.audioLabel ?? "" },
    { label: t("subtitles"), value: movie.subtitleLabels.join(", ") },
  ].filter((row) => row.value);
  if (!rows.length) return null;

  return (
    <section>
      <h2 className={aside ? "mb-3 text-[16px] font-semibold tracking-[-0.02em] text-white/95" : "mb-4 text-[20px] font-semibold tracking-[-0.02em] text-white/95"}>{t("production")}</h2>
      <dl className={cn("grid gap-x-8 gap-y-3 text-[13px] font-normal tracking-normal", !aside && "md:grid-cols-2")}>
        {rows.map((row) => (
          <div key={row.label} className="flex gap-3">
            <dt className={cn("shrink-0 text-white/55", aside ? "w-20" : "w-24")}>{row.label}</dt>
            <dd className="min-w-0 text-text">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
