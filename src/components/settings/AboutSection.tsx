import { Github, Heart } from "lucide-react";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/locale-context";
import { Logo } from "../Logo";
import { Pill } from "../Pill";
import { UpdatesSection } from "./UpdatesSection";
import { SettingsSection } from "./SettingsSection";

const AUTHOR = "@j3mplo";
const AUTHOR_URL = "https://x.com/j3mplo";
const REPO_URL = "https://github.com/ej3mpl0/ejflix";

/** Settings › About: what this build is, who made it, and where it comes from. */
export function AboutSection({ version, withUpdates = true }: { version: string | null; withUpdates?: boolean }) {
  const { t } = useI18n();

  return (
    <>
      <SettingsSection title={t("about")}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 px-5 py-5">
          <div className="origin-left scale-125 pr-2">
            <Logo />
          </div>
          <div className="min-w-0">
            <p className="tabular text-[14.5px] font-medium tracking-[-0.01em] text-white/92">
              {t("version")} {version ?? "—"}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-white/55">
              <Heart size={14} strokeWidth={1.75} className="text-live" />
              {t("madeBy")}
              <button
                type="button"
                onClick={() => void api.openExternal(AUTHOR_URL)}
                className="font-semibold text-white/90 underline-offset-2 transition-colors duration-150 hover:text-white hover:underline"
              >
                {AUTHOR}
              </button>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 px-5 py-3.5">
          <Pill variant="tonal" icon={<XLogo />} onClick={() => void api.openExternal(AUTHOR_URL)}>
            {t("followOnX")}
          </Pill>
          <Pill
            variant="tonal"
            icon={<Github size={16} strokeWidth={1.75} />}
            onClick={() => void api.openExternal(REPO_URL)}
          >
            {t("sourceCode")}
          </Pill>
        </div>
      </SettingsSection>
      {withUpdates ? <UpdatesSection version={version} /> : null}
    </>
  );
}

/** X has no Lucide icon. */
function XLogo() {
  return (
    <svg viewBox="0 0 24 24" width={14} height={14} fill="currentColor" aria-hidden>
      <path d="M18.9 2.3h3.4l-7.4 8.5 8.7 11.5h-6.8l-5.3-7-6.1 7H2l7.9-9.1L1.6 2.3h7l4.8 6.4zm-1.2 17.9h1.9L7.4 4.2H5.4z" />
    </svg>
  );
}
