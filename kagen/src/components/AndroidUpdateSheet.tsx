import { useEffect, useId, useMemo, useRef } from "react";
import { formatBytes } from "@fuzen/ui/core";
import { ReleaseBody } from "@fuzen/ui/react";
import { ArrowRight, Download, ExternalLink, X } from "lucide-react";
import { parseAndroidOfferReleases } from "../androidUpdate.ts";
import type { AndroidUpdateCheckResult } from "../types.ts";

interface Props {
  open: boolean;
  result: AndroidUpdateCheckResult;
  onClose: () => void;
  onDownloadApk: () => void;
  onOpenReleasePage: () => void;
  onOpenExternal: (url: string) => void;
}

export function AndroidUpdateSheet({
  open,
  result,
  onClose,
  onDownloadApk,
  onOpenReleasePage,
  onOpenExternal,
}: Props) {
  const titleId = useId();
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const release = useMemo(() => parseAndroidOfferReleases(result)[0] ?? null, [result]);

  useEffect(() => {
    if (!open) return;
    downloadBtnRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !result.latestVersion) return null;

  const nextVersion = result.latestVersion;
  const subtitle = result.releaseDate ? `Stable · Released ${result.releaseDate}` : "Stable";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--kg-scrim)]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-[18px] border border-b-0 border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-2xl"
      >
        <div className="flex justify-center pt-2">
          <span
            aria-hidden="true"
            className="h-1 w-9 rounded-full bg-[var(--kg-active)]"
          />
        </div>

        <div className="flex items-center gap-2.5 border-b border-[var(--kg-border-soft)] px-4 pt-2.5 pb-3">
          <img src="/icon.svg" alt="" className="h-8 w-8 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-sm font-semibold text-[var(--kg-text-1)]">
              Update Available — Kagen
            </h2>
            <p className="truncate text-[11px] tabular-nums text-[var(--kg-text-2)]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            data-tooltip="Close"
            className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="kg-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="rounded-lg border border-[var(--kg-border-soft)] bg-[var(--kg-control)] px-3 py-2">
              <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--kg-text-3)]">
                Current
              </div>
              <div className="kg-mono text-sm font-semibold tabular-nums text-[var(--kg-text-1)]">
                v{result.currentVersion}
              </div>
            </div>
            <ArrowRight size={15} className="text-[var(--kg-text-3)]" aria-hidden="true" />
            <div
              className="rounded-lg border px-3 py-2"
              style={{
                borderColor: "rgb(143 107 20 / 0.45)",
                backgroundColor: "var(--kg-sig-soft)",
              }}
            >
              <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--kg-sig-text)]">
                Next
              </div>
              <div className="kg-mono text-sm font-semibold tabular-nums text-[var(--kg-text-1)]">
                v{nextVersion}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {typeof result.sizeBytes === "number" && result.sizeBytes > 0 && (
              <span className="rounded-md border border-[var(--kg-border-soft)] bg-[var(--kg-control)] px-2 py-0.5 tabular-nums text-[var(--kg-text-2)]">
                {formatBytes(result.sizeBytes)}
              </span>
            )}
            <span className="rounded-md border border-[var(--kg-border-soft)] bg-[var(--kg-control)] px-2 py-0.5 text-[var(--kg-text-2)]">
              ARM64 APK
            </span>
            <span className="rounded-md border border-[var(--kg-border-soft)] bg-[var(--kg-control)] px-2 py-0.5 text-[var(--kg-text-2)]">
              GitHub Releases
            </span>
          </div>

          <div className="border-t border-[var(--kg-border-soft)] pt-3">
            {release ? (
              <ReleaseBody release={release} onOpenExternal={onOpenExternal} />
            ) : (
              <p className="text-xs leading-relaxed text-[var(--kg-text-2)]">
                A newer signed Android build of Kagen is ready to download from GitHub Releases.
              </p>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--kg-text-3)]">
            Opens in your browser. Tap the downloaded APK to update Kagen — your budget and sign-in
            stay intact.
          </p>
        </div>

        <div className="kg-safe-bottom flex items-center justify-between gap-2 border-t border-[var(--kg-border-soft)] bg-[var(--kg-page)] px-4 pt-3 pb-3">
          <button
            type="button"
            onClick={onOpenReleasePage}
            className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
          >
            <ExternalLink size={14} />
            <span>View on GitHub</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              className="kg-focus h-9 cursor-pointer rounded-lg px-3 text-xs font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              Later
            </button>
            <button
              ref={downloadBtnRef}
              type="button"
              onClick={onDownloadApk}
              className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
            >
              <Download size={14} />
              <span>Download APK</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
