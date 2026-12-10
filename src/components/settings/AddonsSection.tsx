import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Plus, Puzzle, Settings2, Trash2 } from "lucide-react";
import type { AddonInfo, TorrentCacheInfo } from "../../lib/types";
import { api } from "../../lib/api";
import { formatSize, isPeerflixUrl } from "../../lib/addons";
import { useI18n } from "../../lib/locale-context";
import { errorText } from "../../lib/errors";
import { useSettings } from "../../lib/settings-context";
import { Select } from "../Select";
import { Pill } from "../Pill";
import { SettingsRow, SettingsSection } from "./SettingsSection";
import { Toggle } from "./Toggle";
import { ConfirmButton } from "../ConfirmButton";
import { fieldClass } from "../../lib/ui";
import { cn } from "../../lib/format";
import { AddonImport } from "../AddonImport";
import { ListRowsSkeleton } from "../Skeletons";
import { useSettingsIntent } from "../../lib/settings-intent";

/** Disk the torrent cache may take, in GB. */
const CACHE_SIZES = [2, 5, 10, 20, 50, 100];
/** Bandwidth caps offered, in KB/s; 0 is no cap. */
const RATE_CAPS = [0, 256, 512, 1024, 2048, 5120, 10240];

function rateLabel(kbps: number, none: string): string {
  if (!kbps) return none;
  return kbps >= 1024 ? `${kbps / 1024} MB/s` : `${kbps} KB/s`;
}

