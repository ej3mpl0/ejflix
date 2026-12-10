import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircle, LogOut, RefreshCw, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import type { AccountStatus, MfaEnrollment } from "../../lib/types";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/locale-context";
import { authErrorText } from "../../lib/account-errors";
import { CopySwapIcon, SettingsRow, SettingsSection } from "../settings/SettingsSection";
import { Toggle } from "../settings/Toggle";
import { Pill } from "../Pill";
import { AccountPanel } from "./AccountPanel";
import { fieldClass as field } from "../../lib/ui";
import { ListRowsSkeleton } from "../Skeletons";

/** Settings › Account: the ejFlix account of the active profile. */
export function AccountSettings({ onToast }: { onToast: (message: string, action?: { label: string; run: () => void }) => void }) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [enroll, setEnroll] = useState<MfaEnrollment | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [code, setCode] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const copyTimer = useRef<number | null>(null);

  const reload = useCallback(async () => {
    setLoadError("");
    try {
      setStatus(await api.accountStatus());
    } catch (err) {
      setStatus(null);
      setLoadError(authErrorText(err, t));
    }
  }, [t]);

  useEffect(() => {
    void reload();
    const unlisten = api.onAccountChanged(setStatus);
    return () => {
      void unlisten.then((fn) => fn());
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
    };
  }, [reload]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote("");
    try {
      await fn();
    } catch (err) {
      const text = authErrorText(err, t);
      setNote(text);
      onToast(text);
    } finally {
      setBusy(false);
    }
  };

  if (!status) {
    return (
      <SettingsSection title={t("accountEjflix")}>
        {loadError ? (
          <div className="flex flex-wrap items-center gap-4 px-5 py-4">
            <p className="min-w-0 flex-1 text-[13px] text-danger">{loadError}</p>
            <Pill variant="tonal" icon={<RefreshCw size={16} strokeWidth={1.75} />} onClick={() => void reload()}>
              {t("retry")}
            </Pill>
          </div>
        ) : (
          <div role="status" aria-label={t("accountWorking")} className="px-5 py-2">
            <ListRowsSkeleton rows={1} />
          </div>
        )}
      </SettingsSection>
    );
  }

  if (!status.signedIn || status.mfaRequired) {
    return (
      <SettingsSection
        title={t("accountEjflix")}
        description={status.mfaRequired ? (status.email ?? undefined) : t("accountIntroText")}
      >
        <div className="max-w-[440px] px-5 py-5">
          <AccountPanel
            key={status.mfaRequired ? "mfa" : "signin"}
            initialMode={status.mfaRequired ? "mfa" : "signin"}
            onSignedIn={() => void reload()}
            onToast={onToast}
          />
          {status.mfaRequired ? (
            <Pill
              variant="tonal"
              disabled={busy}
              icon={<LogOut size={16} strokeWidth={1.75} />}
              onClick={() => void run(async () => setStatus(await api.accountSignOut()))}
              className="mt-4"
            >
              {t("accountSignOutAccount")}
            </Pill>
          ) : null}
        </div>
      </SettingsSection>
    );
  }

  const lastSync = status.lastSyncMs
    ? t("accountLastSync", {
        time: new Date(status.lastSyncMs).toLocaleString(locale === "es" ? "es-ES" : "en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        }),
      })
    : t("accountNeverSynced");

  const syncNow = () =>
    run(async () => {
      const report = await api.accountSyncNow();
      if (report.skipped === "mfa_required") {
        setNote(t("accountSyncSkippedMfa"));
        return;
      }
      if (report.skipped?.endsWith(":too_large")) {
        setNote(t("authErrDocTooLarge"));
        return;
      }
      setNote(
        `${t("accountSynced")} ${t("accountSyncedDetail", {
          pushed: report.pushed.length,
          pulled: report.pulled.length,
        })}`,
      );
    });

  const startEnroll = () =>
    run(async () => {
      setCode("");
      setEnroll(await api.accountMfaEnroll());
    });

  const confirmEnroll = () =>
    run(async () => {
      if (!enroll) return;
      setStatus(await api.accountMfaConfirm(enroll.factorId, code));
      setEnroll(null);
      setCode("");
    });

  const disable = () =>
    run(async () => {
      setStatus(await api.accountMfaDisable(code));
      setDisabling(false);
      setCode("");
    });

  const copySecret = async () => {
    if (!enroll) return;
    try {
      await navigator.clipboard.writeText(enroll.secret);
      setCopiedSecret(true);
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedSecret(false), 1800);
      onToast(t("accountSecretCopied"));
    } catch {
      /* clipboard blocked: the key stays visible */
    }
  };

  const codeInput = (
    <input
      value={code}
      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="123456"
      aria-label={t("accountMfaCode")}
      className={`${field} tabular max-w-[200px] text-center text-[18px] tracking-[0.3em]`}
    />
  );

  return (
    <>
      <SettingsSection title={t("accountEjflix")} description={`${t("accountSignedInAs")} ${status.email ?? ""}`}>
        <SettingsRow
          label={lastSync}
          hint={note || (status.lastError ? authErrorText(status.lastError, t) : undefined)}
          hintTone={status.lastError && !note ? "text-danger" : undefined}
          className="tabular"
        >
          <Pill
            variant="tonal"
            disabled={busy || status.syncing}
            icon={busy || status.syncing ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <RefreshCw size={16} strokeWidth={1.75} />}
            onClick={() => void syncNow()}
          >
            {status.syncing ? t("accountSyncing") : t("accountSyncNow")}
          </Pill>
        </SettingsRow>
        <SettingsRow label={t("accountCredentials")} hint={t("accountCredentialsHint")}>
          <Toggle
            checked={status.syncCredentials}
            onChange={(value) => void run(async () => setStatus(await api.accountSetCredentials(value)))}
            label={t("accountCredentials")}
          />
        </SettingsRow>
        <SettingsRow label={t("accountSignOutAccount")} hint={t("accountSignOutHint")}>
          <Pill
            variant="tonal"
            disabled={busy}
            icon={<LogOut size={16} strokeWidth={1.75} />}
            onClick={() => void run(async () => setStatus(await api.accountSignOut()))}
          >
            {t("signOut")}
          </Pill>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title={t("accountTwoFactor")}
        description={status.mfaEnabled ? t("accountTwoFactorOn") : t("accountTwoFactorOff")}
      >
        {enroll ? (
          <div className="space-y-4 px-5 py-5">
            <p className="text-[13px] text-white/65">{t("accountScanQr")}</p>
            <div className="flex flex-wrap items-start gap-5">
              <div className="img-outline shrink-0 overflow-hidden rounded-2xl bg-white p-2.5">
                <img
                  src={enroll.qrCode}
                  alt=""
                  width={160}
                  height={160}
                  className="h-40 w-40 rounded-[6px]"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <code className="block break-all rounded-xl bg-black/35 px-3.5 py-2.5 text-[13px] tracking-wide text-white/90 shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.06)]">
                  {enroll.secret}
                </code>
                <Pill variant="tonal" icon={<CopySwapIcon copied={copiedSecret} size={16} />} onClick={() => void copySecret()}>
                  {t("accountCopySecret")}
                </Pill>
                <p className="text-[13px] text-white/65">{t("accountEnterFirstCode")}</p>
                {codeInput}
                <div className="flex flex-wrap gap-2.5">
                  <Pill
                    variant="primary"
                    disabled={busy || code.length !== 6}
                    icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <ShieldCheck size={16} strokeWidth={1.75} />}
                    onClick={() => void confirmEnroll()}
                  >
                    {t("accountVerify")}
                  </Pill>
                  <Pill variant="tonal" disabled={busy} onClick={() => setEnroll(null)}>
                    {t("accountCancel")}
                  </Pill>
                </div>
              </div>
            </div>
          </div>
        ) : disabling ? (
          <div className="space-y-3 px-5 py-5">
            <p className="text-[13px] text-white/65">{t("accountDisable2faHint")}</p>
            {codeInput}
            <div className="flex flex-wrap gap-2.5">
              <Pill
                variant="danger-tonal"
                disabled={busy || code.length !== 6}
                icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <ShieldOff size={16} strokeWidth={1.75} />}
                onClick={() => void disable()}
              >
                {t("accountDisable2fa")}
              </Pill>
              <Pill variant="tonal" disabled={busy} onClick={() => setDisabling(false)}>
                {t("accountCancel")}
              </Pill>
            </div>
          </div>
        ) : (
          <div className="px-5 py-4">
            {status.mfaEnabled ? (
              <Pill
                variant="tonal"
                disabled={busy}
                icon={<ShieldOff size={16} strokeWidth={1.75} />}
                onClick={() => {
                  setCode("");
                  setDisabling(true);
                }}
              >
                {t("accountDisable2fa")}
              </Pill>
            ) : (
              <Pill
                variant="primary"
                disabled={busy}
                icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <ShieldCheck size={16} strokeWidth={1.75} />}
                onClick={() => void startEnroll()}
              >
                {t("accountEnable2fa")}
              </Pill>
            )}
          </div>
        )}
      </SettingsSection>

      <SettingsSection title={t("accountDelete")} description={t("accountDeleteHint")}>
        <div className="px-5 py-4">
          {confirmDelete ? (
            <div className="space-y-3">
              <p className="text-[13px] font-medium text-danger">{t("accountDeleteConfirm")}</p>
              <div className="flex flex-wrap gap-2.5">
                <Pill
                  variant="danger"
                  disabled={busy}
                  icon={busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : <Trash2 size={16} strokeWidth={1.75} />}
                  onClick={() =>
                    void run(async () => {
                      setStatus(await api.accountDelete());
                      setConfirmDelete(false);
                      onToast(t("accountDeleted"));
                    })
                  }
                >
                  {t("accountDeleteYes")}
                </Pill>
                <Pill variant="tonal" disabled={busy} onClick={() => setConfirmDelete(false)}>
                  {t("accountCancel")}
                </Pill>
              </div>
            </div>
          ) : (
            <Pill
              variant="danger-tonal"
              disabled={busy}
              icon={<Trash2 size={16} strokeWidth={1.75} />}
              onClick={() => setConfirmDelete(true)}
            >
              {t("accountDelete")}
            </Pill>
          )}
        </div>
      </SettingsSection>
    </>
  );
}
