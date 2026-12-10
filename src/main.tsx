import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { I18nProvider } from "./lib/locale-context";
import { SettingsProvider } from "./lib/settings-context";
import { applyTheme, readCachedTheme } from "./lib/theme";
import "./index.css";

const App = lazy(() => import("./App"));
const OverlayApp = lazy(() => import("./screens/OverlayApp").then((m) => ({ default: m.OverlayApp })));

// Theme before the first paint (both windows); Rust settings take over right after.
applyTheme(readCachedTheme());

const overlay = getCurrentWindow().label === "player-overlay";

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-screen w-screen flex-col bg-base text-text">
        <div
          data-tauri-drag-region
          className="flex h-12 shrink-0 items-center justify-end px-3"
        >
          <button
            type="button"
            onClick={() => void getCurrentWindow().close()}
            aria-label="Close"
            className="grid h-9 w-9 place-items-center rounded-full text-white/70 hover:bg-live hover:text-white"
          >
            ✕
          </button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
          <p className="text-[16px] font-semibold">Something went wrong</p>
          <pre className="max-w-[560px] overflow-auto rounded-card bg-surface px-4 py-3 text-left text-[12px] text-white/70">
            {this.state.error.message}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-press inline-flex h-10 items-center rounded-pill bg-accent px-5 text-[14px] font-semibold text-on-accent hover:bg-accent-hover"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <I18nProvider>
        <Suspense fallback={null}>
          {overlay ? (
            <SettingsProvider userId={null}>
              <OverlayApp />
            </SettingsProvider>
          ) : (
            <App />
          )}
        </Suspense>
      </I18nProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
