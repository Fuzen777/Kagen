import { useMemo, useRef } from "react";
import { formatBytes } from "@fuzen/ui/core";
import { ReleaseBody } from "@fuzen/ui/react";
import { ArrowRight, Download, ExternalLink } from "lucide-react";
import { parseAndroidOfferReleases } from "../androidUpdate.ts";
import type { AndroidUpdateCheckResult } from "../types.ts";
import { Dialog } from "./Dialog.tsx";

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
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const release = useMemo(() => parseAndroidOfferReleases(result)[0] ?? null, [result]);

  if (!result.latestVersion) return null;

  const nextVersion = result.latestVersion;
  const subtitle = result.releaseDate ? `Stable · Released ${result.releaseDate}` : "Stable";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      className="kg-editor"
      icon={<img src="/icon.svg" alt="" className="rounded-lg" />}
      title="Update Available — Kagen"
      subtitle={subtitle}
      initialFocusRef={downloadBtnRef}
      footer={
        <div className="flex items-center justify-between gap-2">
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
      }
    >
      <div className="space-y-3">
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
                borderColor: "color-mix(in srgb, var(--kg-sig-fill) 45%, transparent)",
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
    </Dialog>
  );
}
