import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ToastStack } from "./components/Toast";
import { Mark } from "./components/Mark";
import { OnboardingFrame, StepHeading } from "./components/onboarding/OnboardingFrame";
import { PosterWall } from "./components/onboarding/Visuals";
import { SettingsProvider, useSettings } from "./lib/settings-context";
import { UserDataProvider } from "./lib/userdata-context";
import { UpdateProvider, useUpdate } from "./lib/update-context";
import { api } from "./lib/api";
import { useI18n } from "./lib/locale-context";
import { errorText } from "./lib/errors";
import type { AccountStatus, Movie, SavedServer, Session, Toast } from "./lib/types";
import { ReminderAlerts } from "./components/ReminderAlerts";
import { channelToMovie, reminderChannel } from "./lib/iptv";

const Welcome = lazy(() => import("./screens/Welcome").then((m) => ({ default: m.Welcome })));
const Login = lazy(() => import("./screens/Login").then((m) => ({ default: m.Login })));
const Profiles = lazy(() => import("./screens/Profiles").then((m) => ({ default: m.Profiles })));
const Home = lazy(() => import("./screens/Home").then((m) => ({ default: m.Home })));
const EnginePlayer = lazy(() => import("./screens/EnginePlayer").then((m) => ({ default: m.EnginePlayer })));
const AccountStep = lazy(() => import("./screens/AccountStep").then((m) => ({ default: m.AccountStep })));
const SetupStep = lazy(() => import("./screens/SetupStep").then((m) => ({ default: m.SetupStep })));
const UpdateModal = lazy(() => import("./components/UpdateModal").then((m) => ({ default: m.UpdateModal })));
const UpdateAvailableModal = lazy(() =>
  import("./components/UpdateAvailableModal").then((m) => ({ default: m.UpdateAvailableModal })),
);
const ProfileForm = lazy(() => import("./components/ProfileForm").then((m) => ({ default: m.ProfileForm })));

/** Screens shown while there is no session. */
type Gate = "welcome" | "login" | "profiles" | "create";

/** What stands between a fresh session and Home: the account offer, or its second factor. */
type AccountGate = "checking" | "none" | "intro" | "mfa";

/** Isolates `useUpdate()` subscription so download progress ticks do not re-render AppInner/Home. */
function UpdateAvailableGate({ blocked }: { blocked: boolean }) {
  const { modalOpen } = useUpdate();
  if (!modalOpen || blocked) return null;
  return (
    <Suspense fallback={null}>
      <UpdateAvailableModal />
    </Suspense>
  );
}

/**
 * First-run setup (torrents, Peerflix, addon import) of a profile that has not been through it.
 * `children` learns whether it is showing, so the screen behind can step out of reach.
 */
function SetupGate({
  enabled,
  syncedFromAccount,
  children,
}: {
  enabled: boolean
  syncedFromAccount: boolean
  children: (showing: boolean) => ReactNode
}) {
  const { settings, ready } = useSettings();
  const [closed, setClosed] = useState(false);
  const showing = enabled && ready && !closed && !settings.onboarding.setupDone;
  return (
    <>
      {showing ? (
        <Suspense fallback={null}>
          <SetupStep syncedFromAccount={syncedFromAccount} onDone={() => setClosed(true)} />
        </Suspense>
      ) : null}
      {children(showing)}
    </>
  );
}

export default function App() {
  return (
    <UpdateProvider>
      <AppInner />
    </UpdateProvider>
  );
}

