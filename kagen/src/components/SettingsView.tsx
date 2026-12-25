import { useRef, useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Cloud,
  Download,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  Category,
  EntryKind,
  EntrySchedule,
  KagenData,
  SettingsPatch,
  SpikeInfo,
  Template,
} from "../types.ts";
import { fmtMoney, inputToMinor, minorToInput } from "../format.ts";
import { CATEGORY_ICON_KEYS, CategoryIcon } from "../icons.tsx";
import { AmountInput } from "./AmountInput.tsx";

interface Props {
  data: KagenData;
  runtime: SpikeInfo;
  syncing: boolean;
  connectingDrive: boolean;
  lastSyncedAtMs: number | null;
  onUpdateStartDay: (day: number) => Promise<void>;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onUpsertCategory: (cat: Category) => Promise<void>;
  onReorderCategories: (ids: string[]) => Promise<void>;
  onUpsertTemplate: (tpl: Template) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: (json: string) => Promise<void>;
  onResetAll: () => Promise<void>;
}

export function SettingsView({
  data,
  runtime,
  syncing,
  connectingDrive,
  lastSyncedAtMs,
  onUpdateStartDay,
  onUpdateSettings,
  onUpsertCategory,
  onReorderCategories,
  onUpsertTemplate,
  onDeleteTemplate,
  onSignIn,
  onSignOut,
  onSyncNow,
  onExportBackup,
  onImportBackup,
  onResetAll,
}: Props) {
  const [startDay, setStartDay] = useState(String(data.settings.defaultStartDay));
  const [currency, setCurrency] = useState(data.settings.currency);
  const [overdraft, setOverdraft] = useState(
    minorToInput(Math.abs(data.settings.allowedOverdraftMinor)),
  );
  const [renewalsCount, setRenewalsCount] = useState(String(data.settings.renewalsCount));
  const [renewalsMinFreq, setRenewalsMinFreq] = useState(
    String(data.settings.renewalsMinFrequency),
  );

  // Category creation draft
  const [newCatName, setNewCatName] = useState("");
  const [newCatIcon, setNewCatIcon] = useState("sparkles");

  // Template creation draft
  const [newTplName, setNewTplName] = useState("");
  const [newTplAmount, setNewTplAmount] = useState("");
  const [newTplKind, setNewTplKind] = useState<EntryKind>("expense");
  const [newTplSched, setNewTplSched] = useState<EntrySchedule>("one_time");
  const [newTplCat, setNewTplCat] = useState(data.categories[0]?.id ?? "other");

  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const moveCategory = (index: number, delta: number) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= data.categories.length) return;
    const ids = data.categories.map((c) => c.id);
    [ids[index], ids[nextIdx]] = [ids[nextIdx], ids[index]];
    void onReorderCategories(ids);
  };

  return (
    <div className="space-y-4 pb-6">
      {/* Budget & Paycheck Periods */}
      <section className="space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
        <h2 className="text-sm font-semibold">Paycheck Periods &amp; Budget</h2>
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="s-start-day" className="block font-medium text-[var(--kg-text-2)]">
              Default Paycheck Start Day (1–28)
            </label>
            <div className="flex gap-2">
              <input
                id="s-start-day"
                type="number"
                min={1}
                max={28}
                value={startDay}
                onChange={(e) => setStartDay(e.target.value)}
                className="h-9 w-24 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
              <button
                type="button"
                onClick={() => void onUpdateStartDay(Math.min(28, Math.max(1, Number(startDay) || 1)))}
                className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                Apply Safely
              </button>
            </div>
            <p className="text-[var(--kg-text-3)]">
              Past periods with entries stay frozen when you change this day.
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="s-currency" className="block font-medium text-[var(--kg-text-2)]">
              Currency (ISO 4217)
            </label>
            <div className="flex gap-2">
              <input
                id="s-currency"
                type="text"
                maxLength={5}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="h-9 w-24 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm font-mono uppercase text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
              <button
                type="button"
                onClick={() => void onUpdateSettings({ currency })}
                className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                Save
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="s-overdraft" className="block font-medium text-[var(--kg-text-2)]">
              Allowed Overdraft ({data.settings.currency})
            </label>
            <div className="flex gap-2">
              <AmountInput
                id="s-overdraft"
                value={overdraft}
                onChange={setOverdraft}
                allowNegative={false}
                className="h-9 w-28 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    allowedOverdraftMinor: -Math.abs(inputToMinor(overdraft)),
                  })
                }
                className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                Save
              </button>
            </div>
            <p className="text-[var(--kg-text-3)]">
               Amber zone runs down to{" "}
              <span className="tabular-nums">
                {fmtMoney(-Math.abs(inputToMinor(overdraft)), data.settings.currency)}
              </span>
              .
            </p>
          </div>

          <div className="space-y-1">
            <span className="block font-medium text-[var(--kg-text-2)]">Renewals Radar</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={1}
                max={30}
                aria-label="Renewals Count"
                value={renewalsCount}
                onChange={(e) => setRenewalsCount(e.target.value)}
                className="h-9 w-16 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs tabular-nums text-[var(--kg-text-1)] outline-none"
              />
              <span className="text-[var(--kg-text-3)]">items · min</span>
              <input
                type="number"
                min={2}
                max={24}
                aria-label="Minimum Renewal Frequency Months"
                value={renewalsMinFreq}
                onChange={(e) => setRenewalsMinFreq(e.target.value)}
                className="h-9 w-16 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs tabular-nums text-[var(--kg-text-1)] outline-none"
              />
              <span className="text-[var(--kg-text-3)]">mo</span>
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    renewalsCount: Number(renewalsCount) || 6,
                    renewalsMinFrequency: Number(renewalsMinFreq) || 2,
                  })
                }
                className="kg-focus h-9 cursor-pointer rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Google Drive Sync */}
      <section className="space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud
              size={16}
              className={runtime.signed_in ? "text-[var(--kg-green)]" : "text-[var(--kg-text-3)]"}
            />
            <h2 className="text-sm font-semibold">Google Drive Sync</h2>
          </div>
          <span className="text-xs text-[var(--kg-text-3)]">
            {runtime.signed_in
              ? runtime.user_email ?? "Connected"
              : "Not Connected"}
          </span>
        </div>

        <p className="text-xs text-[var(--kg-text-3)]">
          Syncs strictly with <code className="kg-mono text-[var(--kg-text-2)]">kagen-data.json</code>{" "}
          in your Google Drive app data folder. Legacy Budget App files are never touched.
        </p>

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
                <span>{syncing ? "Syncing…" : "Sync Now"}</span>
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

      {/* Categories Manager */}
      <section className="space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
        <h2 className="text-sm font-semibold">Categories</h2>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="New Category Name…"
            className="h-9 min-w-[160px] flex-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
          />
          <select
            value={newCatIcon}
            onChange={(e) => setNewCatIcon(e.target.value)}
            aria-label="Category Icon"
            className="h-9 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-[var(--kg-text-1)] outline-none"
          >
            {CATEGORY_ICON_KEYS.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const trimmed = newCatName.trim();
              if (!trimmed) return;
              void onUpsertCategory({
                id: "",
                name: trimmed,
                icon: newCatIcon,
                sortOrder: data.categories.length,
                archived: false,
                updatedAt: Date.now(),
              });
              setNewCatName("");
            }}
            className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            <Plus size={14} />
            <span>Add Category</span>
          </button>
        </div>

        <ul className="divide-y divide-[var(--kg-border-soft)] text-xs">
          {data.categories.map((cat, idx) => (
            <li key={cat.id} className="flex items-center justify-between gap-2 py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <CategoryIcon name={cat.icon} size={15} className="text-[var(--kg-text-2)]" />
                <span
                  className={`truncate font-medium ${
                    cat.archived ? "text-[var(--kg-text-3)] line-through" : "text-[var(--kg-text-1)]"
                  }`}
                >
                  {cat.name}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-tooltip="Move Up"
                  aria-label="Move Up"
                  disabled={idx === 0}
                  onClick={() => moveCategory(idx, -1)}
                  className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] disabled:opacity-30"
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  data-tooltip="Move Down"
                  aria-label="Move Down"
                  disabled={idx === data.categories.length - 1}
                  onClick={() => moveCategory(idx, 1)}
                  className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] disabled:opacity-30"
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  type="button"
                  data-tooltip={cat.archived ? "Unarchive Category" : "Archive Category"}
                  aria-label={cat.archived ? "Unarchive" : "Archive"}
                  onClick={() => void onUpsertCategory({ ...cat, archived: !cat.archived })}
                  className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                >
                  <Archive size={13} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Templates Manager */}
      <section className="space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
        <h2 className="text-sm font-semibold">Entry Templates</h2>
        <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
          <input
            type="text"
            value={newTplName}
            onChange={(e) => setNewTplName(e.target.value)}
            placeholder="Template Name (e.g. Lidl Shop)"
            className="h-9 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none"
          />
          <AmountInput
            value={newTplAmount}
            onChange={setNewTplAmount}
            allowNegative={false}
            ariaLabel={`Template Amount (${data.settings.currency})`}
            placeholder={`Amount (${data.settings.currency})`}
            className="h-9 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 tabular-nums text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
          />
          <div className="flex gap-2">
            <select
              value={newTplKind}
              onChange={(e) => setNewTplKind(e.target.value as EntryKind)}
              className="h-9 flex-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-[var(--kg-text-1)] outline-none"
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
            <select
              value={newTplSched}
              onChange={(e) => setNewTplSched(e.target.value as EntrySchedule)}
              className="h-9 flex-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-[var(--kg-text-1)] outline-none"
            >
              <option value="one_time">One-Time</option>
              <option value="recurring">Recurring</option>
              <option value="instalment">Instalment</option>
            </select>
          </div>
          <div className="flex gap-2">
            <select
              value={newTplCat}
              onChange={(e) => setNewTplCat(e.target.value)}
              className="h-9 flex-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-[var(--kg-text-1)] outline-none"
            >
              {data.categories
                .filter((c) => !c.archived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const name = newTplName.trim();
                const amountMinor = inputToMinor(newTplAmount);
                if (!name || amountMinor <= 0) return;
                void onUpsertTemplate({
                  id: "",
                  kind: newTplKind,
                  schedule: newTplSched,
                  name,
                  categoryId: newTplCat,
                  amountMinor,
                  frequencyMonths: newTplSched === "recurring" ? 1 : null,
                  totalMonths: newTplSched === "instalment" ? 4 : null,
                  updatedAt: Date.now(),
                });
                setNewTplName("");
                setNewTplAmount("");
              }}
              className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
            >
              <Plus size={14} />
              <span>Add</span>
            </button>
          </div>
        </div>

        {data.templates.length === 0 ? (
          <p className="text-xs text-[var(--kg-text-3)]">
            No templates yet. Add reusable presets to fill Quick-Add faster.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--kg-border-soft)] text-xs">
            {data.templates.map((tpl) => (
              <li key={tpl.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--kg-text-1)]">{tpl.name}</div>
                  <div className="text-[var(--kg-text-3)] tabular-nums">
                    {fmtMoney(tpl.amountMinor, data.settings.currency)} · {tpl.kind} ·{" "}
                    {tpl.schedule.replace("_", "-")}
                  </div>
                </div>
                <button
                  type="button"
                  data-tooltip="Delete Template"
                  aria-label="Delete Template"
                  onClick={() => void onDeleteTemplate(tpl.id)}
                  className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[var(--kg-red)] hover:bg-[#fb2c3620]"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Manual Backup & Reset */}
      <section className="space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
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

          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void onResetAll();
                  setConfirmReset(false);
                }}
                className="kg-focus h-9 cursor-pointer rounded-lg bg-[#fb2c3633] px-3 font-medium text-[var(--kg-red)] hover:bg-[#fb2c364d]"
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
              className="kg-focus h-9 cursor-pointer rounded-lg border border-[#ff64674d] bg-[#fb2c3620] px-3 font-medium text-[var(--kg-red)] hover:bg-[#fb2c3633]"
            >
              Reset Local Data
            </button>
          )}
        </div>
      </section>

      {/* About */}
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 text-xs">
        <div>
          <h2 className="text-sm font-semibold">Kagen (加減)</h2>
          <p className="text-[var(--kg-text-3)]">
            Everyday budgeting, one paycheck at a time.
          </p>
        </div>
        <div className="kg-mono text-[var(--kg-text-2)]">
          v{runtime.core_version} · {runtime.platform}
        </div>
      </section>
    </div>
  );
}
