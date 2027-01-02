import { useMemo, useRef, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { formatBytes, formatRelativeCheckTime } from "@fuzen/ui/core";
import {
  ColorPickerPopover,
  ComboBox,
  DataLocationRow,
  IconPickerPopover,
  NumberStepper,
  WhatsNewAboutCard,
  type AboutUpdaterProps,
  SegmentedControl,
  ToggleSwitch,
  useContextMenu,
} from "@fuzen/ui/react";
import type { BackdropChoice, BackdropSupport } from "@fuzen/ui/tauri/react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  CloudUpload,
  Download,
  GripVertical,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  canDeleteCategory,
  countCategoryReferences,
  formatCategoryDeleteTooltip,
} from "../categoryHelpers.ts";
import type {
  Category,
  CategoryFamily,
  CategoryType,
  DataLocationInfo,
  KagenData,
  ReminderOsStatus,
  SettingsPatch,
  SpikeInfo,
  StartDayScope,
} from "../types.ts";
import type { SidebarSide } from "../mobileLayout.ts";
import type { ResolvedTheme, ThemePreference } from "../theme.ts";
import type { AndroidUpdateState } from "../androidUpdate.ts";
import { CHECKING_ID, accountName, everydayAccounts } from "../accounts.ts";
import { appIdentity } from "../identity.ts";
import {
  CURRENCY_FORMAT_OPTIONS,
  NUMBER_FORMAT_OPTIONS,
  exactMoneyTooltip,
  fmtMoney,
  resolveCurrencySymbol,
} from "../format.ts";
import {
  CATEGORY_COLOR_PRESETS,
  CATEGORY_ICON_OPTIONS,
  CategoryIcon,
  DEFAULT_CATEGORY_COLORS,
  DEFAULT_NEUTRAL_CATEGORY_COLOR,
  isCategoryColorCleared,
  normalizeCategoryColorForTheme,
  resolveCategoryColor,
  resolveRawCategoryColor,
} from "../icons.tsx";
import { describeDriveSyncState, type DriveSyncState } from "../syncState.ts";
import { currencyOptions } from "../currencies.ts";
import { CATEGORY_TYPE_LABELS, categoryType, categoryTypeChoices } from "../categoryTypes.ts";
import { familyOf } from "../families.ts";
import { FamiliesSection, FamilyButton } from "./FamiliesSection.tsx";
import { InstantAmount, InstantNumber } from "./InstantFields.tsx";
import { WindowTransparencyRow } from "./WindowTransparencyRow.tsx";

interface Props {
  data: KagenData;
  runtime: SpikeInfo;
  themePref: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onChangeTheme: (pref: ThemePreference) => void;
  /** Present only on Android, where a phone in landscape shows the sidebar. */
  landscapeSidebar?: {
    side: SidebarSide;
    onChange: (side: SidebarSide) => void;
  };
  /** Present only on Windows, where the window can show an effect. */
  backdrop?: {
    choice: BackdropChoice;
    support: BackdropSupport;
    onChange: (next: BackdropChoice) => void;
  };
  syncing: boolean;
  connectingDrive: boolean;
  syncState: DriveSyncState;
  lastSyncError: string | null;
  lastSyncedAtMs: number | null;
  osRemindersEnabled: boolean;
  osReminderStatus: ReminderOsStatus | null;
  osPermissionGranted: boolean | null;
  onToggleOsReminders: (enabled: boolean) => void;
  onRequestAndroidNotificationPermission: () => Promise<void>;
  onSendTestNotification: () => Promise<void>;
  onUpdateStartDay: (day: number, scope: StartDayScope) => Promise<void>;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onUpsertCategory: (cat: Category) => Promise<void>;
  onReorderCategories: (ids: string[]) => Promise<void>;
  onDeleteCategory: (cat: Category) => Promise<void>;
  onUpsertFamily: (family: CategoryFamily) => Promise<void>;
  onDeleteFamily: (family: CategoryFamily) => Promise<void>;
  onResetFamilies: () => Promise<void>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: (json: string) => Promise<void>;
  onRunSetup: () => Promise<void>;
  onResetAll: () => Promise<void>;
  updater?: AboutUpdaterProps;
  androidUpdate?: {
    state: AndroidUpdateState;
    onCheckNow: () => void;
    onViewUpdate: () => void;
    onDownloadApk: () => void;
  };
  dataLocation?: {
    info: DataLocationInfo;
    error: string | null;
    onOpenFolder: () => void;
    onMoveData: (toLocal: boolean) => Promise<void>;
  };
  whatsNew?: {
    hasUnseen: boolean;
    autoOpen: boolean;
    onOpenWhatsNew: () => void;
    onToggleAutoOpen: (next: boolean) => void;
  };
}

interface SortableCategoryRowProps {
  cat: Category;
  /** Set while categories take their family's color. */
  families: readonly CategoryFamily[] | null;
  onPickFamily: (cat: Category, family: CategoryFamily) => void;
  onPickType: (cat: Category, type: CategoryType) => void;
  displayColor: string | null;
  isEditing: boolean;
  editDraft: string;
  onStartEdit: (cat: Category) => void;
  onChangeDraft: (next: string) => void;
  onSaveEdit: (cat: Category) => void;
  onCancelEdit: () => void;
  onOpenIconPicker: (cat: Category, anchor: HTMLElement) => void;
  onOpenColorPicker: (cat: Category, anchor: HTMLElement) => void;
  onToggleArchive: (cat: Category) => void;
  canDelete: boolean;
  refCount: number;
  deleteTooltip: string;
  isConfirmingDelete: boolean;
  onRequestDelete: (cat: Category) => void;
  onConfirmDelete: (cat: Category) => void;
  onCancelDelete: () => void;
}

