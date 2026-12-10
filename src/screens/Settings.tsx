import { Fragment, lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import type { LocalProfile } from "../lib/types";
import {
  ArrowLeft,
  Link2,
  LoaderCircle,
  LogOut,
  Palette,
  Pencil,
  Play,
  Puzzle,
  Info,
  Server,
  Tv,
  Unlink,
  Users,
  Magnet,
  RefreshCw,
  Search,
  ShieldCheck,
  Clapperboard,
  X,
} from "lucide-react";
import { DiscordIcon } from "../components/DiscordIcon";
const AddonsSection = lazy(() =>
  import("../components/settings/AddonsSection").then((m) => ({ default: m.AddonsSection })),
);
const IptvSection = lazy(() =>
  import("../components/settings/IptvSection").then((m) => ({ default: m.IptvSection })),
);
const DiscordSection = lazy(() =>
  import("../components/settings/DiscordSection").then((m) => ({ default: m.DiscordSection })),
);
const AboutSection = lazy(() =>
  import("../components/settings/AboutSection").then((m) => ({ default: m.AboutSection })),
);
const AccountSettings = lazy(() =>
  import("../components/account/AccountSettings").then((m) => ({ default: m.AccountSettings })),
);
const UpdatesSection = lazy(() =>
  import("../components/settings/UpdatesSection").then((m) => ({ default: m.UpdatesSection })),
);
const ParentalSection = lazy(() =>
  import("../components/settings/ParentalSection").then((m) => ({ default: m.ParentalSection })),
);
const TraktSection = lazy(() =>
  import("../components/settings/TraktSection").then((m) => ({ default: m.TraktSection })),
);
import { hasServer as sessionHasServer, type SavedServer, type Session, type SkipMode, type Countdown } from "../lib/types";
import { api } from "../lib/api";
import { cn, sessionAvatar } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import { useSettings } from "../lib/settings-context";
import { Avatar } from "../components/Avatar";
import { Select } from "../components/Select";
import { Pill } from "../components/Pill";
import { CONTENT_LANGUAGES } from "../lib/localized";
import { ProfileForm } from "../components/ProfileForm";
import { SettingsRow, SettingsSection } from "../components/settings/SettingsSection";
import { Toggle } from "../components/settings/Toggle";
import { SegmentedControl } from "../components/settings/SegmentedControl";
import { LanguagePicker } from "../components/settings/LanguagePicker";
import { ConfirmButton } from "../components/ConfirmButton";
import { fieldClass as field } from "../lib/ui";
import { OpenSubtitlesSection, SubtitleStyleSection, WatchingSection } from "../components/settings/PlaybackExtras";
import type { Locale, MessageKey } from "../lib/i18n";

/** "language" is kept as an id (old deep links) but lives in the General section now. */
type Section =
  | "appearance"
  | "playback"
  | "addons"
  | "torrents"
  | "iptv"
  | "discord"
  | "language"
  | "account"
  | "jellyfin"
  | "updates"
  | "about"
  | "parental"
  | "trakt";

/** Titles and row labels of each section, for the settings search. */
const SEARCH_INDEX: Record<Exclude<Section, "language">, MessageKey[]> = {
  appearance: ["language", "appLanguage", "contentLanguage", "appearanceScreen", "amoled", "posterSize", "autoplayTrailers"],
  playback: ["seekStep", "skipSectionTitle", "skipIntro", "skipRecap", "skipOutro", "nextEpisodeCountdown", "tracks", "preferredAudio", "preferredSubtitles", "subStyleTitle", "subSize", "subColor", "subBackground", "subOutline", "subPosition", "subAssOverride", "playbackSpeed", "rememberSpeed", "showTimeRemaining", "whilePlayingTitle", "watchedThreshold", "nightModeDefault", "opensubtitlesTitle", "opensubtitlesApiKey"],
  addons: ["addons", "importAddons", "peerflixRow", "cinemetaRow"],
  torrents: ["torrentsTitle", "torrentsEnabled", "torrentsShare", "torrentsUpload", "torrentsDownload", "torrentsCache"],
  iptv: ["iptv", "iptvPrefs", "iptvAutoRefresh", "iptvEpgEnabled", "iptvWheelZap", "iptvIncludeVod"],
  discord: ["discord", "discordEnable", "discordHeader", "discordShowPoster", "discordShowTime", "discordShowPaused"],
  account: ["account", "profileTitle", "editProfile", "switchProfile", "accountEjflix", "accountCredentials", "accountSignOutAccount", "accountDelete"],
  jellyfin: ["jellyfinTitle", "jellyfinServer", "disconnectServer", "signOut"],
  updates: ["updates", "updateAuto"],
  about: ["about", "version", "sourceCode"],
  parental: ["parentalTitle", "parentalMaxRating", "parentalHideUnrated", "parentalChangePin"],
  trakt: ["traktTitle", "traktImport", "traktSyncBack", "traktClientId"],
};
export type SettingsSectionId = Section;

/** Settings › Account, top: who is using the app, with edit (local profiles) and switch. */
function ProfileCard({
  session,
  server,
  onSessionChange,
  onSwitchProfile,
}: {
  session: Session;
  server: SavedServer | null;
  onSessionChange: (session: Session) => void;
  onSwitchProfile: () => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<LocalProfile | null>(null);
  const local = session.mode === "local";

  const startEditing = async () => {
    const fallback: LocalProfile = {
      id: session.userId,
      name: session.userName,
      avatar: session.avatarUrl ?? "preset:0",
      hasPin: false,
      linked: sessionHasServer(session),
    };
    try {
      const list = await api.localProfilesList();
      setEditing(list.find((p) => p.id === session.userId) ?? fallback);
    } catch {
      setEditing(fallback);
    }
  };

  return (
    <SettingsSection title={t("profileTitle")}>
      {editing ? (
        <div className="p-5">
          <ProfileForm
            initial={editing}
            onCancel={() => setEditing(null)}
            onSaved={(profile) => {
              setEditing(null);
              onSessionChange({ ...session, userName: profile.name, avatarUrl: profile.avatar });
            }}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar src={sessionAvatar(session)} name={session.userName} size={52} />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold tracking-[-0.01em] text-white/95">{session.userName}</p>
              <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12.5px] text-white/55">
                {local ? (
                  t("localProfile")
                ) : (
                  <>
                    <Server size={14} strokeWidth={1.75} className="shrink-0" />
                    <span className="truncate">{server?.serverName ?? session.serverName ?? "Jellyfin"}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {local ? (
              <Pill
                variant="tonal"
                icon={<Pencil size={16} strokeWidth={1.75} />}
                onClick={() => void startEditing()}
              >
                {t("editProfile")}
              </Pill>
            ) : null}
            <Pill
              variant="tonal"
              icon={<Users size={16} strokeWidth={1.75} />}
              onClick={onSwitchProfile}
            >
              {t("switchProfile")}
            </Pill>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}

/** The server behind the profile: what it is and how to leave it. */
function ServerRow({ name, detail }: { name: string; detail: string }) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-white/90 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08),0_0_0_1px_rgb(255_255_255_/_0.06)]">
        <Server size={20} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate text-[14.5px] font-medium tracking-[-0.01em] text-white/92">
          <span className="truncate">{name}</span>
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-success" />
        </p>
        <p className="mt-0.5 truncate text-[12.5px] text-white/55">{detail}</p>
      </div>
    </div>
  );
}

/**
 * Settings › Jellyfin. A local profile links or unlinks a server here; a Jellyfin user
 * sees the server they signed in to and can sign out.
 */
function JellyfinSection({
  session,
  server,
  onSessionChange,
  onLogout,
  onToast,
}: {
  session: Session;
  server: SavedServer | null;
  onSessionChange: (session: Session) => void;
  onLogout: () => void;
  onToast: (message: string, action?: { label: string; run: () => void }) => void;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState("http://localhost:8096");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const linked = sessionHasServer(session);

  if (session.mode !== "local") {
    return (
      <SettingsSection title={t("jellyfinServer")} description={t("jellyfinSignedInHint")}>
        <ServerRow
          name={server?.serverName ?? session.serverName ?? "Jellyfin"}
          detail={[server?.serverUrl ?? session.serverUrl, session.userName].filter(Boolean).join(" · ")}
        />
        <div className="px-5 py-4">
          <ConfirmButton
            confirmLabel={t("signOut")}
            onConfirm={onLogout}
            trigger={(ask) => (
              <Pill variant="tonal" icon={<LogOut size={16} strokeWidth={1.75} />} onClick={ask}>
                {t("signOut")}
              </Pill>
            )}
          />
        </div>
      </SettingsSection>
    );
  }

  const link = async () => {
    setBusy(true);
    setError("");
    try {
      await api.probeServer(url);
      onSessionChange(await api.linkServer(url, username.trim(), password));
      setPassword("");
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    setBusy(true);
    try {
      onSessionChange(await api.unlinkServer());
    } catch (err) {
      onToast(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection title={t("jellyfinServer")} description={linked ? t("serverLinkedHint") : t("linkServerHint")}>
      {linked ? (
        <>
          <ServerRow
            name={session.serverName ?? "Jellyfin"}
            detail={[session.serverUrl, session.jellyfinUserName].filter(Boolean).join(" · ")}
          />
          <div className="px-5 py-4">
            <ConfirmButton
              confirmLabel={t("disconnectServer")}
              onConfirm={() => unlink()}
              trigger={(ask) => (
                <Pill
                  variant="tonal"
                  disabled={busy}
                  icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <Unlink size={16} strokeWidth={1.75} />}
                  onClick={ask}
                >
                  {t("disconnectServer")}
                </Pill>
              )}
            />
          </div>
        </>
      ) : (
        <form
          className="space-y-4 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void link();
          }}
        >
          <div className="grid gap-3 md:grid-cols-[1.4fr_1fr_1fr]">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://192.168.1.10:8096"
              aria-label={t("jellyfinServer")}
              className={field}
            />
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={t("username")}
              aria-label={t("username")}
              className={field}
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("password")}
              aria-label={t("password")}
              className={field}
            />
          </div>
          {error ? <p className="text-[13px] text-danger">{error}</p> : null}
          <Pill
            type="submit"
            variant="primary"
            disabled={busy || !url.trim() || !username.trim()}
            icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <Link2 size={16} strokeWidth={1.75} />}
          >
            {t("connect")}
          </Pill>
        </form>
      )}
    </SettingsSection>
  );
}

/** Reopening Settings lands on the section used last (for the rest of the session). */
let lastSection: Section = "appearance";

export function Settings({
  session,
  server,
  version,
  initialSection,
  sectionRequest = 0,
  onSessionChange,
  onSwitchProfile,
  onLogout,
  onBack,
  onToast,
}: {
  session: Session;
  server: SavedServer | null;
  version: string | null;
  /** Section to open first (defaults to Appearance). */
  initialSection?: SettingsSectionId;
  /** Bumped by every deep link, so the same section can be asked for again after moving away. */
  sectionRequest?: number;
  onSessionChange: (session: Session) => void;
  onSwitchProfile: () => void;
  onLogout: () => void;
  onBack: () => void;
  onToast: (message: string, action?: { label: string; run: () => void }) => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const { settings, update } = useSettings();
  const [rawSection, setSection] = useState<Section>(initialSection ?? lastSection);
  // Language moved into General (appearance).
  const section: Section = rawSection === "language" ? "appearance" : rawSection;
  lastSection = section;
  const [query, setQuery] = useState("");
  const [activeHit, setActiveHit] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLocaleLowerCase();
  const matches = needle
    ? (Object.entries(SEARCH_INDEX) as Array<[Section, MessageKey[]]>).flatMap(([id, keys]) =>
        keys.filter((key) => t(key).toLocaleLowerCase().includes(needle)).map((key) => ({ id, label: t(key) })),
      )
    : [];

  useEffect(() => {
    setActiveHit(0);
  }, [needle]);

  const selectSection = (next: Section) => {
    setSection(next);
    document.querySelector<HTMLElement>("[data-scroll-root]")?.scrollTo({ top: 0 });
  };

  /** Jump to a search hit: open its section, wait for lazy chunk if needed, then highlight the row. */
  const goTo = (id: Section, label: string) => {
    setSection(id);
    setQuery("");
    let attempts = 0;
    const locate = () => {
      const root = document.querySelector("[data-settings-content]");
      const primary = [...(root?.querySelectorAll<HTMLElement>("h3, p") ?? [])].find((el) => el.textContent?.trim() === label);
      const target =
        primary ?? [...(root?.querySelectorAll<HTMLElement>("span") ?? [])].find((el) => el.textContent?.trim() === label);
      if (!target) {
        if (attempts < 16) {
          attempts += 1;
          window.setTimeout(locate, 40);
        }
        return;
      }
      const row = target.closest<HTMLElement>("[data-settings-row], [data-settings-card], section") ?? target;
      row.scrollIntoView({ block: "center", behavior: "smooth" });
      row.classList.remove("setting-hit");
      void row.offsetWidth;
      row.classList.add("setting-hit");
      window.setTimeout(() => row.classList.remove("setting-hit"), 1600);
    };
    window.setTimeout(locate, 50);
  };
  const { appearance, playback } = settings;

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection, sectionRequest]);

  const skipOptions: { value: SkipMode; label: string }[] = [
    { value: "ask", label: t("skipAsk") },
    { value: "auto", label: t("skipAuto") },
    { value: "off", label: t("skipOff") },
  ];
  const countdownOptions: { value: Countdown; label: string }[] = [
    { value: 0, label: t("countdownManual") },
    { value: 5, label: t("countdownSeconds", { n: 5 }) },
    { value: 10, label: t("countdownSeconds", { n: 10 }) },
    { value: 15, label: t("countdownSeconds", { n: 15 }) },
  ];

  // Grouped by what they are for: watching, where the films come from, who you are, the app.
  const sections: {
    id: Section;
    label: string;
    icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
    group: string;
  }[] = [
    { id: "appearance", label: t("general"), icon: Palette, group: t("settingsGroupWatch") },
    { id: "playback", label: t("playback"), icon: Play, group: t("settingsGroupWatch") },
    { id: "addons", label: t("addons"), icon: Puzzle, group: t("settingsGroupSources") },
    { id: "torrents", label: t("torrentsTitle"), icon: Magnet, group: t("settingsGroupSources") },
    { id: "iptv", label: t("iptv"), icon: Tv, group: t("settingsGroupSources") },
    { id: "jellyfin", label: t("jellyfinTitle"), icon: Server, group: t("settingsGroupSources") },
    { id: "account", label: t("account"), icon: Users, group: t("settingsGroupProfile") },
    { id: "parental", label: t("parentalTitle"), icon: ShieldCheck, group: t("settingsGroupProfile") },
    { id: "discord", label: t("discord"), icon: DiscordIcon, group: t("settingsGroupProfile") },
    { id: "trakt", label: t("traktTitle"), icon: Clapperboard, group: t("settingsGroupProfile") },
    { id: "updates", label: t("updates"), icon: RefreshCw, group: "ejFlix" },
    { id: "about", label: t("about"), icon: Info, group: "ejFlix" },
  ];

  const currentSection = sections.find((s) => s.id === section) ?? sections[0];
  const ActiveIcon = currentSection.icon;

  return (
    // Centred on the window, not on the scroller: when a section is tall enough for the
    // scrollbar, it covers the padding instead of shifting the page.
    <div className="page-enter ml-[max(0px,calc((100vw-1160px)/2))] w-[min(1160px,100vw)] px-page pt-24 pb-20">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[248px_minmax(0,1fr)] md:gap-10">
        {/* Sticky left navigation rail on desktop; horizontal strip on narrow windows.
            Negative margin + matching padding keeps outer rings, focus outlines and shadows from clipping against overflow-y-auto. */}
        <aside className="min-w-0 space-y-4 md:sticky md:top-[92px] md:-mx-3 md:-mt-1 md:max-h-[calc(100vh-108px)] md:self-start md:overflow-y-auto md:px-3 md:pt-1 md:pb-4 no-scrollbar">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label={t("back")}
              className="icon-hit grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/[0.06] text-white/90 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.07),0_0_0_1px_rgb(255_255_255_/_0.06)] transition-[background-color,color,transform] duration-150 hover:bg-white/[0.11] hover:text-white"
            >
              <ArrowLeft size={20} strokeWidth={1.75} />
            </button>
            <h1 className="text-[22px] leading-none font-semibold tracking-[-0.02em] text-white/95">{t("settings")}</h1>
          </div>

          <label className="relative flex items-center">
            <span className="sr-only">{t("searchSettings")}</span>
            <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3.5 text-white/45" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && matches.length) {
                  e.preventDefault();
                  setActiveHit((i) => (i + 1) % matches.length);
                } else if (e.key === "ArrowUp" && matches.length) {
                  e.preventDefault();
                  setActiveHit((i) => (i - 1 + matches.length) % matches.length);
                } else if (e.key === "Enter" && matches[activeHit]) {
                  e.preventDefault();
                  goTo(matches[activeHit].id, matches[activeHit].label);
                } else if (e.key === "Escape" && query) {
                  e.stopPropagation();
                  setQuery("");
                }
              }}
              placeholder={t("searchSettings")}
              className={cn(field, "pl-10 pr-10")}
            />
            <button
              type="button"
              tabIndex={query ? 0 : -1}
              aria-label={t("clearSearch")}
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
              className={cn(
                "icon-swap icon-hit absolute right-0 grid h-10 w-10 place-items-center rounded-full text-white/50 hover:text-white",
                query ? "icon-swap-on" : "icon-swap-off pointer-events-none",
              )}
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </label>

          {needle ? (
            <div
              role="listbox"
              aria-label={t("searchSettings")}
              className="space-y-0.5 rounded-2xl bg-surface/90 p-1.5 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.06),0_8px_24px_rgb(0_0_0_/_0.38),0_0_0_1px_rgb(255_255_255_/_0.06)]"
            >
              {matches.length ? (
                matches.map((hit, idx) => (
                  <button
                    key={`${hit.id}:${hit.label}`}
                    type="button"
                    role="option"
                    aria-selected={idx === activeHit}
                    onMouseEnter={() => setActiveHit(idx)}
                    onClick={() => goTo(hit.id, hit.label)}
                    className={cn(
                      "btn-press flex min-h-11 w-full flex-col justify-center rounded-[10px] px-3 py-2 text-left transition-colors duration-100",
                      idx === activeHit ? "bg-white/[0.09] text-white" : "text-white/85 hover:bg-white/[0.06]",
                    )}
                  >
                    <span className="truncate text-[13.5px] font-medium text-white/92">{hit.label}</span>
                    <span className="truncate text-[12px] text-white/45">
                      {sections.find((s) => s.id === hit.id)?.label}
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-3 py-2.5 text-[13px] text-white/50">{t("noResults")}</p>
              )}
            </div>
          ) : (
            <nav
              aria-label={t("settings")}
              className="no-scrollbar -mx-page flex gap-1 overflow-x-auto px-page md:mx-0 md:block md:space-y-0.5 md:overflow-visible md:px-0"
            >
              {sections.map(({ id, label, icon: Icon, group }, i) => {
                const active = section === id;
                return (
                  <Fragment key={id}>
                    {i === 0 || sections[i - 1].group !== group ? (
                      <p
                        className={cn(
                          "hidden px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-white/40 md:block",
                          i > 0 && "pt-4",
                        )}
                      >
                        {group}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => selectSection(id)}
                      className={cn(
                        "group btn-press flex h-10 shrink-0 items-center gap-2.5 rounded-[10px] px-3 text-left text-[14px] whitespace-nowrap transition-[background-color,color,box-shadow,transform] duration-150 ease-std md:w-full",
                        active
                          ? "bg-white/[0.09] font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08),0_0_0_1px_rgb(255_255_255_/_0.06)]"
                          : "font-medium text-white/60 hover:bg-white/[0.05] hover:text-white/92",
                      )}
                    >
                      <Icon
                        size={16}
                        strokeWidth={active ? 2 : 1.75}
                        className={cn(
                          "shrink-0 transition-colors duration-150",
                          active ? "text-white" : "text-white/45 group-hover:text-white/75",
                        )}
                      />
                      <span className="truncate">{label}</span>
                      {/* The section you are in carries the signature ejFlix red dot. */}
                      {active ? <span aria-hidden className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-live" /> : null}
                    </button>
                  </Fragment>
                );
              })}
            </nav>
          )}
        </aside>

        <div className="min-w-0 max-w-[760px]" data-settings-content>
          {/* Active section header */}
          <header className="mb-7 flex items-center gap-3.5 border-b border-white/[0.07] pb-5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-white/[0.06] text-white/90 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08),0_0_0_1px_rgb(255_255_255_/_0.06)]">
              <ActiveIcon size={20} strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-white/45">{currentSection.group}</p>
              <h2 className="truncate text-[22px] leading-tight font-semibold tracking-[-0.02em] text-white/95">
                {currentSection.label}
              </h2>
            </div>
          </header>

          <div className="space-y-7">
            <Suspense fallback={null}>
              {section === "appearance" ? (
                <>
                  <SettingsSection title={t("language")}>
                    <SettingsRow label={t("appLanguage")}>
                      <SegmentedControl<Locale>
                        label={t("appLanguage")}
                        value={locale}
                        options={[
                          { value: "es", label: "Español" },
                          { value: "en", label: "English" },
                        ]}
                        onChange={setLocale}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("contentLanguage")} hint={t("contentLanguageHint")}>
                      <Select
                        label={t("contentLanguage")}
                        value={appearance.contentLanguage}
                        options={[
                          { value: "auto", label: t("contentLanguageAuto") },
                          { value: "source", label: t("contentLanguageSource") },
                          ...CONTENT_LANGUAGES.map(({ tag, label }) => ({ value: tag, label })),
                        ]}
                        onChange={(contentLanguage) => void update({ appearance: { contentLanguage } })}
                      />
                    </SettingsRow>
                  </SettingsSection>

                  <SettingsSection title={t("appearanceScreen")}>
                    <SettingsRow label={t("amoled")} hint={t("amoledHint")}>
                      <Toggle
                        checked={appearance.amoled}
                        onChange={(amoled) => void update({ appearance: { amoled } })}
                        label={t("amoled")}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("posterSize")}>
                      <SegmentedControl
                        label={t("posterSize")}
                        value={appearance.posterSize}
                        options={[
                          { value: "small", label: t("sizeSmall") },
                          { value: "medium", label: t("sizeMedium") },
                          { value: "large", label: t("sizeLarge") },
                        ]}
                        onChange={(posterSize) => void update({ appearance: { posterSize } })}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("autoplayTrailers")} hint={t("autoplayTrailersHint")}>
                      <Toggle
                        checked={appearance.autoplayTrailers}
                        onChange={(autoplayTrailers) => void update({ appearance: { autoplayTrailers } })}
                        label={t("autoplayTrailers")}
                      />
                    </SettingsRow>
                  </SettingsSection>
                </>
              ) : null}

              {section === "playback" ? (
                <>
                  <SettingsSection title={t("skipSectionTitle")} description={t("skipSectionHint")}>
                    <SettingsRow label={t("skipIntro")}>
                      <SegmentedControl
                        label={t("skipIntro")}
                        value={playback.skipIntro}
                        options={skipOptions}
                        onChange={(skipIntro) => void update({ playback: { skipIntro } })}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("skipRecap")}>
                      <SegmentedControl
                        label={t("skipRecap")}
                        value={playback.skipRecap}
                        options={skipOptions}
                        onChange={(skipRecap) => void update({ playback: { skipRecap } })}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("skipOutro")}>
                      <SegmentedControl
                        label={t("skipOutro")}
                        value={playback.skipOutro}
                        options={skipOptions}
                        onChange={(skipOutro) => void update({ playback: { skipOutro } })}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("nextEpisodeCountdown")} hint={t("nextEpisodeCountdownHint")}>
                      <SegmentedControl
                        label={t("nextEpisodeCountdown")}
                        value={playback.nextEpisodeCountdown}
                        options={countdownOptions}
                        onChange={(nextEpisodeCountdown) => void update({ playback: { nextEpisodeCountdown } })}
                      />
                    </SettingsRow>
                  </SettingsSection>
                  <SettingsSection title={t("tracks")}>
                    <SettingsRow label={t("preferredAudio")}>
                      <LanguagePicker
                        kind="audio"
                        label={t("preferredAudio")}
                        value={playback.audioLanguage}
                        onChange={(audioLanguage) => void update({ playback: { audioLanguage } })}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("preferredSubtitles")}>
                      <LanguagePicker
                        kind="subtitle"
                        label={t("preferredSubtitles")}
                        value={playback.subtitleLanguage}
                        onChange={(subtitleLanguage) => void update({ playback: { subtitleLanguage } })}
                      />
                    </SettingsRow>
                  </SettingsSection>
                  <SubtitleStyleSection />
                  <SettingsSection title={t("playbackSpeed")}>
                    <SettingsRow label={t("seekStep")} hint={t("seekStepHint")}>
                      <SegmentedControl<number>
                        label={t("seekStep")}
                        value={playback.seekStep}
                        onChange={(seekStep) => void update({ playback: { seekStep } })}
                        options={[5, 10, 15, 30].map((n) => ({ value: n, label: `${n} s` }))}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("rememberSpeed")} hint={t("rememberSpeedHint")}>
                      <Toggle
                        checked={playback.rememberSpeed}
                        onChange={(rememberSpeed) => void update({ playback: { rememberSpeed } })}
                        label={t("rememberSpeed")}
                      />
                    </SettingsRow>
                    <SettingsRow label={t("showTimeRemaining")}>
                      <Toggle
                        checked={playback.showTimeRemaining}
                        onChange={(showTimeRemaining) => void update({ playback: { showTimeRemaining } })}
                        label={t("showTimeRemaining")}
                      />
                    </SettingsRow>
                  </SettingsSection>
                  <WatchingSection />
                  <OpenSubtitlesSection />
                </>
              ) : null}

              {section === "addons" ? <AddonsSection onToast={onToast} /> : null}

              {section === "torrents" ? <AddonsSection onToast={onToast} part="torrents" /> : null}

              {section === "updates" ? <UpdatesSection version={version} /> : null}

              {section === "iptv" ? <IptvSection onToast={onToast} /> : null}

              {section === "discord" ? <DiscordSection /> : null}

              {section === "account" ? (
                <>
                  <ProfileCard
                    session={session}
                    server={server}
                    onSessionChange={onSessionChange}
                    onSwitchProfile={onSwitchProfile}
                  />
                  <AccountSettings onToast={onToast} />
                </>
              ) : null}

              {section === "jellyfin" ? (
                <JellyfinSection
                  session={session}
                  server={server}
                  onSessionChange={onSessionChange}
                  onLogout={onLogout}
                  onToast={onToast}
                />
              ) : null}

              {section === "about" ? <AboutSection version={version} withUpdates={false} /> : null}

              {section === "parental" ? <ParentalSection onToast={onToast} /> : null}

              {section === "trakt" ? <TraktSection onToast={onToast} /> : null}
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  );
}
