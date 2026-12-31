import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ToastProvider as FuiToastProvider,
  useToast as useFuiToast,
} from "@fuzen/ui/react";
import type { NotificationAction } from "@fuzen/ui";
import { isInFront, isSeenAtOnce } from "../seenNotifications.ts";
import { parseTarget, toTarget, type NotificationRoute } from "../notificationTargets.ts";

export type ToastTone = "info" | "success" | "warning" | "error";

export interface ToastOptions {
  tone?: ToastTone;
  title: string;
  message?: string;
  detail?: string;
  ttlMs?: number | null;
  action?: NotificationAction;
  /** Where clicking the message leads. Its screen is named at the top of the card. */
  opens?: NotificationRoute;
}

type RouteHandler = (route: NotificationRoute) => void;

/** Set once by the app, which knows how to open each route. */
const RouteHandlerContext = createContext<(handler: RouteHandler) => void>(() => {});

/** Tells the message stack how to open what a clicked message is about. */
// eslint-disable-next-line react-refresh/only-export-components
export function useNotificationRoutes(handler: RouteHandler): void {
  const register = useContext(RouteHandlerContext);
  useEffect(() => register(handler), [register, handler]);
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
        seen: isSeenAtOnce(opts.tone ?? "info", isInFront()),
        target: opts.opens && toTarget(opts.opens),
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
  const handlerRef = useRef<RouteHandler>(() => {});
  const register = useMemo(
    () => (handler: RouteHandler) => {
      handlerRef.current = handler;
    },
    [],
  );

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
      markSeen
      showCountdown={true}
      keepHistory={true}
      manageTooltips={false}
      reducedMotion={reducedMotion}
      bottomOffset={isMobile ? 88 : 16}
      onSelect={(toast) => {
        const route = parseTarget(toast.target);
        if (route) handlerRef.current(route);
      }}
    >
      <RouteHandlerContext.Provider value={register}>{children}</RouteHandlerContext.Provider>
    </FuiToastProvider>
  );
}
