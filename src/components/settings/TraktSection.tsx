import { useCallback, useEffect, useRef, useState } from "react";
import { Download, ExternalLink, KeyRound, LoaderCircle, LogOut, Link2 } from "lucide-react";
import { api } from "../../lib/api";
import { cn } from "../../lib/format";
import { useI18n } from "../../lib/locale-context";
import { errorText } from "../../lib/errors";
import type { TraktDeviceCode, TraktStatus } from "../../lib/types";
import { fieldClass as field, labelClass } from "../../lib/ui";
import { ConfirmButton } from "../ConfirmButton";
import { Pill } from "../Pill";
import { CopySwapIcon, SettingsRow, SettingsSection } from "./SettingsSection";
import { Toggle } from "./Toggle";

const APPS_URL = "https://trakt.tv/oauth/applications";
const REDIRECT_URI = "urn:ietf:wg:oauth:2.0:oob";

/**
 * Settings › Trakt: the user's own API application, the device sign-in (a code typed
 * at trakt.tv/activate while this polls), the import and the sync-back switch.
 */
export function TraktSection({ onToast }: { onToast: (message: string) => void }) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<TraktStatus | null>(null);
  const [editingApp, setEditingApp] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [device, setDevice] = useState<TraktDeviceCode | null>(null);
  const [busy, setBusy] = useState<"app" | "connect" | "import" | null>(null);
  const [copiedKey, setCopiedKey] = useState<"redirect" | "code" | null>(null);
  const [error, setError] = useState("");
  const polling = useRef<number | null>(null);
  const copyTimer = useRef<number | null>(null);
  /** Bumped by every stop: a poll answered after it (cancel, unmount) must not go on. */
  const pollRun = useRef(0);

  const stopPolling = useCallback(() => {
    pollRun.current += 1;
    if (polling.current != null) window.clearTimeout(polling.current);
    polling.current = null;
  }, []);

  useEffect(() => {
    api
      .traktStatus()
      .then((next) => {
        setStatus(next);
        setClientId(next.clientId);
      })
      .catch((err) => setError(errorText(t, err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      stopPolling();
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
    },
    [stopPolling],
  );

  if (!status) {
    return (
      <SettingsSection title={t("traktTitle")}>
        <div className="grid place-items-center py-8">
          {error ? <p className="text-[13px] text-danger">{error}</p> : <LoaderCircle size={20} strokeWidth={1.75} className="animate-spin text-white/45" />}
        </div>
      </SettingsSection>
    );
  }

  const configured = status.clientId !== "" && status.hasSecret;

  const saveApp = async () => {
    setBusy("app");
    setError("");
    try {
      const next = await api.traktSetApp(clientId, clientSecret);
      setStatus(next);
      setClientSecret("");
      setEditingApp(false);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(null);
    }
  };

  const poll = (interval: number) => {
    const run = pollRun.current;
    polling.current = window.setTimeout(async () => {
      try {
        const outcome = await api.traktDevicePoll();
        if (run !== pollRun.current) return;
        if (outcome === "pending") return poll(interval);
        if (outcome === "slow_down") return poll(interval + 5);
        setDevice(null);
        if (outcome === "connected") {
          setStatus(await api.traktStatus());
          onToast(t("traktConnected"));
        } else {
          setError(outcome === "denied" ? t("traktDenied") : t("traktCodeExpired"));
        }
      } catch (err) {
        if (run !== pollRun.current) return;
        setDevice(null);
        setError(errorText(t, err));
      }
    }, interval * 1000);
  };

  const connect = async () => {
    setBusy("connect");
    setError("");
    stopPolling();
    try {
      const code = await api.traktDeviceStart();
      setDevice(code);
      void api.traktOpen(code.verificationUrl).catch(() => undefined);
      poll(code.interval);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(null);
    }
  };

  const runImport = async () => {
    setBusy("import");
    setError("");
    try {
      const report = await api.traktImport();
      setStatus(await api.traktStatus());
      onToast(t("traktImported", { watchlist: report.watchlist, watched: report.watched, episodes: report.episodes }));
      if (report.unmatched || report.skipped) {
        setError(t("traktImportLeftOut", { unmatched: report.unmatched, skipped: report.skipped }));
      }
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(null);
    }
  };

  const copy = (text: string, key: "redirect" | "code") => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedKey(null), 1800);
      onToast(t("traktCopied"));
    });
  };

  return (
    <SettingsSection title={t("traktTitle")} description={t("traktHint")}>
      {!configured || editingApp ? (
        <form
          className="space-y-4 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void saveApp();
          }}
        >
          <ol className="list-decimal space-y-2 pl-5 text-[13px] leading-[1.5] text-white/65">
            <li>
              {t("traktStepCreate")}{" "}
              <button
                type="button"
                onClick={() => void api.traktOpen(APPS_URL)}
                className="inline-flex items-center gap-1 font-medium text-white underline-offset-2 hover:underline"
              >
                trakt.tv/oauth/applications
                <ExternalLink size={12} strokeWidth={1.75} />
              </button>
            </li>
            <li>
              {t("traktStepRedirect")}{" "}
              <button
                type="button"
                onClick={() => copy(REDIRECT_URI, "redirect")}
                className="btn-press inline-flex items-center gap-1.5 rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[12px] text-white/90 shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.08)] hover:bg-white/[0.12]"
                aria-label={t("traktCopyRedirect")}
              >
                {REDIRECT_URI}
                <CopySwapIcon copied={copiedKey === "redirect"} size={12} />
              </button>
            </li>
            <li>{t("traktStepPaste")}</li>
          </ol>
          <div className="grid gap-3 md:grid-cols-2">
            <label>
              <span className={labelClass}>{t("traktClientId")}</span>
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value.trim())}
                spellCheck={false}
                autoComplete="off"
                className={cn(field, "font-mono text-[13px]")}
              />
            </label>
            <label>
              <span className={labelClass}>{t("traktClientSecret")}</span>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value.trim())}
                placeholder={status.hasSecret ? "••••••••" : ""}
                autoComplete="off"
                className={cn(field, "font-mono text-[13px]")}
              />
            </label>
          </div>
          {error ? <p className="text-[13px] text-danger">{error}</p> : null}
          <div className="flex flex-wrap gap-2.5">
            <Pill
              type="submit"
              variant="primary"
              disabled={busy != null || !clientId || (!clientSecret && !status.hasSecret)}
              icon={busy === "app" ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <KeyRound size={16} strokeWidth={1.75} />}
            >
              {t("save")}
            </Pill>
            {configured ? (
              <Pill variant="tonal" onClick={() => setEditingApp(false)}>
                {t("cancel")}
              </Pill>
            ) : null}
          </div>
        </form>
      ) : !status.connected ? (
        <div className="space-y-4 px-5 py-4">
          {device ? (
            <div className="rounded-xl bg-white/[0.04] p-5 text-center shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.06)]">
              <p className="text-[13px] text-white/65">{t("traktEnterCode")}</p>
              <button
                type="button"
                onClick={() => copy(device.userCode, "code")}
                className="btn-press tabular mt-2 inline-flex items-center gap-2.5 rounded-xl px-4 py-1.5 font-mono text-[30px] font-semibold tracking-[0.2em] text-white hover:bg-white/[0.06]"
                aria-label={t("traktCopyCode")}
              >
                {device.userCode}
                <CopySwapIcon copied={copiedKey === "code"} size={18} />
              </button>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <Pill
                  variant="tonal"
                  icon={<ExternalLink size={16} strokeWidth={1.75} />}
                  onClick={() => void api.traktOpen(device.verificationUrl)}
                >
                  {device.verificationUrl.replace(/^https:\/\//, "")}
                </Pill>
                <Pill
                  variant="ghost"
                  onClick={() => {
                    stopPolling();
                    setDevice(null);
                  }}
                >
                  {t("cancel")}
                </Pill>
              </div>
              <p className="mt-4 inline-flex items-center gap-2 text-[12px] text-white/50">
                <LoaderCircle size={14} strokeWidth={1.75} className="animate-spin" />
                {t("traktWaiting")}
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              <Pill
                variant="primary"
                disabled={busy != null}
                icon={busy === "connect" ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <Link2 size={16} strokeWidth={1.75} />}
                onClick={() => void connect()}
              >
                {t("traktConnect")}
              </Pill>
              <Pill variant="tonal" icon={<KeyRound size={16} strokeWidth={1.75} />} onClick={() => setEditingApp(true)}>
                {t("traktChangeApp")}
              </Pill>
            </div>
          )}
          {error ? <p className="text-[13px] text-danger">{error}</p> : null}
        </div>
      ) : (
        <>
          <div className="px-5 py-4">
            <p className="flex items-center gap-2 text-[14.5px] font-medium tracking-[-0.01em] text-white/92">
              <span>{t("traktSignedInAs", { name: status.username || "Trakt" })}</span>
              <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-success" />
            </p>
            <p className="tabular mt-0.5 text-[12.5px] text-white/50">
              {status.lastImportMs
                ? t("traktLastImport", { date: new Date(status.lastImportMs).toLocaleString(locale) })
                : t("traktNeverImported")}
            </p>
          </div>
          <SettingsRow label={t("traktImport")} hint={t("traktImportHint")}>
            <Pill
              variant="tonal"
              disabled={busy != null}
              icon={busy === "import" ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <Download size={16} strokeWidth={1.75} />}
              onClick={() => void runImport()}
            >
              {busy === "import" ? t("traktImporting") : t("traktImportNow")}
            </Pill>
          </SettingsRow>
          <SettingsRow label={t("traktSyncBack")} hint={t("traktSyncBackHint")}>
            <Toggle
              checked={status.syncBack}
              onChange={(on) => void api.traktSetSyncBack(on).then(setStatus).catch((err) => setError(errorText(t, err)))}
              label={t("traktSyncBack")}
            />
          </SettingsRow>
          {error ? <p className="px-5 py-3 text-[13px] text-danger">{error}</p> : null}
          <div className="flex flex-wrap gap-2.5 px-5 py-4">
            <ConfirmButton
              confirmLabel={t("traktDisconnect")}
              onConfirm={async () => {
                try {
                  setStatus(await api.traktDisconnect());
                } catch (err) {
                  setError(errorText(t, err));
                }
              }}
              trigger={(ask) => (
                <Pill variant="tonal" icon={<LogOut size={16} strokeWidth={1.75} />} onClick={ask}>
                  {t("traktDisconnect")}
                </Pill>
              )}
            />
          </div>
        </>
      )}
    </SettingsSection>
  );
}