function AppInner() {
  const { t } = useI18n();
  const [boot, setBoot] = useState(true);
  const [server, setServer] = useState<SavedServer | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [gate, setGate] = useState<Gate>("welcome");
  const [hasLocal, setHasLocal] = useState(false);
  const [playing, setPlaying] = useState<Movie | null>(null);
  const [homeRefresh, setHomeRefresh] = useState(0);
  // Bumped when the player could not start, so Home can bring the sources sheet back.
  const [playFailed, setPlayFailed] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const [version, setVersion] = useState<string | null>(null);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  // The ejFlix account is offered once per profile ("not now" is remembered by Rust),
  // and the code of a second factor enrolled elsewhere is asked for when it shows up.
  const [accountGate, setAccountGate] = useState<AccountGate>("checking");
  const [accountSynced, setAccountSynced] = useState(false);
  const mfaLater = useRef(false);

  useEffect(() => {
    if (!session) {
      setAccountGate("none");
      return;
    }
    let alive = true;
    mfaLater.current = false;
    setAccountGate("checking");
    const gateOf = (status: AccountStatus): AccountGate =>
      status.mfaRequired ? "mfa" : !status.signedIn && !status.promptDismissed ? "intro" : "none";
    api
      .accountStatus()
      .then((status) => {
        if (alive) setAccountGate(gateOf(status));
      })
      .catch(() => {
        if (alive) setAccountGate("none");
      });
    const unlisten = api.onAccountChanged((status) => {
      if (!alive) return;
      if (status.mfaRequired) {
        // The sign-in panel handles its own second step; only an idle Home is gated.
        if (!mfaLater.current) setAccountGate((gate) => (gate === "none" || gate === "checking" ? "mfa" : gate));
      } else {
        setAccountGate((gate) => (gate === "mfa" ? "none" : gate));
      }
    });
    return () => {
      alive = false;
      void unlisten.then((fn) => fn());
    };
  }, [session?.userId]);

  // The account pulled data configured on the web or another PC.
  useEffect(() => {
    setAccountSynced(false);
    if (!session) return;
    const unlisten = api.onAccountSynced((report) => {
      if (report.pulled.includes("addons") || report.pulled.includes("settings")) {
        setAccountSynced(true);
      }
      if (!report.pulled.includes("servers")) return;
      api
        .sessionCurrent()
        .then((next) => {
          if (!next) return;
          setSession(next);
          void api.savedServer().then(setServer).catch(() => undefined);
          setHomeRefresh((n) => n + 1);
        })
        .catch(() => undefined);
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [session?.userId]);

  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((item) => item.id !== id)), []);

  const toast = useCallback(
    (message: string, action?: { label: string; run: () => void }) => {
      toastSeq.current += 1;
      const id = toastSeq.current;
      setToasts((list) => [...list, { id, message, action }]);
      // A toast with an action stays long enough to reach it.
      window.setTimeout(() => dismissToast(id), action ? 7000 : 3200);
    },
    [dismissToast],
  );

  const stopPlaying = useCallback(() => {
    setPlaying(null);
    // Continue-watching progress changed: refresh Home in the background.
    setHomeRefresh((n) => n + 1);
  }, []);

  useEffect(() => {
    document.body.classList.add("opaque");
    // The overlay decides what Escape means (close menu, leave fullscreen, exit)
    // and emits player://exit when the player should close.
    const exit = api.onPlayerExit(stopPlaying);
    // Next episode chosen from the overlay: swap the item, the player keeps its window state.
    const next = api.onPlayerNext(setPlaying);
    Promise.all([
      api.sessionRestore().catch(() => null),
      api.savedServer().catch(() => null),
      api.localProfilesList().catch(() => []),
      api.updateInfo().catch(() => null),
    ])
      .then(([restored, saved, locals, info]) => {
        setSession(restored);
        setServer(saved);
        setHasLocal(locals.length > 0);
        // Something to pick from → profiles; a fresh install → welcome.
        setGate(saved || locals.length ? "profiles" : "welcome");
        if (info) setVersion(info.current);
        if (info?.showNotes) setUpdateVersion(info.current);
      })
      .finally(() => setBoot(false));
    return () => {
      void exit.then((fn) => fn());
      void next.then((fn) => fn());
    };
  }, [stopPlaying]);

  const closeUpdate = useCallback(() => {
    setUpdateVersion(null);
    void api.dismissUpdate();
  }, []);

  const switchProfile = useCallback(async () => {
    await api.logout();
    setPlaying(null);
    setSession(null);
    setGate("profiles");
  }, []);

  const logoutServer = useCallback(async () => {
    await api.logoutServer();
    setPlaying(null);
    setSession(null);
    setServer(null);
    const locals = await api.localProfilesList().catch(() => []);
    setHasLocal(locals.length > 0);
    setGate(locals.length ? "profiles" : "welcome");
  }, []);

  const handleSessionChange = useCallback((next: Session) => {
    setSession(next);
    void api.savedServer().then(setServer).catch(() => undefined);
    setHomeRefresh((n) => n + 1);
  }, []);

  const handleSwitchProfile = useCallback(() => void switchProfile(), [switchProfile]);
  const handleLogout = useCallback(() => void logoutServer(), [logoutServer]);
  const handlePlayError = useCallback(
    (message: string) => {
      toast(message);
      setPlayFailed((n) => n + 1);
    },
    [toast],
  );
  const handleReminderWatch = useCallback(
    (reminder: Parameters<typeof reminderChannel>[0]) => setPlaying(channelToMovie(reminderChannel(reminder), "")),
    [],
  );

  if (boot) {
    // The one moment the user does not trigger: the dot of the j lights up while we load.
    return (
      <div className="grid h-full place-items-center bg-base" data-tauri-drag-region>
        <Mark size={132} lighting />
      </div>
    );
  }

  if (session) {
    return (
      <>
        <SettingsProvider key={session.userId} userId={session.userId} migrate onError={toast}>
          <UserDataProvider onError={toast}>
            {accountGate === "intro" || accountGate === "mfa" ? (
                <Suspense fallback={null}>
                  <AccountStep
                    mode={accountGate}
                    onDone={(reason) => {
                      if (reason === "later" && accountGate === "mfa") mfaLater.current = true;
                      setAccountGate("none");
                    }}
                    onToast={toast}
                  />
                </Suspense>
              ) : null}
              {/* Home stays mounted while playing so the view and scroll survive the trip. */}
              <SetupGate enabled={accountGate === "none"} syncedFromAccount={accountSynced}>
                {(setupShowing) => (
                  <Suspense fallback={<div className="h-full bg-base" />}>
                    <Home
                      session={session}
                      server={server}
                      version={version}
                      hidden={playing != null || accountGate !== "none" || setupShowing}
                      refreshToken={homeRefresh}
                      playFailed={playFailed}
                      onPlay={setPlaying}
                      onToast={toast}
                      onSessionChange={handleSessionChange}
                      onSwitchProfile={handleSwitchProfile}
                      onLogout={handleLogout}
                    />
                  </Suspense>
                )}
              </SetupGate>
              {playing ? (
                <Suspense fallback={null}>
                  <EnginePlayer movie={playing} onExit={stopPlaying} onError={handlePlayError} />
                </Suspense>
              ) : null}
              {/* Programme reminders; the player overlay shows its own while watching. */}
              <ReminderAlerts enabled={!playing && accountGate === "none"} onWatch={handleReminderWatch} />
          </UserDataProvider>
        </SettingsProvider>
        {updateVersion ? (
          <Suspense fallback={null}>
            <UpdateModal version={updateVersion} onClose={closeUpdate} />
          </Suspense>
        ) : null}
        {/* New release on GitHub: never over the "what's new" card nor while watching. */}
        <UpdateAvailableGate blocked={Boolean(updateVersion) || Boolean(playing)} />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const backFromLogin = server || hasLocal ? "profiles" : "welcome";

  return (
    <SettingsProvider userId={null}>
      <Suspense fallback={<div className="h-full bg-base" />}>
        {gate === "welcome" ? (
          <Welcome onServer={() => setGate("login")} onOnline={() => setGate("create")} />
        ) : gate === "login" ? (
          <Login
            onConnected={(next) => {
              setServer(next);
              setGate("profiles");
            }}
            onSignedIn={(next) => {
              void api.savedServer().then(setServer).catch(() => undefined);
              setSession(next);
            }}
            onBack={() => setGate(backFromLogin)}
          />
        ) : gate === "create" ? (
          <OnboardingFrame step={2} visual={<PosterWall />}>
            <div className="max-w-[460px]">
              <StepHeading title={t("newProfileTitle")} text={t("optionOnlineHint")} />
              <ProfileForm
                onCancel={() => setGate(backFromLogin)}
                onSaved={(profile, pin) => {
                  setHasLocal(true);
                  api
                    .localProfileEnter(profile.id, pin)
                    .then(setSession)
                    .catch((err) => {
                      toast(errorText(t, err));
                      setGate("profiles");
                    });
                }}
              />
            </div>
          </OnboardingFrame>
        ) : (
          <Profiles
            server={server}
            onReady={setSession}
            onChangeServer={handleLogout}
            onConnectServer={() => setGate("login")}
          />
        )}
      </Suspense>
      {updateVersion ? (
        <Suspense fallback={null}>
          <UpdateModal version={updateVersion} onClose={closeUpdate} />
        </Suspense>
      ) : null}
      <UpdateAvailableGate blocked={Boolean(updateVersion)} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </SettingsProvider>
  );
}
