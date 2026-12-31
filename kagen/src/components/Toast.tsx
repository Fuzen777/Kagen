import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ToastProvider as FuiToastProvider,
  useToast as useFuiToast,
} from "@fuzen/ui/react";
import type { NotificationAction } from "@fuzen/ui";

export type ToastTone = "info" | "success" | "warning" | "error";

export interface ToastOptions {
  tone?: ToastTone;
  title: string;
  message?: string;
  detail?: string;
  ttlMs?: number | null;
  action?: NotificationAction;
}

function readIsMobileViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(max-width: 767px)").matches;
}

function readPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const fui = useFuiToast();
  // The context value changes with every notification; its store never does. Depending on the
  // store keeps `notify` stable, so effects that use it don't restart whenever a toast shows.
  const { store } = fui;
  const notify = useCallback(
    (opts: ToastOptions) => {
      store.push({
        tone: opts.tone ?? "info",
        title: opts.title,
        message: opts.message,
        detail: opts.detail,
        ttlMs: opts.ttlMs === undefined ? 4500 : opts.ttlMs,
        action: opts.action,
      });
    },
    [store],
  );
  return {
    notify,
    show: fui.show,
    dismiss: fui.dismiss,
    clear: fui.clear,
    history: fui.history,
    unreadCount: fui.unreadCount,
    markRead: fui.markRead,
    markAllRead: fui.markAllRead,
    removeHistory: fui.removeHistory,
    clearHistory: fui.clearHistory,
  };
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [isMobile, setIsMobile] = useState(readIsMobileViewport);
  const [reducedMotion, setReducedMotion] = useState(readPrefersReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mobileMq = window.matchMedia("(max-width: 767px)");
    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMobile = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    const onMotion = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mobileMq.addEventListener("change", onMobile);
    motionMq.addEventListener("change", onMotion);
    return () => {
      mobileMq.removeEventListener("change", onMobile);
      motionMq.removeEventListener("change", onMotion);
    };
  }, []);

  return (
    <FuiToastProvider
      density="compact"
      showCountdown={true}
      keepHistory={true}
      manageTooltips={false}
      reducedMotion={reducedMotion}
      bottomOffset={isMobile ? 88 : 16}
    >
      {children}
    </FuiToastProvider>
  );
}
