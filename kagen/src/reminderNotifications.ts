import {
  Importance,
  Schedule,
  Visibility,
  cancel,
  createChannel,
  isPermissionGranted,
  pending,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { kagenAdapter } from "./adapter.ts";
import {
  formatReminderNotificationCopy,
  reminderNotificationId,
} from "./reminderHelpers.ts";
import type { CancelReminderView, ReminderOsStatus, SpikeInfo } from "./types.ts";

const PREF_KEY = "kagen:os-reminders-enabled";
const TRACKED_IDS_KEY = "kagen:android-reminder-ids";
const DUE_LEDGER_KEY = "kagen:android-reminder-notified";
export const ANDROID_REMINDER_CHANNEL_ID = "kagen-cancel-reminders";

export interface ReminderSyncSummary {
  status: ReminderOsStatus;
  permissionGranted: boolean | null;
}

export function readOsRemindersEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(PREF_KEY);
    if (raw === null) return true;
    return raw === "1" || raw === "true";
  } catch {
    return true;
  }
}

export function saveOsRemindersEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(PREF_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors (private webview / quota).
  }
}

function readTrackedAndroidIds(): number[] {
  try {
    const raw = window.localStorage.getItem(TRACKED_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      : [];
  } catch {
    return [];
  }
}

function writeTrackedAndroidIds(ids: number[]): void {
  try {
    window.localStorage.setItem(TRACKED_IDS_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors.
  }
}

function readAndroidDueLedger(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(DUE_LEDGER_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function writeAndroidDueLedger(ledger: Record<string, string>): void {
  try {
    window.localStorage.setItem(DUE_LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    // Ignore storage errors.
  }
}

function localNineAmDate(isoDate: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return new Date(year, month - 1, day, 9, 0, 0, 0);
}

async function ensureAndroidChannel(): Promise<void> {
  try {
    await createChannel({
      id: ANDROID_REMINDER_CHANNEL_ID,
      name: "Cancel Reminders",
      description: "Alerts before scheduled subscription renewals.",
      importance: Importance.High,
      visibility: Visibility.Private,
      vibration: true,
    });
  } catch {
    // Channel may already exist or not be supported on older Android versions.
  }
}

export async function requestAndroidNotificationPermission(): Promise<boolean> {
  let granted = await isPermissionGranted();
  if (!granted) {
    const res = await requestPermission();
    granted = res === "granted";
  }
  if (granted) {
    await ensureAndroidChannel();
  }
  return granted;
}

export async function syncOsReminderNotifications(params: {
  platform: SpikeInfo["platform"];
  enabled: boolean;
  reminders: CancelReminderView[];
  currency: string;
  wholeUnitsOnly: boolean;
  todayStr: string;
  requestPermissionIfNeeded?: boolean;
}): Promise<ReminderSyncSummary> {
  const {
    platform,
    enabled,
    reminders,
    currency,
    wholeUnitsOnly,
    todayStr,
    requestPermissionIfNeeded = false,
  } = params;

  if (platform === "desktop") {
    const status = await kagenAdapter.syncReminderNotifications(enabled, todayStr);
    return { status, permissionGranted: true };
  }

  const activeCount = reminders.length;
  const dueCount = reminders.filter((r) => r.isDue).length;

  if (platform !== "android") {
    const status = await kagenAdapter.getReminderNotificationStatus(enabled, todayStr);
    return { status, permissionGranted: null };
  }

  // Android: manage native AlarmManager scheduled notifications via plugin-notification.
  try {
    const trackedIds = readTrackedAndroidIds();
    const pendingList = await pending().catch(() => []);
    const pendingIds = pendingList
      .map((item) => item.id)
      .filter((id): id is number => typeof id === "number");
    const idsToCancel = [...new Set([...trackedIds, ...pendingIds])];
    if (idsToCancel.length > 0) {
      await cancel(idsToCancel);
    }

    if (!enabled) {
      writeTrackedAndroidIds([]);
      return {
        permissionGranted: await isPermissionGranted().catch(() => false),
        status: {
          platform: "android",
          backgroundSupported: true,
          taskRegistered: false,
          activeCount,
          dueCount,
          detail: "Background Android notifications are turned off on this device.",
        },
      };
    }

    let granted = await isPermissionGranted();
    if (!granted && requestPermissionIfNeeded) {
      const res = await requestPermission();
      granted = res === "granted";
    }

    if (!granted) {
      writeTrackedAndroidIds([]);
      return {
        permissionGranted: false,
        status: {
          platform: "android",
          backgroundSupported: true,
          taskRegistered: false,
          activeCount,
          dueCount,
          detail: "Notification permission is not granted yet.",
        },
      };
    }

    await ensureAndroidChannel();

    const ledger = readAndroidDueLedger();
    const liveEntryIds = new Set(reminders.map((r) => r.entryId));
    for (const key of Object.keys(ledger)) {
      if (!liveEntryIds.has(key)) {
        delete ledger[key];
      }
    }

    const scheduledIds: number[] = [];
    const nowMs = Date.now();
    for (const reminder of reminders) {
      const id = reminderNotificationId(reminder.entryId);
      const { title, body } = formatReminderNotificationCopy(
        reminder,
        currency,
        wholeUnitsOnly,
      );
      const dedupKey = `${reminder.effectiveRemindDate}|${reminder.renewalDate}`;
      const targetAt = localNineAmDate(reminder.effectiveRemindDate);

      if (reminder.isDue || !targetAt || targetAt.getTime() <= nowMs) {
        if (ledger[reminder.entryId] === dedupKey) {
          continue;
        }
        sendNotification({
          id,
          title,
          body,
          channelId: ANDROID_REMINDER_CHANNEL_ID,
          schedule: Schedule.at(new Date(nowMs + 10_000), false, true),
        });
        ledger[reminder.entryId] = dedupKey;
        scheduledIds.push(id);
      } else {
        sendNotification({
          id,
          title,
          body,
          channelId: ANDROID_REMINDER_CHANNEL_ID,
          schedule: Schedule.at(targetAt, false, true),
        });
        scheduledIds.push(id);
      }
    }

    writeTrackedAndroidIds(scheduledIds);
    writeAndroidDueLedger(ledger);

    return {
      permissionGranted: true,
      status: {
        platform: "android",
        backgroundSupported: true,
        taskRegistered: scheduledIds.length > 0,
        activeCount,
        dueCount,
        detail:
          activeCount === 0
            ? "No active cancel reminders — nothing scheduled."
            : `Scheduled ${scheduledIds.length} native Android notification${scheduledIds.length === 1 ? "" : "s"} (fires even when closed).`,
      },
    };
  } catch (err) {
    return {
      permissionGranted: null,
      status: {
        platform: "android",
        backgroundSupported: true,
        taskRegistered: false,
        activeCount,
        dueCount,
        detail: `Could not schedule notifications: ${String(err)}`,
      },
    };
  }
}

export async function sendTestOsNotification(
  platform: SpikeInfo["platform"],
): Promise<string> {
  if (platform === "desktop") {
    return kagenAdapter.sendTestReminderNotification();
  }
  if (platform === "android") {
    const granted = await requestAndroidNotificationPermission();
    if (!granted) {
      throw new Error("Notification permission was denied.");
    }
    sendNotification({
      id: 999_999,
      title: "Kagen Cancel Reminder Test",
      body: "Android notifications are working — reminders will arrive even when Kagen is closed.",
      channelId: ANDROID_REMINDER_CHANNEL_ID,
    });
    return "Sent a test notification on Android.";
  }
  return "Test notifications are supported on Windows and Android.";
}
