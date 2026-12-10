import { useState } from "react";
import { PartyPopper } from "lucide-react";
import { partyApi, startParty, type PartyStatus } from "../lib/party";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { IconPill } from "./Pill";

/** Small pill badge marking Watch Party as beta across its triggers and panels. */
export function BetaBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] leading-none font-semibold tracking-[0.06em] text-white/75 uppercase shadow-[0_0_0_1px_oklch(1_0_0_/_0.12)]",
        className,
      )}
    >
      Beta
    </span>
  );
}

/** Header button: opens the party dialog; while in one, shows how many are in. */
export function PartyButton({ status, onClick }: { status: PartyStatus | null; onClick: () => void }) {
  const { t } = useI18n();
  const active = status?.active === true;
  const count = active ? status.members.length : 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={active ? `${t("partyTitle")} (Beta) · ${t("partyMembers", { n: count })}` : `${t("partyJoinTitle")} (Beta)`}
      title={`${active ? t("partyTitle") : t("partyJoinTitle")} (Beta)`}
      className={cn(
        "btn-press relative inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 hover:bg-white/10",
        active ? "text-accent" : "text-text/80 hover:text-text",
      )}
    >
      <PartyPopper size={16} strokeWidth={1.75} />
      {active && count > 0 ? (
        <span className="grid h-[17px] min-w-[17px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-on-accent tabular">
          {count}
        </span>
      ) : (
        <BetaBadge />
      )}
    </button>
  );
}

/**
 * "Watch together" on a details page: starts a party (unless already hosting one) and
 * plays the title as the Play button would; the player then shows the code to share.
 */
export function WatchTogetherButton({ onPlay, disabled }: { onPlay: () => void; disabled?: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const current = await partyApi.status().catch(() => null);
      if (!current?.active || !current.host) await startParty();
      onPlay();
    } catch {
      /* the party could not start: the Play button is still there */
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="relative inline-flex">
      <IconPill
        label={`${t("partyWatchTogether")} (Beta)`}
        icon={<PartyPopper size={20} strokeWidth={1.75} />}
        disabled={disabled || busy}
        onClick={() => void run()}
      />
      <BetaBadge className="pointer-events-none absolute -top-1.5 -right-2 bg-panel/95 text-[9px] text-white/85" />
    </span>
  );
}
