import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Film, RotateCcw, Search, Tv, UserRound } from "lucide-react";
import type { Movie, PersonCredit, PersonProfile } from "../lib/types";
import type { DetailsRoute } from "../lib/view-stack";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { useBackNavigation } from "../lib/use-back";
import { useDominantColor } from "../lib/dominant-color";
import { useSettings } from "../lib/settings-context";
import {
  ageBetween,
  careerSpan,
  creditBackdrop,
  creditLogo,
  creditToMovie,
  isUpcoming,
  knownFor,
  largePhoto,
} from "../lib/people";
import { Chip } from "../components/Chip";
import { EmptyState } from "../components/EmptyState";
import { PosterCard } from "../components/PosterCard";
import { VirtualGrid } from "../components/VirtualGrid";
import { ScrollRow } from "../components/ScrollRow";
import { Shimmer } from "../components/Shimmer";

type Filter = "all" | "movie" | "series" | "directed";
type Sort = "recent" | "fame";

const NOT_FOUND = "err:personNotFound";

/** Names compared the way people read them: no case, no accents. */
function sameName(a: string, b: string): boolean {
  const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
  return norm(a) === norm(b);
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

/**
 * The page of someone in a cast: their portrait over the backdrop of what they are best
 * known for, a few lines of their life, and everything they made as posters that open
 * like any other title. What the server has of theirs comes first.
 */
export function PersonPage({
  route,
  top,
  hasServer,
  onScrolled,
  onBack,
  onOpen,
  onPlay,
  onSearch,
}: {
  route: DetailsRoute;
  top: boolean;
  hasServer: boolean;
  onScrolled?: (scrolled: boolean) => void;
  onBack: () => void;
  onOpen: (movie: Movie) => void;
  onPlay: (movie: Movie) => void;
  /** Search the app for the name (when nothing is known about them). */
  onSearch: (query: string) => void;
}) {
  const { t, locale } = useI18n();
  const { settings } = useSettings();
  const person = route.person!;
  const [profile, setProfile] = useState<PersonProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [library, setLibrary] = useState<Movie[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [expanded, setExpanded] = useState(false);
  /** Pictures that failed to load; the next source (or the initials) takes over. */
  const [badPhotos, setBadPhotos] = useState<string[]>([]);
  const [badBackdrop, setBadBackdrop] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useBackNavigation(top && !route.leaving ? onBack : null);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .personProfile({ name: person.name, lang: locale, from: person.fromImdb })
      .then((found) => {
        if (alive) setProfile(found);
      })
      .catch((err) => {
        if (alive) setError(String(err) === NOT_FOUND ? NOT_FOUND : errorText(t, err));
      });
    return () => {
      alive = false;
    };
  }, [person.name, person.fromImdb, locale, reload]);

  // What the server has of theirs: by id when the name came from it, else by name.
  useEffect(() => {
    if (!hasServer) return;
    let alive = true;
    const id = person.jellyfinId
      ? Promise.resolve(person.jellyfinId)
      : api.searchPeople(person.name).then((found) => found.find((p) => sameName(p.name, person.name))?.id ?? null);
    id.then((found) => (found ? api.personItems(found) : []))
      .then((items) => {
        if (alive) setLibrary(items);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [hasServer, person.jellyfinId, person.name]);

  const credits = profile?.credits ?? [];
  const known = useMemo(() => knownFor(credits), [credits]);
  const counts = useMemo(
    () => ({
      all: credits.length,
      movie: credits.filter((c) => c.type === "movie").length,
      series: credits.filter((c) => c.type === "series").length,
      directed: credits.filter((c) => c.directed).length,
      acted: credits.filter((c) => c.acted).length,
    }),
    [credits],
  );
  const span = useMemo(() => careerSpan(credits), [credits]);
  const shown = useMemo(() => {
    const list = credits.filter((c) =>
      filter === "all" ? true : filter === "directed" ? c.directed : c.type === filter,
    );
    return sort === "fame" ? [...list].sort((a, b) => b.fame - a.fame || (b.year ?? 0) - (a.year ?? 0)) : list;
  }, [credits, filter, sort]);
  const decades = useMemo(() => {
    const groups: { label: string; items: PersonCredit[] }[] = [];
    for (const credit of shown) {
      const label = credit.year != null ? String(Math.floor(credit.year / 10) * 10) : "—";
      const last = groups[groups.length - 1];
      if (last?.label === label) last.items.push(credit);
      else groups.push({ label, items: [credit] });
    }
    return groups;
  }, [shown]);

  const photos = [largePhoto(person.photo), profile?.photo ?? null].filter(
    (url, i, all): url is string => Boolean(url) && all.indexOf(url) === i && !badPhotos.includes(url as string),
  );
  const photo = photos[0] ?? null;
  const backdrop = known[0] && !badBackdrop ? creditBackdrop(known[0].imdb, "large") : null;
  const tint = useDominantColor(backdrop);
  const tintValue = settings.appearance.amoled ? null : tint;

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
    [locale],
  );
  const creditMovies = useMemo(() => {
    const map = new Map<string, Movie>();
    for (const credit of credits) map.set(credit.imdb, creditToMovie(credit));
    return map;
  }, [credits]);
  const parallax = useRef<HTMLDivElement>(null);
  const longDate = (iso: string) => {
    const date = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
  };
  const facts: string[] = [];
  if (profile?.born) {
    const date = longDate(profile.born);
    facts.push(profile.birthPlace ? t("personBornIn", { date, place: profile.birthPlace }) : t("personBorn", { date }));
    const age = ageBetween(profile.born, profile.died);
    if (profile.died) {
      facts.push(age != null ? `${t("personDied", { date: longDate(profile.died) })}, ${t("personAgeAtDeath", { n: age })}` : t("personDied", { date: longDate(profile.died) }));
    } else if (age != null) {
      facts.push(t("personAge", { n: age }));
    }
  } else if (profile?.died) {
    facts.push(t("personDied", { date: longDate(profile.died) }));
  }

  const knownTitle =
    profile?.gender === "female" ? t("personKnownForFemale") : profile?.gender === "male" ? t("personKnownForMale") : t("personKnownFor");
  const loading = !profile && !error;
  const notFound = error === NOT_FOUND;
  const bio = profile?.bio ?? null;
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all" as const, label: t("personAll"), count: counts.all },
    { id: "movie" as const, label: t("movies"), count: counts.movie },
    { id: "series" as const, label: t("series"), count: counts.series },
    { id: "directed" as const, label: t("personDirecting"), count: counts.directed },
  ].filter((f) => f.id === "all" || (f.count > 0 && f.count < counts.all));

  const stats: { value: string; label: string }[] = [];
  if (counts.all) stats.push({ value: String(counts.all), label: counts.all === 1 ? t("personTitlesOne") : t("personTitles") });
  if (span) stats.push({ value: String(span.from), label: t("personDebut") });
  if (counts.series) stats.push({ value: String(counts.series), label: counts.series === 1 ? t("personSeriesOne") : t("personSeries") });
  if (counts.directed && counts.acted) stats.push({ value: String(counts.directed), label: t("personDirected") });

  const tagOf = (credit: PersonCredit): string | undefined =>
    isUpcoming(credit) ? t("personUpcoming") : credit.directed && !credit.acted && counts.acted ? t("personDirecting") : undefined;

  const posterGrid = (items: PersonCredit[], offset = 0) => (
    <VirtualGrid
      items={items}
      getKey={(credit) => credit.imdb}
      minItemWidth="poster"
      gapX={14}
      gapY={14}
      aspectRatio={2 / 3}
      extraHeight={44}
      renderItem={(credit, i) => (
        <PosterCard
          movie={creditMovies.get(credit.imdb) ?? creditToMovie(credit)}
          layout="grid"
          tag={tagOf(credit)}
          delay={Math.min(i + offset, 24) * 18}
          onOpen={onOpen}
          onPlay={onPlay}
        />
      )}
    />
  );

  return (
    <div
      ref={root}
      className={cn("absolute inset-0 z-30 overflow-hidden bg-base text-text", route.leaving ? "page-exit" : "page-enter")}
      style={{
        ["--details-tint" as string]: tintValue ?? "var(--color-base)",
        ["--page-scale" as string]: route.origin ? 0.94 : 1,
        transformOrigin: route.origin ? `${route.origin.x}px ${route.origin.y}px` : "50% 50%",
      }}
      aria-hidden={!top}
    >
      <div
        className="absolute inset-0 overflow-y-auto"
        onScroll={(e) => {
          const y = e.currentTarget.scrollTop;
          if (parallax.current) {
            const clamped = Math.min(y, 900);
            parallax.current.style.transform = clamped > 0 ? `translate3d(0, ${clamped * 0.5}px, 0)` : "";
          }
          onScrolled?.(y > 24);
        }}
      >
        {/* Grows with its content instead of clipping it on a short window. */}
        <section
          className={cn(
            "relative flex w-full items-end overflow-hidden",
            // Without anything of theirs to show behind them the hero does not need the height.
            backdrop || loading ? "min-h-[max(76vh,560px)]" : "min-h-[440px]",
          )}
        >
          <div ref={parallax} className="absolute inset-0 will-change-transform">
            {backdrop ? (
              <img
                key={backdrop}
                src={backdrop}
                alt=""
                onError={() => setBadBackdrop(true)}
                className="fade-in absolute inset-0 h-full w-full scale-[1.08] object-cover brightness-[0.62] saturate-[0.85]"
              />
            ) : photo && !loading ? (
              // Nothing of theirs to show behind them: their own picture, blown up into light.
              <img src={photo} alt="" className="fade-in absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-3xl" />
            ) : (
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_72%_28%,var(--color-panel),var(--color-base)_72%)]" />
            )}
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[120px] bg-gradient-to-b from-black/50 to-transparent" />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[86%] bg-[linear-gradient(90deg,var(--details-tint)_8%,color-mix(in_oklab,var(--details-tint)_78%,transparent)_50%,transparent_100%)]" />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[340px]"
            style={{
              background:
                "linear-gradient(180deg, transparent 0%, color-mix(in oklab, var(--details-tint) 40%, transparent) 45%, color-mix(in oklab, var(--details-tint) 85%, transparent) 80%, var(--details-tint) 100%)",
            }}
          />
          <div className="relative w-full px-page pt-28 pb-12">
            <div className="flex items-end gap-[clamp(24px,3.4vw,52px)]">
              <div className="enter hidden w-[clamp(168px,17vw,236px)] shrink-0 sm:block">
                <div className="img-outline relative aspect-[2/3] overflow-hidden rounded-card bg-panel shadow-[0_34px_80px_-24px_rgb(0_0_0_/_0.85)]">
                  {photo ? (
                    <img
                      key={photo}
                      src={photo}
                      alt=""
                      onError={() => setBadPhotos((list) => [...list, photo])}
                      className="fade-in h-full w-full object-cover"
                    />
                  ) : loading ? (
                    <Shimmer className="absolute inset-0 rounded-none" />
                  ) : (
                    <div className="grid h-full place-items-center bg-[radial-gradient(circle_at_30%_20%,rgb(255_255_255_/_0.08),transparent_60%)] font-display text-[56px] font-semibold text-muted">
                      {initials(person.name)}
                    </div>
                  )}
                </div>
              </div>

              <div className="min-w-0 max-w-[720px] pb-1">
                {profile?.description ? (
                  <p className="enter mb-3 text-[12px] font-semibold tracking-[0.16em] text-text/60 uppercase">{profile.description}</p>
                ) : loading ? (
                  <Shimmer className="mb-4 h-3 w-40 rounded" />
                ) : null}
                <h1 className="enter font-display text-[clamp(40px,5.4vw,78px)] leading-[0.98] font-bold tracking-[-0.025em] [text-wrap:balance]">
                  {person.name}
                </h1>
                {person.role && person.fromTitle ? (
                  <p className="enter enter-d1 mt-3 text-[15px] text-text/70">
                    <span className="font-semibold text-text">{person.role}</span> {t("personIn")}{" "}
                    <span className="italic">{person.fromTitle}</span>
                  </p>
                ) : null}

                {facts.length ? (
                  <div className="enter enter-d1 mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[14px] font-medium text-text/80">
                    {facts.map((fact) => (
                      <span key={fact}>{fact}</span>
                    ))}
                  </div>
                ) : loading ? (
                  <Shimmer className="mt-5 h-4 w-72 rounded" />
                ) : null}

                {bio ? (
                  <div className="enter enter-d2 mt-5 max-w-[62ch]">
                    {/* Folded it is one run of text: the clamp counts the lines of a single block. */}
                    {expanded ? (
                      <div className="space-y-3 text-[15px] leading-[1.6] text-text/74">
                        {bio.split("\n").map((paragraph, i) => (
                          <p key={i}>{paragraph}</p>
                        ))}
                      </div>
                    ) : (
                      <p className="line-clamp-3 text-[15px] leading-[1.6] text-text/74">{bio.replace(/\n/g, " ")}</p>
                    )}
                    <div className="mt-1 flex items-center gap-4">
                      {bio.length > 220 ? (
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => setExpanded((v) => !v)}
                          className="text-[13px] font-semibold text-text hover:underline"
                        >
                          {expanded ? t("less") : t("more")}
                        </button>
                      ) : null}
                      {profile?.wikiUrl ? (
                        <button
                          type="button"
                          onClick={() => void api.openExternal(profile.wikiUrl!)}
                          className="inline-flex items-center gap-1 text-[13px] text-dim transition-colors duration-150 hover:text-text"
                        >
                          {t("personReadMore")}
                          <ArrowUpRight size={13} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : loading ? (
                  <div className="mt-5 max-w-[62ch] space-y-2.5">
                    <Shimmer className="h-3.5 w-full rounded" />
                    <Shimmer className="h-3.5 w-[94%] rounded" delay={60} />
                    <Shimmer className="h-3.5 w-[70%] rounded" delay={120} />
                  </div>
                ) : null}

                {stats.length ? (
                  <dl className="enter enter-d3 mt-7 flex flex-wrap gap-y-4">
                    {stats.map((stat, i) => (
                      <div key={stat.label} className={cn("flex flex-col-reverse", i > 0 && "ml-7 border-l border-white/12 pl-7")}>
                        <dt className="mt-1.5 text-[11px] font-semibold tracking-[0.14em] text-text/55 uppercase">{stat.label}</dt>
                        <dd className="font-display text-[30px] leading-none font-semibold tabular">{stat.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : loading ? (
                  <div className="mt-7 flex gap-10">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="space-y-2">
                        <Shimmer className="h-7 w-14 rounded" delay={i * 60} />
                        <Shimmer className="h-2.5 w-16 rounded" delay={i * 60} />
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        <div
          className="relative space-y-12 px-page pt-4 pb-16"
          style={{
            background:
              "linear-gradient(180deg, var(--details-tint) 0%, color-mix(in oklab, var(--details-tint) 30%, var(--color-base)) 320px, var(--color-base) 720px)",
          }}
        >
          {library.length ? (
            <section>
              <h2 className="mb-4 text-[18px] font-semibold">{t("personOnServer")}</h2>
              <ScrollRow gap="gap-rail" className="snap-x pb-2">
                {library.map((movie, i) => (
                  <PosterCard key={movie.id} movie={movie} onOpen={onOpen} onPlay={onPlay} delay={i * 20} />
                ))}
              </ScrollRow>
            </section>
          ) : null}

          {error ? (
            <EmptyState
              large
              icon={notFound ? <UserRound size={26} /> : <RotateCcw size={24} />}
              title={notFound ? t("personNotFound") : t("personLoadError")}
              hint={notFound ? t("personNotFoundHint") : error}
              action={
                notFound
                  ? { label: t("personSearchName", { name: person.name }), icon: <Search size={16} />, onClick: () => onSearch(person.name) }
                  : { label: t("retry"), icon: <RotateCcw size={16} />, onClick: () => setReload((n) => n + 1) }
              }
            />
          ) : null}

          {known.length ? (
            <section>
              <h2 className="mb-4 text-[18px] font-semibold">{knownTitle}</h2>
              <ScrollRow gap="gap-rail" className="snap-x pb-2">
                {known.map((credit, i) => (
                  <KnownForCard key={credit.imdb} credit={credit} delay={i * 50} onOpen={onOpen} />
                ))}
              </ScrollRow>
            </section>
          ) : loading ? (
            <section aria-hidden>
              <Shimmer className="mb-4 h-5 w-36 rounded" />
              <div className="flex gap-rail overflow-hidden">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Shimmer key={i} className="aspect-video w-[clamp(260px,25vw,360px)] shrink-0 rounded-card" delay={i * 80} />
                ))}
              </div>
            </section>
          ) : null}

          {credits.length ? (
            <section>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
                <div>
                  <h2 className="text-[18px] font-semibold">{t("personFilmography")}</h2>
                  <p className="mt-0.5 text-[13px] text-dim tabular">
                    {shown.length === 1 ? t("personCountOne") : t("personCount", { n: shown.length })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {filters.length > 1
                    ? filters.map((f) => (
                        <Chip key={f.id} selected={filter === f.id} onClick={() => setFilter(f.id)}>
                          {f.label}
                          <span className={cn("tabular", filter === f.id ? "text-on-accent/60" : "text-dim")}>{f.count}</span>
                        </Chip>
                      ))
                    : null}
                  {filters.length > 1 ? <span className="mx-1 h-5 w-px bg-white/12" aria-hidden /> : null}
                  <div role="radiogroup" aria-label={t("sortBy")} className="flex rounded-pill bg-surface p-1">
                    {(["recent", "fame"] as const).map((id) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={sort === id}
                        onClick={() => setSort(id)}
                        className={cn(
                          "h-7 rounded-pill px-3.5 text-[13px] font-medium transition-colors duration-150",
                          sort === id ? "bg-white/14 text-text" : "text-muted hover:text-text",
                        )}
                      >
                        {id === "recent" ? t("personSortRecent") : t("personSortFame")}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {!shown.length ? (
                <p className="text-sm text-muted">{t("personEmptyFilter")}</p>
              ) : sort === "fame" ? (
                posterGrid(shown)
              ) : (
                <div className="space-y-10">
                  {decades.map((group, g) => (
                    <div key={group.label} className="grid gap-x-8 gap-y-4 md:grid-cols-[112px_minmax(0,1fr)]">
                      <div className="md:sticky md:top-24 md:self-start">
                        <p className="font-display text-[44px] leading-none font-bold tracking-[-0.03em] text-transparent tabular [-webkit-text-stroke:1.2px_rgb(246_243_242_/_0.42)]">
                          {group.label}
                        </p>
                        <p className="mt-2 text-[12px] text-dim tabular">
                          {group.items.length === 1 ? t("personCountOne") : t("personCount", { n: group.items.length })}
                        </p>
                      </div>
                      {posterGrid(group.items, g * 4)}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : loading ? (
            <section aria-hidden>
              <Shimmer className="mb-6 h-5 w-32 rounded" />
              <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--poster-min),1fr))] gap-rail">
                {Array.from({ length: 12 }).map((_, i) => (
                  <Shimmer key={i} className="aspect-[2/3] rounded-poster" delay={i * 40} />
                ))}
              </div>
            </section>
          ) : null}

          {profile ? (
            <p className="flex items-center gap-2 text-[12px] text-dim">
              <Film size={13} className="shrink-0" />
              {t("personSource")}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** A landscape card of something they are known for: its backdrop, its logo, its year. */
function KnownForCard({ credit, delay, onOpen }: { credit: PersonCredit; delay: number; onOpen: (movie: Movie) => void }) {
  const [art, setArt] = useState(true);
  const [logo, setLogo] = useState(true);
  const movie = creditToMovie(credit);
  return (
    <button
      type="button"
      onClick={() => onOpen(movie)}
      data-item-id={movie.id}
      className="group/kf enter w-[clamp(260px,25vw,360px)] shrink-0 snap-start text-left"
      style={{ animationDelay: `${delay}ms` }}
      aria-label={credit.year ? `${credit.title} (${credit.year})` : credit.title}
    >
      <div className="img-outline card-depth relative aspect-video overflow-hidden rounded-card bg-panel">
        {art ? (
          <img
            src={creditBackdrop(credit.imdb)}
            alt=""
            loading="lazy"
            onError={() => setArt(false)}
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover/kf:scale-[1.05]"
          />
        ) : null}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
        <div className="absolute inset-x-4 bottom-3.5">
          {logo ? (
            <img
              src={creditLogo(credit.imdb)}
              alt=""
              loading="lazy"
              onError={() => setLogo(false)}
              className="max-h-[52px] max-w-[64%] object-contain object-left-bottom drop-shadow-[0_2px_10px_rgb(0_0_0_/_0.6)]"
            />
          ) : (
            <p className="line-clamp-2 font-display text-[20px] leading-tight font-semibold text-white [text-wrap:balance]">{credit.title}</p>
          )}
        </div>
        <span className="absolute top-2.5 right-2.5 grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white/85 backdrop-blur-sm">
          {credit.type === "series" ? <Tv size={14} /> : <Film size={14} />}
        </span>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <p className="truncate text-[13px] font-medium text-text/90 group-hover/kf:text-white">{credit.title}</p>
        {credit.year ? <span className="shrink-0 text-[12px] text-dim tabular">{credit.year}</span> : null}
      </div>
    </button>
  );
}
