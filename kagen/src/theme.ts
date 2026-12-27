export type ThemePreference = "auto" | "dark" | "light";
export type ResolvedTheme = "dark" | "light";

export const THEME_STORAGE_KEY = "kagen-theme";

export function getSystemDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function readThemePreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "auto" || raw === "dark" || raw === "light") return raw;
  } catch {
    // Ignore storage access errors.
  }
  return "auto";
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Ignore storage access errors.
  }
}

export function resolveTheme(
  pref: ThemePreference,
  systemDark: boolean = getSystemDark(),
): ResolvedTheme {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  return systemDark ? "dark" : "light";
}

interface KagenAndroidBridge {
  setSystemBarsTheme?: (isDark: boolean) => void;
}

export function syncAndroidSystemBars(resolved: ResolvedTheme): void {
  try {
    const win =
      typeof window !== "undefined"
        ? (window as Window & { KagenAndroidBridge?: KagenAndroidBridge })
        : undefined;
    win?.KagenAndroidBridge?.setSystemBarsTheme?.(resolved === "dark");
  } catch {
    // Ignore bridge errors outside Android.
  }
}

export function applyTheme(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(pref);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  root.classList.toggle("dark", resolved === "dark");
  syncAndroidSystemBars(resolved);
  return resolved;
}

export function watchSystemTheme(onChange: (systemDark: boolean) => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = (event: MediaQueryListEvent) => onChange(event.matches);
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener("change", handler);
}