/** Settings › Addons: Stremio addon manifests (catalogs + online sources). */
export function AddonsSection({
  onToast,
  part = "addons",
}: {
  onToast: (message: string, action?: { label: string; run: () => void }) => void;
  /** Settings shows the addons and the torrent engine as two sections. */
  part?: "addons" | "torrents";
}) {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const [addons, setAddons] = useState<AddonInfo[] | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [cache, setCache] = useState<TorrentCacheInfo | null>(null);
  const importRef = useRef<HTMLDivElement>(null);

  // "Import addons" from an empty screen or the palette: bring the import panel up.
  useSettingsIntent("addons-import", () => {
    const panel = importRef.current;
    if (!panel) return;
    panel.scrollIntoView({ block: "center", behavior: "smooth" });
    panel.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
  });

  useEffect(() => {
    let alive = true;
    api
      .torrentCacheInfo()
      .then((info) => {
        if (alive) setCache(info);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const clearCache = async () => {
    try {
      setCache(await api.torrentCacheClear());
      onToast(t("torrentsCacheCleared"));
    } catch (err) {
      onToast(errorText(t, err));
    }
  };

  const cacheUsage = cache
    ? cache.torrents
      ? t("torrentsCacheUsage", { size: formatSize(cache.bytes) || "0 MB", count: String(cache.torrents) })
      : t("torrentsCacheEmpty")
    : "";
  const key = `${settings.addons.urls.join("|")}|${settings.addons.cinemeta}|${settings.addons.peerflix}|${settings.addons.disabled.join("|")}`;

  /** Switches one addon off (kept in the list) or back on. */
  const setEnabled = (addon: AddonInfo, enabled: boolean) => {
    // The built-ins are not in the URL list: each has a switch of its own.
    if (addon.builtin) {
      void update({ addons: isPeerflixUrl(addon.url) ? { peerflix: enabled } : { cinemeta: enabled } });
      return;
    }
    const current = settings.addons.disabled;
    const disabled = enabled ? current.filter((u) => u !== addon.url) : [...current.filter((u) => u !== addon.url), addon.url];
    void update({ addons: { disabled } });
  };

  useEffect(() => {
    let alive = true;
    api
      .addonsAll()
      .then((list) => {
        if (alive) setAddons(list);
      })
      .catch(() => {
        if (alive) setAddons([]);
      });
    return () => {
      alive = false;
    };
  }, [key]);

  const add = async () => {
    const value = url.trim();
    if (!value) return;
    setBusy(true);
    try {
      const info = await api.addonAdd(value);
      setUrl("");
      onToast(t("addonAdded", { name: info.name }));
    } catch (err) {
      onToast(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  /** Removes at once and offers Undo, which adds it back in the same on/off state. */
  const remove = async (addon: AddonInfo) => {
    const wasOff = settings.addons.disabled.includes(addon.url);
    try {
      await api.addonRemove(addon.url);
      onToast(t("addonRemoved", { name: addon.name }), {
        label: t("undo"),
        run: () => {
          void api
            .addonAdd(addon.url)
            .then(() => {
              if (wasOff) void update({ addons: { disabled: [...settings.addons.disabled.filter((u) => u !== addon.url), addon.url] } });
            })
            .catch((err) => onToast(errorText(t, err)));
        },
      });
    } catch (err) {
      onToast(errorText(t, err));
    }
  };

  return part === "addons" ? (
    <>
      <SettingsSection title={t("addons")} description={t("addonsHint")}>
        <form
          className="flex flex-wrap gap-2.5 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={t("addonUrlPlaceholder")}
            aria-label={t("addAddon")}
            className={cn(fieldClass, "min-w-0 flex-1")}
          />
          <Pill
            type="submit"
            variant="primary"
            disabled={busy || !url.trim()}
            icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <Plus size={16} strokeWidth={2} />}
          >
            {t("addAddon")}
          </Pill>
        </form>
        {addons == null ? (
          <div className="px-5 py-2">
            <ListRowsSkeleton />
          </div>
        ) : addons.length ? (
          addons.map((addon) => (
            <div
              key={addon.url}
              data-settings-row
              className={cn(
                "flex items-center gap-4 px-5 py-3.5 transition-opacity duration-150",
                !addon.enabled && "opacity-55",
              )}
            >
              <span className="img-outline grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/[0.06] text-white/60">
                {addon.logo ? (
                  <img src={addon.logo} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Puzzle size={20} strokeWidth={1.75} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-medium tracking-[-0.01em] text-white/92">
                  <span className="truncate">{addon.name}</span>
                  {addon.version ? <span className="tabular text-[11.5px] font-normal text-white/45">v{addon.version}</span> : null}
                  {addon.builtin ? (
                    <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-medium text-white/60">
                      {t("builtinAddon")}
                    </span>
                  ) : null}
                  {!addon.enabled ? (
                    <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-medium text-white/60">
                      {t("addonOff")}
                    </span>
                  ) : null}
                </p>
                {addon.builtin ? (
                  <p className="mt-0.5 text-[12.5px] leading-[1.45] text-white/55">
                    {isPeerflixUrl(addon.url) ? t("peerflixHint") : t("cinemetaHint")}
                  </p>
                ) : (
                  <p className="mt-0.5 truncate text-[12.5px] text-white/55 tabular">
                    {addon.description || addon.url}
                    {addon.catalogs.length ? `, ${addon.catalogs.length} ${t("catalogs")}` : ""}
                    {addon.resources.includes("stream") ? `, ${t("streams")}` : ""}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Toggle checked={addon.enabled} onChange={(on) => setEnabled(addon, on)} label={addon.name} />
                {addon.configureUrl ? (
                  <button
                    type="button"
                    onClick={() => void api.openExternal(addon.configureUrl ?? "").catch((err) => onToast(errorText(t, err)))}
                    aria-label={t("configureAddon")}
                    title={t("configureAddon")}
                    className="icon-hit grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/50 hover:bg-white/[0.08] hover:text-white"
                  >
                    <Settings2 size={16} strokeWidth={1.75} />
                  </button>
                ) : (
                  // Empty slots keep every switch aligned in one column.
                  <span aria-hidden className="w-10 shrink-0" />
                )}
                {/* Built-ins (Peerflix, Cinemeta) are switched off, never removed. */}
                {addon.builtin ? (
                  <span aria-hidden className="w-10 shrink-0" />
                ) : (
                  <button
                    type="button"
                    onClick={() => void remove(addon)}
                    aria-label={`${t("removeAddon")}: ${addon.name}`}
                    title={t("removeAddon")}
                    className="icon-hit grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/50 hover:bg-danger/15 hover:text-danger"
                  >
                    <Trash2 size={16} strokeWidth={1.75} />
                  </button>
                )}
              </div>
            </div>
          ))
        ) : (
          <p className="px-5 py-4 text-[13px] text-white/50">{t("noAddons")}</p>
        )}
      </SettingsSection>
      <SettingsSection title={t("importAddons")} description={t("importAddonsHint")}>
        <div ref={importRef} className="max-w-[560px] px-5 py-4">
          <AddonImport />
        </div>
      </SettingsSection>
    </>
  ) : (
    <>
      <SettingsSection title={t("torrentsTitle")} description={t("torrentsDescription")}>
        <SettingsRow label={t("torrentsEnabled")} hint={t("torrentsEnabledHint")}>
          <Toggle
            checked={settings.torrents.enabled}
            onChange={(enabled) => {
              void update({ torrents: { enabled } });
              if (!enabled) void api.torrentPauseAll().catch(() => undefined);
            }}
            label={t("torrentsEnabled")}
          />
        </SettingsRow>
        <SettingsRow label={t("torrentsShare")} hint={t("torrentsShareHint")}>
          <Toggle
            checked={settings.torrents.share}
            onChange={(share) => void update({ torrents: { share } })}
            label={t("torrentsShare")}
          />
        </SettingsRow>
        <SettingsRow label={t("torrentsUpload")} hint={t("torrentsUploadHint")}>
          <Select
            label={t("torrentsUpload")}
            value={String(settings.torrents.uploadKbps)}
            onChange={(value) => void update({ torrents: { uploadKbps: Number(value) } })}
            className="min-w-[136px]"
            options={RATE_CAPS.map((kb) => ({ value: String(kb), label: rateLabel(kb, t("torrentsNoLimit")) }))}
          />
        </SettingsRow>
        <SettingsRow label={t("torrentsDownload")} hint={t("torrentsDownloadHint")}>
          <Select
            label={t("torrentsDownload")}
            value={String(settings.torrents.downloadKbps)}
            onChange={(value) => void update({ torrents: { downloadKbps: Number(value) } })}
            className="min-w-[136px]"
            options={RATE_CAPS.map((kb) => ({ value: String(kb), label: rateLabel(kb, t("torrentsNoLimit")) }))}
          />
        </SettingsRow>
        <SettingsRow
          label={t("torrentsCache")}
          hint={[t("torrentsCacheHint"), cacheUsage].filter(Boolean).join(" ")}
          hintTone="tabular"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Select
              label={t("torrentsCache")}
              value={String(settings.torrents.cacheGb)}
              onChange={(value) => void update({ torrents: { cacheGb: Number(value) } })}
              className="min-w-[110px]"
              options={CACHE_SIZES.map((gb) => ({ value: String(gb), label: `${gb} GB` }))}
            />
            <ConfirmButton
              confirmLabel={t("torrentsClearCache")}
              onConfirm={() => clearCache()}
              trigger={(ask) => (
                <Pill
                  variant="tonal"
                  disabled={!cache?.torrents}
                  icon={<Trash2 size={16} strokeWidth={1.75} />}
                  onClick={ask}
                >
                  {t("torrentsClearCache")}
                </Pill>
              )}
            />
          </div>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}
