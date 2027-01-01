import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { attachTooltipHost, watchTransparencyReduced } from "@fuzen/ui/core";
import {
  ContextMenuProvider,
  NotificationBell,
  NotificationHistoryDrawer,
  TitleBarUpdateButton,
  WhatsNewModal,
  type AboutUpdaterProps,
} from "@fuzen/ui/react";
import {
  ThemeButton,
  TitleBar,
  getBackdropSupport,
  setBackdrop,
  setBackdropStrength,
  useBackdropChoice,
  useFuzenUpdater,
  type BackdropSupport,
} from "@fuzen/ui/tauri/react";
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  CloudUpload,
  Download,
  LayoutTemplate,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Settings as SettingsIcon,
} from "lucide-react";
import { isTauriRuntime, kagenAdapter } from "./adapter.ts";
import { appIdentity } from "./identity.ts";
import { describeSignInFailure } from "./oauthCallbacks.ts";
import { deriveDriveSyncState, describeDriveSyncState } from "./syncState.ts";
import { fmtMoney, setActiveMoneyFormat, todayIso } from "./format.ts";
import { setActiveCategoryTheme, setFamilyColorSource } from "./icons.tsx";
import { countInFamily, familyOf } from "./families.ts";
import { computeInclusiveDaysLeft, shortDate } from "./periodHelpers.ts";
import { dueDateOf } from "./paymentHelpers.ts";
import { endingText, latestVersion, planState } from "./planHelpers.ts";
import {
  applyTheme,
  getSystemDark,
  readThemePreference,
  resolveTheme,
  saveThemePreference,
  watchSystemTheme,
  type ThemePreference,
} from "./theme.ts";
import type {
  Account,
  CancelReminderView,
  Category,
  DashboardPayload,
  DataLocationInfo,
  EntriesHistoryView,
  Entry,
  EntryKind,
  EntryPatch,
  InsightsView as InsightsData,
  KagenData,
  NudgePeriodMode,
  OccurrenceView,
  OverridePatch,
  RecurringRuleView,
  ReminderOsStatus,
  SavingsAdjustment,
  SetupChoices,
  SavingsSummaryView,
  SettingsPatch,
  SnoozeMode,
  SpikeInfo,
  StartDayScope,
  Template,
  UiStatePatch,
} from "./types.ts";
import {
  readOsRemindersEnabled,
  requestAndroidNotificationPermission,
  saveOsRemindersEnabled,
  sendTestOsNotification,
  syncOsReminderNotifications,
} from "./reminderNotifications.ts";
import type { EntryContextMenuHandlers } from "./entryContextMenu.tsx";
import {
  buildDuplicateDraft,
  buildTemplateDraftFromEntry,
  type EntryDraft,
} from "./entryDraft.ts";
import {
  ToastProvider,
  useNotificationRoutes,
  useToast,
  type ToastOptions,
} from "./components/Toast.tsx";
import {
  afterNextPaint,
  entryLabel,
  findAddedEntry,
  findLatestVersion,
  isAdjustmentOnScreen,
  isEntryOnScreen,
  parseTarget,
  type NotificationRoute,
} from "./notificationTargets.ts";
import { PeriodBar } from "./components/PeriodBar.tsx";
import { OverviewView } from "./components/OverviewView.tsx";
import { EntriesView } from "./components/EntriesView.tsx";
import { PaymentDateDialog, type PaymentDateTarget } from "./components/PaymentDateDialog.tsx";
import { PayEarlyDialog } from "./components/PayEarlyDialog.tsx";
import { StopDialog, type StopTarget } from "./components/StopDialog.tsx";
import { PauseDialog, type PauseTarget } from "./components/PauseDialog.tsx";
import { AccountsView } from "./components/AccountsView.tsx";
import { DialogExit } from "./components/DialogExit.tsx";
import { AccountDialog, type AccountForm } from "./components/AccountDialog.tsx";
import { SavingsView } from "./components/SavingsView.tsx";
import { SavingsAdjustmentModal } from "./components/SavingsAdjustmentModal.tsx";
import { InsightsView } from "./components/InsightsView.tsx";
import { EntryModal } from "./components/EntryModal.tsx";
import type { EditScope } from "./components/EntryModal.tsx";
import type { EntriesMode } from "./entriesModeHelpers.ts";
import {
  MODAL_RECOVERY_VERSION,
  clearModalRecoverySnapshot,
  readModalRecoverySnapshot,
  writeModalRecoverySnapshot,
  type EntryModalDraftSnapshot,
  type ModalRecoverySnapshot,
  type SavingsAdjustmentModalDraftSnapshot,
  type ShortWindow,
  type TemplateModalDraftSnapshot,
} from "./modalRecovery.ts";
import { countCategoryReferences } from "./categoryHelpers.ts";
import { templateDisplayLabel } from "./templateHelpers.ts";
import { SettingsView } from "./components/SettingsView.tsx";
import { SetupWizard } from "./components/SetupWizard.tsx";
import { TemplatesView } from "./components/TemplatesView.tsx";
import { TemplateEditorModal } from "./components/TemplateEditorModal.tsx";
import { ViewTabs } from "./components/ViewTabs.tsx";
import { BottomNav } from "./components/BottomNav.tsx";
import { HeaderActions } from "./components/HeaderActions.tsx";
import { ChapterSidebar, type ChapterItem } from "./components/ChapterSidebar.tsx";
import { applyBackdrop } from "./backdrop.ts";
import {
  isCompactMobileLandscapeViewport,
  readLandscapeSidebarSide,
  saveLandscapeSidebarSide,
  type SidebarSide,
} from "./mobileLayout.ts";
import { resolveDefaultSavingsEntryKind } from "./savingsHelpers.ts";
import {
  CHECKING_ID,
  FIRST_SAVINGS_ID,
  accountName,
  everydayAccounts,
  isAccountUsed,
  mainAccountId,
  savingsAccounts,
  setKnownAccounts,
} from "./accounts.ts";
import {
  readLastAndroidCheckAt,
  saveLastAndroidCheckAt,
  shouldAutoCheckAndroidUpdate,
  type AndroidUpdateState,
} from "./androidUpdate.ts";
import { AndroidUpdateSheet } from "./components/AndroidUpdateSheet.tsx";
import {
  KAGEN_REPO_URL,
  hasUnseenChangelog,
  loadKagenChangelog,
  readLastSeenVersion,
  readUpdateMode,
  readWhatsNewAutoOpen,
  resolvePostUpdateReleases,
  saveLastSeenVersion,
  saveUpdateMode,
  saveWhatsNewAutoOpen,
} from "./whatsNew.ts";

const SIDEBAR_COLLAPSED_KEY = "kagen-sidebar-collapsed";

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type ViewId = "overview" | "entries" | "accounts" | "insights" | "templates" | "settings";

interface EntryWindow {
  /** The action the editor was opened for, when it starts with only what that needs. */
  short: ShortWindow | null;
  changingPlan: Entry | null;
}

const FULL_WINDOW: EntryWindow = { short: null, changingPlan: null };

