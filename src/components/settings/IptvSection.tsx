import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  FileText,
  Link2,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Upload,
} from "lucide-react";
import type { IptvSource, IptvSourceKind, XtreamAccount } from "../../lib/types";
import { api } from "../../lib/api";
import { cn } from "../../lib/format";
import { formatAgo } from "../../lib/iptv";
import { useI18n } from "../../lib/locale-context";
import { errorText } from "../../lib/errors";
import { useSettings } from "../../lib/settings-context";
import { SegmentedControl } from "./SegmentedControl";
import { SettingsRow, SettingsSection } from "./SettingsSection";
import { Toggle } from "./Toggle";
import { Pill } from "../Pill";
import { ConfirmButton } from "../ConfirmButton";
import { fieldClass as field, labelClass } from "../../lib/ui";
import { ListRowsSkeleton } from "../Skeletons";
import { useSettingsIntent } from "../../lib/settings-intent";

type Form = {
  id: string | null;
  name: string;
  kind: IptvSourceKind;
  url: string;
  path: string;
  username: string;
  password: string;
  epgUrl: string;
  output: "ts" | "m3u8";
  userAgent: string;
  includeVod: boolean;
  enabled: boolean;
  /** Content of a playlist picked with the file input (imported on save). */
  fileText: string | null;
  fileName: string;
};

const EMPTY: Form = {
  id: null,
  name: "",
  kind: "m3uUrl",
  url: "",
  path: "",
  username: "",
  password: "",
  epgUrl: "",
  output: "ts",
  userAgent: "",
  includeVod: false,
  enabled: true,
  fileText: null,
  fileName: "",
};

function formOf(source: IptvSource): Form {
  return {
    id: source.id,
    name: source.name,
    kind: source.kind,
    url: source.url,
    path: source.imported ? "" : source.path,
    username: source.username,
    password: "",
    epgUrl: source.epgUrl,
    output: source.output === "m3u8" ? "m3u8" : "ts",
    userAgent: source.userAgent,
    includeVod: source.includeVod,
    enabled: source.enabled,
    fileText: null,
    fileName: source.imported ? source.path : "",
  };
}

