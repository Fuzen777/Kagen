import { Cloud, CloudOff, CloudUpload, LayoutTemplate, Settings } from "lucide-react";
import type { DriveSyncPresentation } from "../syncState.ts";

const SYNC_ICONS = { cloud: Cloud, cloud_upload: CloudUpload, cloud_off: CloudOff } as const;

interface Props {
  view: string;
  onNavigate: (view: "templates" | "settings") => void;
  sync: DriveSyncPresentation;
  syncDisabled: boolean;
  onSync: () => void;
  /** Smaller buttons for the title bar of a narrow window, where every icon shares one row. */
  compact?: boolean;
}

/** Sync, Templates and Settings, where no sidebar shows them: the phone's header and a narrow window's title bar. */
export function HeaderActions({
  view,
  onNavigate,
  sync,
  syncDisabled,
  onSync,
  compact = false,
}: Props) {
  const SyncIcon = SYNC_ICONS[sync.iconKind];
  const iconSize = compact ? 15 : 17;
  const box = `kg-focus flex shrink-0 cursor-pointer items-center justify-center ${
    compact ? "h-8 w-8 rounded-md" : "h-9 w-9 rounded-lg"
  }`;
  const viewButton = (id: "templates" | "settings", label: string, Icon: typeof Settings) => (
    <button
      type="button"
      onClick={() => onNavigate(id)}
      data-tooltip={label}
      aria-label={label}
      aria-current={view === id ? "page" : undefined}
      className={`${box} ${
        view === id
          ? "bg-[var(--kg-control)] text-[var(--kg-text-1)]"
          : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
      }`}
    >
      <Icon size={iconSize} />
    </button>
  );

  return (
    <>
      <button
        type="button"
        disabled={syncDisabled}
        onClick={onSync}
        data-tooltip={sync.mobileTooltip}
        aria-label={sync.mobileTooltip}
        className={`${box} hover:bg-[var(--kg-control)] disabled:opacity-50`}
        style={{ color: sync.colorVar }}
      >
        <SyncIcon size={iconSize} className={sync.pulse ? "animate-pulse" : ""} />
      </button>
      {viewButton("templates", "Templates", LayoutTemplate)}
      {viewButton("settings", "Settings", Settings)}
    </>
  );
}
