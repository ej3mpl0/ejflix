import { useEffect, useState } from "react";
import { KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api";
import { cn } from "../../lib/format";
import { useI18n } from "../../lib/locale-context";
import { PARENTAL_LEVELS, parentalLevelKey, useParental } from "../../lib/parental";
import type { ParentalLevel } from "../../lib/types";
import { Pill } from "../Pill";
import { ParentalPinDialog } from "../ParentalPinDialog";
import { SegmentedControl } from "./SegmentedControl";
import { SettingsRow, SettingsSection } from "./SettingsSection";
import { Toggle } from "./Toggle";

/**
 * Settings › Parental controls: the age limit of the open profile. The choice is staged
 * here and saved behind the parental PIN (created the first time a limit is set).
 */
export function ParentalSection({ onToast }: { onToast: (message: string) => void }) {
  const { t } = useI18n();
  const status = useParental();
  const [maxAge, setMaxAge] = useState<ParentalLevel>(18);
  const [hideUnrated, setHideUnrated] = useState(false);
  const [dialog, setDialog] = useState<"save" | "change-pin" | null>(null);

  useEffect(() => {
    if (!status) return;
    setMaxAge(status.maxAge);
    setHideUnrated(status.hideUnrated);
  }, [status]);

  if (!status) {
    return (
      <SettingsSection title={t("parentalTitle")}>
        <div className="grid place-items-center py-8">
          <LoaderCircle size={20} strokeWidth={1.75} className="animate-spin text-white/45" />
        </div>
      </SettingsSection>
    );
  }

  const dirty = maxAge !== status.maxAge || (maxAge < 18 && hideUnrated !== status.hideUnrated);
  const saveSteps = status.pinSet ? (["current"] as const) : (["new", "confirm"] as const);

  return (
    <>
      <SettingsSection title={t("parentalTitle")} description={t("parentalHint")}>
        <div className="flex items-center gap-4 px-5 py-4">
          <span
            className={cn(
              "grid h-11 w-11 shrink-0 place-items-center rounded-xl shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08),0_0_0_1px_rgb(255_255_255_/_0.06)]",
              status.active ? "bg-success/15 text-success" : "bg-white/[0.06] text-white/80",
            )}
          >
            <ShieldCheck size={20} strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[14.5px] font-medium tracking-[-0.01em] text-white/92">
              {status.active
                ? t("parentalActive", { level: t(parentalLevelKey(status.maxAge)) })
                : t("parentalInactive")}
            </p>
            <p className="mt-0.5 text-[12.5px] text-white/50">{t("parentalScopeHint")}</p>
          </div>
        </div>
        <SettingsRow label={t("parentalMaxRating")} hint={t("parentalMaxRatingHint")} stacked>
          <SegmentedControl<ParentalLevel>
            label={t("parentalMaxRating")}
            value={maxAge}
            options={PARENTAL_LEVELS.map((level) => ({ value: level, label: t(parentalLevelKey(level)) }))}
            onChange={setMaxAge}
          />
        </SettingsRow>
        {maxAge < 18 ? (
          <SettingsRow label={t("parentalHideUnrated")} hint={t("parentalHideUnratedHint")}>
            <Toggle checked={hideUnrated} onChange={setHideUnrated} label={t("parentalHideUnrated")} />
          </SettingsRow>
        ) : null}
        <div className="flex flex-wrap items-center gap-2.5 px-5 py-4">
          <Pill
            variant="primary"
            disabled={!dirty}
            icon={<ShieldCheck size={16} strokeWidth={1.75} />}
            onClick={() => setDialog("save")}
          >
            {t("parentalSave")}
          </Pill>
          {status.pinSet ? (
            <Pill
              variant="tonal"
              icon={<KeyRound size={16} strokeWidth={1.75} />}
              onClick={() => setDialog("change-pin")}
            >
              {t("parentalChangePin")}
            </Pill>
          ) : null}
        </div>
      </SettingsSection>

      {dialog === "save" ? (
        <ParentalPinDialog
          steps={[...saveSteps]}
          title={status.pinSet ? t("parentalSave") : t("parentalCreatePin")}
          hint={status.pinSet ? undefined : t("parentalCreatePinHint")}
          onClose={() => setDialog(null)}
          onSubmit={async ({ current, next }) => {
            await api.parentalSet(status.pinSet ? current : next, maxAge, maxAge < 18 && hideUnrated);
            setDialog(null);
            onToast(t("parentalSaved"));
          }}
        />
      ) : null}
      {dialog === "change-pin" ? (
        <ParentalPinDialog
          steps={["current", "new", "confirm"]}
          title={t("parentalChangePin")}
          onClose={() => setDialog(null)}
          onSubmit={async ({ current, next }) => {
            await api.parentalSet(current, status.maxAge, status.hideUnrated, next);
            setDialog(null);
            onToast(t("parentalPinChanged"));
          }}
        />
      ) : null}
    </>
  );
}