/** Settings › IPTV: playlists (M3U by URL or file), Xtream Codes accounts, guide and preferences. */
export function IptvSection({ onToast }: { onToast: (message: string, action?: { label: string; run: () => void }) => void }) {
  const { t, locale } = useI18n();
  const { settings, update } = useSettings();
  const prefs = settings.iptv;
  const [sources, setSources] = useState<IptvSource[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [account, setAccount] = useState<XtreamAccount | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // "Add list" from the TV tab or the palette: open the form straight away.
  useSettingsIntent("iptv-add", () => {
    setForm((current) => current ?? { ...EMPTY });
    setError("");
    setAccount(null);
  });

  const load = async () => {
    try {
      setSources((await api.iptvStatus()).sources);
    } catch {
      setSources([]);
    }
  };

  useEffect(() => {
    void load();
    const unlisten = api.onIptvChanged(() => void load());
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  const pickFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setForm((f) => (f ? { ...f, fileText: text, fileName: file.name, path: "", name: f.name || file.name.replace(/\.[^.]+$/, "") } : f));
    } catch {
      setError(t("iptvFileError"));
    }
  };

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError("");
    try {
      let id = form.id;
      if (form.kind === "m3uFile" && form.fileText != null) {
        const imported = await api.iptvSourceImport({ id, name: form.name, fileName: form.fileName, text: form.fileText });
        id = imported.id;
      }
      const saved = await api.iptvSourceSave({
        id,
        name: form.name,
        kind: form.kind,
        url: form.url,
        path: form.kind === "m3uFile" ? form.path : "",
        username: form.username,
        password: form.password || null,
        epgUrl: form.epgUrl,
        output: form.output,
        userAgent: form.userAgent,
        includeVod: form.includeVod,
        enabled: form.enabled,
      });
      setForm(null);
      setAccount(null);
      onToast(t("iptvSaved", { name: saved.name }));
      void load();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    if (!form) return;
    setChecking(true);
    setError("");
    setAccount(null);
    try {
      setAccount(await api.iptvXtreamCheck({ url: form.url, username: form.username, password: form.password, userAgent: form.userAgent }));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setChecking(false);
    }
  };

  const remove = async (source: IptvSource) => {
    try {
      await api.iptvSourceRemove(source.id);
      if (form?.id === source.id) setForm(null);
      void load();
    } catch (err) {
      onToast(errorText(t, err));
    }
  };

  const refresh = (source: IptvSource) => {
    api.iptvRefresh(source.id).catch((err) => onToast(errorText(t, err)));
  };

  const kindLabel = (kind: IptvSourceKind) =>
    kind === "xtream" ? t("iptvKindXtream") : kind === "m3uFile" ? t("iptvKindM3uFile") : t("iptvKindM3uUrl");
  const KindIcon = ({ kind }: { kind: IptvSourceKind }) =>
    kind === "xtream" ? (
      <Server size={20} strokeWidth={1.75} />
    ) : kind === "m3uFile" ? (
      <FileText size={20} strokeWidth={1.75} />
    ) : (
      <Link2 size={20} strokeWidth={1.75} />
    );

  const accountLine = (info: XtreamAccount) => {
    const parts = [
      info.status.toLowerCase() === "active" ? t("iptvAccountActive") : info.status,
      info.expiresMs ? t("iptvAccountExpires", { date: new Date(info.expiresMs).toLocaleDateString(locale === "en" ? "en-GB" : "es-ES") }) : null,
      info.maxConnections != null
        ? t("iptvAccountConnections", { n: info.activeConnections != null ? `${info.activeConnections}/${info.maxConnections}` : String(info.maxConnections) })
        : null,
      info.trial ? t("iptvAccountTrial") : null,
    ];
    return parts.filter(Boolean).join(", ");
  };

  const statusLine = (source: IptvSource) => {
    if (source.loading) {
      return (
        <span className="flex items-center gap-1.5">
          <LoaderCircle size={13} strokeWidth={1.75} className="animate-spin" />
          {t("iptvDownloading")}
        </span>
      );
    }
    if (source.error) {
      return (
        <span className="flex items-center gap-1.5 text-danger">
          <AlertCircle size={13} strokeWidth={1.75} />
          {errorText(t, source.error)}
        </span>
      );
    }
    if (!source.channelCount) return t("iptvNotLoaded");
    const parts = [
      source.channelCount === 1 ? t("iptvChannelsOne") : t("iptvChannels", { n: source.channelCount }),
      source.groupCount === 1 ? t("iptvGroupsOne") : t("iptvGroups", { n: source.groupCount }),
      source.epgChannels ? t("iptvEpgChannels", { n: source.epgChannels }) : source.epgError ? t("iptvEpgError") : t("iptvEpgNone"),
      source.updatedMs ? t("iptvUpdated", { time: formatAgo(source.updatedMs, locale) }) : null,
    ];
    return parts.filter(Boolean).join(", ");
  };

  const editing = form != null;

  return (
    <>
      <SettingsSection title={t("iptv")} description={t("iptvHint")}>
        {sources == null ? (
          <div className="px-5 py-2">
            <ListRowsSkeleton />
          </div>
        ) : sources.length ? (
          sources.map((source) => (
            <div
              key={source.id}
              data-settings-row
              className={cn("flex items-center gap-4 px-5 py-3.5 transition-opacity duration-150", !source.enabled && "opacity-55")}
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-white/85 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08),0_0_0_1px_rgb(255_255_255_/_0.06)]">
                <KindIcon kind={source.kind} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-medium tracking-[-0.01em] text-white/92">
                  <span className="truncate">{source.name}</span>
                  <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-medium text-white/60">
                    {kindLabel(source.kind)}
                  </span>
                  {!source.enabled ? (
                    <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-medium text-white/60">
                      {t("iptvDisabled")}
                    </span>
                  ) : null}
                </p>
                <p className="tabular mt-0.5 truncate text-[12.5px] text-white/55">{statusLine(source)}</p>
                {source.account ? <p className="tabular truncate text-[12.5px] text-white/45">{accountLine(source.account)}</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => refresh(source)}
                  disabled={source.loading || !source.enabled}
                  aria-label={t("iptvRefresh")}
                  title={t("iptvRefresh")}
                  className="icon-hit grid h-10 w-10 place-items-center rounded-full text-white/50 hover:bg-white/[0.08] hover:text-white disabled:opacity-45"
                >
                  <RefreshCw size={16} strokeWidth={1.75} className={source.loading ? "animate-spin" : ""} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForm(formOf(source));
                    setError("");
                    setAccount(null);
                  }}
                  aria-label={`${t("iptvEditSource")}: ${source.name}`}
                  title={t("edit")}
                  className="icon-hit grid h-10 w-10 place-items-center rounded-full text-white/50 hover:bg-white/[0.08] hover:text-white"
                >
                  <Pencil size={16} strokeWidth={1.75} />
                </button>
                <ConfirmButton
                  confirmLabel={t("delete")}
                  onConfirm={() => remove(source)}
                  trigger={(ask) => (
                    <button
                      type="button"
                      onClick={ask}
                      aria-label={t("iptvRemove")}
                      title={t("iptvRemove")}
                      className="icon-hit grid h-10 w-10 place-items-center rounded-full text-white/50 hover:bg-danger/15 hover:text-danger"
                    >
                      <Trash2 size={16} strokeWidth={1.75} />
                    </button>
                  )}
                />
              </div>
            </div>
          ))
        ) : (
          <p className="px-5 py-4 text-[13px] text-white/50">{t("iptvNoSourcesYet")}</p>
        )}
        {!editing ? (
          <div className="px-5 py-4">
            <Pill
              variant="primary"
              icon={<Plus size={16} strokeWidth={2} />}
              onClick={() => {
                setForm({ ...EMPTY });
                setError("");
                setAccount(null);
              }}
            >
              {t("iptvAddSource")}
            </Pill>
          </div>
        ) : null}
      </SettingsSection>

      {form ? (
        <SettingsSection title={form.id ? t("iptvEditSource") : t("iptvAddSource")}>
          <form
            className="space-y-4 px-5 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <SegmentedControl<IptvSourceKind>
              label={t("iptvKind")}
              value={form.kind}
              options={[
                { value: "m3uUrl", label: t("iptvKindM3uUrl") },
                { value: "m3uFile", label: t("iptvKindM3uFile") },
                { value: "xtream", label: t("iptvKindXtream") },
              ]}
              onChange={(kind) => {
                set("kind", kind);
                setAccount(null);
              }}
            />
            <label className="block">
              <span className={labelClass}>{t("iptvSourceName")}</span>
              <input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder={t("iptvSourceNamePlaceholder")} className={field} />
            </label>

            {form.kind === "m3uUrl" ? (
              <label className="block">
                <span className={labelClass}>{t("iptvUrl")}</span>
                <input value={form.url} onChange={(e) => set("url", e.target.value)} placeholder={t("iptvUrlPlaceholder")} className={field} spellCheck={false} />
              </label>
            ) : null}

            {form.kind === "m3uFile" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".m3u,.m3u8,.txt,audio/x-mpegurl,application/x-mpegurl,application/vnd.apple.mpegurl"
                    className="hidden"
                    onChange={(e) => {
                      void pickFile(e.target.files?.[0] ?? null);
                      e.target.value = "";
                    }}
                  />
                  <Pill variant="tonal" icon={<Upload size={16} strokeWidth={1.75} />} onClick={() => fileInput.current?.click()}>
                    {t("iptvChooseFile")}
                  </Pill>
                  {form.fileName ? <span className="text-[13px] text-white/65">{t("iptvFileChosen", { name: form.fileName })}</span> : null}
                </div>
                <label className="block">
                  <span className={labelClass}>{t("iptvFilePath")}</span>
                  <input
                    value={form.path}
                    onChange={(e) => set("path", e.target.value)}
                    placeholder={t("iptvPathPlaceholder")}
                    className={field}
                    spellCheck={false}
                  />
                  <span className="mt-1 block text-[12px] text-white/45">{t("iptvFilePathHint")}</span>
                </label>
              </div>
            ) : null}

            {form.kind === "xtream" ? (
              <div className="space-y-3">
                <label className="block">
                  <span className={labelClass}>{t("iptvXtreamUrl")}</span>
                  <input value={form.url} onChange={(e) => set("url", e.target.value)} placeholder={t("iptvServerPlaceholder")} className={field} spellCheck={false} />
                  <span className="mt-1 block text-[12px] text-white/45">{t("iptvXtreamUrlHint")}</span>
                </label>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="block">
                    <span className={labelClass}>{t("username")}</span>
                    <input value={form.username} onChange={(e) => set("username", e.target.value)} className={field} spellCheck={false} autoComplete="off" />
                  </label>
                  <label className="block">
                    <span className={labelClass}>{t("password")}</span>
                    <input
                      type="password"
                      value={form.password}
                      onChange={(e) => set("password", e.target.value)}
                      placeholder={form.id ? t("iptvPasswordKeep") : ""}
                      className={field}
                      autoComplete="new-password"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Pill
                    variant="tonal"
                    disabled={checking || !form.url.trim()}
                    icon={checking ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <Server size={16} strokeWidth={1.75} />}
                    onClick={() => void check()}
                  >
                    {checking ? t("iptvChecking") : t("iptvCheck")}
                  </Pill>
                  {account ? <span className="tabular text-[13px] text-white/70">{accountLine(account)}</span> : null}
                </div>
                <div className="overflow-hidden rounded-xl bg-white/[0.03] shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.05)] divide-y divide-white/[0.06]">
                  <SettingsRow label={t("iptvOutput")} hint={t("iptvOutputHint")} className="px-4 py-3.5">
                    <SegmentedControl<"ts" | "m3u8">
                      label={t("iptvOutput")}
                      value={form.output}
                      options={[
                        { value: "ts", label: t("iptvOutputTs") },
                        { value: "m3u8", label: t("iptvOutputHls") },
                      ]}
                      onChange={(output) => set("output", output)}
                    />
                  </SettingsRow>
                  <SettingsRow label={t("iptvIncludeVod")} hint={t("iptvIncludeVodHint")} className="px-4 py-3.5">
                    <Toggle checked={form.includeVod} onChange={(v) => set("includeVod", v)} label={t("iptvIncludeVod")} />
                  </SettingsRow>
                </div>
              </div>
            ) : null}

            <label className="block">
              <span className={labelClass}>{t("iptvEpgUrl")}</span>
              <input value={form.epgUrl} onChange={(e) => set("epgUrl", e.target.value)} placeholder="https://…/guide.xml.gz" className={field} spellCheck={false} />
              <span className="mt-1 block text-[12px] text-white/45">{form.kind === "xtream" ? t("iptvEpgHintXtream") : t("iptvEpgHint")}</span>
            </label>
            <label className="block">
              <span className={labelClass}>{t("iptvUserAgent")}</span>
              <input value={form.userAgent} onChange={(e) => set("userAgent", e.target.value)} placeholder="VLC/3.0.20 LibVLC/3.0.20" className={field} spellCheck={false} />
              <span className="mt-1 block text-[12px] text-white/45">{t("iptvUserAgentHint")}</span>
            </label>
            {form.id ? (
              <div className="overflow-hidden rounded-xl bg-white/[0.03] shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.05)]">
                <SettingsRow label={t("iptvEnabled")} hint={t("iptvEnabledHint")} className="px-4 py-3.5">
                  <Toggle checked={form.enabled} onChange={(v) => set("enabled", v)} label={t("iptvEnabled")} />
                </SettingsRow>
              </div>
            ) : null}

            {error ? (
              <p className="flex items-center gap-1.5 text-[13px] text-danger">
                <AlertCircle size={14} strokeWidth={1.75} />
                {error}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Pill
                type="submit"
                variant="primary"
                disabled={
                  busy ||
                  (form.kind === "m3uUrl" && !form.url.trim()) ||
                  (form.kind === "xtream" && (!form.url.trim() || !form.username.trim() || (!form.password && !form.id))) ||
                  (form.kind === "m3uFile" && form.fileText == null && !form.path.trim() && !form.fileName)
                }
                icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : undefined}
              >
                {t("save")}
              </Pill>
              <Pill
                variant="tonal"
                onClick={() => {
                  setForm(null);
                  setError("");
                  setAccount(null);
                }}
              >
                {t("cancel")}
              </Pill>
            </div>
          </form>
        </SettingsSection>
      ) : null}

      <SettingsSection title={t("iptvPrefs")}>
        <SettingsRow label={t("iptvAutoRefresh")} hint={t("iptvAutoRefreshHint")}>
          <Toggle checked={prefs.autoRefresh} onChange={(autoRefresh) => void update({ iptv: { autoRefresh } })} label={t("iptvAutoRefresh")} />
        </SettingsRow>
        <SettingsRow label={t("iptvEpgEnabled")} hint={t("iptvEpgEnabledHint")}>
          <Toggle checked={prefs.epg} onChange={(epg) => void update({ iptv: { epg } })} label={t("iptvEpgEnabled")} />
        </SettingsRow>
        <SettingsRow label={t("iptvWheelZap")} hint={t("iptvWheelZapHint")}>
          <Toggle checked={prefs.wheelZap} onChange={(wheelZap) => void update({ iptv: { wheelZap } })} label={t("iptvWheelZap")} />
        </SettingsRow>
      </SettingsSection>
    </>
  );
}
