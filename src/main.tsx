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

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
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
  </React.StrictMode>,
);
