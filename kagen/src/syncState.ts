export type DriveSyncState =
  | "signed_out"
  | "connecting"
  | "syncing"
  | "failed"
  | "pending"
  | "synced";

export interface DriveSyncStateInput {
  signedIn: boolean;
  connectingDrive: boolean;
  syncing: boolean;
  hasPendingChanges: boolean;
  lastSyncError: string | null;
}

export interface DriveSyncPresentation {
  state: DriveSyncState;
  sidebarLabel: string;
  mobileTooltip: string;
  settingsPill: string | null;
  settingsTone: "green" | "amber" | "red" | "gold" | "muted";
  settingsActionLabel: string;
  iconKind: "cloud" | "cloud_upload" | "cloud_off";
  colorVar: string;
  pulse: boolean;
}

export function deriveDriveSyncState(input: DriveSyncStateInput): DriveSyncState {
  if (input.connectingDrive) return "connecting";
  if (!input.signedIn) return "signed_out";
  if (input.syncing) return "syncing";
  if (input.lastSyncError) return "failed";
  if (input.hasPendingChanges) return "pending";
  return "synced";
}

export function describeDriveSyncState(
  state: DriveSyncState,
  lastSyncError?: string | null,
): DriveSyncPresentation {
  switch (state) {
    case "connecting":
      return {
        state,
        sidebarLabel: "Connecting…",
        mobileTooltip: "Connecting to Google Drive…",
        settingsPill: null,
        settingsTone: "gold",
        settingsActionLabel: "Connecting…",
        iconKind: "cloud",
        colorVar: "var(--kg-sig-text)",
        pulse: true,
      };
    case "syncing":
      return {
        state,
        sidebarLabel: "Syncing…",
        mobileTooltip: "Syncing With Google Drive…",
        settingsPill: null,
        settingsTone: "gold",
        settingsActionLabel: "Syncing…",
        iconKind: "cloud",
        colorVar: "var(--kg-sig-text)",
        pulse: true,
      };
    case "failed":
      return {
        state,
        sidebarLabel: "Sync Failed",
        mobileTooltip: lastSyncError
          ? `Sync Failed: ${lastSyncError} — Click to Retry`
          : "Sync Failed — Click to Retry",
        settingsPill: "Unsynced",
        settingsTone: "red",
        settingsActionLabel: "Retry Sync",
        iconKind: "cloud_off",
        colorVar: "var(--kg-red)",
        pulse: false,
      };
    case "pending":
      return {
        state,
        sidebarLabel: "Pending Sync",
        mobileTooltip: "Local Changes Waiting to Sync — Click to Sync Now",
        settingsPill: "Pending",
        settingsTone: "amber",
        settingsActionLabel: "Sync Now",
        iconKind: "cloud_upload",
        colorVar: "var(--kg-amber)",
        pulse: false,
      };
    case "synced":
      return {
        state,
        sidebarLabel: "Drive Synced",
        mobileTooltip: "Sync With Google Drive",
        settingsPill: null,
        settingsTone: "green",
        settingsActionLabel: "Sync Now",
        iconKind: "cloud",
        colorVar: "var(--kg-green)",
        pulse: false,
      };
    case "signed_out":
    default:
      return {
        state: "signed_out",
        sidebarLabel: "Connect Drive",
        mobileTooltip: "Connect Google Drive",
        settingsPill: null,
        settingsTone: "muted",
        settingsActionLabel: "Sign In With Google",
        iconKind: "cloud",
        colorVar: "var(--kg-text-3)",
        pulse: false,
      };
  }
}
