import { useCallback, useEffect, useState } from "react";
import { tauriSpikeAdapter } from "./adapter.ts";
import type { DriveFileSummary, SpikeInfo } from "./adapter.ts";

type LogTone = "neutral" | "success" | "warning" | "error";

interface LogEntry {
  id: number;
  time: string;
  message: string;
  tone: LogTone;
}

function formatTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatExpiry(ms: number | null): string {
  if (!ms) return "None";
  const date = new Date(ms);
  const diffMin = Math.round((ms - Date.now()) / 60_000);
  const suffix = diffMin >= 0 ? `in ${diffMin}m` : `${Math.abs(diffMin)}m ago`;
  return `${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })} (${suffix})`;
}

function formatBytes(size?: string): string {
  if (!size) return "Unknown Size";
  const value = Number(size);
  if (!Number.isFinite(value)) return size;
  if (value < 1024) return `${value} B`;
  return `${(value / 1024).toFixed(1)} KB`;
}

function toneClass(tone: LogTone): string {
  switch (tone) {
    case "success":
      return "text-[var(--kagen-success)]";
    case "warning":
      return "text-[var(--kagen-warning)]";
    case "error":
      return "text-[var(--kagen-error)]";
    default:
      return "text-[var(--kagen-text-secondary)]";
  }
}

