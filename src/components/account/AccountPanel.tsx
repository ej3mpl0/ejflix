import { useState, type FormEvent } from "react";
import { LoaderCircle, MailCheck, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/locale-context";
import { authErrorText } from "../../lib/account-errors";
import { fieldClass as field } from "../../lib/ui";
import { Pill } from "../Pill";

export type PanelMode = "signin" | "signup" | "forgot" | "linkSent" | "confirm" | "mfa";

const link = "inline-flex items-center py-1 text-[13px] font-medium text-white/90 underline-offset-2 transition-colors duration-150 hover:text-white hover:underline";

/**
 * Sign in, create an account, recover the password and answer the second factor.
 * Everything runs through Rust; this only collects what the person types.
 */
export function AccountPanel({
  initialMode = "signin",
  onSignedIn,
  onToast,
}: {
  initialMode?: "signin" | "signup" | "mfa";
  onSignedIn: () => void;
  onToast: (message: string, action?: { label: string; run: () => void }) => void;
}) {
  const { t, locale } = useI18n();
  const [mode, setMode] = useState<PanelMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(authErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  const signIn = () =>
    run(async () => {
      const result = await api.accountSignIn(email, password);
      if (result.mfaRequired) {
        setCode("");
        setMode("mfa");
      } else {
        onSignedIn();
      }
    });

  const signUp = () =>
    run(async () => {
      if (password !== password2) throw new Error("auth:password_mismatch");
      const result = await api.accountSignUp(email, password, locale);
      if (result.confirmEmail) setMode("confirm");
      else onSignedIn();
    });

  const forgot = () =>
    run(async () => {
      await api.accountResetPassword(email, locale);
      setMode("linkSent");
    });

  const verify = () =>
    run(async () => {
      await api.accountMfaVerify(code);
      onSignedIn();
    });

  const resend = () =>
    run(async () => {
      await api.accountResendConfirmation(email);
      onToast(t("accountResent"));
    });

  const submit = (action: () => Promise<void>) => (e: FormEvent) => {
    e.preventDefault();
    void action();
  };

  const go = (next: PanelMode) => {
    setError("");
    setMode(next);
  };

  const spinner = busy ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : undefined;
  const errorLine = error ? <p className="text-[13px] text-danger">{error}</p> : null;

  const emailInput = (
    <input
      type="email"
      value={email}
      onChange={(e) => setEmail(e.target.value)}
      placeholder={t("accountEmailPlaceholder")}
      aria-label={t("accountEmail")}
      autoComplete="email"
      autoFocus
      className={field}
    />
  );

  if (mode === "mfa") {
    return (
      <form className="space-y-3" onSubmit={submit(verify)}>
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-white/90 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08),0_0_0_1px_rgb(255_255_255_/_0.06)]">
            <ShieldCheck size={20} strokeWidth={1.75} />
          </span>
          <div>
            <p className="text-[15px] font-semibold text-white/95">{t("accountMfaTitle")}</p>
            <p className="text-[12.5px] text-white/55">{t("accountMfaHint")}</p>
          </div>
        </div>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          aria-label={t("accountMfaCode")}
          autoFocus
          className={`${field} tabular text-center text-[18px] tracking-[0.3em]`}
        />
        {errorLine}
        <Pill type="submit" variant="primary" disabled={busy || code.length !== 6} icon={spinner} className="w-full">
          {t("accountVerify")}
        </Pill>
      </form>
    );
  }

  if (mode === "confirm") {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-white/90 shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08),0_0_0_1px_rgb(255_255_255_/_0.06)]">
            <MailCheck size={20} strokeWidth={1.75} />
          </span>
          <p className="text-[15px] font-semibold text-white/95">{t("accountConfirmTitle")}</p>
        </div>
        <p className="text-[13px] leading-[1.5] text-white/65">{t("accountConfirmText", { email })}</p>
        {errorLine}
        <Pill variant="primary" disabled={busy} icon={spinner} onClick={() => void signIn()} className="w-full">
          {t("accountSignIn")}
        </Pill>
        <Pill variant="tonal" disabled={busy} onClick={() => void resend()} className="w-full">
          {t("accountResend")}
        </Pill>
      </div>
    );
  }

  if (mode === "linkSent") {
    return (
      <div className="space-y-3">
        <p className="text-[15px] font-semibold text-white/95">{t("accountForgotTitle")}</p>
        <p className="text-[13px] leading-[1.5] text-white/65">{t("accountLinkSent", { email })}</p>
        <Pill variant="tonal" onClick={() => go("signin")} className="w-full">
          {t("accountBackToSignIn")}
        </Pill>
      </div>
    );
  }

  if (mode === "forgot") {
    return (
      <form className="space-y-3" onSubmit={submit(forgot)}>
        <p className="text-[15px] font-semibold text-white/95">{t("accountForgotTitle")}</p>
        <p className="text-[13px] leading-[1.5] text-white/65">{t("accountForgotHint")}</p>
        {emailInput}
        {errorLine}
        <Pill type="submit" variant="primary" disabled={busy || !email.trim()} icon={spinner} className="w-full">
          {t("accountSendLink")}
        </Pill>
        <button type="button" onClick={() => go("signin")} className={link}>
          {t("accountBackToSignIn")}
        </button>
      </form>
    );
  }

  if (mode === "signup") {
    return (
      <form className="space-y-3" onSubmit={submit(signUp)}>
        {emailInput}
        <div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("accountPassword")}
            aria-label={t("accountPassword")}
            autoComplete="new-password"
            minLength={8}
            className={field}
          />
          <p className="mt-1 text-[12px] text-white/45">{t("accountPasswordHint")}</p>
        </div>
        <input
          type="password"
          value={password2}
          onChange={(e) => setPassword2(e.target.value)}
          placeholder={t("accountPasswordRepeat")}
          aria-label={t("accountPasswordRepeat")}
          autoComplete="new-password"
          minLength={8}
          className={field}
        />
        {errorLine}
        <Pill type="submit" variant="primary" disabled={busy || !email.trim() || password.length < 8} icon={spinner} className="w-full">
          {t("accountSignUp")}
        </Pill>
        <p className="text-[13px] text-white/55">
          {t("accountAlready")}{" "}
          <button type="button" onClick={() => go("signin")} className={link}>
            {t("accountSignIn")}
          </button>
        </p>
      </form>
    );
  }

  return (
    <form className="space-y-3" onSubmit={submit(signIn)}>
      {emailInput}
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder={t("accountPassword")}
        aria-label={t("accountPassword")}
        autoComplete="current-password"
        className={field}
      />
      <div className="flex justify-end">
        <button type="button" onClick={() => go("forgot")} className={link}>
          {t("accountForgot")}
        </button>
      </div>
      {errorLine}
      <Pill type="submit" variant="primary" disabled={busy || !email.trim() || !password} icon={spinner} className="w-full">
        {t("accountSignIn")}
      </Pill>
      <p className="text-[13px] text-white/55">
        {t("accountNoAccount")}{" "}
        <button type="button" onClick={() => go("signup")} className={link}>
          {t("accountCreate")}
        </button>
      </p>
    </form>
  );
}
