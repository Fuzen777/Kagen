import { describe, expect, it } from "vitest";
import { deriveDriveSyncState, describeDriveSyncState } from "./syncState.ts";

describe("drive sync state helpers", () => {
  it("keeps signed-out state clean with no pending or failure indicator", () => {
    const state = deriveDriveSyncState({
      signedIn: false,
      connectingDrive: false,
      syncing: false,
      hasPendingChanges: true,
      lastSyncError: "Network down",
    });
    expect(state).toBe("signed_out");
    const desc = describeDriveSyncState(state);
    expect(desc.sidebarLabel).toBe("Connect Drive");
    expect(desc.settingsPill).toBeNull();
    expect(desc.iconKind).toBe("cloud");
  });

  it("prioritizes connecting and syncing over failed and pending states", () => {
    expect(
      deriveDriveSyncState({
        signedIn: false,
        connectingDrive: true,
        syncing: false,
        hasPendingChanges: false,
        lastSyncError: null,
      }),
    ).toBe("connecting");
    expect(
      deriveDriveSyncState({
        signedIn: true,
        connectingDrive: false,
        syncing: true,
        hasPendingChanges: true,
        lastSyncError: "Offline",
      }),
    ).toBe("syncing");
  });

  it("distinguishes failed (red CloudOff) from pending (amber CloudUpload)", () => {
    const failed = deriveDriveSyncState({
      signedIn: true,
      connectingDrive: false,
      syncing: false,
      hasPendingChanges: true,
      lastSyncError: "HTTP 503",
    });
    expect(failed).toBe("failed");
    const failedDesc = describeDriveSyncState(failed, "HTTP 503");
    expect(failedDesc.iconKind).toBe("cloud_off");
    expect(failedDesc.sidebarLabel).toBe("Sync Failed");
    expect(failedDesc.settingsPill).toBe("Unsynced");
    expect(failedDesc.settingsActionLabel).toBe("Retry Sync");
    expect(failedDesc.mobileTooltip).toContain("HTTP 503");

    const pending = deriveDriveSyncState({
      signedIn: true,
      connectingDrive: false,
      syncing: false,
      hasPendingChanges: true,
      lastSyncError: null,
    });
    expect(pending).toBe("pending");
    const pendingDesc = describeDriveSyncState(pending);
    expect(pendingDesc.iconKind).toBe("cloud_upload");
    expect(pendingDesc.sidebarLabel).toBe("Pending Sync");
    expect(pendingDesc.settingsPill).toBe("Pending");
    expect(pendingDesc.settingsActionLabel).toBe("Sync Now");
  });

  it("reports synced when signed in with no error or pending edits", () => {
    const synced = deriveDriveSyncState({
      signedIn: true,
      connectingDrive: false,
      syncing: false,
      hasPendingChanges: false,
      lastSyncError: null,
    });
    expect(synced).toBe("synced");
    expect(describeDriveSyncState(synced).sidebarLabel).toBe("Drive Synced");
  });
});
