import { invoke } from "@tauri-apps/api/core";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { openUrl } from "@tauri-apps/plugin-opener";

export interface SpikeInfo {
  app_name: string;
  core_version: string;
  platform: "desktop" | "android" | "ios";
  oauth_configured: boolean;
  android_redirect_uri: string;
  signed_in: boolean;
  user_email: string | null;
  user_name: string | null;
  has_refresh_token: boolean;
  token_expires_at_ms: number | null;
}

export interface DriveFileSummary {
  id: string;
  name: string;
  size?: string;
  modifiedTime?: string;
}

interface PreparedAndroidOAuth {
  auth_url: string;
  redirect_uri: string;
}

export interface KagenSpikeAdapter {
  getSpikeInfo(): Promise<SpikeInfo>;
  signIn(platform: SpikeInfo["platform"]): Promise<SpikeInfo | "pending_android">;
  completeAndroidOAuth(callbackUrl: string): Promise<SpikeInfo>;
  refreshToken(): Promise<SpikeInfo>;
  listDriveReadOnly(): Promise<DriveFileSummary[]>;
  clearLocalSession(): Promise<SpikeInfo>;
  subscribeOAuthCallbacks(onCallbackUrl: (url: string) => void): Promise<() => void>;
}

export const tauriSpikeAdapter: KagenSpikeAdapter = {
  getSpikeInfo() {
    return invoke<SpikeInfo>("get_spike_info");
  },

  async signIn(platform) {
    if (platform === "desktop") {
      return invoke<SpikeInfo>("start_desktop_oauth");
    }
    const prepared = await invoke<PreparedAndroidOAuth>("prepare_android_oauth");
    await openUrl(prepared.auth_url);
    return "pending_android";
  },

  completeAndroidOAuth(callbackUrl) {
    return invoke<SpikeInfo>("complete_android_oauth", { callbackUrl });
  },

  refreshToken() {
    return invoke<SpikeInfo>("refresh_google_token");
  },

  listDriveReadOnly() {
    return invoke<DriveFileSummary[]>("list_drive_appdata_readonly");
  },

  clearLocalSession() {
    return invoke<SpikeInfo>("clear_local_session");
  },

  async subscribeOAuthCallbacks(onCallbackUrl) {
    const seen = new Set<string>();
    const dispatch = (urls: string[] | null | undefined) => {
      if (!urls) return;
      for (const url of urls) {
        if (!url.includes("/oauth2redirect") || seen.has(url)) continue;
        seen.add(url);
        onCallbackUrl(url);
      }
    };

    try {
      const initialUrls = await getCurrent();
      dispatch(initialUrls);
    } catch {
      // Deep-link startup URL lookup is not needed on desktop.
    }

    const unlisten = await onOpenUrl((urls) => {
      dispatch(urls);
    });

    return unlisten;
  },
};