function ColorSwatchDot({ color, size = 14 }: { color: string | null; size?: number }) {
  if (!color) {
    return (
      <span
        aria-hidden="true"
        className="relative inline-block rounded-full border border-[var(--kg-border)] bg-[var(--kg-surface)]"
        style={{ width: size, height: size }}
      >
        <span
          className="absolute top-1/2 left-1/2 block h-[1.5px] w-3 -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-[var(--kg-text-3)]"
        />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-block rounded-full border border-[var(--kg-border)]"
      style={{ width: size, height: size, backgroundColor: color }}
    />
  );
}

function SortableCategoryRow({
  cat,
  families,
  onPickFamily,
  onPickType,
  displayColor,
  isEditing,
  editDraft,
  onStartEdit,
  onChangeDraft,
  onSaveEdit,
  onCancelEdit,
  onOpenIconPicker,
  onOpenColorPicker,
  onToggleArchive,
  canDelete,
  refCount,
  deleteTooltip,
  isConfirmingDelete,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: SortableCategoryRowProps) {
  const { openContextMenu } = useContextMenu();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: cat.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`flex items-center justify-between gap-2 py-2 ${
        isDragging ? "relative z-10 rounded-lg bg-[var(--kg-control)] px-2 shadow-lg" : ""
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          data-tooltip="Drag to Reorder"
          aria-label={`Reorder ${cat.name}`}
          className="kg-focus flex h-8 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] active:cursor-grabbing"
        >
          <GripVertical size={14} />
        </button>

        <button
          type="button"
          data-tooltip="Change Icon"
          aria-label={`Change Icon for ${cat.name}`}
          onClick={(e) => onOpenIconPicker(cat, e.currentTarget)}
          className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
        >
          <CategoryIcon name={cat.icon} size={15} color={displayColor} />
        </button>

        {families ? (
          <FamilyButton
            family={familyOf(cat, families)}
            families={families}
            onPick={(family) => onPickFamily(cat, family)}
            ariaLabel={`Change Family of ${cat.name}`}
          />
        ) : (
          <button
            type="button"
            data-tooltip="Change Color"
            aria-label={`Change Color for ${cat.name}`}
            onClick={(e) => onOpenColorPicker(cat, e.currentTarget)}
            className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] hover:border-[var(--kg-accent)]"
          >
            <ColorSwatchDot color={displayColor} />
          </button>
        )}

        {isEditing ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <input
              type="text"
              autoFocus
              aria-label={`Rename ${cat.name}`}
              value={editDraft}
              onChange={(e) => onChangeDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onSaveEdit(cat);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  onCancelEdit();
                }
              }}
              onBlur={() => onSaveEdit(cat)}
              className="h-8 min-w-0 flex-1 rounded-md border border-[var(--kg-accent)] bg-[var(--kg-control)] px-2 text-xs text-[var(--kg-text-1)] outline-none"
            />
            <button
              type="button"
              data-tooltip="Save Name"
              aria-label="Save Name"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSaveEdit(cat)}
              className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--kg-green)] hover:bg-[var(--kg-control)]"
            >
              <Check size={14} />
            </button>
            <button
              type="button"
              data-tooltip="Cancel Rename"
              aria-label="Cancel Rename"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onCancelEdit}
              className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onStartEdit(cat)}
              data-tooltip="Click to Rename"
              className={`kg-focus block w-full cursor-pointer truncate rounded px-1.5 py-0.5 text-left font-medium hover:bg-[var(--kg-control)] ${
                cat.archived ? "text-[var(--kg-text-3)] line-through" : "text-[var(--kg-text-1)]"
              }`}
            >
              {cat.name}
            </button>
            <button
              type="button"
              data-tooltip="Type of New Entries in This Category"
              aria-label={`Change Default Type of ${cat.name}`}
              aria-haspopup="menu"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                openContextMenu(
                  { x: box.left, y: box.bottom + 4 },
                  categoryTypeChoices(cat).map((type) => ({
                    id: type,
                    label: CATEGORY_TYPE_LABELS[type],
                    checked: type === categoryType(cat),
                    onSelect: () => onPickType(cat, type),
                  })),
                  { ariaLabel: "Default Types" },
                );
              }}
              className="kg-focus inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              <span>{CATEGORY_TYPE_LABELS[categoryType(cat)]}</span>
              <ChevronDown size={11} />
            </button>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {isConfirmingDelete ? (
          <>
            <button
              type="button"
              data-tooltip={deleteTooltip}
              onClick={() => onConfirmDelete(cat)}
              className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-red-soft)] px-2.5 text-xs font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
            >
              {refCount > 0 ? `Move ${refCount} & Delete` : "Delete"}
            </button>
            <button
              type="button"
              onClick={onCancelDelete}
              className="kg-focus h-8 cursor-pointer rounded-md px-2 text-xs text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              Keep
            </button>
          </>
        ) : (
          <>
            {/* A tap on the name renames it too, so narrow screens keep that room for the name. */}
            {!isEditing && (
              <button
                type="button"
                data-tooltip="Rename Category"
                aria-label={`Rename Category ${cat.name}`}
                onClick={() => onStartEdit(cat)}
                className="kg-focus hidden sm:flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                <Pencil size={13} />
              </button>
            )}
            <button
              type="button"
              data-tooltip={cat.archived ? "Unarchive Category" : "Archive Category"}
              aria-label={cat.archived ? "Unarchive Category" : "Archive Category"}
              onClick={() => onToggleArchive(cat)}
              className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              {cat.archived ? <ArchiveRestore size={14} /> : <Archive size={13} />}
            </button>
            {canDelete && (
              <button
                type="button"
                data-tooltip={deleteTooltip}
                aria-label={`Delete Category ${cat.name}`}
                onClick={() => onRequestDelete(cat)}
                className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-red-soft)] hover:text-[var(--kg-red)]"
              >
                <Trash2 size={13} />
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

export function SettingsView({
  data,
  runtime,
  themePref,
  resolvedTheme,
  onChangeTheme,
  landscapeSidebar,
  backdrop,
  syncing,
  connectingDrive,
  syncState,
  lastSyncError,
  lastSyncedAtMs,
  osRemindersEnabled,
  osReminderStatus,
  osPermissionGranted,
  onToggleOsReminders,
  onRequestAndroidNotificationPermission,
  onSendTestNotification,
  onUpdateStartDay,
  onUpdateSettings,
  onUpsertCategory,
  onReorderCategories,
  onDeleteCategory,
  onUpsertFamily,
  onDeleteFamily,
  onResetFamilies,
  onSignIn,
  onSignOut,
  onSyncNow,
  onExportBackup,
  onImportBackup,
  onRunSetup,
  onResetAll,
  updater,
  androidUpdate,
  dataLocation,
  whatsNew,
}: Props) {
  const identity = appIdentity(runtime.is_dev_build);
  const wholeUnitsOnly = data.settings.wholeUnitsOnly;
  // Kept only until Apply, which may recalculate past periods.
  const [startDayDraft, setStartDayDraft] = useState<number | null>(null);
  const startDay = startDayDraft ?? data.settings.defaultStartDay;
  const [startDayScope, setStartDayScope] = useState<StartDayScope>("current_and_future");
  const { currency } = data.settings;
  const currencyChoices = useMemo(() => currencyOptions(currency), [currency]);
  const overdraftLimitMinor = -Math.abs(data.settings.allowedOverdraftMinor);

  // Category creation & editing state
  const [newCatName, setNewCatName] = useState("");
  const [newCatIcon, setNewCatIcon] = useState("sparkles");
  const [newCatColor, setNewCatColor] = useState("");
  // Follows the icon until a family is picked for the new category.
  const [newCatFamilyId, setNewCatFamilyId] = useState<string | null>(null);
  const families = data.settings.colorsByFamily ? data.families : null;
  const newCatFamily = families
    ? familyOf({ icon: newCatIcon, familyId: newCatFamilyId }, families)
    : undefined;
  const [iconPickerState, setIconPickerState] = useState<{
    target: "new" | string;
    anchor: HTMLElement;
  } | null>(null);
  const [colorPickerState, setColorPickerState] = useState<{
    target: "new" | string;
    anchor: HTMLElement;
  } | null>(null);
  const [previewColor, setPreviewColor] = useState<{
    target: "new" | string;
    hex: string;
  } | null>(null);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatDraft, setEditingCatDraft] = useState("");
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const fallbackCatName = data.categories.find((c) => c.id === "other")?.name ?? "Other";

  // With several everyday accounts, the others have their own limit in the Accounts tab.
  const checkingName = everydayAccounts(data.accounts).length > 1 ? accountName(CHECKING_ID) : null;
  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleCategoryDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = data.categories.map((c) => c.id);
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex === -1 || newIndex === -1) return;
    void onReorderCategories(arrayMove(ids, oldIndex, newIndex));
  };

  const addCategory = () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    void onUpsertCategory({
      id: "",
      name: trimmed,
      icon: newCatIcon,
      color: newCatColor,
      familyId: newCatFamilyId,
      sortOrder: data.categories.length,
      archived: false,
      updatedAt: Date.now(),
    });
    setNewCatName("");
    setNewCatColor("");
    setNewCatFamilyId(null);
  };

  const saveCategoryRename = (cat: Category) => {
    if (editingCatId !== cat.id) return;
    const trimmed = editingCatDraft.trim();
    setEditingCatId(null);
    if (!trimmed || trimmed === cat.name) return;
    void onUpsertCategory({ ...cat, name: trimmed });
  };

  const activePickerCategory =
    iconPickerState && iconPickerState.target !== "new"
      ? data.categories.find((c) => c.id === iconPickerState.target) ?? null
      : null;

  const activeColorCategory =
    colorPickerState && colorPickerState.target !== "new"
      ? data.categories.find((c) => c.id === colorPickerState.target) ?? null
      : null;

  const newCatDisplayColor = normalizeCategoryColorForTheme(
    newCatFamily
      ? newCatFamily.color
      : previewColor?.target === "new"
        ? previewColor.hex
        : newCatColor || null,
    resolvedTheme,
  );
  const activeColorRaw = colorPickerState
    ? colorPickerState.target === "new"
      ? previewColor?.target === "new"
        ? previewColor.hex
        : newCatColor || null
      : previewColor?.target === colorPickerState.target
        ? previewColor.hex
        : resolveRawCategoryColor(activeColorCategory)
    : null;
  const activeColorIsCleared = colorPickerState
    ? previewColor?.target === colorPickerState.target
      ? false
      : colorPickerState.target === "new"
        ? !newCatColor
        : isCategoryColorCleared(activeColorCategory)
    : false;
  const activeColorDefault =
    colorPickerState && colorPickerState.target !== "new" && activeColorCategory
      ? DEFAULT_CATEGORY_COLORS[activeColorCategory.id]
      : undefined;

  return (
    <div className="space-y-4 pb-6">
      {/* Appearance */}
      <section
        id="sec-set-appearance"
        className="scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Appearance</h2>
            <p className="text-xs text-[var(--kg-text-3)]">
              {themePref === "auto"
                ? `Follows your device theme (currently ${resolvedTheme === "dark" ? "Dark" : "Light"}). Stored locally on this device.`
                : `Always use ${themePref === "dark" ? "Dark" : "Light"} theme on this device.`}
            </p>
          </div>
          <SegmentedControl
            className="kg-touch-segments"
            ariaLabel="Theme"
            value={themePref}
            onChange={onChangeTheme}
            options={[
              { value: "auto", label: "Auto" },
              { value: "dark", label: "Dark" },
              { value: "light", label: "Light" },
            ]}
          />
        </div>
        {landscapeSidebar && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--kg-border-soft)] pt-3">
            <div>
              <h3 className="text-xs font-medium text-[var(--kg-text-1)]">Landscape Sidebar</h3>
              <p className="text-xs text-[var(--kg-text-3)]">
                Which side of the phone it is on when you rotate it. Stored locally on this device.
              </p>
            </div>
            <SegmentedControl
              className="kg-touch-segments"
              ariaLabel="Landscape Sidebar"
              value={landscapeSidebar.side}
              onChange={landscapeSidebar.onChange}
              options={[
                { value: "left", label: "Left" },
                { value: "right", label: "Right" },
              ]}
            />
          </div>
        )}
        {backdrop && <WindowTransparencyRow {...backdrop} />}
      </section>

      {/* Budget Periods */}
      <section
        id="sec-set-periods"
        className="scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
      >
        <h2 className="text-sm font-semibold">Budget Periods</h2>
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--kg-text-2)]">
              Default Period Start Day (1–28)
            </span>
            <div className="flex flex-wrap gap-2">
              <NumberStepper
                value={startDay}
                min={1}
                max={28}
                ariaLabel="Default Period Start Day"
                onChange={setStartDayDraft}
              />
              <select
                aria-label="Start Day Scope"
                value={startDayScope}
                onChange={(e) => setStartDayScope(e.target.value as StartDayScope)}
                className="h-[30px] min-w-[170px] flex-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              >
                <option value="current_and_future">Current &amp; Future (Recommended)</option>
                <option value="all_periods">All Periods (Retcon Past)</option>
                <option value="next_period_onward">Next Period Onward (Freeze Current)</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  void onUpdateStartDay(startDay, startDayScope).then(() => setStartDayDraft(null))
                }
                className="kg-focus h-[30px] cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                Apply
              </button>
            </div>
            <p className="text-[var(--kg-text-3)]">
              Periods run from day N to next month (N − 1).{" "}
              {startDayScope === "current_and_future"
                ? "Updates current and future periods (and repairs stuck bounds) while keeping past periods with entries frozen."
                : startDayScope === "all_periods"
                ? "Recomputes all past, current, and future periods to day N and migrates starting-balance overrides."
                : "Keeps the current period frozen and applies day N starting next period."}
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="s-currency" className="block font-medium text-[var(--kg-text-2)]">
              Currency
            </label>
            <div className="max-w-64">
              <ComboBox
                id="s-currency"
                options={currencyChoices}
                value={currency}
                onChange={(next) => void onUpdateSettings({ currency: next })}
                clearable={false}
                placeholder="Code, Symbol or Name"
                emptyMessage="No matching currency"
              />
            </div>
            <p className="text-[var(--kg-text-3)]">
              Search by code, symbol or name. Changing it never converts your amounts.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="s-overdraft" className="block font-medium text-[var(--kg-text-2)]">
              Allowed Overdraft{checkingName ? ` for ${checkingName}` : ""} ({currency})
            </label>
            <InstantAmount
              id="s-overdraft"
              savedMinor={-overdraftLimitMinor}
              onSave={(minor) => onUpdateSettings({ allowedOverdraftMinor: -minor })}
              currency={currency}
              wholeUnitsOnly={wholeUnitsOnly}
              className="h-9 w-28 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
            />
            <p className="text-[var(--kg-text-3)]">
              Amber zone runs down to{" "}
              <span
                className="tabular-nums"
                data-tooltip={exactMoneyTooltip(overdraftLimitMinor, currency, wholeUnitsOnly)}
              >
                {fmtMoney(overdraftLimitMinor, currency, wholeUnitsOnly)}
              </span>
              .
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--kg-text-2)]">Renewals Radar</span>
            <div className="flex flex-wrap items-center gap-2 text-[var(--kg-text-3)]">
              <span>Show</span>
              <InstantNumber
                saved={data.settings.renewalsCount}
                onSave={(renewalsCount) => onUpdateSettings({ renewalsCount })}
                min={1}
                max={30}
                ariaLabel="Renewals Count"
              />
              <span>that repeat every</span>
              <InstantNumber
                saved={data.settings.renewalsMinFrequency}
                onSave={(renewalsMinFrequency) => onUpdateSettings({ renewalsMinFrequency })}
                min={2}
                max={24}
                ariaLabel="Minimum Renewal Frequency Months"
              />
              <span>months or more</span>
            </div>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[var(--kg-text-2)]">Currency Display Format</span>
              <span className="rounded bg-[var(--kg-page)] px-2 py-0.5 text-xs font-medium tabular-nums text-[var(--kg-text-1)]">
                Preview:{" "}
                {fmtMoney(1_234_560, data.settings.currency, wholeUnitsOnly, {
                  currencyFormat: data.settings.currencyFormat ?? "symbol_before",
                  numberFormat: data.settings.numberFormat ?? "comma_dot",
                })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="space-y-1">
                <span className="block text-[11px] text-[var(--kg-text-3)]">Symbol Placement</span>
                <div
                  role="group"
                  aria-label="Symbol Placement"
                  className="inline-flex flex-wrap gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5"
                >
                  {CURRENCY_FORMAT_OPTIONS.map((opt) => {
                    const active = (data.settings.currencyFormat ?? "symbol_before") === opt.id;
                    const sym = resolveCurrencySymbol(data.settings.currency);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        data-tooltip={opt.tooltip}
                        onClick={() => void onUpdateSettings({ currencyFormat: opt.id })}
                        className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium tabular-nums ${
                          active
                            ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                            : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                        }`}
                      >
                        {opt.label(sym)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] text-[var(--kg-text-3)]">Number Separators</span>
                <div
                  role="group"
                  aria-label="Number Separators"
                  className="inline-flex flex-wrap gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5"
                >
                  {NUMBER_FORMAT_OPTIONS.map((opt) => {
                    const active = (data.settings.numberFormat ?? "comma_dot") === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        data-tooltip={opt.tooltip}
                        onClick={() => void onUpdateSettings({ numberFormat: opt.id })}
                        className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium tabular-nums ${
                          active
                            ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                            : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <span className="block font-medium text-[var(--kg-text-2)]">
              Default Transfer on Accounts Tab
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label="Default Transfer on Accounts Tab"
                className="inline-flex gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5"
              >
                {(
                  [
                    { id: "deposit", label: "Deposit" },
                    { id: "withdraw", label: "Withdraw" },
                  ] as const
                ).map((opt) => {
                  const active = (data.settings.defaultSavingsDirection ?? "deposit") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => void onUpdateSettings({ defaultSavingsDirection: opt.id })}
                      className={`kg-focus h-8 cursor-pointer rounded-md px-3 text-xs font-medium ${
                        active
                          ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                          : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[var(--kg-text-3)]">
                Whether <strong>Add Entry</strong>, opened from the <strong>Accounts</strong> tab, starts as
                a deposit into the savings account that is open or a withdrawal from it.
              </p>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2.5 sm:col-span-2">
            <input
              type="checkbox"
              checked={wholeUnitsOnly}
              onChange={(e) => void onUpdateSettings({ wholeUnitsOnly: e.target.checked })}
              className="mt-0.5 shrink-0"
            />
            <span className="space-y-0.5">
              <span className="block font-medium text-[var(--kg-text-1)]">
                Round Displayed Amounts
              </span>
              <span className="block text-[var(--kg-text-3)]">
                Rounds displayed amounts to whole numbers across views. Inputs
                still accept decimals, and exact cents stay saved underneath.
              </span>
            </span>
          </label>
        </div>
      </section>

      {/* Cancel Reminder Notifications */}
      <section
        id="sec-set-reminders"
        className="scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell size={16} className="text-[var(--kg-amber)]" />
            <h2 className="text-sm font-semibold">Cancel Reminder Notifications</h2>
          </div>
          {osReminderStatus && (
            <span className="text-xs tabular-nums text-[var(--kg-text-3)]">
              {osReminderStatus.activeCount} active
              {osReminderStatus.dueCount > 0 ? ` · ${osReminderStatus.dueCount} due` : ""}
            </span>
          )}
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2.5 text-xs">
          <input
            type="checkbox"
            checked={osRemindersEnabled}
            onChange={(e) => onToggleOsReminders(e.target.checked)}
            className="mt-0.5 shrink-0"
          />
          <span className="space-y-0.5">
            <span className="block font-medium text-[var(--kg-text-1)]">
              Background OS Notifications
            </span>
            <span className="block text-[var(--kg-text-3)]">
              {runtime.platform === "desktop"
                ? "Registers a silent Windows Task Scheduler check (daily 09:00 and at sign-in) so cancel reminders notify you even when Kagen is closed."
                : "Schedules native Android notifications so cancel reminders fire even when Kagen is closed."}
            </span>
          </span>
        </label>

        {osReminderStatus && (
          <p className="text-xs text-[var(--kg-text-2)]">{osReminderStatus.detail}</p>
        )}

        <div className="flex flex-wrap gap-2 text-xs">
          {runtime.platform === "android" && osPermissionGranted === false && (
            <button
              type="button"
              onClick={() => void onRequestAndroidNotificationPermission()}
              className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-sig-fill)] px-3.5 font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
            >
              Enable Notifications
            </button>
          )}
          <button
            type="button"
            onClick={() => void onSendTestNotification()}
            className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            Send Test Notification
          </button>
        </div>
      </section>

      {/* Google Drive Sync */}
      {(() => {
        const syncDesc = describeDriveSyncState(syncState, lastSyncError);
        const SyncIcon =
          syncDesc.iconKind === "cloud_upload"
            ? CloudUpload
            : syncDesc.iconKind === "cloud_off"
              ? CloudOff
              : Cloud;
        return (
          <section
            id="sec-set-sync"
            className="scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SyncIcon
                  size={16}
                  className={syncDesc.pulse ? "animate-pulse" : ""}
                  style={{ color: syncDesc.colorVar }}
                />
                <h2 className="text-sm font-semibold">Google Drive Sync</h2>
                {syncDesc.settingsPill && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                    style={
                      syncDesc.settingsTone === "red"
                        ? { backgroundColor: "var(--kg-red-soft)", color: "var(--kg-red)" }
                        : { backgroundColor: "var(--kg-amber-soft)", color: "var(--kg-amber)" }
                    }
                  >
                    {syncDesc.settingsPill}
                  </span>
                )}
              </div>
              <span className="text-xs text-[var(--kg-text-3)]">
                {runtime.signed_in
                  ? runtime.user_email ?? "Connected"
                  : "Not Connected"}
              </span>
            </div>

            <p className="text-xs text-[var(--kg-text-3)]">
              Your budget is one private file in Google Drive, which only Kagen can open. Update Kagen
              on every device, since versions up to 0.4 keep syncing a file of their own.
            </p>

            {syncState === "failed" && lastSyncError && (
              <p
                className="rounded-lg border px-3 py-2 text-xs break-words"
                style={{
                  backgroundColor: "var(--kg-red-soft)",
                  borderColor: "var(--kg-red-border)",
                  color: "var(--kg-red)",
                }}
              >
                {lastSyncError}
              </p>
            )}

            {lastSyncedAtMs && (
              <p className="text-xs tabular-nums text-[var(--kg-text-2)]">
                Last synced: {new Date(lastSyncedAtMs).toLocaleTimeString()}
              </p>
            )}

            <div className="flex flex-wrap gap-2 text-xs">
              {runtime.signed_in ? (
                <>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void onSyncNow()}
                    className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
                    <span>{syncDesc.settingsActionLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                  >
                    Sign Out Locally
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={connectingDrive}
                  onClick={() => void onSignIn()}
                  className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-sig-fill)] px-3.5 font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] disabled:opacity-50"
                >
                  {connectingDrive ? "Connecting…" : "Sign In With Google"}
                </button>
              )}
            </div>
          </section>
        );
      })()}

      {/* Categories Manager */}
      <section
        id="sec-set-categories"
        className="scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
      >
        <h2 className="text-sm font-semibold">Categories</h2>

        <ToggleSwitch
          checked={data.settings.colorsByFamily}
          onChange={(next) => {
            setColorPickerState(null);
            void onUpdateSettings({ colorsByFamily: next });
          }}
          label="Color by Family"
          description="Similar categories share one color. Each category's own color comes back when this is off."
        />
        {families && (
          <FamiliesSection
            families={families}
            categories={data.categories}
            onUpsert={onUpsertFamily}
            onDelete={onDeleteFamily}
            onReset={onResetFamilies}
          />
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            data-tooltip="Choose Icon"
            aria-label="Choose Category Icon"
            aria-expanded={iconPickerState?.target === "new"}
            onClick={(e) => {
              const btn = e.currentTarget;
              setColorPickerState(null);
              setPreviewColor(null);
              setIconPickerState((prev) =>
                prev?.target === "new" ? null : { target: "new", anchor: btn },
              );
            }}
            className="kg-focus flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            <CategoryIcon name={newCatIcon} size={16} color={newCatDisplayColor} />
          </button>
          {families ? (
            <FamilyButton
              family={newCatFamily}
              families={families}
              onPick={(family) => setNewCatFamilyId(family.id)}
              ariaLabel="Choose Category Family"
              className="h-9"
            />
          ) : (
            <button
              type="button"
              data-tooltip="Choose Color"
              aria-label="Choose Category Color"
              aria-expanded={colorPickerState?.target === "new"}
              onClick={(e) => {
                const btn = e.currentTarget;
                setIconPickerState(null);
                setPreviewColor(null);
                setColorPickerState((prev) =>
                  prev?.target === "new" ? null : { target: "new", anchor: btn },
                );
              }}
              className="kg-focus flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] hover:border-[var(--kg-accent)]"
            >
              <ColorSwatchDot color={newCatDisplayColor} size={15} />
            </button>
          )}
          <input
            type="text"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCategory();
              }
            }}
            placeholder="New Category Name…"
            className="h-9 min-w-[160px] flex-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
          />
          <button
            type="button"
            onClick={addCategory}
            className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            <Plus size={14} />
            <span>Add Category</span>
          </button>
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleCategoryDragEnd}
        >
          <SortableContext
            items={data.categories.map((c) => c.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="divide-y divide-[var(--kg-border-soft)] text-xs">
              {data.categories.map((cat) => {
                const displayColor =
                  previewColor?.target === cat.id
                    ? normalizeCategoryColorForTheme(previewColor.hex, resolvedTheme)
                    : resolveCategoryColor(cat, resolvedTheme);
                const refs = countCategoryReferences(cat.id, data);
                const deletable = canDeleteCategory(cat, data.categories);
                const deleteTooltip = formatCategoryDeleteTooltip(refs, fallbackCatName);
                return (
                  <SortableCategoryRow
                    key={cat.id}
                    cat={cat}
                    families={families}
                    onPickFamily={(target, family) =>
                      void onUpsertCategory({ ...target, familyId: family.id })
                    }
                    onPickType={(target, type) =>
                      void onUpsertCategory({ ...target, defaultType: type })
                    }
                    displayColor={displayColor}
                    isEditing={editingCatId === cat.id}
                    editDraft={editingCatDraft}
                    onStartEdit={(target) => {
                      setConfirmDeleteCatId(null);
                      setEditingCatId(target.id);
                      setEditingCatDraft(target.name);
                    }}
                    onChangeDraft={setEditingCatDraft}
                    onSaveEdit={saveCategoryRename}
                    onCancelEdit={() => setEditingCatId(null)}
                    onOpenIconPicker={(target, anchor) => {
                      setColorPickerState(null);
                      setPreviewColor(null);
                      setIconPickerState((prev) =>
                        prev?.target === target.id ? null : { target: target.id, anchor },
                      );
                    }}
                    onOpenColorPicker={(target, anchor) => {
                      setIconPickerState(null);
                      setPreviewColor(null);
                      setColorPickerState((prev) =>
                        prev?.target === target.id ? null : { target: target.id, anchor },
                      );
                    }}
                    onToggleArchive={(target) => {
                      setConfirmDeleteCatId(null);
                      void onUpsertCategory({ ...target, archived: !target.archived });
                    }}
                    canDelete={deletable}
                    refCount={refs.total}
                    deleteTooltip={deleteTooltip}
                    isConfirmingDelete={confirmDeleteCatId === cat.id}
                    onRequestDelete={(target) => {
                      setEditingCatId(null);
                      setConfirmDeleteCatId(target.id);
                    }}
                    onConfirmDelete={(target) => {
                      setConfirmDeleteCatId(null);
                      void onDeleteCategory(target);
                    }}
                    onCancelDelete={() => setConfirmDeleteCatId(null)}
                  />
                );
              })}
            </ul>
          </SortableContext>
        </DndContext>

        {iconPickerState && (
          <IconPickerPopover
            anchor={iconPickerState.anchor}
            options={CATEGORY_ICON_OPTIONS}
            value={iconPickerState.target === "new" ? newCatIcon : activePickerCategory?.icon}
            renderIcon={(opt) => <CategoryIcon name={opt.id} size={17} />}
            onSelect={(nextIcon) => {
              if (iconPickerState.target === "new") {
                setNewCatIcon(nextIcon);
              } else if (activePickerCategory) {
                void onUpsertCategory({ ...activePickerCategory, icon: nextIcon });
              }
            }}
            onClose={() => setIconPickerState(null)}
          />
        )}

        {colorPickerState && (
          <ColorPickerPopover
            anchor={colorPickerState.anchor}
            value={activeColorRaw ?? DEFAULT_NEUTRAL_CATEGORY_COLOR}
            presets={CATEGORY_COLOR_PRESETS}
            allowClear
            isCleared={activeColorIsCleared}
            resetValue={activeColorDefault}
            onPreview={(hex) => setPreviewColor({ target: colorPickerState.target, hex })}
            onCommit={(hex) => {
              setPreviewColor(null);
              if (colorPickerState.target === "new") {
                setNewCatColor(hex);
              } else if (activeColorCategory) {
                void onUpsertCategory({ ...activeColorCategory, color: hex });
              }
            }}
            onClear={() => {
              setPreviewColor(null);
              if (colorPickerState.target === "new") {
                setNewCatColor("");
              } else if (activeColorCategory) {
                void onUpsertCategory({ ...activeColorCategory, color: "" });
              }
            }}
            onClose={() => {
              setPreviewColor(null);
              setColorPickerState(null);
            }}
          />
        )}
      </section>

      {/* Manual Backup & Reset */}
      <section
        id="sec-set-backup"
        className="scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
      >
        <h2 className="text-sm font-semibold">Data &amp; Backup</h2>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => void onExportBackup()}
            className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            <Download size={14} />
            <span>Export JSON…</span>
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            <Upload size={14} />
            <span>Import JSON…</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              file.text().then((txt) => void onImportBackup(txt));
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={() => void onRunSetup()}
            data-tooltip="Goes through currency, period, balance and categories. Nothing is deleted."
            className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            <ListChecks size={14} />
            <span>Run Setup Again…</span>
          </button>

          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void onResetAll();
                  setConfirmReset(false);
                }}
                className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-red-soft)] px-3 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="kg-focus h-9 cursor-pointer rounded-lg px-2 text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-red-border)] bg-[var(--kg-red-soft)] px-3 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
            >
              Reset Local Data
            </button>
          )}
        </div>
      </section>

      {/* About */}
      {whatsNew ? (
        <section id="sec-set-about" className="scroll-mt-4 space-y-3">
          {!updater && androidUpdate ? (
            <div className="rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 text-xs">
              <div className="flex items-start gap-3">
                <img src={identity.icon} alt="" className="h-10 w-10 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-[var(--kg-text-1)]">{identity.name} (加減)</h2>
                    <span className="kg-mono rounded-md border border-[var(--kg-border-soft)] bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-2)]">
                      v{runtime.core_version}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px]" role="status">
                    {androidUpdate.state.phase === "checking" && (
                      <>
                        <RefreshCw size={12} className="animate-spin text-[var(--kg-text-2)]" />
                        <span className="text-[var(--kg-text-2)]">Checking GitHub Releases…</span>
                      </>
                    )}
                    {androidUpdate.state.phase === "upToDate" && (() => {
                      const rel = formatRelativeCheckTime(androidUpdate.state.checkedAt);
                      return (
                        <>
                          <CheckCircle2 size={12} className="text-[var(--kg-green)]" />
                          <span className="tabular-nums text-[var(--kg-green)]">
                            {rel ? `Up to date (checked ${rel.toLowerCase()})` : "Up to date"}
                          </span>
                        </>
                      );
                    })()}
                    {androidUpdate.state.phase === "available" && (
                      <>
                        <ArrowUpCircle size={12} className="text-[var(--kg-sig-text)]" />
                        <span className="tabular-nums text-[var(--kg-sig-text)]">
                          v{androidUpdate.state.result?.latestVersion} available
                        </span>
                      </>
                    )}
                    {androidUpdate.state.phase === "failed" && (
                      <>
                        <AlertTriangle size={12} className="text-[var(--kg-amber)]" />
                        <span className="text-[var(--kg-amber)]">Could not check for updates</span>
                      </>
                    )}
                    {androidUpdate.state.phase === "idle" && (() => {
                      const rel = formatRelativeCheckTime(androidUpdate.state.checkedAt);
                      return (
                        <span className="tabular-nums text-[var(--kg-text-3)]">
                          {rel ? `Android · ARM64 · Checked ${rel.toLowerCase()}` : "Android · ARM64"}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="relative inline-flex">
                  <button
                    type="button"
                    onClick={whatsNew.onOpenWhatsNew}
                    data-tooltip="Open Kagen What's New"
                    className="kg-focus inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-xs font-medium text-[var(--kg-text-1)] hover:bg-[var(--kg-control-hover)]"
                  >
                    <Sparkles size={13} />
                    <span>What&apos;s New</span>
                  </button>
                  {whatsNew.hasUnseen && (
                    <span
                      aria-label="Unseen updates"
                      className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--kg-sig-text)]"
                    />
                  )}
                </span>
                <button
                  type="button"
                  disabled={androidUpdate.state.phase === "checking"}
                  onClick={androidUpdate.onCheckNow}
                  className="kg-focus inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-xs font-medium text-[var(--kg-text-1)] hover:bg-[var(--kg-control-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw
                    size={13}
                    className={androidUpdate.state.phase === "checking" ? "animate-spin" : ""}
                  />
                  <span>
                    {androidUpdate.state.phase === "checking" ? "Checking…" : "Check Now"}
                  </span>
                </button>
              </div>

              {androidUpdate.state.phase === "available" && androidUpdate.state.result && (
                <div
                  role="status"
                  className="mt-3 space-y-2.5 rounded-lg border p-3"
                  style={{
                    borderColor: "color-mix(in srgb, var(--kg-sig-fill) 45%, transparent)",
                    backgroundColor: "var(--kg-sig-soft)",
                  }}
                >
                  <div className="flex items-start gap-2">
                    <ArrowUpCircle size={15} className="mt-0.5 shrink-0 text-[var(--kg-sig-text)]" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold tabular-nums text-[var(--kg-text-1)]">
                        Kagen v{androidUpdate.state.result.latestVersion} is available
                      </div>
                      <div className="text-[11px] tabular-nums text-[var(--kg-text-2)]">
                        {[
                          androidUpdate.state.result.sizeBytes &&
                          androidUpdate.state.result.sizeBytes > 0
                            ? formatBytes(androidUpdate.state.result.sizeBytes)
                            : null,
                          "ARM64 APK",
                          androidUpdate.state.result.releaseDate
                            ? `Released ${androidUpdate.state.result.releaseDate}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={androidUpdate.onViewUpdate}
                      className="kg-focus h-8 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 text-xs font-medium text-[var(--kg-text-1)] hover:bg-[var(--kg-control)]"
                    >
                      View Update
                    </button>
                    <button
                      type="button"
                      onClick={androidUpdate.onDownloadApk}
                      className="kg-focus h-8 cursor-pointer rounded-lg bg-[var(--kg-sig-fill)] px-3 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
                    >
                      Download APK
                    </button>
                  </div>
                </div>
              )}

              {androidUpdate.state.phase === "failed" && (
                <div
                  role="alert"
                  className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--kg-amber-border)] bg-[var(--kg-amber-soft)] p-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--kg-text-1)]">
                      Couldn&apos;t reach GitHub
                    </div>
                    <div className="text-[11px] text-[var(--kg-text-2)]">
                      {androidUpdate.state.errorMessage ?? "Check your connection and retry."}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={androidUpdate.onCheckNow}
                    className="kg-focus h-8 shrink-0 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 text-xs font-medium text-[var(--kg-text-1)] hover:bg-[var(--kg-control)]"
                  >
                    Retry
                  </button>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--kg-border-soft)] pt-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--kg-text-1)]">
                    Show What&apos;s New After Updating
                  </div>
                  <div className="text-[11px] text-[var(--kg-text-3)]">
                    Opens release notes on first launch after an update.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={whatsNew.autoOpen}
                  aria-label="Show What's New After Updating"
                  onClick={() => whatsNew.onToggleAutoOpen(!whatsNew.autoOpen)}
                  className={`kg-focus inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-[var(--kg-border)] p-0.5 transition-colors ${
                    whatsNew.autoOpen ? "bg-[var(--kg-sig-fill)] justify-end" : "bg-[var(--kg-control)] justify-start"
                  }`}
                >
                  <span className="h-3.5 w-3.5 rounded-full bg-white" />
                </button>
              </div>
            </div>
          ) : (
            <WhatsNewAboutCard
              appName={`${identity.name} (加減)`}
              appIcon={<img src={identity.icon} alt="" className="h-10 w-10 rounded-lg" />}
              version={runtime.core_version}
              hasUnseen={whatsNew.hasUnseen}
              autoOpen={whatsNew.autoOpen}
              onOpenWhatsNew={whatsNew.onOpenWhatsNew}
              onToggleAutoOpen={whatsNew.onToggleAutoOpen}
              updater={updater}
            />
          )}
          {dataLocation && (
            <DataLocationRow
              state={{
                dataLocation: dataLocation.info.dataLocation,
                canUseLocalData: dataLocation.info.canUseLocalData,
                dataFolder: dataLocation.info.dataFolder,
                otherDataFolder: dataLocation.info.otherDataFolder,
                readOnlyReason: runtime.is_dev_build ? "Every Dev copy on this PC shares this folder." : undefined,
              }}
              error={dataLocation.error}
              onOpenFolder={dataLocation.onOpenFolder}
              onMoveData={dataLocation.onMoveData}
            />
          )}
        </section>
      ) : (
        <section
          id="sec-set-about"
          className="flex scroll-mt-4 flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 text-xs"
        >
          <div>
            <h2 className="text-sm font-semibold">{identity.name} (加減)</h2>
            <p className="text-[var(--kg-text-3)]">
              Everyday budgeting, one period at a time.
            </p>
          </div>
          <div className="kg-mono text-[var(--kg-text-2)]">
            v{runtime.core_version} · {runtime.platform}
          </div>
        </section>
      )}
    </div>
  );
}
