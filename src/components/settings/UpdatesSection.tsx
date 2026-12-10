import { ExternalLink, Info, LoaderCircle, RefreshCw } from "lucide-react";
import { useI18n } from "../../lib/locale-context";
import { useUpdate } from "../../lib/update-context";
import { Pill } from "../Pill";
import { ReleaseNotes } from "../ReleaseNotes";
import { SettingsRow, SettingsSection } from "./SettingsSection";
import { Toggle } from "./Toggle";

/** Settings › Updates: version, automatic checks, "check now" and this build's notes. */
export function UpdatesSection({ version }: { version: string | null }) {
  const { t } = useI18n();
  const { check, prefs, phase, checkError, checkNow, openModal, setAuto, openRelease } = useUpdate();
  const checking = phase === "checking";

  let status: { text: string; tone: string; action?: "view" } | null = null;
  if (checking) status = { text: t("updateChecking"), tone: "text-white/55" };
  else if (checkError) status = { text: t("updateError", { error: checkError }), tone: "text-danger" };
  else if (check?.available) status = { text: t("updateFound", { version: check.latest }), tone: "text-success", action: "view" };
  else if (check) status = { text: t("updateUpToDate"), tone: "text-white/55" };
  else if (prefs.skipped) status = { text: t("updateSkippedHint", { version: prefs.skipped }), tone: "text-white/55" };

  return (
    <SettingsSection title={t("updates")}>
      <SettingsRow label={t("updateAuto")} hint={t("updateAutoHint")}>
        <Toggle checked={prefs.auto} onChange={(auto) => void setAuto(auto)} label={t("updateAuto")} />
      </SettingsRow>
      <SettingsRow
        label={`${t("version")} ${version ?? check?.current ?? "—"}`}
        hint={status?.text}
        hintTone={status?.tone}
        className="tabular"
      >
        <div className="flex flex-wrap items-center gap-2">
          {status?.action === "view" ? (
            <Pill variant="primary" onClick={openModal}>
              {t("updateView")}
            </Pill>
          ) : null}
          <Pill
            variant="tonal"
            disabled={checking}
            icon={checking ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <RefreshCw size={16} strokeWidth={1.75} />}
            onClick={() => void checkNow()}
          >
            {t("updateCheckNow")}
          </Pill>
        </div>
      </SettingsRow>
      <div className="px-5 py-4">
        <p className="mb-3 flex items-center gap-1.5 text-[12.5px] font-medium text-white/50">
          <Info size={14} strokeWidth={1.75} />
          {t("releaseNotes")}
        </p>
        <ReleaseNotes className="space-y-2 text-[14px] leading-[1.55] text-white/75" />
        <div className="mt-4">
          <Pill variant="ghost" icon={<ExternalLink size={16} strokeWidth={1.75} />} onClick={openRelease} className="-ml-3">
            {t("updateViewGithub")}
          </Pill>
        </div>
      </div>
    </SettingsSection>
  );
}
