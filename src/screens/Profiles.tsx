import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, Lock, Pencil, Plus, Server, UserRoundPlus, X } from "lucide-react";
import { Logo } from "../components/Logo";
import { WindowControls } from "../components/WindowControls";
import { LanguageSelect } from "../components/LanguageSelect";
import { Avatar } from "../components/Avatar";
import { IconPill, Pill } from "../components/Pill";
import { ProfileForm } from "../components/ProfileForm";
import { PinInput } from "../components/PinInput";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import { useI18n } from "../lib/locale-context";
import { errorText } from "../lib/errors";
import type { LocalProfile, PublicUser, SavedServer, Session } from "../lib/types";
import { fieldLgClass } from "../lib/ui";

const MAX_LOCAL = 8;

/**
 * Who is watching: local (online) profiles first, then the users of the saved Jellyfin
 * server. Local profiles can be created, edited, PIN-protected and deleted from here.
 */
export function Profiles({
  server,
  onReady,
  onChangeServer,
  onConnectServer,
}: {
  server: SavedServer | null;
  onReady: (session: Session) => void;
  /** Forget the server (Jellyfin users disappear, local profiles stay). */
  onChangeServer: () => void;
  /** Go to the server URL screen. */
  onConnectServer: () => void;
}) {
  const { t } = useI18n();
  const [locals, setLocals] = useState<LocalProfile[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<PublicUser | null>(null);
  const [manual, setManual] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [signing, setSigning] = useState(false);
  const [editing, setEditing] = useState(false);
  /** Local profile being created (`"new"`) or edited. */
  const [editor, setEditor] = useState<LocalProfile | "new" | null>(null);
  /** Local profile waiting for its PIN. */
  const [locked, setLocked] = useState<LocalProfile | null>(null);
  const [pinError, setPinError] = useState(false);
  /** PIN typed to edit a protected profile (changing or deleting it asks for it again in Rust). */
  const [unlockPin, setUnlockPin] = useState<string | null>(null);

  const loadLocals = useCallback(async () => {
    try {
      setLocals(await api.localProfilesList());
    } catch {
      setLocals([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const jobs: Promise<unknown>[] = [loadLocals()];
    if (server) {
      jobs.push(
        api
          .listPublicUsers(server.serverUrl)
          .then((list) => {
            if (!cancelled) setUsers(list);
          })
          .catch((err) => {
            if (!cancelled) setError(errorText(t, err));
          }),
      );
    }
    void Promise.allSettled(jobs).then(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [server, loadLocals]);

  const signIn = async (name: string, pw: string) => {
    if (!server) return;
    setError("");
    setSigning(true);
    try {
      onReady(await api.login(server.serverUrl, name.trim(), pw));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSigning(false);
    }
  };

  const pick = (user: PublicUser) => {
    setError("");
    setPassword("");
    setUsername(user.name);
    setManual(false);
    if (!user.hasPassword) {
      void signIn(user.name, "");
      return;
    }
    setSelected(user);
  };

  const enterLocal = async (profile: LocalProfile, pin?: string, force = false) => {
    if (editing && !force) {
      // A protected profile is only edited with its PIN: otherwise anyone could remove
      // it here and walk into the profile (or out of a parental restriction).
      if (profile.hasPin && pin == null) {
        setPinError(false);
        setLocked(profile);
        return;
      }
      if (profile.hasPin && pin != null) {
        setSigning(true);
        try {
          await api.localProfileCheckPin(profile.id, pin);
        } catch {
          setPinError(true);
          window.setTimeout(() => setPinError(false), 600);
          return;
        } finally {
          setSigning(false);
        }
      }
      setLocked(null);
      setUnlockPin(pin ?? null);
      setEditor(profile);
      return;
    }
    if (profile.hasPin && pin == null) {
      setPinError(false);
      setLocked(profile);
      return;
    }
    setSigning(true);
    try {
      onReady(await api.localProfileEnter(profile.id, pin ?? null));
    } catch (err) {
      if (pin != null) {
        setPinError(true);
        window.setTimeout(() => setPinError(false), 600);
      } else {
        setError(errorText(t, err));
      }
    } finally {
      setSigning(false);
    }
  };

  const showForm = server && (manual || selected != null);
  const canAddLocal = locals.length < MAX_LOCAL;

  const topBar = (
    <div className="relative z-10 flex h-[60px] items-center justify-between px-6" data-tauri-drag-region>
      <div data-tauri-drag-region>
        <Logo />
      </div>
      <div className="flex h-full items-center gap-2">
        <LanguageSelect />
        <WindowControls />
      </div>
    </div>
  );

  // ---- PIN screen ----
  if (locked) {
    return (
      <div className="grain relative flex h-full flex-col bg-base">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_55%,rgb(242_35_47_/_0.07),transparent_70%)]" />
        {topBar}
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 pb-16">
          <Avatar src={locked.avatar} name={locked.name} size={96} />
          <h1 className="mt-5 mb-8 text-center text-[28px] font-semibold tracking-tight">
            {t("enterPin", { name: locked.name })}
          </h1>
          <PinInput error={pinError} disabled={signing} onSubmit={(pin) => void enterLocal(locked, pin)} />
          <p className="mt-4 h-5 text-[13px] text-danger">{pinError ? t("wrongPin") : ""}</p>
          <Pill
            variant="ghost"
            className="mt-6 text-dim hover:text-muted"
            icon={<ArrowLeft size={16} strokeWidth={1.75} />}
            onClick={() => setLocked(null)}
          >
            {t("back")}
          </Pill>
        </div>
      </div>
    );
  }

  // ---- create / edit local profile ----
  if (editor) {
    const initial = editor === "new" ? null : editor;
    return (
      <div className="grain relative flex h-full flex-col bg-base">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_55%,rgb(242_35_47_/_0.07),transparent_70%)]" />
        {topBar}
        <div className="relative z-10 flex flex-1 items-start justify-center overflow-y-auto px-6 py-8">
          <div className="modal-enter w-[460px] max-w-full rounded-card bg-surface p-8 shadow-[0_24px_64px_rgb(0_0_0_/_0.45),0_0_0_1px_rgb(255_255_255_/_0.06)]">
            <h1 className="mb-6 text-[24px] font-semibold tracking-tight">
              {initial ? t("editProfile") : t("newProfile")}
            </h1>
            <ProfileForm
              initial={initial}
              unlockPin={initial ? unlockPin : null}
              onCancel={() => setEditor(null)}
              onSaved={(profile, pin) => {
                setEditor(null);
                void loadLocals();
                if (!initial) {
                  // Created from edit mode too: enter it, not its editor.
                  setEditing(false);
                  void enterLocal(profile, pin ?? undefined, true);
                }
              }}
              onDeleted={() => {
                setEditor(null);
                void loadLocals();
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grain relative flex h-full flex-col bg-base">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_55%,rgb(242_35_47_/_0.07),transparent_70%)]" />
      {topBar}
      <div className="relative z-10 flex flex-1 flex-col items-center overflow-y-auto px-6 pt-6 pb-16">
        <h1 className="mt-6 mb-12 text-center text-[44px] font-extrabold tracking-[-0.025em] [text-wrap:balance]">
          {selected ? t("helloName", { name: selected.name }) : t("whoIsWatching")}
        </h1>
        {loading ? (
          <LoaderCircle size={28} className="animate-spin text-muted" />
        ) : (
          <>
            {/* Local profiles */}
            <div className="flex flex-wrap justify-center gap-8">
              {locals.map((profile, index) => (
                <button
                  key={profile.id}
                  type="button"
                  className="group flex w-[140px] flex-col items-center gap-3"
                  style={{ animation: `fade-rise 420ms var(--ease-out-soft) ${index * 80}ms both` }}
                  onClick={() => void enterLocal(profile)}
                  disabled={signing}
                >
                  <span className="relative transition-transform duration-200 group-hover:scale-105 group-active:scale-[0.96]">
                    <span
                      className={cn(
                        "block rounded-full ring-offset-4 ring-offset-base transition-[box-shadow,filter] duration-200",
                        editing
                          ? "ring-2 ring-white/60"
                          : "brightness-[0.78] group-hover:ring-[3px] group-hover:ring-text group-hover:brightness-100 group-focus-visible:ring-[3px] group-focus-visible:ring-text group-focus-visible:brightness-100",
                      )}
                    >
                      <Avatar src={profile.avatar} name={profile.name} size={116} />
                    </span>
                    {editing ? (
                      <span className="absolute inset-0 grid place-items-center rounded-full bg-black/55 text-white">
                        <Pencil size={24} strokeWidth={1.75} />
                      </span>
                    ) : profile.hasPin ? (
                      <span className="absolute right-0 bottom-0 grid h-8 w-8 place-items-center rounded-full bg-panel text-white shadow-[0_0_0_4px_var(--color-base)]">
                        <Lock size={14} strokeWidth={1.75} />
                      </span>
                    ) : null}
                  </span>
                  <span className="text-[17px] font-semibold text-muted transition-colors duration-150 group-hover:text-white group-focus-visible:text-white">
                    {profile.name}
                  </span>
                  {/* The dot of the j marks whose turn it is. */}
                  <span className="-mt-1 h-[7px] w-[7px] rounded-full bg-live opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100" />
                </button>
              ))}
              {canAddLocal ? (
                <button
                  type="button"
                  className="group flex w-[140px] flex-col items-center gap-3"
                  style={{ animation: `fade-rise 420ms var(--ease-out-soft) ${locals.length * 80}ms both` }}
                  onClick={() => setEditor("new")}
                  disabled={signing}
                >
                  <span className="grid h-[120px] w-[120px] place-items-center rounded-full border-2 border-dashed border-white/20 text-muted transition-[border-color,color,transform] duration-150 group-hover:border-white/50 group-hover:text-white group-active:scale-[0.96]">
                    <Plus size={32} strokeWidth={1.75} />
                  </span>
                  <span className="text-[15px] text-muted transition-colors duration-150 group-hover:text-white">{t("newProfile")}</span>
                </button>
              ) : null}
            </div>

            {/* Jellyfin users */}
            {server ? (
              <>
                <p className="mt-14 mb-6 flex items-center gap-2 text-[14px] font-semibold text-muted">
                  <Server size={16} strokeWidth={1.75} />
                  {t("jellyfinUsers", { server: server.serverName })}
                </p>
                <div className="flex flex-wrap justify-center gap-8">
                  {users.map((user, index) => {
                    const active = selected?.id === user.id;
                    return (
                      <button
                        key={user.id}
                        type="button"
                        className="group flex w-[140px] flex-col items-center gap-3"
                        style={{ animation: `fade-rise 420ms var(--ease-out-soft) ${index * 80}ms both` }}
                        onClick={() => pick(user)}
                        disabled={signing}
                      >
                        <span className="relative transition-transform duration-200 group-hover:scale-105 group-active:scale-[0.96]">
                          <span
                            className={cn(
                              "block rounded-full ring-offset-4 ring-offset-base transition-[box-shadow,filter] duration-200",
                              active
                                ? "ring-[3px] ring-text brightness-100"
                                : "brightness-[0.82] group-hover:ring-[3px] group-hover:ring-text group-hover:brightness-100 group-focus-visible:ring-[3px] group-focus-visible:ring-text group-focus-visible:brightness-100",
                            )}
                          >
                            <Avatar src={user.avatarUrl} name={user.name} size={116} />
                          </span>
                          {user.hasPassword ? (
                            <span className="absolute right-0 bottom-0 z-20 grid h-8 w-8 place-items-center rounded-full bg-panel text-white shadow-[0_0_0_4px_var(--color-base)]">
                              <Lock size={14} strokeWidth={1.75} />
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[15px] text-muted transition-colors duration-150 group-hover:text-white">{user.name}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="group flex w-[140px] flex-col items-center gap-3"
                    onClick={() => {
                      setSelected(null);
                      setUsername("");
                      setPassword("");
                      setError("");
                      setManual(true);
                    }}
                    disabled={signing}
                  >
                    <span className="grid h-[120px] w-[120px] place-items-center rounded-full border-2 border-dashed border-white/20 text-muted transition-[border-color,color,transform] duration-150 group-hover:border-white/50 group-hover:text-white group-active:scale-[0.96]">
                      <UserRoundPlus size={32} strokeWidth={1.75} />
                    </span>
                    <span className="text-[15px] text-muted transition-colors duration-150 group-hover:text-white">{t("otherUser")}</span>
                  </button>
                </div>
              </>
            ) : null}
          </>
        )}

        {showForm && !loading ? (
          <form
            className="modal-enter mt-10 w-[320px]"
            onSubmit={(e) => {
              e.preventDefault();
              const name = selected?.name || username;
              void signIn(name, password);
            }}
          >
            {manual || !selected ? (
              <>
                <label className="mb-2 block text-[13px] font-semibold text-muted">
                  {t("username")}
                </label>
                <input
                  autoFocus={!selected}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t("usernamePlaceholder")}
                  className={cn("mb-4", fieldLgClass)}
                />
              </>
            ) : null}
            <label className="mb-2 block text-[13px] font-semibold text-muted">
              {t("password")}
            </label>
            <input
              type="password"
              autoFocus={selected != null}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("passwordPlaceholder")}
              className={cn("mb-3", fieldLgClass)}
            />
            {error ? <p className="mb-3 text-sm text-danger">{error}</p> : <div className="mb-3 h-5" />}
            <div className="flex gap-2">
              <Pill
                type="submit"
                variant="primary"
                size="lg"
                className="flex-1"
                disabled={signing || !(selected?.name || username.trim())}
                icon={signing ? <LoaderCircle size={16} strokeWidth={1.75} className="animate-spin" /> : undefined}
              >
                {t("signIn")}
              </Pill>
              <IconPill
                label={t("cancel")}
                icon={<X size={20} strokeWidth={1.75} />}
                onClick={() => {
                  setSelected(null);
                  setManual(false);
                  setError("");
                }}
              />
            </div>
          </form>
        ) : error && !loading ? (
          <p className="mt-8 text-sm text-danger">{error}</p>
        ) : null}

        {!loading ? (
          <div className="mt-12 flex flex-wrap items-center justify-center gap-2">
            {locals.length ? (
              <Pill
                variant={editing ? "tonal" : "ghost"}
                icon={<Pencil size={16} strokeWidth={1.75} />}
                onClick={() => setEditing((v) => !v)}
              >
                {editing ? t("done") : t("editProfiles")}
              </Pill>
            ) : null}
            {server ? (
              <Pill variant="ghost" onClick={onChangeServer}>
                {t("changeServer")}
              </Pill>
            ) : (
              <Pill variant="ghost" icon={<Server size={16} strokeWidth={1.75} />} onClick={onConnectServer}>
                {t("connectServer")}
              </Pill>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
