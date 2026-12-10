import type { Person } from "../lib/types";
import { useI18n } from "../lib/locale-context";
import { originOfEvent } from "../lib/people";
import { ScrollRow } from "./ScrollRow";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

/** Circular cast avatars with name and role (Nuvio style); a click opens the person's page. */
export function CastRow({
  people,
  onPerson,
}: {
  people: Person[];
  onPerson?: (person: Person, origin: { x: number; y: number } | null) => void;
}) {
  const { t } = useI18n();
  if (!people.length) return null;
  return (
    <section>
      <h2 className="mb-4 text-[20px] font-semibold tracking-[-0.02em] text-white/95">{t("cast")}</h2>
      <ScrollRow className="pb-2" arrowClass="top-[44px]">
        {people.map((person) => (
          <button
            key={person.id}
            type="button"
            disabled={!onPerson}
            onClick={(e) => onPerson?.(person, originOfEvent(e))}
            aria-label={onPerson ? `${person.name}: ${t("personOpen")}` : undefined}
            className="btn-press group/person w-[116px] shrink-0 text-center disabled:cursor-default"
          >
            <div className="img-outline mx-auto grid h-[88px] w-[88px] place-items-center overflow-hidden rounded-full bg-panel text-[22px] font-semibold text-muted transition-[transform,box-shadow] duration-150 group-hover/person:scale-105 group-hover/person:shadow-[0_0_0_2px_var(--color-text)] group-disabled/person:!scale-100 group-disabled/person:!shadow-none">
              {person.imageUrl ? (
                <img src={person.imageUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              ) : (
                initials(person.name)
              )}
            </div>
            {/* A fixed block: a long name or a two-line character must not make this
                card taller than the one beside it. */}
            <div className="mt-2 h-[52px]">
              <p title={person.name} className="line-clamp-1 text-[14px] font-medium leading-[1.3] tracking-[-0.01em] text-white/92">
                {person.name}
              </p>
              {person.role ? (
                <p title={person.role} className="line-clamp-2 text-[12px] font-normal leading-[1.3] tracking-normal text-white/55">
                  {person.role}
                </p>
              ) : null}
            </div>
          </button>
        ))}
      </ScrollRow>
    </section>
  );
}