function KagenAppInner() {
  const { notify, show, history, unreadCount, markRead, markAllRead, removeHistory, clearHistory } =
    useToast();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() =>
    typeof window !== "undefined"
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1080, height: 760 },
  );
  /** What the sidebar button last set in landscape on a phone. Kept until Kagen closes. */
  const [landscapeSidebarOverride, setLandscapeSidebarOverride] = useState<boolean | null>(null);
  const [landscapeSidebarSide, setLandscapeSidebarSide] =
    useState<SidebarSide>(readLandscapeSidebarSide);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [runtime, setRuntime] = useState<SpikeInfo | null>(null);
  const [dataLocationInfo, setDataLocationInfo] = useState<DataLocationInfo | null>(null);
  const [dataMoveError, setDataMoveError] = useState<string | null>(null);
  const allReleases = useMemo(() => loadKagenChangelog(), []);
  const [whatsNewAutoOpen, setWhatsNewAutoOpen] = useState<boolean>(readWhatsNewAutoOpen);
  const whatsNewAutoOpenRef = useRef(whatsNewAutoOpen);
  const [lastSeenVersion, setLastSeenVersion] = useState<string | null>(readLastSeenVersion);
  const [whatsNewModalMode, setWhatsNewModalMode] = useState<"post-update" | "history" | null>(null);
  const [postUpdatePreviousVersion, setPostUpdatePreviousVersion] = useState<string | null>(null);
  const initializedUpdaterRef = useRef(false);
  const checkedPostUpdateRef = useRef(false);
  const checkedAndroidStartupRef = useRef(false);
  const [androidUpdateState, setAndroidUpdateState] = useState<AndroidUpdateState>(() => ({
    phase: "idle",
    checkedAt: readLastAndroidCheckAt(),
    result: null,
    errorMessage: null,
  }));
  const [androidOfferOpen, setAndroidOfferOpen] = useState(false);
  const [data, setData] = useState<KagenData | null>(null);
  /** The setup wizard: on a first launch, or opened again from Settings. */
  const [setup, setSetup] = useState<{ firstLaunch: boolean; balanceMinor: number } | null>(null);
  const [view, setView] = useState<ViewId>("overview");
  const [entriesMode, setEntriesMode] = useState<EntriesMode>("this_period");
  const [entriesInitialCategory, setEntriesInitialCategory] = useState<string>("all");
  const [periodId, setPeriodId] = useState<string>(todayIso());
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [insights, setInsights] = useState<InsightsData | null>(null);
  const [savingsByAccount, setSavingsByAccount] = useState<Record<string, SavingsSummaryView>>({});
  const [openSavingsId, setOpenSavingsId] = useState(FIRST_SAVINGS_ID);
  const [accountDialog, setAccountDialog] = useState<{ account: Account | null } | null>(null);
  const [entriesInitialAccount, setEntriesInitialAccount] = useState("all");
  const [adjAccountId, setAdjAccountId] = useState(FIRST_SAVINGS_ID);
  const [recurringRules, setRecurringRules] = useState<RecurringRuleView[]>([]);
  const [historyIncludeFuture, setHistoryIncludeFuture] = useState(false);
  const [historyState, setHistoryState] = useState<{
    data: KagenData;
    includeFuture: boolean;
    view: EntriesHistoryView;
  } | null>(null);
  const historySeqRef = useRef(0);
  const entriesHistory = historyState?.view ?? null;
  const historyLoading =
    Boolean(data && view === "entries" && entriesMode === "all_history") &&
    (historyState === null ||
      historyState.data !== data ||
      historyState.includeFuture !== historyIncludeFuture);
  const [adjModalOpen, setAdjModalOpen] = useState(false);
  const [editingAdj, setEditingAdj] = useState<SavingsAdjustment | null>(null);
  const [adjInitialDate, setAdjInitialDate] = useState<string | null>(null);
  const [adjModalNonce, setAdjModalNonce] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(null);
  const [hasPendingSync, setHasPendingSync] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOcc, setEditingOcc] = useState<OccurrenceView | null>(null);
  const [modalInitialScope, setModalInitialScope] = useState<EditScope | undefined>(undefined);
  const [modalFocusAmount, setModalFocusAmount] = useState(false);
  const [modalInitialConfirmDelete, setModalInitialConfirmDelete] = useState(false);
  const [modalInitialOpenReminder, setModalInitialOpenReminder] = useState(false);
  const [modalInitialTemplate, setModalInitialTemplate] = useState<Template | null>(null);
  const [osRemindersEnabled, setOsRemindersEnabled] = useState<boolean>(readOsRemindersEnabled);
  const [osReminderStatus, setOsReminderStatus] = useState<ReminderOsStatus | null>(null);
  const [osPermissionGranted, setOsPermissionGranted] = useState<boolean | null>(null);
  const [modalInitialDraft, setModalInitialDraft] = useState<EntryDraft | null>(null);
  const [modalDraftNonce, setModalDraftNonce] = useState(0);
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [entryWindow, setEntryWindow] = useState<EntryWindow>(FULL_WINDOW);
  const [stopTarget, setStopTarget] = useState<StopTarget | null>(null);
  const [pauseTarget, setPauseTarget] = useState<PauseTarget | null>(null);
  const [payEarlyTarget, setPayEarlyTarget] = useState<OccurrenceView | null>(null);
  const [paymentDateTarget, setPaymentDateTarget] = useState<PaymentDateTarget | null>(null);
  const [tplModalMode, setTplModalMode] = useState<"create" | "edit">("create");
  const [tplModalDraft, setTplModalDraft] = useState<Partial<Template> | null>(null);
  const [tplDraftNonce, setTplDraftNonce] = useState(0);
  const [entryRecoveredDraft, setEntryRecoveredDraft] =
    useState<EntryModalDraftSnapshot | null>(null);
  const [adjRecoveredDraft, setAdjRecoveredDraft] =
    useState<SavingsAdjustmentModalDraftSnapshot | null>(null);
  const [tplRecoveredDraft, setTplRecoveredDraft] =
    useState<TemplateModalDraftSnapshot | null>(null);
  const [nudgeOpen, setNudgeOpen] = useState(false);
  const [nudgeDraft, setNudgeDraft] = useState("");
  const [nudgeMode, setNudgeMode] = useState<NudgePeriodMode>("shift_full_period");
  const [themePref, setThemePref] = useState<ThemePreference>(readThemePreference);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark);
  const resolvedTheme = resolveTheme(themePref, systemDark);
  const [backdropChoice, setBackdropChoice] = useBackdropChoice(resolvedTheme);
  const { backdrop, strength: backdropStrength } = backdropChoice;
  const readBackdropStrength = useEffectEvent(() => backdropStrength);
  const [backdropSupport, setBackdropSupport] = useState<BackdropSupport | null>(null);
  const currencyFormat = data?.settings.currencyFormat ?? "symbol_before";
  const numberFormat = data?.settings.numberFormat ?? "comma_dot";
  // Keep global formatters synchronized before children render with updated settings.
  setActiveMoneyFormat({
    currencyFormat,
    numberFormat,
    currency: data?.settings.currency ?? "EUR",
  });
  setActiveCategoryTheme(resolvedTheme);
  const families = data?.settings.colorsByFamily ? data.families : null;
  setKnownAccounts(data?.accounts ?? []);
  const savingsList = savingsAccounts(data?.accounts ?? []);
  /** The one shown in the Accounts tab: the last one opened, or the first. */
  const openSavings =
    savingsList.find((account) => account.id === openSavingsId)?.id ??
    savingsList[0]?.id ??
    FIRST_SAVINGS_ID;
  const savings = savingsByAccount[openSavings] ?? null;
  const mainId = mainAccountId(data?.accounts ?? [], data?.settings.mainAccountId ?? "");
  const hasDippingSavings = savingsList.some(
    (account) => savingsByAccount[account.id]?.hasInconsistency,
  );
  setFamilyColorSource(families && ((category) => familyOf(category, families)?.color ?? null));

  useEffect(() => {
    saveThemePreference(themePref);
    applyTheme(themePref);
    if (themePref !== "auto") return;
    return watchSystemTheme((dark) => {
      setSystemDark(dark);
      applyTheme("auto");
    });
  }, [themePref]);

  useEffect(() => {
    if (runtime?.platform !== "desktop") return;
    void getBackdropSupport().then(setBackdropSupport);
  }, [runtime?.platform]);

  // The slider moves only the page's layers, so the window isn't asked again at each step.
  useEffect(() => setBackdropStrength(backdropStrength), [backdropStrength]);

  useEffect(() => {
    let active = true;
    const apply = () =>
      applyBackdrop({ backdrop, strength: readBackdropStrength() }, resolvedTheme === "dark", {
        setBackdrop,
        paintWindow: kagenAdapter.paintWindow,
      }).then((ok) => {
        if (!active || ok) return;
        setBackdropChoice({ backdrop: "solid", strength: readBackdropStrength() });
        notify({
          tone: "error",
          title: "Transparency Unavailable",
          message: "Windows couldn't show this effect, so Kagen went back to a solid window.",
          opens: { kind: "settings", section: "sec-set-appearance" },
        });
      });
    void apply();
    // Windows' Transparency Effects setting turns the effect off and on again, so the window's fill has to follow.
    const stopWatching = watchTransparencyReduced(() => void apply());
    return () => {
      active = false;
      stopWatching();
    };
  }, [backdrop, resolvedTheme, setBackdropChoice, notify]);

  const isIdleRef = useRef(false);
  const idleTimerRef = useRef<number | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const periodIdRef = useRef<string>(periodId);
  const viewRef = useRef<ViewId>(view);
  const editingOccRef = useRef<OccurrenceView | null>(editingOcc);
  const editingAdjRef = useRef<SavingsAdjustment | null>(editingAdj);
  const tplModalModeRef = useRef<"create" | "edit">(tplModalMode);
  const tplModalDraftRef = useRef<Partial<Template> | null>(tplModalDraft);
  const modalOpenRef = useRef(modalOpen || adjModalOpen || tplModalOpen);
  const firstLaunchRef = useRef(false);
  const recoveryTimerRef = useRef<number | null>(null);
  const restoredModalRef = useRef(false);
  const localMutationSeqRef = useRef(0);
  const projSeqRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const lastSyncFinishedRef = useRef(0);

  useEffect(() => {
    periodIdRef.current = periodId;
  }, [periodId]);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    editingOccRef.current = editingOcc;
  }, [editingOcc]);

  useEffect(() => {
    editingAdjRef.current = editingAdj;
  }, [editingAdj]);

  useEffect(() => {
    tplModalModeRef.current = tplModalMode;
  }, [tplModalMode]);

  useEffect(() => {
    tplModalDraftRef.current = tplModalDraft;
  }, [tplModalDraft]);

  useEffect(() => {
    modalOpenRef.current =
      modalOpen ||
      adjModalOpen ||
      tplModalOpen ||
      setup !== null ||
      pauseTarget !== null ||
      payEarlyTarget !== null ||
      paymentDateTarget !== null ||
      stopTarget !== null ||
      accountDialog !== null;
    firstLaunchRef.current = setup?.firstLaunch ?? false;
  }, [modalOpen, adjModalOpen, tplModalOpen, setup, pauseTarget, payEarlyTarget, paymentDateTarget, stopTarget, accountDialog]);

  useEffect(() => {
    if (!data || view !== "entries" || entriesMode !== "all_history") return;
    const seq = ++historySeqRef.current;
    const reqData = data;
    const reqFuture = historyIncludeFuture;
    kagenAdapter
      .computeEntriesHistory(reqData, todayIso(), reqFuture)
      .then((res) => {
        if (seq !== historySeqRef.current) return;
        setHistoryState({ data: reqData, includeFuture: reqFuture, view: res });
      })
      .catch((err) => {
        if (seq !== historySeqRef.current) return;
        notify({
          tone: "error",
          title: "Failed to Load History",
          message: String(err),
          opens: { kind: "view", view: "entries" },
        });
      });
  }, [data, view, entriesMode, historyIncludeFuture, notify]);

  useEffect(() => {
    return () => {
      if (recoveryTimerRef.current !== null) {
        window.clearTimeout(recoveryTimerRef.current);
      }
    };
  }, []);

  const cancelAndClearRecovery = useCallback(() => {
    if (recoveryTimerRef.current !== null) {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
    clearModalRecoverySnapshot();
    setEntryWindow(FULL_WINDOW);
  }, []);

  const scheduleRecoveryWrite = useCallback((snapshot: ModalRecoverySnapshot) => {
    if (recoveryTimerRef.current !== null) {
      window.clearTimeout(recoveryTimerRef.current);
    }
    recoveryTimerRef.current = window.setTimeout(() => {
      recoveryTimerRef.current = null;
      writeModalRecoverySnapshot(snapshot);
    }, 300);
  }, []);

  const handleEntryDraftChange = useCallback(
    (draft: EntryModalDraftSnapshot) => {
      const occ = editingOccRef.current;
      const base = {
        version: MODAL_RECOVERY_VERSION,
        savedAt: Date.now(),
        view: viewRef.current,
        periodId: periodIdRef.current,
      } as const;
      if (occ) {
        scheduleRecoveryWrite({
          ...base,
          modal: "entry",
          mode: "edit",
          editingTarget: {
            entryId: occ.entryId,
            periodId: occ.periodId,
            date: occ.date,
          },
          draft,
        });
      } else {
        scheduleRecoveryWrite({
          ...base,
          modal: "entry",
          mode: "create",
          draft,
        });
      }
    },
    [scheduleRecoveryWrite],
  );

  const handleAdjDraftChange = useCallback(
    (draft: SavingsAdjustmentModalDraftSnapshot) => {
      const adj = editingAdjRef.current;
      const base = {
        version: MODAL_RECOVERY_VERSION,
        savedAt: Date.now(),
        view: viewRef.current,
        periodId: periodIdRef.current,
      } as const;
      if (adj?.id) {
        scheduleRecoveryWrite({
          ...base,
          modal: "savings_adjustment",
          mode: "edit",
          editingAdjustmentId: adj.id,
          draft,
        });
      } else {
        scheduleRecoveryWrite({
          ...base,
          modal: "savings_adjustment",
          mode: "create",
          draft,
        });
      }
    },
    [scheduleRecoveryWrite],
  );

  const handleTplDraftChange = useCallback(
    (draft: TemplateModalDraftSnapshot) => {
      const tplId = tplModalDraftRef.current?.id;
      const base = {
        version: MODAL_RECOVERY_VERSION,
        savedAt: Date.now(),
        view: viewRef.current,
        periodId: periodIdRef.current,
      } as const;
      if (tplModalModeRef.current === "edit" && tplId) {
        scheduleRecoveryWrite({
          ...base,
          modal: "template",
          mode: "edit",
          editingTemplateId: tplId,
          draft,
        });
      } else {
        scheduleRecoveryWrite({
          ...base,
          modal: "template",
          mode: "create",
          draft,
        });
      }
    },
    [scheduleRecoveryWrite],
  );

  const closeEntryModal = useCallback(() => {
    cancelAndClearRecovery();
    setEntryRecoveredDraft(null);
    setModalOpen(false);
  }, [cancelAndClearRecovery]);

  const closeAdjModal = useCallback(() => {
    cancelAndClearRecovery();
    setAdjRecoveredDraft(null);
    setAdjModalOpen(false);
  }, [cancelAndClearRecovery]);

  const closeTplModal = useCallback(() => {
    cancelAndClearRecovery();
    setTplRecoveredDraft(null);
    setTplModalOpen(false);
  }, [cancelAndClearRecovery]);

  useEffect(() => {
    const detach = attachTooltipHost();
    return () => {
      detach();
    };
  }, []);

  const refreshProjections = useCallback(
    async (
      nextData: KagenData,
      targetPeriodId: string,
    ): Promise<DashboardPayload | null> => {
      const seq = ++projSeqRef.current;
      const today = todayIso();
      const savingsIds = nextData.accounts
        .filter((account) => account.kind === "savings")
        .map((account) => account.id);
      const [dash, ins, sav, rules] = await Promise.all([
        kagenAdapter.computeDashboard(nextData, targetPeriodId, today),
        kagenAdapter.computeInsights(nextData, today),
        Promise.all(savingsIds.map((id) => kagenAdapter.computeSavings(nextData, today, id))),
        kagenAdapter.computeRecurringRules(nextData, today),
      ]);
      if (seq !== projSeqRef.current) return null;
      periodIdRef.current = dash.summary.periodId;
      setDashboard(dash);
      setInsights(ins);
      setSavingsByAccount(Object.fromEntries(savingsIds.map((id, index) => [id, sav[index]])));
      setRecurringRules(rules);
      setPeriodId(dash.summary.periodId);
      return dash;
    },
    [],
  );

  const runSyncRef = useRef<
    (silent?: boolean, opts?: { fromMutation?: boolean }) => Promise<void>
  >(async () => {});

  const runSync = useCallback(
    async (silent = true, opts?: { fromMutation?: boolean }) => {
      if (syncInFlightRef.current) {
        if (opts?.fromMutation || !silent) {
          syncQueuedRef.current = true;
        }
        return;
      }
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }

      syncInFlightRef.current = true;
      setSyncing(true);
      const seqBefore = localMutationSeqRef.current;
      try {
        const res = await kagenAdapter.syncDrive();
        setLastSyncedAtMs(res.syncedAtMs);
        lastSyncFinishedRef.current = Date.now();
        setLastSyncError(null);
        setHasPendingSync(res.hasPendingChanges || localMutationSeqRef.current !== seqBefore);
        if (localMutationSeqRef.current === seqBefore) {
          if (res.changedLocal) {
            setData(res.data);
            await refreshProjections(res.data, periodIdRef.current);
          }
        } else {
          // A newer local edit landed while sync was in flight; never clobber React state.
          syncQueuedRef.current = true;
        }
        if (firstLaunchRef.current && res.foundBudget) {
          setSetup(null);
          notify({
            tone: "success",
            title: "Budget Found on Google Drive",
            message: `It has ${res.data.entries.length} ${res.data.entries.length === 1 ? "entry" : "entries"}.`,
            opens: { kind: "view", view: "overview" },
          });
        } else if (!silent) {
          notify({
            tone: "success",
            title: "Synced With Google Drive",
            message: res.createdRemote
              ? "Your budget is now on Google Drive."
              : "This device and Google Drive now match.",
            opens: { kind: "settings", section: "sec-set-sync" },
          });
        }
      } catch (err) {
        setLastSyncError(String(err));
        if (!silent) {
          notify({
            tone: "error",
            title: "Drive Sync Failed",
            message: String(err),
            opens: { kind: "settings", section: "sec-set-sync" },
            ttlMs: null,
          });
        }
      } finally {
        syncInFlightRef.current = false;
        setSyncing(false);
        if (syncQueuedRef.current) {
          syncQueuedRef.current = false;
          void runSyncRef.current(true, { fromMutation: true });
        }
      }
    },
    [notify, refreshProjections],
  );

  useEffect(() => {
    runSyncRef.current = runSync;
  }, [runSync]);

  const scheduleDriveSync = useCallback(() => {
    if (!runtime?.signed_in) return;
    setHasPendingSync(true);
    if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void runSyncRef.current(true, { fromMutation: true });
    }, 2000);
  }, [runtime?.signed_in]);

  // Initial load
  useEffect(() => {
    let active = true;
    Promise.all([
      kagenAdapter.getRuntimeInfo(),
      kagenAdapter.loadData(),
      kagenAdapter.getSyncMeta().catch(() => null),
      kagenAdapter.getDataLocationInfo().catch(() => null),
      kagenAdapter.hasBudget().catch(() => true),
    ])
      .then(async ([info, local, meta, locInfo, hasBudget]) => {
        if (!active) return;
        if (!hasBudget) {
          firstLaunchRef.current = true;
          setSetup({ firstLaunch: true, balanceMinor: 0 });
        }
        setRuntime(info);
        if (locInfo) setDataLocationInfo(locInfo);
        if (meta) {
          setLastSyncedAtMs(meta.lastSyncedAtMs);
          setHasPendingSync(meta.hasPendingChanges);
        }
        if (localMutationSeqRef.current === 0) {
          setData(local);
          const shouldRestore = !restoredModalRef.current;
          restoredModalRef.current = true;
          const snapshot = shouldRestore ? readModalRecoverySnapshot() : null;
          let dash: DashboardPayload | null;
          if (snapshot) {
            try {
              dash = await refreshProjections(local, snapshot.periodId);
            } catch {
              clearModalRecoverySnapshot();
              dash = await refreshProjections(local, todayIso());
            }
          } else {
            dash = await refreshProjections(local, todayIso());
          }
          if (snapshot && dash) {
            if (snapshot.modal === "entry") {
              const { shortWindow = null, changingPlanId } = snapshot.draft;
              const changingPlan = changingPlanId
                ? (local.entries.find((entry) => entry.id === changingPlanId) ?? null)
                : null;
              setEntryWindow({ short: shortWindow, changingPlan });
              if (changingPlanId && !changingPlan) {
                clearModalRecoverySnapshot();
              } else if (snapshot.mode === "create") {
                setView(snapshot.view);
                setEditingOcc(null);
                setModalInitialTemplate(null);
                setModalInitialDraft(null);
                setModalInitialScope(undefined);
                setModalFocusAmount(false);
                setModalInitialConfirmDelete(false);
                setModalInitialOpenReminder(false);
                setEntryRecoveredDraft(snapshot.draft);
                setModalOpen(true);
              } else {
                const { entryId, date: targetDate } = snapshot.editingTarget;
                const entryExists = local.entries.some((e) => e.id === entryId);
                const pool = [
                  ...dash.summary.entries,
                  ...dash.radar.upcoming,
                  ...dash.radar.renewals,
                  ...dash.radar.endingInstalments,
                ];
                const foundOcc = entryExists
                  ? (pool.find((o) => o.entryId === entryId && o.date === targetDate) ??
                    pool.find((o) => o.entryId === entryId) ??
                    null)
                  : null;
                if (foundOcc) {
                  setView(snapshot.view);
                  setEditingOcc(foundOcc);
                  setModalInitialTemplate(null);
                  setModalInitialDraft(null);
                  setModalInitialScope(snapshot.draft.scope);
                  setModalFocusAmount(false);
                  setModalInitialConfirmDelete(false);
                  setModalInitialOpenReminder(false);
                  setEntryRecoveredDraft(snapshot.draft);
                  setModalOpen(true);
                } else {
                  clearModalRecoverySnapshot();
                }
              }
            } else if (snapshot.modal === "savings_adjustment") {
              if (snapshot.mode === "create") {
                setView(snapshot.view);
                setEditingAdj(null);
                setAdjInitialDate(snapshot.draft.date);
                setAdjRecoveredDraft(snapshot.draft);
                setAdjModalNonce((n) => n + 1);
                setAdjModalOpen(true);
              } else {
                const foundAdj =
                  local.savingsAdjustments.find(
                    (a) => a.id === snapshot.editingAdjustmentId,
                  ) ?? null;
                if (foundAdj) {
                  setView(snapshot.view);
                  setEditingAdj(foundAdj);
                  setAdjInitialDate(foundAdj.date);
                  setAdjRecoveredDraft(snapshot.draft);
                  setAdjModalNonce((n) => n + 1);
                  setAdjModalOpen(true);
                } else {
                  clearModalRecoverySnapshot();
                }
              }
            } else if (snapshot.modal === "template") {
              if (snapshot.mode === "create") {
                setView(snapshot.view);
                setTplModalMode("create");
                setTplModalDraft(null);
                setTplRecoveredDraft(snapshot.draft);
                setTplDraftNonce((n) => n + 1);
                setTplModalOpen(true);
              } else {
                const foundTpl =
                  local.templates.find((t) => t.id === snapshot.editingTemplateId) ??
                  null;
                if (foundTpl) {
                  setView(snapshot.view);
                  setTplModalMode("edit");
                  setTplModalDraft(foundTpl);
                  setTplRecoveredDraft(snapshot.draft);
                  setTplDraftNonce((n) => n + 1);
                  setTplModalOpen(true);
                } else {
                  clearModalRecoverySnapshot();
                }
              }
            }
          }
        }
        if (info.signed_in) {
          void runSyncRef.current(true);
        }
      })
      .catch((err) => {
        notify({
          tone: "error",
          title: "Failed to Load Kagen",
          message: String(err),
          ttlMs: null,
        });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signInRef = useRef<() => Promise<void>>(async () => {});

  // Android deep-link OAuth subscription
  const platform = runtime?.platform;
  useEffect(() => {
    if (!platform || platform === "desktop") return;
    let cleanup: (() => void) | undefined;
    let cancelled = false;

    kagenAdapter
      .subscribeOAuthCallbacks(async (url) => {
        try {
          const updated = await kagenAdapter.completeAndroidOAuth(url);
          setRuntime(updated);
          notify({
            tone: "success",
            title: "Signed In With Google",
            message: updated.user_email ?? "Drive sync is ready.",
            opens: { kind: "settings", section: "sec-set-sync" },
          });
          void runSync(true);
        } catch (err) {
          const failure = describeSignInFailure(err);
          notify({
            tone: "error",
            title: failure.title,
            message: failure.message,
            opens: { kind: "settings", section: "sec-set-sync" },
            ttlMs: null,
            action: failure.interrupted
              ? { label: "Try Again", onClick: () => signInRef.current() }
              : undefined,
          });
        }
      })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else cleanup = unlisten;
      });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [platform, notify, runSync]);

  // Active-window periodic background sync (30s interval, pauses when idle or editing in a modal)
  // plus immediate pull when the window regains focus/visibility.
  useEffect(() => {
    if (!runtime?.signed_in) return;
    const poll = window.setInterval(() => {
      if (
        !isIdleRef.current &&
        !modalOpenRef.current &&
        !syncInFlightRef.current &&
        syncTimerRef.current === null
      ) {
        void runSyncRef.current(true);
      }
    }, 30_000);
    const markActive = () => {
      isIdleRef.current = false;
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        isIdleRef.current = true;
      }, 30_000);
    };
    const pullOnFocus = () => {
      if (
        document.visibilityState === "visible" &&
        !syncInFlightRef.current &&
        syncTimerRef.current === null &&
        Date.now() - lastSyncFinishedRef.current > 3_000
      ) {
        void runSyncRef.current(true);
      }
    };
    window.addEventListener("pointerdown", markActive);
    window.addEventListener("keydown", markActive);
    window.addEventListener("focus", pullOnFocus);
    document.addEventListener("visibilitychange", pullOnFocus);
    markActive();
    return () => {
      window.clearInterval(poll);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      window.removeEventListener("pointerdown", markActive);
      window.removeEventListener("keydown", markActive);
      window.removeEventListener("focus", pullOnFocus);
      document.removeEventListener("visibilitychange", pullOnFocus);
    };
  }, [runtime?.signed_in]);

  const commitData = useCallback(
    async (next: KagenData, targetPeriodId?: string) => {
      localMutationSeqRef.current += 1;
      setData(next);
      await refreshProjections(next, targetPeriodId ?? periodIdRef.current);
      scheduleDriveSync();
    },
    [refreshProjections, scheduleDriveSync],
  );

  const openNewAdjustment = useCallback((initialDate?: string, accountId = FIRST_SAVINGS_ID) => {
    cancelAndClearRecovery();
    setAdjAccountId(accountId);
    setAdjRecoveredDraft(null);
    setEditingAdj(null);
    setAdjInitialDate(initialDate ?? todayIso());
    setAdjModalNonce((n) => n + 1);
    setAdjModalOpen(true);
  }, [cancelAndClearRecovery]);

  const openEditAdjustment = useCallback((adj: SavingsAdjustment) => {
    cancelAndClearRecovery();
    setAdjAccountId(adj.accountId ?? FIRST_SAVINGS_ID);
    setAdjRecoveredDraft(null);
    setEditingAdj(adj);
    setAdjInitialDate(adj.date);
    setAdjModalNonce((n) => n + 1);
    setAdjModalOpen(true);
  }, [cancelAndClearRecovery]);

  const openAdd = () => {
    cancelAndClearRecovery();
    setEntryRecoveredDraft(null);
    setEditingOcc(null);
    setModalInitialTemplate(null);
    setModalInitialDraft(null);
    setModalInitialScope(undefined);
    setModalFocusAmount(false);
    setModalInitialConfirmDelete(false);
    setModalInitialOpenReminder(false);
    setModalOpen(true);
  };

  const openUseTemplate = useCallback((tpl: Template) => {
    cancelAndClearRecovery();
    setEntryRecoveredDraft(null);
    setEditingOcc(null);
    setModalInitialTemplate(tpl);
    setModalInitialDraft(null);
    setModalInitialScope(undefined);
    setModalFocusAmount(false);
    setModalInitialConfirmDelete(false);
    setModalInitialOpenReminder(false);
    setModalOpen(true);
  }, [cancelAndClearRecovery]);

  const openEdit = useCallback(
    (
      occ: OccurrenceView,
      opts?: {
        scope?: EditScope;
        focusAmount?: boolean;
        confirmDelete?: boolean;
        openReminder?: boolean;
        /** Starts with only what this action needs. */
        short?: ShortWindow;
      },
    ) => {
      cancelAndClearRecovery();
      if (opts?.short) setEntryWindow({ short: opts.short, changingPlan: null });
      setEntryRecoveredDraft(null);
      setEditingOcc(occ);
      setModalInitialTemplate(null);
      setModalInitialDraft(null);
      setModalInitialScope(opts?.scope);
      setModalFocusAmount(opts?.focusAmount ?? false);
      setModalInitialConfirmDelete(opts?.confirmDelete ?? false);
      setModalInitialOpenReminder(opts?.openReminder ?? false);
      setModalOpen(true);
    },
    [cancelAndClearRecovery],
  );

  const openDuplicateEntry = useCallback(
    (occ: OccurrenceView, short: ShortWindow | null = null) => {
      if (!dashboard) return;
      const base = data?.entries.find((e) => e.id === occ.entryId) ?? null;
      const draft = buildDuplicateDraft(
        occ,
        base,
        todayIso(),
        dashboard.summary.start,
        dashboard.summary.end,
      );
      cancelAndClearRecovery();
      setEntryWindow({ short, changingPlan: null });
      setEntryRecoveredDraft(null);
      setEditingOcc(null);
      setModalInitialTemplate(null);
      setModalInitialDraft(draft);
      setModalDraftNonce((n) => n + 1);
      setModalInitialScope(undefined);
      setModalFocusAmount(Boolean(draft.name.trim()));
      setModalInitialConfirmDelete(false);
      setModalInitialOpenReminder(false);
      setModalOpen(true);
    },
    [cancelAndClearRecovery, dashboard, data?.entries],
  );

  const openChangePlan = useCallback(
    (occ: OccurrenceView) => {
      const plan = latestVersion(data?.entries ?? [], occ.entryId);
      if (!plan) return;
      cancelAndClearRecovery();
      setEntryWindow({ short: "change_plan", changingPlan: plan });
      setEntryRecoveredDraft(null);
      setEditingOcc(null);
      setModalInitialTemplate(null);
      setModalInitialDraft({
        kind: plan.kind,
        schedule: plan.schedule,
        name: plan.name,
        subtitle: null,
        categoryId: plan.categoryId,
        amountMinor: 0,
        date: todayIso(),
        frequencyMonths: plan.frequencyMonths ?? 1,
        endDate: null,
        totalMonths: null,
        requireConfirmation: Boolean(plan.confirmFrom),
      });
      setModalDraftNonce((n) => n + 1);
      setModalInitialScope(undefined);
      setModalFocusAmount(false);
      setModalInitialConfirmDelete(false);
      setModalInitialOpenReminder(false);
      setModalOpen(true);
    },
    [cancelAndClearRecovery, data?.entries],
  );

  const openSaveEntryAsTemplate = useCallback(
    (occ: OccurrenceView) => {
      const base = data?.entries.find((e) => e.id === occ.entryId) ?? null;
      const draft = buildTemplateDraftFromEntry(occ, base);
      cancelAndClearRecovery();
      setEntryRecoveredDraft(null);
      setTplRecoveredDraft(null);
      setModalOpen(false);
      setTplModalMode("create");
      setTplModalDraft(draft);
      setTplDraftNonce((n) => n + 1);
      setTplModalOpen(true);
    },
    [cancelAndClearRecovery, data?.entries],
  );

  const handleSignIn = useCallback(async () => {
    if (!runtime || connectingDrive) return;
    setConnectingDrive(true);
    try {
      const res = await kagenAdapter.signIn(runtime.platform);
      if (res !== "pending_android") {
        setRuntime(res);
        notify({
          tone: "success",
          title: "Signed In With Google",
          message: res.user_email ?? undefined,
          opens: { kind: "settings", section: "sec-set-sync" },
        });
        void runSync(true);
      } else {
        notify({
          tone: "info",
          title: "Waiting for Browser Sign-In",
          message: "Finish signing in with Google to link Drive.",
          opens: { kind: "settings", section: "sec-set-sync" },
        });
      }
    } catch (err) {
      notify({
        tone: "error",
        title: "Google Sign-In Failed",
        message: String(err),
        opens: { kind: "settings", section: "sec-set-sync" },
        ttlMs: null,
      });
    } finally {
      setConnectingDrive(false);
    }
  }, [runtime, connectingDrive, notify, runSync]);

  useEffect(() => {
    signInRef.current = handleSignIn;
  }, [handleSignIn]);

  // A message that only repeats what the list already shows is noise, so it is left out.
  const notifyUnlessShown = useCallback(
    async (message: ToastOptions, isShown: () => boolean) => {
      await afterNextPaint();
      if (!isShown()) notify(message);
    },
    [notify],
  );

  const handleToggleSkip = useCallback(
    async (occ: OccurrenceView, skipped: boolean) => {
      const next = await kagenAdapter.applyEntryOverride(occ.entryId, dueDateOf(occ), {
        skipped,
      });
      await commitData(next);
      await notifyUnlessShown(
        {
          tone: "info",
          title: `${entryLabel(occ)} ${skipped ? "Skipped" : "Restored"}`,
          message: skipped ? "It doesn't count this period." : "It counts this period again.",
          opens: { kind: "entry", entryId: occ.entryId, period: dueDateOf(occ) },
        },
        () => isEntryOnScreen(occ.entryId, { periodId: occ.periodId }),
      );
    },
    [commitData, notifyUnlessShown],
  );

  const pauseEntry = useCallback(
    async (occ: OccurrenceView, resumeOn: string | null) => {
      const fromAnchor =
        occ.schedule === "one_time" ? occ.date : occ.periodId;
      const next = await kagenAdapter.pauseEntry(occ.entryId, fromAnchor, resumeOn);
      await commitData(next);
      await notifyUnlessShown(
        {
          tone: "info",
          title: `${entryLabel(occ)} Paused`,
          message: resumeOn
            ? `Payments count again from ${resumeOn}.`
            : "It doesn't count in balances or Insights until you resume it.",
          opens: { kind: "entry", entryId: occ.entryId, period: dueDateOf(occ) },
        },
        () => isEntryOnScreen(occ.entryId, "rule"),
      );
    },
    [commitData, notifyUnlessShown],
  );

  const handlePauseEntry = useCallback(
    async (occ: OccurrenceView) => {
      if (occ.schedule === "one_time") return pauseEntry(occ, null);
      if (!data) return;
      const [from, ...nextStarts] = await kagenAdapter.listPeriodStarts(data, occ.periodId, 3);
      setPauseTarget({ occ, from, nextStarts });
    },
    [data, pauseEntry],
  );

  const handlePayEarly = async (
    occ: OccurrenceView,
    payDate: string,
    shiftFollowing: boolean,
  ) => {
    const next = await kagenAdapter.payEarly(occ.entryId, dueDateOf(occ), payDate, shiftFollowing);
    await commitData(next);
    await notifyUnlessShown(
      {
        tone: "success",
        title: `${entryLabel(occ)} Recorded on ${shortDate(payDate)}`,
        message: "It counts in the period of that date.",
        opens: { kind: "entry", entryId: occ.entryId, period: payDate },
      },
      () => isEntryOnScreen(occ.entryId, { periodId: occ.periodId }),
    );
  };

  const confirmPayment = useCallback(
    async (occ: OccurrenceView, paidOn: string, amountMinor: number | null) => {
      const next = await kagenAdapter.confirmPayment(
        occ.entryId,
        dueDateOf(occ),
        paidOn,
        amountMinor,
      );
      await commitData(next);
      await notifyUnlessShown(
        {
          tone: "success",
          title: `${entryLabel(occ)} Confirmed`,
          message: `It counts on ${shortDate(paidOn)}.`,
          opens: { kind: "entry", entryId: occ.entryId, period: paidOn },
        },
        () => isEntryOnScreen(occ.entryId, { periodId: occ.periodId }),
      );
    },
    [commitData, notifyUnlessShown],
  );

  const handlePayLate = async (occ: OccurrenceView, until: string) => {
    await commitData(await kagenAdapter.expectPaymentLate(occ.entryId, dueDateOf(occ), until));
    await notifyUnlessShown(
      {
        tone: "info",
        title: `${entryLabel(occ)} Waits for Confirmation`,
        message: `Expected on ${shortDate(until)}.`,
        opens: { kind: "entry", entryId: occ.entryId, period: until },
      },
      () => isEntryOnScreen(occ.entryId, { periodId: occ.periodId }),
    );
  };

  /** Nothing asks before stopping or changing plan, so the message always offers to take it back. */
  const undoPlanChange = useCallback(
    (previous: Entry[], addedId: string | null) => ({
      label: "Undo",
      onClick: async () => {
        await commitData(await kagenAdapter.undoPlanChange(previous, addedId));
      },
    }),
    [commitData],
  );

  const previewPlan = useCallback(
    (plan: Entry) =>
      data && entryWindow.changingPlan
        ? kagenAdapter.previewPlanChange(data, [entryWindow.changingPlan.id], plan, todayIso())
        : Promise.resolve([]),
    [data, entryWindow.changingPlan],
  );

  const handleChangePlan = async (plan: Entry, replaced: string[]) => {
    const previous = (data?.entries ?? []).filter((entry) => replaced.includes(entry.id));
    const { data: next, addedId } = await kagenAdapter.changePlan(replaced, plan, todayIso());
    await commitData(next);
    notify({
      tone: "success",
      title: `${entryLabel(plan)} Replaces ${previous.map(entryLabel).join(", ")}`,
      message: `From ${shortDate(plan.date)}. Earlier payments stay.`,
      opens: { kind: "entry", entryId: addedId, period: plan.date },
      action: undoPlanChange(previous, addedId),
    });
  };

  const openStop = useCallback(
    async (occ: OccurrenceView) => {
      const plan = latestVersion(data?.entries ?? [], occ.entryId);
      if (!data || !plan) return;
      const options = await kagenAdapter.computeStopOptions(
        data,
        occ.entryId,
        dueDateOf(occ),
        todayIso(),
      );
      setStopTarget({ label: entryLabel(plan), options });
    },
    [data],
  );

  const handleStop = async ({ label, options }: StopTarget, until: string) => {
    const previous = (data?.entries ?? []).filter((entry) => entry.id === options.entryId);
    const { data: next, ending } = await kagenAdapter.stopEntry(
      options.entryId,
      until,
      todayIso(),
    );
    setStopTarget(null);
    await commitData(next);
    notify({
      tone: "info",
      title: `${label} Stopped`,
      message: endingText(ending),
      opens: { kind: "entry", entryId: options.entryId, period: ending.date },
      action: undoPlanChange(previous, null),
    });
  };

  const handleKeepRenewing = useCallback(
    async (occ: OccurrenceView) => {
      await commitData(await kagenAdapter.keepRenewing(occ.entryId));
      await notifyUnlessShown(
        {
          tone: "success",
          title: `${entryLabel(occ)} Keeps Renewing`,
          opens: { kind: "entry", entryId: occ.entryId, period: dueDateOf(occ) },
        },
        () => isEntryOnScreen(occ.entryId, "rule"),
      );
    },
    [commitData, notifyUnlessShown],
  );

  const handlePausePeriod = useCallback(
    async (occ: OccurrenceView) => {
      if (!data) return;
      const [, nextStart] = await kagenAdapter.listPeriodStarts(data, occ.periodId, 1);
      await pauseEntry(occ, nextStart);
    },
    [data, pauseEntry],
  );

  const handleResumeEntry = useCallback(
    async (occ: OccurrenceView) => {
      const resumeAnchor =
        occ.schedule === "one_time" ? occ.periodId : todayIso();
      const next = await kagenAdapter.resumeEntry(
        occ.entryId,
        resumeAnchor,
        null,
        occ.paused ? occ.periodId : null,
      );
      await commitData(next);
      await notifyUnlessShown(
        {
          tone: "success",
          title: `${entryLabel(occ)} Resumed`,
          message: "It counts in balances and Insights again.",
          opens: { kind: "entry", entryId: occ.entryId, period: dueDateOf(occ) },
        },
        () => isEntryOnScreen(occ.entryId, "rule"),
      );
    },
    [commitData, notifyUnlessShown],
  );

  const handleResumeToday = useCallback(
    async (occ: OccurrenceView) => {
      const today = todayIso();
      const next = await kagenAdapter.resumeEntry(occ.entryId, today, today);
      await commitData(next);
      await notifyUnlessShown(
        {
          tone: "success",
          title: `${entryLabel(occ)} Resumed`,
          message: `Moved to today, ${today}.`,
          opens: { kind: "entry", entryId: occ.entryId, period: today },
        },
        () => isEntryOnScreen(occ.entryId, "rule"),
      );
    },
    [commitData, notifyUnlessShown],
  );

  const handleDeleteOverdue = useCallback(
    async (occ: OccurrenceView) => {
      const next = await kagenAdapter.deleteEntry(occ.entryId);
      await commitData(next);
      notify({
        tone: "info",
        title: `${entryLabel(occ)} Deleted`,
        opens: { kind: "view", view: "entries" },
      });
    },
    [commitData, notify],
  );

  const handleResetOverride = useCallback(
    async (occ: OccurrenceView) => {
      const next = await kagenAdapter.removeEntryOverride(occ.entryId, dueDateOf(occ));
      await commitData(next);
      await notifyUnlessShown(
        {
          tone: "info",
          title: `${entryLabel(occ)} Reset`,
          message: "This period uses the rule's own details again.",
          opens: { kind: "entry", entryId: occ.entryId, period: dueDateOf(occ) },
        },
        () => isEntryOnScreen(occ.entryId, { periodId: occ.periodId }),
      );
    },
    [commitData, notifyUnlessShown],
  );

  const handleDeleteTemplate = async (id: string) => {
    const deleted = data?.templates.find((tpl) => tpl.id === id);
    const next = await kagenAdapter.deleteTemplate(id);
    await commitData(next);
    notify({
      tone: "info",
      title: deleted
        ? `${templateDisplayLabel(deleted, data?.categories ?? [])} Deleted`
        : "Template Deleted",
      opens: { kind: "view", view: "templates" },
    });
  };

  const runReminderOsSync = useCallback(
    async (requestPermissionIfNeeded = false) => {
      if (!runtime || !data || !dashboard) return;
      try {
        const res = await syncOsReminderNotifications({
          platform: runtime.platform,
          enabled: osRemindersEnabled,
          reminders: dashboard.radar.reminders,
          currency: data.settings.currency,
          wholeUnitsOnly: data.settings.wholeUnitsOnly,
          todayStr: todayIso(),
          requestPermissionIfNeeded,
        });
        setOsReminderStatus(res.status);
        setOsPermissionGranted(res.permissionGranted);
      } catch (err) {
        setOsReminderStatus({
          platform: runtime.platform,
          backgroundSupported: true,
          taskRegistered: false,
          activeCount: dashboard.radar.reminders.length,
          dueCount: dashboard.radar.reminders.filter((r) => r.isDue).length,
          detail: String(err),
        });
      }
    },
    [runtime, data, dashboard, osRemindersEnabled],
  );

  useEffect(() => {
    if (!runtime || !data || !dashboard) return;
    let cancelled = false;
    syncOsReminderNotifications({
      platform: runtime.platform,
      enabled: osRemindersEnabled,
      reminders: dashboard.radar.reminders,
      currency: data.settings.currency,
      wholeUnitsOnly: data.settings.wholeUnitsOnly,
      todayStr: todayIso(),
      requestPermissionIfNeeded: false,
    })
      .then((res) => {
        if (cancelled) return;
        setOsReminderStatus(res.status);
        setOsPermissionGranted(res.permissionGranted);
      })
      .catch((err) => {
        if (cancelled) return;
        setOsReminderStatus({
          platform: runtime.platform,
          backgroundSupported: true,
          taskRegistered: false,
          activeCount: dashboard.radar.reminders.length,
          dueCount: dashboard.radar.reminders.filter((r) => r.isDue).length,
          detail: String(err),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [runtime, data, dashboard, osRemindersEnabled]);

  const handleMarkReminderCancelled = useCallback(
    async (rem: CancelReminderView) => {
      const next = await kagenAdapter.markSubscriptionCancelled(
        rem.entryId,
        rem.renewalDate,
      );
      await commitData(next);
      notify({
        tone: "success",
        title: `${entryLabel(rem)} Cancelled`,
        message: `It ends before the renewal on ${rem.renewalDate}.`,
        opens: { kind: "entry", entryId: rem.entryId, period: dashboard?.summary.periodId ?? todayIso() },
      });
    },
    [commitData, notify, dashboard?.summary.periodId],
  );

  const handleSnoozeReminder = useCallback(
    async (rem: CancelReminderView, mode: SnoozeMode) => {
      const next = await kagenAdapter.snoozeCancelReminder(
        rem.entryId,
        mode,
        todayIso(),
      );
      await commitData(next);
      notify({
        tone: "info",
        title: `${entryLabel(rem)} Reminder Snoozed`,
        message:
          mode.type === "next_renewal"
            ? "Until the next renewal."
            : `For ${mode.days} ${mode.days === 1 ? "day" : "days"}.`,
        opens: { kind: "entry", entryId: rem.entryId, period: dashboard?.summary.periodId ?? todayIso() },
      });
    },
    [commitData, notify, dashboard?.summary.periodId],
  );

  const handleDismissReminder = useCallback(
    async (rem: CancelReminderView) => {
      const next = await kagenAdapter.dismissCancelReminder(rem.entryId);
      await commitData(next);
      notify({
        tone: "info",
        title: `${entryLabel(rem)} Reminder Dismissed`,
        message: "The subscription stays active.",
        opens: { kind: "entry", entryId: rem.entryId, period: dashboard?.summary.periodId ?? todayIso() },
      });
    },
    [commitData, notify, dashboard?.summary.periodId],
  );

  const handleEditReminderEntry = useCallback(
    (rem: CancelReminderView) => {
      if (!data || !dashboard) return;
      const base = data.entries.find((e) => e.id === rem.entryId);
      if (!base) return;
      const existingOcc = dashboard.summary.entries.find(
        (e) => e.entryId === rem.entryId,
      );
      openEdit(
        existingOcc ?? {
          entryId: base.id,
          seriesId: base.seriesId,
          seriesVersion: base.seriesVersion ?? 1,
          periodId: dashboard.summary.periodId,
          kind: base.kind,
          schedule: base.schedule,
          name: base.name,
          subtitle: base.subtitle ?? null,
          categoryId: base.categoryId,
          amountMinor: base.amountMinor,
          date: rem.renewalDate,
          baseDate: base.date,
          frequencyMonths: base.frequencyMonths,
          instalmentIndex: null,
          totalMonths: null,
          skipped: false,
          overridden: false,
          projected: rem.renewalDate > todayIso(),
          hasEndDate: base.endDate !== null,
          hasCancelReminder: true,
          cancelReminderDue: rem.isDue,
        },
        { scope: "forward", openReminder: true },
      );
    },
    [data, dashboard, openEdit],
  );

  const menuHandlers = useMemo<EntryContextMenuHandlers>(
    () => ({
      onEdit: (occ) => openEdit(occ),
      onEditThisPeriod: (occ) =>
        openEdit(occ, { scope: "this_period", focusAmount: true, short: "this_period" }),
      onEditForward: (occ) =>
        openEdit(occ, { scope: "forward", focusAmount: true, short: "forward" }),
      onEditCancelReminder: (occ) =>
        openEdit(occ, { scope: "forward", openReminder: true, short: "reminder" }),
      onDuplicate: (occ) => openDuplicateEntry(occ, "duplicate"),
      onSaveAsTemplate: (occ) => openSaveEntryAsTemplate(occ),
      onToggleSkip: (occ, skipped) => void handleToggleSkip(occ, skipped),
      onPayEarly: setPayEarlyTarget,
      onPayLate: (occ) => setPaymentDateTarget({ occ, action: "late" }),
      onConfirmToday: (occ) => void confirmPayment(occ, todayIso(), null),
      onConfirmOnDate: (occ) => setPaymentDateTarget({ occ, action: "confirm" }),
      planState: (occ) => planState(data?.entries ?? [], occ.entryId, todayIso()),
      onChangePlan: (occ) => openChangePlan(occ),
      onStop: (occ) => void openStop(occ),
      onKeepRenewing: (occ) => void handleKeepRenewing(occ),
      onPause: (occ) => void handlePauseEntry(occ),
      onPausePeriod: (occ) => void handlePausePeriod(occ),
      onResume: (occ) => void handleResumeEntry(occ),
      onResetOverride: (occ) => void handleResetOverride(occ),
      onDelete: (occ) => openEdit(occ, { confirmDelete: true, short: "delete" }),
    }),
    [
      openEdit,
      openDuplicateEntry,
      openSaveEntryAsTemplate,
      data?.entries,
      openChangePlan,
      openStop,
      handleKeepRenewing,
      handleToggleSkip,
      confirmPayment,
      handlePauseEntry,
      handlePausePeriod,
      handleResumeEntry,
      handleResetOverride,
    ],
  );

  const handleSelectHistoryVersion = useCallback(
    async (entry: Entry) => {
      if (!data) return;
      const today = todayIso();
      const dash = await kagenAdapter.computeDashboard(data, entry.date, today);
      setDashboard(dash);
      setPeriodId(dash.summary.periodId);
      const found = dash.summary.entries.find((item) => item.entryId === entry.id);
      if (found) {
        openEdit(found, { scope: "forward" });
      } else {
        openEdit(
          {
            entryId: entry.id,
            seriesId: entry.seriesId,
            seriesVersion: entry.seriesVersion ?? 1,
            periodId: dash.summary.periodId,
            kind: entry.kind,
            schedule: entry.schedule,
            name: entry.name,
            subtitle: entry.subtitle ?? null,
            categoryId: entry.categoryId,
            amountMinor: entry.amountMinor,
            date: entry.date,
            baseDate: entry.date,
            frequencyMonths: entry.frequencyMonths,
            instalmentIndex:
              entry.schedule === "instalment" ? (entry.instalmentOffset ?? 0) + 1 : null,
            totalMonths:
              entry.schedule === "instalment" && entry.totalMonths !== null
                ? (entry.instalmentOffset ?? 0) + entry.totalMonths
                : entry.totalMonths,
            skipped: false,
            overridden: false,
            projected: entry.date > today,
            hasEndDate: entry.endDate !== null,
          },
          { scope: "forward" },
        );
      }
    },
    [data, openEdit],
  );

  const handleApplyScopeEdit = async (
    scope: EditScope,
    occ: OccurrenceView,
    overridePatch: OverridePatch,
    forwardPatch: EntryPatch,
    detailsOnly: { name: string; categoryId: string },
  ) => {
    if (scope === "this_period") {
      await commitData(
        await kagenAdapter.applyEntryOverride(occ.entryId, dueDateOf(occ), overridePatch),
      );
      await notifyUnlessShown(
        {
          tone: "success",
          title: `${entryLabel(occ)} Updated`,
          message: "This period only.",
          opens: { kind: "entry", entryId: occ.entryId, period: dueDateOf(occ) },
        },
        () => isEntryOnScreen(occ.entryId, { periodId: occ.periodId }),
      );
      return;
    }
    const next =
      scope === "forward"
        ? await kagenAdapter.applyEditForward(occ.entryId, occ.periodId, forwardPatch)
        : await kagenAdapter.applySeriesDetails(
            occ.seriesId,
            detailsOnly.name,
            detailsOnly.categoryId,
          );
    await commitData(next);
    const latest = findLatestVersion(next.entries, occ.seriesId);
    const entryId = scope === "forward" ? (latest?.id ?? occ.entryId) : occ.entryId;
    await notifyUnlessShown(
      {
        tone: "success",
        title: `${entryLabel(latest ?? occ)} Updated`,
        message:
          scope === "forward"
            ? "From this period on. Earlier periods keep their amount."
            : "In every period.",
        opens: { kind: "entry", entryId, period: dueDateOf(occ) },
      },
      () => isEntryOnScreen(entryId, "rule"),
    );
  };

  const saveStartingBalance = async (minor: number | null, accountId: string) => {
    if (!dashboard) return;
    await commitData(
      await kagenAdapter.applyPeriodStartingBalance(
        dashboard.summary.periodId,
        minor,
        true,
        accountId,
      ),
    );
  };

  /** Keeps what every everyday account carried over from the period before. */
  const confirmStartingBalances = async () => {
    if (!dashboard || !data) return;
    const everyday = new Set(everydayAccounts(data.accounts).map((account) => account.id));
    let next = data;
    for (const view of dashboard.summary.accounts) {
      if (!everyday.has(view.accountId)) continue;
      next = await kagenAdapter.applyPeriodStartingBalance(
        dashboard.summary.periodId,
        view.suggestedStartingBalanceMinor,
        true,
        view.accountId,
      );
    }
    await commitData(next);
  };

  const changeAccount = async (change: Promise<KagenData>) => {
    try {
      await commitData(await change);
    } catch (err) {
      notify({
        tone: "error",
        title: "Couldn't Change the Account",
        message: String(err),
        opens: { kind: "view", view: "accounts" },
      });
    }
  };

  const saveAccount = async ({ account, isMain, balanceMinor }: AccountForm) => {
    if (!data) return;
    let next = await kagenAdapter.upsertAccount(account);
    const added = next.accounts.find((item) => !data.accounts.some((old) => old.id === item.id));
    const id = account.id || added?.id;
    if (id && isMain && id !== mainId) {
      next = await kagenAdapter.saveSettingsPatch({ mainAccountId: id });
    }
    if (added && balanceMinor !== 0) {
      const today = todayIso();
      if (added.kind === "savings") {
        next = await kagenAdapter.upsertSavingsAdjustment({
          id: "",
          accountId: added.id,
          date: today,
          // Not a checkpoint, which would absorb what is moved into it later the same day.
          mode: "delta",
          amountMinor: balanceMinor,
          note: "Opening Balance",
          updatedAt: 0,
        });
      } else {
        const current = await kagenAdapter.computeDashboard(next, today, today);
        next = await kagenAdapter.applyPeriodStartingBalance(
          current.summary.periodId,
          balanceMinor,
          current.summary.startingBalanceConfirmed,
          added.id,
        );
      }
    }
    if (added?.kind === "savings") setOpenSavingsId(added.id);
    await commitData(next);
  };

  const handleImportBackup = async (json: string) => {
    try {
      const next = await kagenAdapter.importBackupJson(json);
      await commitData(next, todayIso());
      setSetup(null);
      notify({
        tone: "success",
        title: "Backup Imported",
        message: `Your budget now has ${next.entries.length} entries.`,
        opens: { kind: "view", view: "overview" },
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Import Failed",
        message: String(err),
        ttlMs: null,
        opens: { kind: "settings", section: "sec-set-backup" },
      });
    }
  };

  const openSetupAgain = async () => {
    if (!data) return;
    const dash = await refreshProjections(data, todayIso());
    setSetup({ firstLaunch: false, balanceMinor: dash?.summary.startingBalanceMinor ?? 0 });
  };

  const finishSetup = async (choices: SetupChoices) => {
    const firstLaunch = setup?.firstLaunch ?? false;
    const next = await kagenAdapter.completeSetup(choices, todayIso(), firstLaunch);
    await commitData(next, todayIso());
    setView("overview");
    setSetup(null);
  };

  const handleExportBackup = async () => {
    try {
      const json = await kagenAdapter.exportBackupJson();
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kagen-backup-${todayIso()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify({
        tone: "success",
        title: "Backup Exported",
        message: a.download,
        opens: { kind: "settings", section: "sec-set-backup" },
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Export Failed",
        message: String(err),
        ttlMs: null,
        opens: { kind: "settings", section: "sec-set-backup" },
      });
    }
  };

  const identity = appIdentity(runtime?.is_dev_build);
  const devPill = identity.pill && <span className="fui-dev-pill">{identity.pill}</span>;
  const isDesktop = runtime?.platform === "desktop";
  const isAndroid = runtime?.platform === "android";
  const offersAndroidUpdates = isAndroid && !runtime?.is_dev_build;
  const isCompactMobileLandscape = isCompactMobileLandscapeViewport(
    isDesktop,
    viewportSize.width,
    viewportSize.height,
  );
  const effectiveSidebarCollapsed = isCompactMobileLandscape
    ? (landscapeSidebarOverride ?? true)
    : sidebarCollapsed;
  const sidebarSide: SidebarSide = isAndroid ? landscapeSidebarSide : "left";
  const coreVersion = runtime?.core_version ?? null;

  useEffect(() => {
    const syncViewport = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener("resize", syncViewport);
    window.addEventListener("orientationchange", syncViewport);
    return () => {
      window.removeEventListener("resize", syncViewport);
      window.removeEventListener("orientationchange", syncViewport);
    };
  }, []);

  useEffect(() => {
    whatsNewAutoOpenRef.current = whatsNewAutoOpen;
  }, [whatsNewAutoOpen]);

  const markChangelogSeen = useCallback(() => {
    if (!coreVersion) return;
    saveLastSeenVersion(coreVersion);
    setLastSeenVersion(coreVersion);
  }, [coreVersion]);

  const openWhatsNew = useCallback(() => {
    if (coreVersion) {
      const unseen = resolvePostUpdateReleases(allReleases, lastSeenVersion, coreVersion);
      if (unseen.length > 0 && lastSeenVersion) {
        setPostUpdatePreviousVersion(lastSeenVersion);
        setWhatsNewModalMode("post-update");
        return;
      }
    }
    setWhatsNewModalMode("history");
  }, [allReleases, lastSeenVersion, coreVersion]);

  const updater = useFuzenUpdater({
    onPersistMode: (mode) => {
      saveUpdateMode(mode);
    },
    onReadyToast: (toast) => {
      if (isDesktop) show(toast);
    },
    onResultToast: (toast, result) => {
      if (!isDesktop) return;
      if (result.outcome === "updated" && whatsNewAutoOpenRef.current) return;
      show(toast);
    },
    onOpenWhatsNew: openWhatsNew,
  });

  useEffect(() => {
    if (!isDesktop || initializedUpdaterRef.current) return;
    initializedUpdaterRef.current = true;
    void updater.setMode(readUpdateMode());
  }, [isDesktop, updater]);

  useEffect(() => {
    if (!runtime || !coreVersion || checkedPostUpdateRef.current) return;
    checkedPostUpdateRef.current = true;
    if (!lastSeenVersion) {
      saveLastSeenVersion(coreVersion);
      queueMicrotask(() => setLastSeenVersion(coreVersion));
      return;
    }
    const unseen = resolvePostUpdateReleases(allReleases, lastSeenVersion, coreVersion);
    if (unseen.length === 0 || !whatsNewAutoOpenRef.current) return;

    const showPostUpdate = () => {
      setPostUpdatePreviousVersion(lastSeenVersion);
      setWhatsNewModalMode("post-update");
    };

    if (isDesktop && updater.shouldDeferWhatsNew && !document.hasFocus()) {
      const onFocus = () => {
        window.removeEventListener("focus", onFocus);
        showPostUpdate();
      };
      window.addEventListener("focus", onFocus);
      return () => window.removeEventListener("focus", onFocus);
    }

    queueMicrotask(showPostUpdate);
  }, [allReleases, isDesktop, runtime, lastSeenVersion, coreVersion, updater.shouldDeferWhatsNew]);

  const runAndroidUpdateCheck = useCallback(
    async (manual: boolean) => {
      setAndroidUpdateState((prev) => ({
        ...prev,
        phase: "checking",
        errorMessage: null,
      }));
      try {
        const result = await kagenAdapter.checkAndroidUpdate();
        saveLastAndroidCheckAt(result.checkedAt);
        setAndroidUpdateState({
          phase: result.updateAvailable ? "available" : "upToDate",
          checkedAt: result.checkedAt,
          result,
          errorMessage: null,
        });
        if (manual && !result.updateAvailable) {
          notify({
            tone: "info",
            title: "Up to Date",
            message: `Kagen v${result.currentVersion} is the latest Android release.`,
            opens: { kind: "settings", section: "sec-set-about" },
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setAndroidUpdateState((prev) => ({
          ...prev,
          phase: "failed",
          errorMessage: message,
        }));
        if (manual) {
          notify({
            tone: "warning",
            title: "Update Check Failed",
            opens: { kind: "settings", section: "sec-set-about" },
            message,
          });
        }
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!offersAndroidUpdates || checkedAndroidStartupRef.current) return;
    checkedAndroidStartupRef.current = true;
    if (shouldAutoCheckAndroidUpdate(readLastAndroidCheckAt())) {
      queueMicrotask(() => {
        void runAndroidUpdateCheck(false);
      });
    }
  }, [offersAndroidUpdates, runAndroidUpdateCheck]);

  const handleDownloadAndroidApk = useCallback(() => {
    const targetUrl = androidUpdateState.result?.downloadUrl ?? `${KAGEN_REPO_URL}/releases`;
    void kagenAdapter.openExternal(targetUrl);
    notify({
      tone: "info",
      title: "Download Opened",
      message: "Tap the downloaded APK in your browser to update Kagen.",
    });
  }, [androidUpdateState.result?.downloadUrl, notify]);

  const aboutUpdaterProps = useMemo<AboutUpdaterProps | undefined>(() => {
    // A Dev copy never updates itself, so it shows no update controls.
    if (!isDesktop || runtime?.is_dev_build || !updater.snapshot) return undefined;
    return {
      snapshot: updater.snapshot,
      idleActivityDetail: "Google Drive sync",
      onCheckNow: () => void updater.checkNow(),
      onViewUpdate: () => updater.openOffer(),
      onDownloadAndInstall: () => void updater.download(),
      onCancelDownload: () => void updater.cancel(),
      onRestartToUpdate: () => void updater.apply(),
      onRetry: () => void updater.download(),
      onOpenReleasePage: () => void kagenAdapter.openExternal(`${KAGEN_REPO_URL}/releases`),
      onSwitchToPortable: () => updater.switchToPortable(),
      onRepairInstallation: () => updater.repairInstallation(),
      onChangeMode: (mode) => void updater.setMode(mode),
    };
  }, [isDesktop, runtime?.is_dev_build, updater]);

  const handleMoveData = useCallback(async (toLocal: boolean) => {
    setDataMoveError(null);
    try {
      await kagenAdapter.moveDataLocation(toLocal);
    } catch (err) {
      setDataMoveError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleOpenDataFolder = useCallback(() => {
    void kagenAdapter.openDataFolder().catch((err) => {
      notify({
        tone: "error",
        title: "Failed to Open Folder",
        message: String(err),
        opens: { kind: "settings", section: "sec-set-backup" },
      });
    });
  }, [notify]);

  const hasUnseenUpdates = useMemo(() => {
    if (!runtime || !coreVersion) return false;
    return hasUnseenChangelog(allReleases, lastSeenVersion, coreVersion);
  }, [allReleases, runtime, lastSeenVersion, coreVersion]);

  const postUpdateReleases = useMemo(() => {
    if (!coreVersion) return [];
    return resolvePostUpdateReleases(allReleases, postUpdatePreviousVersion, coreVersion);
  }, [allReleases, postUpdatePreviousVersion, coreVersion]);

  const driveSyncState = deriveDriveSyncState({
    signedIn: Boolean(runtime?.signed_in),
    connectingDrive,
    syncing,
    hasPendingChanges: hasPendingSync,
    lastSyncError,
  });
  const driveSyncDesc = describeDriveSyncState(driveSyncState, lastSyncError);
  const SyncIconComponent =
    driveSyncDesc.iconKind === "cloud_upload"
      ? CloudUpload
      : driveSyncDesc.iconKind === "cloud_off"
        ? CloudOff
        : Cloud;
  const triggerSyncClick = async () => {
    if (!runtime?.signed_in) {
      await handleSignIn();
      return;
    }
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    await runSync(false);
  };
  const editingBaseEntry = editingOcc
    ? data?.entries.find((e) => e.id === editingOcc.entryId) ?? null
    : null;
  const editingSeriesEntries =
    editingOcc && data
      ? data.entries.filter((e) => e.seriesId === editingOcc.seriesId)
      : [];

  const navigateToView = (nextView: ViewId) => {
    if (nextView === view) {
      mainScrollRef.current?.scrollTo({
        top: 0,
        behavior: readReducedMotion() ? "auto" : "smooth",
      });
      return;
    }
    setEntriesInitialCategory("all");
    setView(nextView);
    setActiveChapterId(null);
  };

  const handleViewCategoryInEntries = useCallback((categoryId: string) => {
    setEntriesMode("this_period");
    setEntriesInitialCategory(categoryId);
    setView("entries");
    setActiveChapterId(null);
    mainScrollRef.current?.scrollTo({
      top: 0,
      behavior: readReducedMotion() ? "auto" : "smooth",
    });
  }, []);

  const periodBar = dashboard && (
    <PeriodBar
      label={dashboard.summary.label}
      status={dashboard.summary.status}
      daysLeft={
        dashboard.summary.status === "current"
          ? computeInclusiveDaysLeft(todayIso(), dashboard.summary.end)
          : null
      }
      onPrev={() => {
        if (data) void refreshProjections(data, dashboard.prevPeriodId);
      }}
      onNext={() => {
        if (data) void refreshProjections(data, dashboard.nextPeriodId);
      }}
      onJumpToday={() => {
        if (data) void refreshProjections(data, todayIso());
      }}
      onNudgeStart={() => {
        setNudgeDraft(dashboard.summary.start);
        setNudgeOpen((v) => !v);
      }}
    />
  );

  const periodStartEditor = nudgeOpen && dashboard && (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[var(--kg-text-2)]">New Start Date:</span>
        <input
          type="date"
          value={nudgeDraft}
          onChange={(e) => setNudgeDraft(e.target.value)}
          className="h-8 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 tabular-nums text-[var(--kg-text-1)] outline-none"
        />
        <div
          role="group"
          aria-label="Adjust Start Mode"
          className="inline-flex gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5"
        >
          {(
            [
              { id: "shift_full_period", label: "Shift Full Period" },
              { id: "one_off_start_only", label: "One-Off Start Only" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={nudgeMode === opt.id}
              onClick={() => setNudgeMode(opt.id)}
              className={`kg-focus h-7 cursor-pointer rounded-md px-2 text-[11px] font-medium ${
                nudgeMode === opt.id
                  ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                  : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={async () => {
            try {
              const next = await kagenAdapter.applyNudgePeriodStart(
                dashboard.summary.periodId,
                nudgeDraft,
                nudgeMode,
              );
              setNudgeOpen(false);
              await commitData(next, nudgeDraft);
            } catch (err) {
              notify({
                tone: "error",
                title: "Could Not Adjust Start",
                message: String(err),
              });
            }
          }}
          className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-sig-fill)] px-3 font-medium text-white"
        >
          Apply
        </button>
        <button
          type="button"
          onClick={() => setNudgeOpen(false)}
          className="kg-focus h-8 cursor-pointer rounded-md px-2 text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
        >
          Cancel
        </button>
      </div>
    </div>
  );

  const mainContent =
    !data || !runtime || !dashboard ? (
      <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--kg-text-3)]">
        Loading Kagen…
      </div>
    ) : view === "overview" ? (
      <OverviewView
        summary={dashboard.summary}
        radar={dashboard.radar}
        nextPeriodId={dashboard.nextPeriodId}
        categories={data.categories}
        currency={data.settings.currency}
        wholeUnitsOnly={data.settings.wholeUnitsOnly}
        checkinDismissed={data.uiState.balancePromptDismissedPeriod === dashboard.summary.periodId}
        onConfirmStartingBalances={() => void confirmStartingBalances()}
        onSaveStartingBalance={(minor, accountId) => void saveStartingBalance(minor, accountId)}
        onResetStartingBalance={(accountId) => void saveStartingBalance(null, accountId)}
        onDismissCheckin={async () => {
          const next = await kagenAdapter.saveUiStatePatch({
            balancePromptDismissedPeriod: dashboard.summary.periodId,
          });
          await commitData(next);
        }}
        onOpenAdd={openAdd}
        onOpenSavings={() => navigateToView("accounts")}
        onViewCategoryInEntries={handleViewCategoryInEntries}
        onEditOccurrence={(occ) => openEdit(occ)}
        onMarkReminderCancelled={(rem) => void handleMarkReminderCancelled(rem)}
        onSnoozeReminder={(rem, mode) => void handleSnoozeReminder(rem, mode)}
        onDismissReminder={(rem) => void handleDismissReminder(rem)}
        onEditReminderEntry={handleEditReminderEntry}
        menuHandlers={menuHandlers}
      />
    ) : view === "entries" ? (
      <EntriesView
        key={`entries-${entriesInitialCategory}-${entriesInitialAccount}`}
        summary={dashboard.summary}
        periodBar={periodBar}
        periodStartEditor={periodStartEditor}
        mode={entriesMode}
        onChangeMode={setEntriesMode}
        recurringRules={recurringRules}
        entriesHistory={entriesHistory}
        historyLoading={historyLoading}
        historyIncludeFuture={historyIncludeFuture}
        onToggleHistoryIncludeFuture={setHistoryIncludeFuture}
        overduePaused={dashboard.overduePaused}
        overdueUnconfirmed={dashboard.overdueUnconfirmed}
        onConfirmToday={menuHandlers.onConfirmToday}
        onResumeToday={(occ) => void handleResumeToday(occ)}
        onUnpauseEntry={(occ) => void handleResumeEntry(occ)}
        onDeleteOverdue={(occ) => void handleDeleteOverdue(occ)}
        onResumeRule={(occ) => void handleResumeEntry(occ)}
        categories={data.categories}
        currency={data.settings.currency}
        wholeUnitsOnly={data.settings.wholeUnitsOnly}
        groupByCategory={data.uiState.entriesGroupByCategory}
        sortMode={data.uiState.entriesSort}
        initialCategoryFilter={entriesInitialCategory}
        onToggleGroup={async (group) => {
          const next = await kagenAdapter.saveUiStatePatch({ entriesGroupByCategory: group });
          await commitData(next);
        }}
        onChangeSort={async (sort) => {
          const next = await kagenAdapter.saveUiStatePatch({ entriesSort: sort });
          await commitData(next);
        }}
        accounts={data.accounts}
        initialAccountFilter={entriesInitialAccount}
        onSaveStartingBalance={(minor, accountId) => void saveStartingBalance(minor, accountId)}
        onResetStartingBalance={(accountId) => void saveStartingBalance(null, accountId)}
        onOpenAdjustSavings={(date) => openNewAdjustment(date)}
        onOpenAdd={openAdd}
        onEditOccurrence={(occ) => openEdit(occ)}
        menuHandlers={menuHandlers}
      />
    ) : view === "accounts" ? (
      <AccountsView
        accounts={data.accounts}
        today={dashboard.accountsToday}
        periodEnd={dashboard.currentPeriodEnd}
        mainAccountId={mainId}
        openAccountId={openSavings}
        dippingIds={
          new Set(
            savingsList
              .filter((account) => savingsByAccount[account.id]?.hasInconsistency)
              .map((account) => account.id),
          )
        }
        unusedIds={
          new Set(
            data.accounts
              .filter((account) => !isAccountUsed(data, account.id))
              .map((account) => account.id),
          )
        }
        currency={data.settings.currency}
        wholeUnitsOnly={data.settings.wholeUnitsOnly}
        onOpenSavings={setOpenSavingsId}
        onShowEntries={(id) => {
          setEntriesInitialCategory("all");
          setEntriesInitialAccount(id);
          setEntriesMode("this_period");
          navigateToView("entries");
        }}
        onAdd={() => setAccountDialog({ account: null })}
        onEdit={(account) => setAccountDialog({ account })}
        onChange={(account) => void changeAccount(kagenAdapter.upsertAccount(account))}
        onSetMain={(id) =>
          void changeAccount(kagenAdapter.saveSettingsPatch({ mainAccountId: id }))
        }
        onReorder={(ids) => void changeAccount(kagenAdapter.reorderAccounts(ids))}
        onDelete={(account) => void changeAccount(kagenAdapter.deleteAccount(account.id))}
      >
        <SavingsView
          key={openSavings}
          title={accountName(openSavings)}
          savings={savings}
          currency={data.settings.currency}
          wholeUnitsOnly={data.settings.wholeUnitsOnly}
          onOpenAddAdjustment={(initialDate) => openNewAdjustment(initialDate, openSavings)}
          onEditAdjustment={(adj) => openEditAdjustment(adj)}
          onEditOccurrence={(occ) => openEdit(occ)}
          onOpenAddEntry={openAdd}
          menuHandlers={menuHandlers}
        />
      </AccountsView>
    ) : view === "insights" ? (
      <InsightsView
        insights={insights}
        uiState={data.uiState}
        currency={data.settings.currency}
        wholeUnitsOnly={data.settings.wholeUnitsOnly}
        onUpdateUiState={async (patch: UiStatePatch) => {
          const next = await kagenAdapter.saveUiStatePatch(patch);
          await commitData(next);
        }}
      />
    ) : view === "templates" ? (
      <TemplatesView
        mainAccountId={mainId}
        templates={data.templates}
        categories={data.categories}
        currency={data.settings.currency}
        wholeUnitsOnly={data.settings.wholeUnitsOnly}
        onCreate={() => {
          cancelAndClearRecovery();
          setTplRecoveredDraft(null);
          setTplModalMode("create");
          setTplModalDraft(null);
          setTplDraftNonce((n) => n + 1);
          setTplModalOpen(true);
        }}
        onEdit={(tpl) => {
          cancelAndClearRecovery();
          setTplRecoveredDraft(null);
          setTplModalMode("edit");
          setTplModalDraft(tpl);
          setTplDraftNonce((n) => n + 1);
          setTplModalOpen(true);
        }}
        onDelete={handleDeleteTemplate}
        onUse={openUseTemplate}
      />
    ) : (
      <SettingsView
        data={data}
        runtime={runtime}
        themePref={themePref}
        resolvedTheme={resolvedTheme}
        onChangeTheme={setThemePref}
        landscapeSidebar={
          isAndroid
            ? {
                side: landscapeSidebarSide,
                onChange: (side) => {
                  saveLandscapeSidebarSide(side);
                  setLandscapeSidebarSide(side);
                },
              }
            : undefined
        }
        backdrop={
          backdropSupport?.mica || backdropSupport?.acrylic
            ? {
                choice: backdropChoice,
                support: backdropSupport,
                onChange: setBackdropChoice,
              }
            : undefined
        }
        syncing={syncing}
        connectingDrive={connectingDrive}
        syncState={driveSyncState}
        lastSyncError={lastSyncError}
        lastSyncedAtMs={lastSyncedAtMs}
        osRemindersEnabled={osRemindersEnabled}
        osReminderStatus={osReminderStatus}
        osPermissionGranted={osPermissionGranted}
        onToggleOsReminders={(enabled) => {
          saveOsRemindersEnabled(enabled);
          setOsRemindersEnabled(enabled);
        }}
        onRequestAndroidNotificationPermission={async () => {
          try {
            const granted = await requestAndroidNotificationPermission();
            setOsPermissionGranted(granted);
            if (granted) {
              await runReminderOsSync(false);
            } else {
              notify({
                tone: "warning",
                title: "Notifications Are Blocked",
                message: "Allow them for Kagen in Android's settings to get cancel reminders.",
                opens: { kind: "settings", section: "sec-set-reminders" },
              });
            }
          } catch (err) {
            notify({
              tone: "error",
              title: "Could Not Enable Notifications",
              message: String(err),
              opens: { kind: "settings", section: "sec-set-reminders" },
            });
          }
        }}
        onSendTestNotification={async () => {
          try {
            const msg = await sendTestOsNotification(runtime.platform);
            notify({
              tone: "success",
              title: "Test Notification Sent",
              message: msg,
              opens: { kind: "settings", section: "sec-set-reminders" },
            });
          } catch (err) {
            notify({
              tone: "error",
              title: "Test Notification Failed",
              message: String(err),
              opens: { kind: "settings", section: "sec-set-reminders" },
            });
          }
        }}
        onUpdateStartDay={async (day, scope: StartDayScope) => {
          try {
            const next = await kagenAdapter.applyDefaultStartDay(todayIso(), day, scope);
            await commitData(next, todayIso());
            notify({
              tone: "success",
              title: `Periods Now Start on Day ${day}`,
              opens: { kind: "view", view: "overview" },
            });
          } catch (err) {
            notify({
              tone: "error",
              title: "Could Not Update Start Day",
              message: String(err),
              opens: { kind: "settings", section: "sec-set-periods" },
            });
          }
        }}
        onUpdateSettings={async (patch: SettingsPatch) => {
          try {
            const next = await kagenAdapter.saveSettingsPatch(patch);
            await commitData(next);
          } catch (err) {
            notify({
              tone: "error",
              title: "Could Not Save Settings",
              message: String(err),
              opens: { kind: "settings", section: "sec-set-periods" },
            });
          }
        }}
        onUpsertCategory={async (cat: Category) => {
          const next = await kagenAdapter.upsertCategory(cat);
          await commitData(next);
        }}
        onUpsertFamily={async (family) => {
          await commitData(await kagenAdapter.upsertFamily(family));
        }}
        onDeleteFamily={async (family) => {
          const moved = countInFamily(family.id, data.categories, data.families);
          await commitData(await kagenAdapter.deleteFamily(family.id));
          notify({
            tone: "info",
            title: `${family.name} Deleted`,
            message:
              moved > 0
                ? `Moved ${moved} ${moved === 1 ? "category" : "categories"} to Unsorted.`
                : undefined,
            opens: { kind: "settings", section: "sec-set-categories" },
          });
        }}
        onResetFamilies={async () => {
          await commitData(await kagenAdapter.resetFamilies());
        }}
        onReorderCategories={async (ids) => {
          const next = await kagenAdapter.reorderCategories(ids);
          await commitData(next);
        }}
        onDeleteCategory={async (cat) => {
          const refs = countCategoryReferences(cat.id, data);
          const fallbackName = data.categories.find((c) => c.id === "other")?.name ?? "Other";
          try {
            const next = await kagenAdapter.deleteCategory(cat.id);
            await commitData(next);
            notify({
              tone: "info",
              title: `${cat.name} Deleted`,
              opens: { kind: "settings", section: "sec-set-categories" },
              message:
                refs.total > 0
                  ? `Moved ${refs.total} ${refs.total === 1 ? "item" : "items"} to ${fallbackName}.`
                  : `Removed ${cat.name}.`,
            });
          } catch (err) {
            notify({
              tone: "error",
              title: `Could Not Delete ${cat.name}`,
              message: String(err),
              opens: { kind: "settings", section: "sec-set-categories" },
            });
          }
        }}
        onSignIn={handleSignIn}
        onSignOut={async () => {
          try {
            const updated = await kagenAdapter.clearLocalSession();
            setRuntime(updated);
            setHasPendingSync(false);
            setLastSyncError(null);
          } catch (err) {
            notify({
              tone: "error",
              title: "Sign-Out Failed",
              message: String(err),
              opens: { kind: "settings", section: "sec-set-sync" },
            });
          }
        }}
        onSyncNow={triggerSyncClick}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onRunSetup={openSetupAgain}
        onResetAll={async () => {
          const next = await kagenAdapter.resetAllData();
          await commitData(next, todayIso());
          notify({
            tone: "info",
            title: "Budget Reset",
            message: "Kagen starts empty again.",
            opens: { kind: "view", view: "overview" },
          });
        }}
        updater={aboutUpdaterProps}
        androidUpdate={
          offersAndroidUpdates
            ? {
                state: androidUpdateState,
                onCheckNow: () => void runAndroidUpdateCheck(true),
                onViewUpdate: () => setAndroidOfferOpen(true),
                onDownloadApk: handleDownloadAndroidApk,
              }
            : undefined
        }
        dataLocation={
          isDesktop && dataLocationInfo
            ? {
                info: dataLocationInfo,
                error: dataMoveError,
                onOpenFolder: handleOpenDataFolder,
                onMoveData: handleMoveData,
              }
            : undefined
        }
        whatsNew={
          runtime
            ? {
                hasUnseen: hasUnseenUpdates,
                autoOpen: whatsNewAutoOpen,
                onOpenWhatsNew: openWhatsNew,
                onToggleAutoOpen: (next) => {
                  saveWhatsNewAutoOpen(next);
                  setWhatsNewAutoOpen(next);
                },
              }
            : undefined
        }
      />
    );

  const toggleSidebar = () => {
    if (isCompactMobileLandscape) {
      setLandscapeSidebarOverride((prev) => !(prev ?? true));
      return;
    }
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  const handleSelectChapter = (chapterId: string) => {
    setActiveChapterId(chapterId);
    const el = document.getElementById(chapterId);
    el?.scrollIntoView({
      behavior: readReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
  };

  const openRoute = async (route: NotificationRoute) => {
    // An open window may hold unsaved changes, so it is never replaced.
    if (!data || modalOpenRef.current) return;
    if (route.kind === "view") {
      navigateToView(route.view);
    } else if (route.kind === "settings") {
      navigateToView("settings");
      await afterNextPaint();
      handleSelectChapter(route.section);
    } else if (route.kind === "adjustment") {
      navigateToView("accounts");
      const adjustment = data.savingsAdjustments.find((item) => item.id === route.adjustmentId);
      if (adjustment) setOpenSavingsId(adjustment.accountId ?? FIRST_SAVINGS_ID);
      if (adjustment) openEditAdjustment(adjustment);
    } else {
      setEntriesMode("this_period");
      navigateToView("entries");
      if (!data.entries.some((entry) => entry.id === route.entryId)) return;
      // A payment given another date shows in the period of that date.
      const movedTo = data.periodOverrides.find(
        (item) => item.entryId === route.entryId && item.dueDate === route.period,
      )?.date;
      const dash = await refreshProjections(data, movedTo ?? route.period);
      const payments = dash?.summary.entries.filter((item) => item.entryId === route.entryId) ?? [];
      const occ = payments.find((item) => dueDateOf(item) === route.period) ?? payments[0];
      if (occ) openEdit(occ);
    }
  };
  useNotificationRoutes((route) => void openRoute(route));

  const viewLabel =
    view === "overview"
      ? "Overview"
      : view === "entries"
        ? "Entries"
        : view === "accounts"
          ? "Accounts"
          : view === "insights"
            ? "Insights"
            : view === "templates"
              ? "Templates"
              : "Settings";

  const viewChapters: ChapterItem[] = useMemo(() => {
    if (view === "overview") {
      const ovEmpty =
        dashboard &&
        dashboard.summary.entries.length === 0 &&
        dashboard.summary.startingBalanceMinor === 0 &&
        !dashboard.summary.startingBalanceOverridden;
      return [
        { id: "sec-ov-safe", label: "Safe to Spend" },
        ...(!ovEmpty ? [{ id: "sec-ov-curve", label: "Balance Curve" }] : []),
        {
          id: "sec-ov-categories",
          label: "Category Breakdown",
          count: dashboard?.summary.categories.length,
        },
        { id: "sec-ov-radar", label: "Radar" },
        { id: "sec-ov-income", label: "Income" },
        { id: "sec-ov-commitments", label: "Recurring Commitments" },
      ];
    }
    if (view === "entries") {
      if (entriesMode === "all_history") {
        return [
          {
            id: "sec-en-history",
            label: "All History",
            count: entriesHistory?.totalOccurrences,
          },
        ];
      }
      if (entriesMode === "recurring_rules") {
        return [
          {
            id: "sec-en-rules",
            label: "Recurring Rules",
            count: recurringRules.filter((r) => !r.ended).length,
          },
        ];
      }
      return [
        { id: "sec-en-search", label: "Search & Filters" },
        {
          id: "sec-en-list",
          label: "Entries",
          count: dashboard?.summary.entries.length,
        },
      ];
    }
    if (view === "accounts") {
      return [
        { id: "sec-acc-everyday", label: "Everyday" },
        { id: "sec-acc-savings", label: "Savings" },
        { id: "sec-sav-pool", label: `${accountName(openSavings)} Balance` },
        ...(savings && savings.history.length > 0
          ? [{ id: "sec-sav-curve", label: "Growth Curve" }]
          : []),
        {
          id: "sec-sav-history",
          label: "Savings History",
          count: savings?.history.length,
        },
      ];
    }
    if (view === "insights") {
      return [
        { id: "sec-in-chart", label: "Income vs Expenses" },
        ...(insights && insights.points.length > 0
          ? [{ id: "sec-in-totals", label: "Period Totals" }]
          : []),
      ];
    }
    if (view === "templates") {
      return [
        {
          id: "sec-tpl-list",
          label: "All Templates",
          count: data?.templates.length,
        },
      ];
    }
    return [
      { id: "sec-set-appearance", label: "Appearance" },
      { id: "sec-set-periods", label: "Budget Periods" },
      { id: "sec-set-reminders", label: "Cancel Reminders" },
      { id: "sec-set-sync", label: "Google Drive Sync" },
      {
        id: "sec-set-categories",
        label: "Categories",
        count: data?.categories.length,
      },
      { id: "sec-set-backup", label: "Data & Backup" },
      { id: "sec-set-about", label: "About" },
    ];
  }, [view, entriesMode, dashboard, insights, savings, openSavings, recurringRules, entriesHistory, data?.templates.length, data?.categories.length]);

  const SidebarToggleIcon =
    sidebarSide === "right"
      ? effectiveSidebarCollapsed
        ? PanelRightOpen
        : PanelRightClose
      : effectiveSidebarCollapsed
        ? PanelLeftOpen
        : PanelLeftClose;
  const brandBarContent = (
    <div
      className={`flex min-w-0 flex-1 items-center ${
        effectiveSidebarCollapsed
          ? "justify-center px-1"
          : sidebarSide === "right"
            ? "flex-row-reverse justify-between pr-4 pl-2"
            : "justify-between pr-2 pl-4"
      }`}
    >
      {!effectiveSidebarCollapsed && (
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--kg-text-1)]">Kagen</span>
          {devPill}
          <span className="shrink-0 text-xs text-[var(--kg-text-3)]" lang="ja">
            加減
          </span>
        </div>
      )}
      <button
        type="button"
        onClick={toggleSidebar}
        aria-expanded={!effectiveSidebarCollapsed}
        aria-label={effectiveSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        data-tooltip={effectiveSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
      >
        <SidebarToggleIcon size={15} />
      </button>
    </div>
  );

  const headerActions = (compact: boolean) =>
    runtime && (
      <HeaderActions
        compact={compact}
        view={view}
        onNavigate={navigateToView}
        sync={driveSyncDesc}
        syncDisabled={connectingDrive}
        onSync={() => void triggerSyncClick()}
      />
    );

  const defaultAddKind: EntryKind =
    view === "accounts"
      ? resolveDefaultSavingsEntryKind(data?.settings.defaultSavingsDirection)
      : "expense";

  if (setup && data) {
    return (
      <div className="kg-window kg-backdrop-scope flex h-full w-full flex-col overflow-hidden text-[var(--kg-text-1)]">
        {isDesktop ? (
          <TitleBar
            height={44}
            className="border-b border-[var(--kg-border-soft)] bg-[var(--kg-title-bar)]"
            left={
              <div className="flex items-baseline gap-2 pl-4 whitespace-nowrap">
                <span className="text-[15px] font-semibold tracking-tight">Kagen</span>
                {devPill}
                <span className="text-xs text-[var(--kg-text-3)]" lang="ja">
                  加減
                </span>
              </div>
            }
            right={<ThemeButton theme={themePref} onChange={setThemePref} />}
          />
        ) : (
          <div className="kg-safe-top shrink-0" />
        )}
        <SetupWizard
          data={data}
          appIcon={identity.icon}
          firstLaunch={setup.firstLaunch}
          currentBalanceMinor={setup.balanceMinor}
          drive={{
            connected: Boolean(runtime?.signed_in),
            busy: connectingDrive || syncing,
            failed: lastSyncError !== null,
          }}
          onConnectDrive={() => void triggerSyncClick()}
          onImport={handleImportBackup}
          onFinish={finishSetup}
          onCancel={() => setSetup(null)}
        />
      </div>
    );
  }

  return (
    <div
      className={`kg-window flex h-full w-full overflow-hidden text-[var(--kg-text-1)] ${
        sidebarSide === "right" ? "flex-row-reverse" : ""
      }`}
    >
      {/* Option C Left Collapsible Sidebar (Desktop >= 768px) */}
      <aside
        data-side={sidebarSide}
        className={`kg-backdrop-scope kg-safe-aside hidden min-h-0 shrink-0 flex-col overflow-hidden ${
          sidebarSide === "right" ? "border-l" : "border-r"
        } border-[var(--kg-border-soft)] bg-[var(--kg-sidebar)] transition-[width] duration-200 ease-out motion-reduce:transition-none md:flex ${
          effectiveSidebarCollapsed ? "kg-aside-collapsed" : "kg-aside-expanded"
        }`}
      >
        {isDesktop ? (
          <TitleBar height={44} windowControls={false} left={brandBarContent} />
        ) : (
          <div className="flex h-11 shrink-0 items-center">{brandBarContent}</div>
        )}

        <div className="shrink-0 px-2 pb-2.5">
          <button
            type="button"
            onClick={openAdd}
            aria-label="Add Entry"
            data-tooltip={effectiveSidebarCollapsed ? "Add Entry" : undefined}
            className={`kg-focus flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] ${
              effectiveSidebarCollapsed ? "px-0" : "px-2.5"
            }`}
          >
            <Plus size={15} className="shrink-0" />
            {!effectiveSidebarCollapsed && <span>Add Entry</span>}
          </button>
        </div>

        {!effectiveSidebarCollapsed && (
          <ChapterSidebar
            viewLabel={viewLabel}
            chapters={viewChapters}
            activeId={activeChapterId}
            onSelect={handleSelectChapter}
          />
        )}

        <div className="mt-auto shrink-0 space-y-1 border-t border-[var(--kg-border-soft)] p-2 text-xs">
          <button
            type="button"
            disabled={connectingDrive}
            onClick={() => void triggerSyncClick()}
            aria-label={driveSyncDesc.sidebarLabel}
            data-tooltip={driveSyncDesc.mobileTooltip}
            className={`kg-focus flex h-8 w-full cursor-pointer items-center rounded-lg text-left text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] disabled:opacity-60 ${
              effectiveSidebarCollapsed ? "justify-center px-0" : "gap-2 px-2.5"
            }`}
          >
            <SyncIconComponent
              size={14}
              className={driveSyncDesc.pulse ? "shrink-0 animate-pulse" : "shrink-0"}
              style={{ color: driveSyncDesc.colorVar }}
            />
            {!effectiveSidebarCollapsed && (
              <span
                className="truncate"
                style={
                  driveSyncState === "pending" || driveSyncState === "failed"
                    ? { color: driveSyncDesc.colorVar }
                    : undefined
                }
              >
                {driveSyncDesc.sidebarLabel}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-current={view === "templates" ? "page" : undefined}
            aria-label="Templates"
            data-tooltip={effectiveSidebarCollapsed ? "Templates" : undefined}
            onClick={() => navigateToView("templates")}
            className={`kg-focus relative flex h-8 w-full cursor-pointer items-center rounded-lg ${
              effectiveSidebarCollapsed ? "justify-center px-0" : "justify-between gap-2 px-2.5"
            } ${
              view === "templates"
                ? "bg-[var(--kg-control)] text-[var(--kg-text-1)]"
                : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            }`}
          >
            {view === "templates" && !effectiveSidebarCollapsed && (
              <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-[var(--kg-accent)]" />
            )}
            <span className="flex items-center gap-2">
              <LayoutTemplate size={14} className="shrink-0" />
              {!effectiveSidebarCollapsed && <span>Templates</span>}
            </span>
            {!effectiveSidebarCollapsed && data && data.templates.length > 0 && (
              <span className="rounded bg-[var(--kg-page)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-3)]">
                {data.templates.length}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-current={view === "settings" ? "page" : undefined}
            aria-label="Settings"
            data-tooltip={effectiveSidebarCollapsed ? "Settings" : undefined}
            onClick={() => navigateToView("settings")}
            className={`kg-focus relative flex h-8 w-full cursor-pointer items-center rounded-lg ${
              effectiveSidebarCollapsed ? "justify-center px-0" : "gap-2 px-2.5"
            } ${
              view === "settings"
                ? "bg-[var(--kg-control)] text-[var(--kg-text-1)]"
                : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            }`}
          >
            {view === "settings" && !effectiveSidebarCollapsed && (
              <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-[var(--kg-accent)]" />
            )}
            <SettingsIcon size={14} className="shrink-0" />
            {!effectiveSidebarCollapsed && <span>Settings</span>}
          </button>
        </div>
      </aside>

      {/* Right Column: Top Bar + Scrollable Workspace + Mobile Bottom Nav */}
      <div className="kg-backdrop-scope flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Desktop Custom Title Bar (always mounted on desktop so window controls stay reachable) */}
        {isDesktop && (
          <TitleBar
            height={44}
            className="border-b border-[var(--kg-border-soft)] bg-[var(--kg-title-bar)]"
            left={
              <div className="flex h-full min-w-0 flex-1 items-center">
                {/* Every button stays in a narrow window, so the name gives way first. */}
                <div className="@container min-w-0 flex-1 overflow-hidden md:hidden">
                  <div className="flex items-baseline gap-1.5 pl-2 whitespace-nowrap">
                    <span
                      className={`hidden text-sm font-semibold tracking-tight text-[var(--kg-text-1)] ${
                        devPill ? "@min-[96px]:inline" : "@min-[48px]:inline"
                      }`}
                    >
                      Kagen
                    </span>
                    {devPill}
                    <span
                      className="hidden text-[11px] text-[var(--kg-text-3)] @min-[132px]:inline"
                      lang="ja"
                    >
                      加減
                    </span>
                  </div>
                </div>
                {/* The collapsed sidebar has no room for the name, so the pill moves here. */}
                {devPill && effectiveSidebarCollapsed && <span className="hidden shrink-0 pl-3 md:flex">{devPill}</span>}
                <div className="hidden h-full min-w-0 flex-1 md:flex">
                  <ViewTabs
                    current={view}
                    entryCount={dashboard?.summary.entries.length}
                    savingsAlert={hasDippingSavings}
                    onSelect={navigateToView}
                  />
                </div>
              </div>
            }
            right={
              <div className="flex shrink-0 items-center gap-0.5 pr-1">
                <TitleBarUpdateButton
                  snapshot={updater.snapshot}
                  onClick={() => {
                    const phase = updater.snapshot?.phase;
                    if (phase === "ready") void updater.apply();
                    else if (phase === "failed") void updater.download();
                    else updater.openOffer();
                  }}
                />
                <div className="flex md:hidden">{headerActions(true)}</div>
                <NotificationBell
                  unreadCount={unreadCount}
                  open={notifDrawerOpen}
                  onClick={() => setNotifDrawerOpen((o) => !o)}
                />
                <ThemeButton theme={themePref} onChange={setThemePref} />
              </div>
            }
          />
        )}

        {/* Mobile Compact Header */}
        {!isDesktop && (
          <>
            <header className="kg-safe-top flex shrink-0 items-center justify-between border-b border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 pb-2.5 md:hidden">
              <div className="flex items-center gap-2">
                <img src={identity.icon} alt="" className="h-6 w-6 rounded-md" />
                <span className="text-sm font-semibold">Kagen</span>
                {devPill}
              </div>
              <div className="flex items-center gap-1">
                {isAndroid &&
                  (androidUpdateState.phase === "available" ||
                    androidUpdateState.phase === "failed") && (
                    <button
                      type="button"
                      onClick={() => {
                        if (androidUpdateState.phase === "available") setAndroidOfferOpen(true);
                        else void runAndroidUpdateCheck(true);
                      }}
                      aria-label={
                        androidUpdateState.phase === "available"
                          ? `Update v${androidUpdateState.result?.latestVersion ?? ""} available`
                          : "Update check failed"
                      }
                      data-tooltip={
                        androidUpdateState.phase === "available"
                          ? `v${androidUpdateState.result?.latestVersion ?? ""} available — tap to view`
                          : "Update check failed — tap to retry"
                      }
                      className={`kg-focus relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg ${
                        androidUpdateState.phase === "failed"
                          ? "text-[var(--kg-amber)]"
                          : "text-[var(--kg-sig-text)]"
                      }`}
                    >
                      {androidUpdateState.phase === "failed" ? (
                        <AlertTriangle size={17} />
                      ) : (
                        <>
                          <Download size={17} />
                          <span
                            aria-hidden="true"
                            className="absolute top-1.5 right-1.5 h-[7px] w-[7px] rounded-full bg-[var(--kg-sig-text)] ring-2 ring-[var(--kg-surface)]"
                          />
                        </>
                      )}
                    </button>
                  )}
                {headerActions(false)}
              </div>
            </header>

            <div
              data-sidebar={sidebarSide}
              className="kg-safe-top-strip hidden min-h-[44px] shrink-0 items-center justify-between border-b border-[var(--kg-border-soft)] bg-[var(--kg-page)] md:flex"
            >
              <ViewTabs
                current={view}
                entryCount={dashboard?.summary.entries.length}
                savingsAlert={hasDippingSavings}
                onSelect={navigateToView}
              />
              {isAndroid &&
                (androidUpdateState.phase === "available" ||
                  androidUpdateState.phase === "failed") && (
                  <button
                    type="button"
                    onClick={() => {
                      if (androidUpdateState.phase === "available") setAndroidOfferOpen(true);
                      else void runAndroidUpdateCheck(true);
                    }}
                    aria-label={
                      androidUpdateState.phase === "available"
                        ? `Update v${androidUpdateState.result?.latestVersion ?? ""} available`
                        : "Update check failed"
                    }
                    data-tooltip={
                      androidUpdateState.phase === "available"
                        ? `v${androidUpdateState.result?.latestVersion ?? ""} available — tap to view`
                        : "Update check failed — tap to retry"
                    }
                    className={`kg-focus relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg ${
                      androidUpdateState.phase === "failed"
                        ? "text-[var(--kg-amber)]"
                        : "text-[var(--kg-sig-text)]"
                    }`}
                  >
                    {androidUpdateState.phase === "failed" ? (
                      <AlertTriangle size={16} />
                    ) : (
                      <>
                        <Download size={16} />
                        <span
                          aria-hidden="true"
                          className="absolute top-1 right-1 h-[7px] w-[7px] rounded-full bg-[var(--kg-sig-text)] ring-2 ring-[var(--kg-page)]"
                        />
                      </>
                    )}
                  </button>
                )}
            </div>
          </>
        )}

        {/* Scrollable Content Pane */}
        <main
          ref={mainScrollRef}
          data-sidebar={sidebarSide}
          className="kg-scroll kg-safe-side min-w-0 flex-1 overflow-y-auto bg-[var(--kg-content)] p-3 pb-8 sm:p-5 sm:pb-8 md:pb-5"
        >
          <div className="mx-auto max-w-[960px] space-y-4">
            {view === "overview" && periodBar}
            {view === "overview" && periodStartEditor}

            {mainContent}
          </div>
        </main>

        <BottomNav
          current={view}
          savingsAlert={hasDippingSavings}
          onSelect={navigateToView}
          onAdd={openAdd}
        />
      </div>

      {/* Notification History Drawer (Strictly below desktop TitleBar) */}
      <NotificationHistoryDrawer
        open={notifDrawerOpen}
        entries={history}
        titleBarHeight={44}
        reducedMotion={readReducedMotion()}
        onClose={() => setNotifDrawerOpen(false)}
        onSelect={(entry) => {
          markRead(entry.id);
          const route = parseTarget(entry.target);
          if (!route) return;
          setNotifDrawerOpen(false);
          openRoute(route);
        }}
        onRemove={removeHistory}
        onMarkAllRead={markAllRead}
        onClearAll={clearHistory}
      />

      {/* Quick-Add / Edit Entry Modal */}
      <DialogExit>
        {data && dashboard && modalOpen && (
          <EntryModal
            key={
              editingOcc
                ? `${editingOcc.entryId}-${editingOcc.periodId}-${editingOcc.date}-${modalInitialScope ?? "auto"}-${modalInitialConfirmDelete ? "del" : "edit"}-${modalInitialOpenReminder ? "rem" : "std"}-${entryWindow.short ?? "full"}`
                : modalInitialDraft
                  ? `new-draft-${modalDraftNonce}`
                  : modalInitialTemplate
                    ? `new-tpl-${modalInitialTemplate.id}`
                    : entryRecoveredDraft
                      ? "new-recovered"
                      : `new-${defaultAddKind}`
            }
            open={modalOpen}
            defaultKind={defaultAddKind}
            savingsDirection={data.settings.defaultSavingsDirection}
            currency={data.settings.currency}
            wholeUnitsOnly={data.settings.wholeUnitsOnly}
            activePeriodId={editingOcc?.periodId ?? dashboard.summary.periodId}
            activePeriodLabel={
              editingOcc && editingOcc.periodId !== dashboard.summary.periodId
                ? (entriesHistory?.periods.find((p) => p.periodId === editingOcc.periodId)
                    ?.label ?? editingOcc.periodId)
                : dashboard.summary.label
            }
            categories={data.categories}
            templates={data.templates}
            historyEntries={data.entries}
            accounts={data.accounts}
            mainAccountId={mainId}
            savingsAccountId={view === "accounts" ? openSavings : savingsList[0]?.id}
            savingsByAccount={savingsByAccount}
            editingOccurrence={editingOcc}
            editingBaseEntry={editingBaseEntry}
            seriesEntries={editingSeriesEntries}
            initialTemplate={modalInitialTemplate}
            initialDraft={modalInitialDraft}
            initialScope={modalInitialScope}
            shortWindow={entryWindow.short}
            changingPlan={entryWindow.changingPlan}
            previewPlan={previewPlan}
            focusAmount={modalFocusAmount}
            initialConfirmDelete={modalInitialConfirmDelete}
            initialOpenReminder={modalInitialOpenReminder}
            recoveredDraft={entryRecoveredDraft}
            onDraftChange={handleEntryDraftChange}
            onClose={closeEntryModal}
            onDuplicateCurrent={editingOcc ? () => openDuplicateEntry(editingOcc) : undefined}
            onSaveCurrentAsTemplate={
              editingOcc ? () => openSaveEntryAsTemplate(editingOcc) : undefined
            }
            onCreate={async (entry, replaced) => {
              if (replaced.length > 0) {
                await handleChangePlan(entry, replaced);
                return;
              }
              const next = await kagenAdapter.upsertEntry(entry);
              const added = findAddedEntry(data.entries, next.entries);
              await commitData(next);
              if (entry.cancelReminder && runtime?.platform === "android") {
                void runReminderOsSync(true);
              }
              await notifyUnlessShown(
                {
                  tone: "success",
                  title: `${entryLabel(entry)} Added`,
                  message: `${fmtMoney(entry.amountMinor, data.settings.currency, data.settings.wholeUnitsOnly)} on ${entry.date}`,
                  opens: added && { kind: "entry", entryId: added.id, period: entry.date },
                },
                () => added !== undefined && isEntryOnScreen(added.id, "rule"),
              );
            }}
            onUpdateOneTime={async (entry) => {
              const next = await kagenAdapter.upsertEntry(entry);
              await commitData(next);
              if (entry.cancelReminder && runtime?.platform === "android") {
                void runReminderOsSync(true);
              }
              await notifyUnlessShown(
                {
                  tone: "success",
                  title: `${entryLabel(entry)} Updated`,
                  opens: { kind: "entry", entryId: entry.id, period: entry.date },
                },
                () => isEntryOnScreen(entry.id, "rule"),
              );
            }}
            onApplyScopeEdit={async (scope, occ, overridePatch, forwardPatch, detailsOnly) => {
              await handleApplyScopeEdit(scope, occ, overridePatch, forwardPatch, detailsOnly);
              if (
                scope === "forward" &&
                forwardPatch.cancelReminder &&
                runtime?.platform === "android"
              ) {
                void runReminderOsSync(true);
              }
            }}
            onToggleSkip={handleToggleSkip}
            onPayEarly={setPayEarlyTarget}
            onPayLate={menuHandlers.onPayLate}
            onConfirmOnDate={menuHandlers.onConfirmOnDate}
            onPauseRule={handlePauseEntry}
            onPausePeriod={handlePausePeriod}
            onResumeRule={handleResumeEntry}
            onClearOverride={handleResetOverride}
            onDelete={async (entryId) => {
              const deleted = data.entries.find((entry) => entry.id === entryId);
              const next = await kagenAdapter.deleteEntry(entryId);
              await commitData(next);
              notify({
                tone: "info",
                title: deleted ? `${entryLabel(deleted)} Deleted` : "Entry Deleted",
                opens: { kind: "view", view: "entries" },
              });
            }}
            onDeleteSeries={async (seriesId) => {
              const deleted = findLatestVersion(data.entries, seriesId);
              const next = await kagenAdapter.deleteSeries(seriesId);
              await commitData(next);
              notify({
                tone: "info",
                title: deleted ? `${entryLabel(deleted)} Deleted` : "Rule Deleted",
                message: "With every earlier version.",
                opens: { kind: "view", view: "entries" },
              });
            }}
            onSelectHistoryVersion={(entry) => void handleSelectHistoryVersion(entry)}
          />
        )}
      </DialogExit>

      {/* Savings Adjustment Create / Edit Modal */}
      <DialogExit>
        {data && adjModalOpen && (
          <SavingsAdjustmentModal
            key={`${editingAdj ? editingAdj.id : `new-${adjModalNonce}`}-${adjInitialDate ?? ""}`}
            open={adjModalOpen}
            currency={data.settings.currency}
            wholeUnitsOnly={data.settings.wholeUnitsOnly}
            accountId={adjAccountId}
            accountLabel={savingsList.length > 1 ? accountName(adjAccountId) : null}
            savings={savingsByAccount[adjAccountId] ?? null}
            editingAdjustment={editingAdj}
            initialDate={adjInitialDate}
            recoveredDraft={adjRecoveredDraft}
            onDraftChange={handleAdjDraftChange}
            onClose={closeAdjModal}
            onSave={async (adj) => {
              const known = new Set(data.savingsAdjustments.map((item) => item.id));
              const next = await kagenAdapter.upsertSavingsAdjustment(adj);
              const adjustmentId = editingAdj
                ? editingAdj.id
                : next.savingsAdjustments.find((item) => !known.has(item.id))?.id;
              await commitData(next);
              const amount = fmtMoney(
                Math.abs(adj.amountMinor),
                data.settings.currency,
                data.settings.wholeUnitsOnly,
              );
              await notifyUnlessShown(
                {
                  tone: "success",
                  title:
                    adj.mode === "checkpoint"
                      ? `Savings Set to ${adj.amountMinor < 0 ? "−" : ""}${amount}`
                      : `Savings Adjusted by ${adj.amountMinor < 0 ? "−" : "+"}${amount}`,
                  message: `On ${adj.date}.`,
                  opens: adjustmentId ? { kind: "adjustment", adjustmentId } : undefined,
                },
                () => adjustmentId !== undefined && isAdjustmentOnScreen(adjustmentId),
              );
            }}
            onDelete={async (id) => {
              const deleted = data.savingsAdjustments.find((item) => item.id === id);
              const next = await kagenAdapter.deleteSavingsAdjustment(id);
              await commitData(next);
              notify({
                tone: "info",
                title: "Savings Adjustment Deleted",
                message: deleted && `The one on ${deleted.date}.`,
                opens: { kind: "view", view: "accounts" },
              });
            }}
          />
        )}
      </DialogExit>

      {/* Template Create / Edit Modal */}
      <DialogExit>
        {data && tplModalOpen && (
          <TemplateEditorModal
            key={`${tplModalMode}-${tplModalDraft?.id ?? `new-${tplDraftNonce}`}`}
            open={tplModalOpen}
            mode={tplModalMode}
            initialTemplate={tplModalDraft}
            currency={data.settings.currency}
            wholeUnitsOnly={data.settings.wholeUnitsOnly}
            accounts={data.accounts}
            categories={data.categories}
            savingsDirection={data.settings.defaultSavingsDirection}
            recoveredDraft={tplRecoveredDraft}
            onDraftChange={handleTplDraftChange}
            onClose={closeTplModal}
            onSave={async (tpl: Template) => {
              const next = await kagenAdapter.upsertTemplate(tpl);
              await commitData(next);
              if (view === "templates") return;
              notify({
                tone: "success",
                title: `${templateDisplayLabel(tpl, data.categories)} Saved as a Template`,
                opens: { kind: "view", view: "templates" },
              });
            }}
            onDelete={handleDeleteTemplate}
          />
        )}
      </DialogExit>

      {/* Shared What's New & Update Offer Modals (Desktop) */}
      {isDesktop && updater.offerOpen && updater.offerState && (
        <WhatsNewModal
          open
          mode="offer"
          appName={identity.name}
          appIcon={<img src={identity.icon} alt="" className="h-10 w-10 rounded-lg" />}
          repoUrl={KAGEN_REPO_URL}
          currentVersion={runtime?.core_version ?? "0.0.0"}
          releases={updater.offerReleases}
          offer={updater.offerState}
          reducedMotion={readReducedMotion()}
          manageTooltips={false}
          onClose={updater.closeOffer}
          onOpenExternal={(url) => void kagenAdapter.openExternal(url)}
          onInstallUpdate={() => {
            if (updater.snapshot?.phase === "ready") void updater.apply();
            else void updater.download();
          }}
          onCancelDownload={() => void updater.cancel()}
          onRetryUpdate={() => void updater.download()}
        />
      )}

      <DialogExit>
        {isAndroid && androidOfferOpen && androidUpdateState.result?.updateAvailable && (
          <AndroidUpdateSheet
            open
            result={androidUpdateState.result}
            onClose={() => setAndroidOfferOpen(false)}
            onDownloadApk={handleDownloadAndroidApk}
            onOpenReleasePage={() =>
              void kagenAdapter.openExternal(
                androidUpdateState.result?.releaseUrl ?? `${KAGEN_REPO_URL}/releases`,
              )
            }
            onOpenExternal={(url) => void kagenAdapter.openExternal(url)}
          />
        )}
      </DialogExit>

      <DialogExit>
        {accountDialog && data && (
          <AccountDialog
            account={accountDialog.account}
            isMain={accountDialog.account?.id === mainId}
            overdraftMinor={
              accountDialog.account?.id === CHECKING_ID
                ? data.settings.allowedOverdraftMinor
                : (accountDialog.account?.overdraftMinor ?? 0)
            }
            currency={data.settings.currency}
            onSave={async (form) => {
              await saveAccount(form);
              setAccountDialog(null);
            }}
            onClose={() => setAccountDialog(null)}
          />
        )}
      </DialogExit>

      <DialogExit>
        {stopTarget && (
          <StopDialog
            target={stopTarget}
            onStop={(until) => handleStop(stopTarget, until)}
            onClose={() => setStopTarget(null)}
          />
        )}
      </DialogExit>

      <DialogExit>
        {pauseTarget && (
          <PauseDialog
            target={pauseTarget}
            onPause={async (resumeOn) => {
              await pauseEntry(pauseTarget.occ, resumeOn);
              setPauseTarget(null);
            }}
            onClose={() => setPauseTarget(null)}
          />
        )}
      </DialogExit>

      <DialogExit>
        {payEarlyTarget && data && (
          <PayEarlyDialog
            data={data}
            occ={payEarlyTarget}
            onPay={async (payDate, shiftFollowing) => {
              await handlePayEarly(payEarlyTarget, payDate, shiftFollowing);
              setPayEarlyTarget(null);
            }}
            onClose={() => setPayEarlyTarget(null)}
          />
        )}
      </DialogExit>

      <DialogExit>
        {paymentDateTarget && data && (
          <PaymentDateDialog
            target={paymentDateTarget}
            currency={data.settings.currency}
            onSave={async (date, amountMinor) => {
              const { occ, action } = paymentDateTarget;
              if (action === "confirm") await confirmPayment(occ, date, amountMinor);
              else await handlePayLate(occ, date);
              setPaymentDateTarget(null);
            }}
            onClose={() => setPaymentDateTarget(null)}
          />
        )}
      </DialogExit>

      {whatsNewModalMode !== null && (
        <WhatsNewModal
          open
          mode={whatsNewModalMode}
          appName={identity.name}
          appIcon={<img src={identity.icon} alt="" className="h-10 w-10 rounded-lg" />}
          repoUrl={KAGEN_REPO_URL}
          currentVersion={runtime?.core_version ?? "0.0.0"}
          previousVersion={whatsNewModalMode === "post-update" ? postUpdatePreviousVersion : null}
          releases={whatsNewModalMode === "post-update" ? postUpdateReleases : allReleases}
          reducedMotion={readReducedMotion()}
          manageTooltips={false}
          onClose={() => {
            markChangelogSeen();
            setWhatsNewModalMode(null);
          }}
          onOpenHistory={
            whatsNewModalMode === "post-update"
              ? () => {
                  markChangelogSeen();
                  setWhatsNewModalMode("history");
                }
              : undefined
          }
          onOpenExternal={(url) => void kagenAdapter.openExternal(url)}
        />
      )}
    </div>
  );
}

export default function App() {
  if (!isTauriRuntime()) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--kg-page)] p-6 text-center text-[var(--kg-text-1)]">
        <div className="max-w-sm space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-6">
          <img src="/icon.svg" alt="Kagen" className="mx-auto h-12 w-12 rounded-xl" />
          <h1 className="text-lg font-semibold">Open Kagen Desktop</h1>
          <p className="text-xs leading-relaxed text-[var(--kg-text-2)]">
            Kagen runs inside Tauri so it can store your budget safely and sync with Google Drive.
            Launch it with <code className="kg-mono text-[var(--kg-sig-text)]">npm run tauri dev</code>{" "}
            instead of opening the Vite URL directly.
          </p>
        </div>
      </main>
    );
  }

  return (
    <ToastProvider>
      <ContextMenuProvider
        density="comfortable"
        suppressNativeMenu
        allowEditableNativeMenu
        allowDevShiftClick={import.meta.env.DEV}
      >
        <KagenAppInner />
      </ContextMenuProvider>
    </ToastProvider>
  );
}
