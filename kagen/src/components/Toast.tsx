import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, Check, Info, X, XCircle } from "lucide-react";

export type ToastTone = "info" | "success" | "warning" | "error";

export interface ToastOptions {
  tone?: ToastTone;
  title: string;
  message?: string;
  ttlMs?: number | null;
}

interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
  ttlMs: number | null;
}

interface ToastContextValue {
  notify: (opts: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => {},
});

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

const TONE_META: Record<
  ToastTone,
  { icon: typeof Info; color: string; bg: string; border: string; role: "status" | "alert" }
> = {
  info: {
    icon: Info,
    color: "var(--kg-accent)",
    bg: "var(--kg-surface)",
    border: "var(--kg-border)",
    role: "status",
  },
  success: {
    icon: Check,
    color: "var(--kg-green)",
    bg: "var(--kg-surface)",
    border: "var(--kg-border)",
    role: "status",
  },
  warning: {
    icon: AlertTriangle,
    color: "var(--kg-amber)",
    bg: "rgba(255, 185, 0, 0.08)",
    border: "rgba(255, 185, 0, 0.35)",
    role: "status",
  },
  error: {
    icon: XCircle,
    color: "var(--kg-red)",
    bg: "rgba(255, 100, 103, 0.1)",
    border: "rgba(255, 100, 103, 0.4)",
    role: "alert",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const t = timersRef.current.get(id);
    if (t !== undefined) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (opts: ToastOptions) => {
      const id = nextIdRef.current++;
      const ttlMs = opts.ttlMs === undefined ? 4500 : opts.ttlMs;
      const item: ToastItem = {
        id,
        tone: opts.tone ?? "info",
        title: opts.title,
        message: opts.message,
        ttlMs,
      };
      setItems((prev) => [...prev.slice(-4), item]);
      if (ttlMs !== null) {
        const timer = window.setTimeout(() => dismiss(id), ttlMs);
        timersRef.current.set(id, timer);
      }
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-20 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 md:bottom-4"
      >
        {items.map((item) => {
          const meta = TONE_META[item.tone];
          const Icon = meta.icon;
          return (
            <div
              key={item.id}
              role={meta.role}
              onClick={() => dismiss(item.id)}
              className="pointer-events-auto relative cursor-pointer overflow-hidden rounded-xl border px-3 py-2.5 shadow-2xl"
              style={{ backgroundColor: meta.bg, borderColor: meta.border }}
            >
              <div className="flex items-start justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-start gap-2">
                  <Icon size={15} className="mt-0.5 shrink-0" style={{ color: meta.color }} />
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--kg-text-1)]">{item.title}</div>
                    {item.message && (
                      <div className="break-words text-[var(--kg-text-2)]">{item.message}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  data-tooltip="Dismiss"
                  aria-label="Dismiss"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismiss(item.id);
                  }}
                  className="kg-focus flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
                >
                  <X size={13} />
                </button>
              </div>
              {item.ttlMs !== null && (
                <div
                  className="absolute bottom-0 left-0 h-[2px] w-full opacity-80"
                  style={{ backgroundColor: meta.color }}
                />
              )}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
