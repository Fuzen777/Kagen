import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { adoptBackdropChoice } from "@fuzen/ui/tauri/react";
import "./index.css";
import App from "./App.tsx";
import { AppErrorBoundary } from "./components/AppErrorBoundary.tsx";
import { readOldBackdropChoice } from "./backdrop.ts";
import { applyTheme, readThemePreference } from "./theme.ts";

applyTheme(readThemePreference());
adoptBackdropChoice(readOldBackdropChoice());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);