export default function App() {
  const [info, setInfo] = useState<SpikeInfo | null>(null);
  const [files, setFiles] = useState<DriveFileSummary[] | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const pushLog = useCallback((message: string, tone: LogTone = "neutral") => {
    setLogs((prev) => [
      { id: Date.now() + Math.random(), time: formatTime(), message, tone },
      ...prev.slice(0, 49),
    ]);
  }, []);

  const refreshInfo = useCallback(async () => {
    const next = await tauriSpikeAdapter.getSpikeInfo();
    setInfo(next);
    return next;
  }, []);

  useEffect(() => {
    let active = true;
    tauriSpikeAdapter
      .getSpikeInfo()
      .then((next) => {
        if (!active) return;
        setInfo(next);
        pushLog(`Ready on ${next.platform} (kagen-core v${next.core_version}).`, "neutral");
      })
      .catch((err: unknown) => {
        if (!active) return;
        pushLog(`Failed to load spike info: ${String(err)}`, "error");
      });

    return () => {
      active = false;
    };
  }, [pushLog]);

  const platform = info?.platform;

  useEffect(() => {
    if (!platform || platform === "desktop") return;

    let cleanup: (() => void) | undefined;
    let cancelled = false;

    tauriSpikeAdapter
      .subscribeOAuthCallbacks(async (url) => {
        setBusyAction("signin");
        pushLog("Received Android OAuth callback redirect.", "neutral");
        try {
          const updated = await tauriSpikeAdapter.completeAndroidOAuth(url);
          setInfo(updated);
          pushLog(`Signed in as ${updated.user_email ?? "unknown account"}.`, "success");
        } catch (err: unknown) {
          pushLog(`Android OAuth completion failed: ${String(err)}`, "error");
        } finally {
          setBusyAction(null);
        }
      })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else cleanup = unlisten;
      })
      .catch((err: unknown) => {
        pushLog(`Deep-link subscription failed: ${String(err)}`, "warning");
      });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [platform, pushLog]);

  const handleSignIn = async () => {
    if (!info) return;
    setBusyAction("signin");
    try {
      const result = await tauriSpikeAdapter.signIn(info.platform);
      if (result === "pending_android") {
        pushLog("Opened browser for Google sign-in. Waiting for redirect…", "warning");
      } else {
        setInfo(result);
        pushLog(`Signed in as ${result.user_email ?? "unknown account"}.`, "success");
      }
    } catch (err: unknown) {
      pushLog(`Sign-in failed: ${String(err)}`, "error");
    } finally {
      if (info.platform === "desktop") setBusyAction(null);
    }
  };

  const handleRefresh = async () => {
    setBusyAction("refresh");
    try {
      const updated = await tauriSpikeAdapter.refreshToken();
      setInfo(updated);
      pushLog("Refreshed Google access token silently.", "success");
    } catch (err: unknown) {
      pushLog(`Token refresh failed: ${String(err)}`, "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckDrive = async () => {
    setBusyAction("drive");
    try {
      const result = await tauriSpikeAdapter.listDriveReadOnly();
      setFiles(result);
      await refreshInfo();
      pushLog(`Read-only Drive check returned ${result.length} file(s).`, "success");
    } catch (err: unknown) {
      pushLog(`Drive check failed: ${String(err)}`, "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearSession = async () => {
    setBusyAction("clear");
    try {
      const updated = await tauriSpikeAdapter.clearLocalSession();
      setInfo(updated);
      setFiles(null);
      pushLog("Cleared local session only. Google grant was not revoked.", "neutral");
    } catch (err: unknown) {
      pushLog(`Failed to clear local session: ${String(err)}`, "error");
    } finally {
      setBusyAction(null);
    }
  };

  const disabled = busyAction !== null || !info;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[600px] flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between border-b border-[var(--kagen-border)] pb-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--kagen-text-primary)]">
              Kagen
            </h1>
            <span className="rounded bg-[var(--kagen-control)] px-2 py-0.5 text-[11px] font-medium text-[var(--kagen-signature-text)]">
              Phase 0 Spike
            </span>
          </div>
          <p className="text-xs text-[var(--kagen-text-secondary)]">
            {info
              ? `Platform: ${info.platform} · Core v${info.core_version}`
              : "Loading runtime info…"}
          </p>
        </div>
        <span className="text-sm text-[var(--kagen-text-muted)]">加減</span>
      </header>

      <section className="flex flex-col gap-3 rounded-xl border border-[var(--kagen-border)] bg-[var(--kagen-surface)] p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Auth Status</h2>
          <span
            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
              info?.signed_in
                ? "bg-[#05df7220] text-[var(--kagen-success)]"
                : "bg-[var(--kagen-control)] text-[var(--kagen-text-secondary)]"
            }`}
          >
            {info?.signed_in ? "Signed In" : "Signed Out"}
          </span>
        </div>

        <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-xs">
          <dt className="text-[var(--kagen-text-muted)]">Account</dt>
          <dd className="truncate text-[var(--kagen-text-primary)]">
            {info?.user_email ? `${info.user_name ?? ""} (${info.user_email})`.trim() : "None"}
          </dd>
          <dt className="text-[var(--kagen-text-muted)]">Refresh Token</dt>
          <dd className="text-[var(--kagen-text-primary)]">
            {info?.has_refresh_token ? "Stored Locally" : "Missing"}
          </dd>
          <dt className="text-[var(--kagen-text-muted)]">Token Expiry</dt>
          <dd className="tabular-nums text-[var(--kagen-text-primary)]">
            {formatExpiry(info?.token_expires_at_ms ?? null)}
          </dd>
          <dt className="text-[var(--kagen-text-muted)]">OAuth Client</dt>
          <dd className="text-[var(--kagen-text-primary)]">
            {info?.oauth_configured ? "Configured" : "Missing"}
          </dd>
        </dl>

        <p className="text-[11px] leading-relaxed text-[var(--kagen-text-muted)]">
          Read-only safety: Drive requests use GET only and clearing the local session never revokes
          your existing Budget App grant.
        </p>
      </section>

      <section className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={handleSignIn}
          disabled={disabled}
          className="min-h-10 rounded-lg bg-[var(--kagen-signature-fill)] px-4 text-sm font-medium text-white transition active:scale-[0.99] disabled:opacity-50"
        >
          {busyAction === "signin" ? "Signing In…" : "Sign In With Google"}
        </button>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={disabled || !info?.has_refresh_token}
          className="min-h-10 rounded-lg border border-[var(--kagen-border)] bg-[var(--kagen-control)] px-4 text-sm font-medium text-[var(--kagen-text-primary)] transition active:scale-[0.99] disabled:opacity-50"
        >
          {busyAction === "refresh" ? "Refreshing…" : "Refresh Token"}
        </button>

        <button
          type="button"
          onClick={handleCheckDrive}
          disabled={disabled || !info?.signed_in}
          className="min-h-10 rounded-lg border border-[var(--kagen-border)] bg-[var(--kagen-control)] px-4 text-sm font-medium text-[var(--kagen-text-primary)] transition active:scale-[0.99] disabled:opacity-50"
        >
          {busyAction === "drive" ? "Checking Drive…" : "Check Drive (Read-Only)"}
        </button>

        <button
          type="button"
          onClick={handleClearSession}
          disabled={disabled || !info?.signed_in}
          className="min-h-10 rounded-lg border border-[#ff64674d] bg-[#fb2c3633] px-4 text-sm font-medium text-[var(--kagen-error)] transition active:scale-[0.99] disabled:opacity-50"
        >
          Clear Local Session
        </button>
      </section>

      <section className="flex flex-col gap-2 rounded-xl border border-[var(--kagen-border)] bg-[var(--kagen-surface)] p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Drive AppData Files</h2>
          <span className="text-[11px] text-[var(--kagen-text-muted)]">Read-Only</span>
        </div>

        {files === null ? (
          <p className="text-xs text-[var(--kagen-text-muted)]">
            Sign in and run Check Drive (Read-Only) to inspect visible files.
          </p>
        ) : files.length === 0 ? (
          <p className="text-xs text-[var(--kagen-text-secondary)]">
            No files found in appDataFolder for this account.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--kagen-border)]">
            {files.map((file) => (
              <li key={file.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--kagen-text-primary)]">
                    {file.name}
                  </p>
                  <p className="truncate font-mono text-[11px] text-[var(--kagen-text-muted)]">
                    {file.modifiedTime ?? file.id}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums text-[var(--kagen-text-secondary)]">
                  {formatBytes(file.size)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-1 flex-col gap-2 rounded-xl border border-[var(--kagen-border)] bg-[var(--kagen-surface)] p-4">
        <h2 className="text-sm font-semibold">Activity Log</h2>
        {logs.length === 0 ? (
          <p className="text-xs text-[var(--kagen-text-muted)]">No events yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5 font-mono text-[11px]">
            {logs.map((entry) => (
              <li key={entry.id} className="flex gap-2">
                <span className="shrink-0 tabular-nums text-[var(--kagen-text-muted)]">
                  {entry.time}
                </span>
                <span className={toneClass(entry.tone)}>{entry.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
