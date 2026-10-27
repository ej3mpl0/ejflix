import { metaToMovie } from "./addons";
import type { Movie, Person, PersonCredit, PersonRef } from "./types";

/** Stremio's public artwork, keyed by IMDb id: every credit has a poster without asking an addon. */
const METAHUB = "https://images.metahub.space";

export function creditPoster(imdb: string): string {
  return `${METAHUB}/poster/medium/${imdb}/img`;
}

export function creditBackdrop(imdb: string, size: "medium" | "large" = "medium"): string {
  return `${METAHUB}/background/${size}/${imdb}/img`;
}

export function creditLogo(imdb: string): string {
  return `${METAHUB}/logo/medium/${imdb}/img`;
}

/** A credit as an online title: opening it goes through the addons like any other. */
export function creditToMovie(credit: PersonCredit): Movie {
  return metaToMovie({
    id: credit.imdb,
    type: credit.type,
    name: credit.title,
    poster: creditPoster(credit.imdb),
    background: creditBackdrop(credit.imdb),
    logo: creditLogo(credit.imdb),
    description: null,
    releaseInfo: credit.year ? String(credit.year) : null,
    imdbRating: null,
    genres: [],
    runtime: null,
    year: credit.year,
    imdb: credit.imdb,
  });
}

/** Not out yet: dated after today. */
export function isUpcoming(credit: PersonCredit, now = Date.now()): boolean {
  return credit.released != null && Date.parse(credit.released) > now;
}

/**
 * What they are best known for: the works most Wikipedias write about, released ones
 * only. Someone who mostly directs is known for what they directed.
 */
export function knownFor(credits: PersonCredit[], limit = 8): PersonCredit[] {
  const directs = credits.filter((c) => c.directed).length > credits.filter((c) => c.acted).length;
  return credits
    .filter((c) => !isUpcoming(c) && (directs ? c.directed : c.acted || c.directed))
    .sort((a, b) => b.fame - a.fame || (b.year ?? 0) - (a.year ?? 0))
    .slice(0, limit);
}

/** First and last year of their released work. */
export function careerSpan(credits: PersonCredit[]): { from: number; to: number } | null {
  const years = credits.filter((c) => !isUpcoming(c)).map((c) => c.year).filter((y): y is number => y != null);
  if (!years.length) return null;
  return { from: Math.min(...years), to: Math.max(...years) };
}

/** Whole years between two ISO dates (today when `until` is null). */
export function ageBetween(born: string, until: string | null): number | null {
  const start = new Date(`${born}T00:00:00Z`);
  const end = until ? new Date(`${until}T00:00:00Z`) : new Date();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  let age = end.getUTCFullYear() - start.getUTCFullYear();
  const before =
    end.getUTCMonth() < start.getUTCMonth() ||
    (end.getUTCMonth() === start.getUTCMonth() && end.getUTCDate() < start.getUTCDate());
  if (before) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

/**
 * The cast picture at a size fit for a portrait: TMDB serves the same face at any
 * width, so a thumbnail link is asked for its large version.
 */
export function largePhoto(url: string | null): string | null {
  if (!url) return null;
  return url.replace(/(image\.tmdb\.org\/t\/p\/)[^/]+\//, "$1h632/");
}

/** The ref a cast entry opens: its picture and role travel along to paint the page at once. */
export function personRef(
  person: Pick<Person, "name" | "imageUrl" | "role">,
  from: { imdb: string | null; title: string | null },
  jellyfinId: string | null = null,
): PersonRef {
  return {
    name: person.name,
    photo: person.imageUrl,
    role: person.role,
    jellyfinId,
    fromImdb: from.imdb && /^tt\d+$/.test(from.imdb) ? from.imdb : null,
    fromTitle: from.title,
  };
}

/** The centre of the clicked element, where the page grows from. */
export function originOfEvent(e: { currentTarget: Element }): { x: number; y: number } | null {
  const rect = e.currentTarget.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}
