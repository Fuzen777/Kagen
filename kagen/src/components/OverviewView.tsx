import { useMemo, useState } from "react";
import { formatRelativeCheckTime } from "@fuzen/ui";
import { useTouchContextMenu } from "../touchContextMenu.ts";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  ChevronRight,
  Pencil,
  PiggyBank,
  Plus,
} from "lucide-react";
import type {
  CancelReminderView,
  Category,
  OccurrenceView,
  PeriodSummary,
  RadarView,
  SnoozeMode,
} from "../types.ts";
import { balanceTone, exactMoneyTooltip, fmtMoney } from "../format.ts";
import {
  computeBudgetUsage,
  computeOverviewBreakdowns,
  groupCategoryExpenses,
  groupRadarInstalments,
} from "../overviewHelpers.ts";
import { formatReminderCountdown } from "../reminderHelpers.ts";
import {
  CategoryIcon,
  resolveCategoryColor,
} from "../icons.tsx";
import { buildEntryContextMenu, type EntryContextMenuHandlers } from "../entryContextMenu.tsx";
import { BalanceCurve } from "./BalanceCurve.tsx";
import { PausedBadge } from "./PausedBadge.tsx";
import { RollingMoney } from "./RollingMoney.tsx";
import { StartingBalanceEditor } from "./StartingBalanceEditor.tsx";

interface Props {
  summary: PeriodSummary;
  radar: RadarView;
  nextPeriodId: string;
  categories: Category[];
  currency: string;
  wholeUnitsOnly?: boolean;
  checkinDismissed: boolean;
  onConfirmStartingBalance: (minor: number) => void;
  onResetStartingBalance: () => void;
  onDismissCheckin: () => void;
  onOpenAdd: () => void;
  onOpenSavings: () => void;
  onViewCategoryInEntries: (categoryId: string) => void;
  onEditOccurrence: (occ: OccurrenceView) => void;
  onMarkReminderCancelled: (rem: CancelReminderView) => void;
  onSnoozeReminder: (rem: CancelReminderView, mode: SnoozeMode) => void;
  onDismissReminder: (rem: CancelReminderView) => void;
  onEditReminderEntry: (rem: CancelReminderView) => void;
  menuHandlers: EntryContextMenuHandlers;
}

type RadarSegment = "upcoming" | "renewals" | "instalments" | "recent" | "reminders";

const RECENT_ROWS = 8;

export function OverviewView({
  summary,
  radar,
  nextPeriodId,
  categories,
  currency,
  wholeUnitsOnly = false,
  checkinDismissed,
  onConfirmStartingBalance,
  onResetStartingBalance,
  onDismissCheckin,
  onOpenAdd,
  onOpenSavings,
  onViewCategoryInEntries,
  onEditOccurrence,
  onMarkReminderCancelled,
  onSnoozeReminder,
  onDismissReminder,
  onEditReminderEntry,
  menuHandlers,
}: Props) {
  const { getTriggerProps } = useTouchContextMenu();
  const [radarSeg, setRadarSeg] = useState<RadarSegment>("upcoming");
  const [recentRows, setRecentRows] = useState(RECENT_ROWS);
  const [editingStart, setEditingStart] = useState(false);
  const [editingHeroStart, setEditingHeroStart] = useState(false);
  const [expandedCats, setExpandedCats] = useState<Set<string>>(() => new Set());
  const [expandedTitleGroups, setExpandedTitleGroups] = useState<Set<string>>(
    () => new Set(),
  );
  const [incomeOpen, setIncomeOpen] = useState(false);
  const [commitmentsOpen, setCommitmentsOpen] = useState(false);

  // Another period starts folded again. The view itself stays, so its totals can roll from one period to the next.
  const [shownPeriodId, setShownPeriodId] = useState(summary.periodId);
  if (shownPeriodId !== summary.periodId) {
    setShownPeriodId(summary.periodId);
    setRadarSeg("upcoming");
    setRecentRows(RECENT_ROWS);
    setEditingStart(false);
    setEditingHeroStart(false);
    setExpandedCats(new Set());
    setExpandedTitleGroups(new Set());
    setIncomeOpen(false);
    setCommitmentsOpen(false);
  }

  const breakdowns = useMemo(
    () => computeOverviewBreakdowns(summary.entries),
    [summary.entries],
  );

  const toggleExpandedCat = (catId: string) => {
    setExpandedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const toggleExpandedTitleGroup = (groupKey: string) => {
    setExpandedTitleGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };
  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const dueReminders = useMemo(
    () => radar.reminders.filter((r) => r.isDue),
    [radar.reminders],
  );
  const effectiveRadarSeg: RadarSegment =
    radarSeg === "reminders" && radar.reminders.length === 0 ? "upcoming" : radarSeg;

  const tone = balanceTone(summary.safeToSpendMinor, summary.overdraftLimitMinor);
  const usage = computeBudgetUsage(summary);
  const usageColor =
    usage.tone === "red"
      ? "var(--kg-red)"
      : usage.tone === "amber"
        ? "var(--kg-amber)"
        : "var(--kg-sig-fill)";
  const usageTextColor =
    usage.tone === "red"
      ? "var(--kg-red)"
      : usage.tone === "amber"
        ? "var(--kg-amber)"
        : "var(--kg-text-2)";
  const showCheckin =
    summary.status === "current" &&
    !summary.startingBalanceConfirmed &&
    !checkinDismissed;

  const isEmpty =
    summary.entries.length === 0 &&
    summary.startingBalanceMinor === 0 &&
    !summary.startingBalanceOverridden;
  const maxCat = Math.max(1, ...summary.categories.map((c) => c.amountMinor));

  const instalmentGroups = useMemo(
    () =>
      groupRadarInstalments(radar.endingInstalments, summary.periodId, nextPeriodId),
    [radar.endingInstalments, summary.periodId, nextPeriodId],
  );

  const radarItems =
    effectiveRadarSeg === "upcoming"
      ? radar.upcoming
      : effectiveRadarSeg === "renewals"
        ? radar.renewals
        : effectiveRadarSeg === "recent"
          ? radar.recent
          : radar.endingInstalments;

  const renderRadarOccurrenceRow = (item: OccurrenceView, changedAt?: number) => {
    const cat = catMap[item.categoryId];
    return (
      <li key={`${item.entryId}-${item.date}`}>
        <button
          type="button"
          {...getTriggerProps({
            onTap: () => onEditOccurrence(item),
            getItems: () => buildEntryContextMenu(item, menuHandlers),
          })}
          className="kg-focus kg-long-press-target flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <CategoryIcon
              name={cat?.icon ?? "sparkles"}
              color={resolveCategoryColor(cat)}
              size={15}
              className="shrink-0 text-[var(--kg-text-2)]"
            />
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium text-[var(--kg-text-1)]">
                  {item.name}
                </span>
                {item.subtitle && (
                  <span className="truncate text-[var(--kg-text-3)]">
                    · {item.subtitle}
                  </span>
                )}
                {changedAt !== undefined && item.paused && <PausedBadge resumesOn={item.resumesOn} />}
                {changedAt !== undefined && item.skipped && (
                  <span className="shrink-0 rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--kg-text-2)]">
                    Skipped
                  </span>
                )}
              </div>
              <div className="text-[var(--kg-text-3)] tabular-nums">
                {item.date}
                {changedAt
                  ? ` · Changed ${formatRelativeCheckTime(new Date(changedAt).toISOString())?.toLowerCase()}`
                  : ""}
                {effectiveRadarSeg === "renewals" && item.frequencyMonths
                  ? ` · Every ${item.frequencyMonths} mo`
                  : ""}
                {effectiveRadarSeg === "instalments" && item.instalmentIndex && item.totalMonths
                  ? ` · ${item.instalmentIndex}/${item.totalMonths}`
                  : ""}
              </div>
            </div>
          </div>
          <span
            className={`shrink-0 font-semibold tabular-nums ${
              item.kind === "income"
                ? "text-[var(--kg-green)]"
                : item.kind === "expense"
                  ? "text-[var(--kg-text-1)]"
                  : ""
            }`}
            style={
              item.kind === "savings_deposit" ||
              item.kind === "savings_withdrawal"
                ? { color: "var(--kg-sig-text)" }
                : undefined
            }
            data-tooltip={exactMoneyTooltip(item.amountMinor, currency, wholeUnitsOnly)}
          >
            {item.kind === "income" || item.kind === "savings_withdrawal"
              ? "+"
              : "−"}
            {fmtMoney(item.amountMinor, currency, wholeUnitsOnly)}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {dueReminders.length > 0 && (
        <div className="space-y-2">
          {dueReminders.map((rem) => {
            const label = rem.subtitle ? `${rem.name} · ${rem.subtitle}` : rem.name;
            return (
              <div
                key={`due-${rem.entryId}`}
                className="space-y-2.5 rounded-xl border bg-[var(--kg-surface)] p-3.5 text-xs"
                style={{ borderColor: "var(--kg-amber-border)" }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: "var(--kg-amber-soft)",
                          color: "var(--kg-amber)",
                        }}
                      >
                        <Bell size={11} />
                        <span>Cancel Reminder</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onEditReminderEntry(rem)}
                        className="kg-focus cursor-pointer font-semibold text-[var(--kg-text-1)] hover:underline"
                      >
                        {label}
                      </button>
                      <span
                        className="tabular-nums text-[var(--kg-text-3)]"
                        data-tooltip={exactMoneyTooltip(rem.amountMinor, currency, wholeUnitsOnly)}
                      >
                        {fmtMoney(rem.amountMinor, currency, wholeUnitsOnly)}
                      </span>
                    </div>
                    <p className="text-[var(--kg-text-2)]">
                      {formatReminderCountdown(rem.daysUntilRenewal)}{" "}
                      <span className="tabular-nums">({rem.renewalDate})</span>
                      {rem.note ? ` — ${rem.note}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onMarkReminderCancelled(rem)}
                    className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-sig-fill)] px-3 font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
                  >
                    Mark Cancelled
                  </button>
                  <button
                    type="button"
                    onClick={() => onSnoozeReminder(rem, { type: "days", days: 1 })}
                    className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                  >
                    +1d
                  </button>
                  <button
                    type="button"
                    onClick={() => onSnoozeReminder(rem, { type: "days", days: 2 })}
                    className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                  >
                    +2d
                  </button>
                  <button
                    type="button"
                    onClick={() => onSnoozeReminder(rem, { type: "next_renewal" })}
                    className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                  >
                    Next Renewal
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissReminder(rem)}
                    className="kg-focus h-8 cursor-pointer rounded-md px-2.5 font-medium text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                  >
                    Keep Sub
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {showCheckin &&
        (editingStart ? (
          <div className="rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-2">
            <StartingBalanceEditor
              key={`checkin-${summary.periodId}-${summary.startingBalanceMinor}`}
              suggestedMinor={summary.suggestedStartingBalanceMinor}
              currentMinor={summary.startingBalanceMinor}
              overridden={summary.startingBalanceOverridden}
              currency={currency}
              wholeUnitsOnly={wholeUnitsOnly}
              onSave={(minor) => {
                onConfirmStartingBalance(minor);
                setEditingStart(false);
              }}
              onResetAuto={() => {
                onResetStartingBalance();
                setEditingStart(false);
              }}
              onCancel={() => setEditingStart(false)}
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-3 text-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertTriangle size={15} className="shrink-0 text-[var(--kg-amber)]" />
              <span className="text-[var(--kg-text-1)]">
                New period check-in: confirm starting balance{" "}
                <strong
                  className="font-semibold tabular-nums"
                  data-tooltip={exactMoneyTooltip(summary.suggestedStartingBalanceMinor, currency, wholeUnitsOnly)}
                >
                  {fmtMoney(summary.suggestedStartingBalanceMinor, currency, wholeUnitsOnly)}
                </strong>
                ?
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onConfirmStartingBalance(summary.suggestedStartingBalanceMinor)}
                className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setEditingStart(true)}
                className="kg-focus h-8 cursor-pointer rounded-md px-2.5 font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                Adjust…
              </button>
              <button
                type="button"
                onClick={onDismissCheckin}
                className="kg-focus h-8 cursor-pointer rounded-md px-2 font-medium text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
              >
                Dismiss
              </button>
            </div>
          </div>
        ))}

      {/* Hero Safe to Spend + Balance Curve */}
      <section
        id="sec-ov-safe"
        className="scroll-mt-4 space-y-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--kg-text-3)]">Safe to Spend</span>
              <span
                className="rounded px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: tone.bgColor, color: tone.color }}
              >
                {tone.label}
              </span>
            </div>
            <div
              className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl"
              style={{ color: tone.color }}
            >
              <RollingMoney
                minor={summary.safeToSpendMinor}
                currency={currency}
                wholeUnitsOnly={wholeUnitsOnly}
              />
            </div>
            <p className="text-xs text-[var(--kg-text-2)] tabular-nums">
              As of Today:{" "}
              <RollingMoney
                minor={summary.asOfTodayMinor}
                currency={currency}
                wholeUnitsOnly={wholeUnitsOnly}
                className="font-medium text-[var(--kg-text-1)]"
              />
              <span className="text-[var(--kg-text-3)]">
                {" "}
                · Overdraft Limit{" "}
                <span data-tooltip={exactMoneyTooltip(summary.overdraftLimitMinor, currency, wholeUnitsOnly)}>
                  {fmtMoney(summary.overdraftLimitMinor, currency, wholeUnitsOnly)}
                </span>
              </span>
            </p>
          </div>

          <div className="flex gap-5 text-right text-xs tabular-nums">
            <button
              type="button"
              onClick={() => setEditingHeroStart((v) => !v)}
              data-tooltip="Edit Starting Balance"
              aria-expanded={editingHeroStart}
              className={`kg-focus group -my-1 -ml-2 cursor-pointer rounded-lg px-2 py-1 text-right transition hover:bg-[var(--kg-control)] ${
                editingHeroStart ? "bg-[var(--kg-control)]" : ""
              }`}
            >
              <div className="flex items-center justify-end gap-1 text-[var(--kg-text-3)]">
                {summary.startingBalanceOverridden &&
                  summary.startingBalanceAdjustmentMinor !== 0 && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--kg-amber)]"
                      aria-hidden="true"
                    />
                  )}
                <span>Start</span>
                <Pencil
                  size={10}
                  className="opacity-50 transition group-hover:opacity-100"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-0.5 font-medium text-[var(--kg-text-1)]">
                <RollingMoney
                  minor={summary.startingBalanceMinor}
                  currency={currency}
                  wholeUnitsOnly={wholeUnitsOnly}
                />
              </div>
            </button>
            <div>
              <div className="text-[var(--kg-text-3)]">Income</div>
              <div className="mt-0.5 font-medium text-[var(--kg-green)]">
                <RollingMoney
                  minor={summary.totalIncomeMinor}
                  currency={currency}
                  wholeUnitsOnly={wholeUnitsOnly}
                />
              </div>
            </div>
            <div>
              <div className="text-[var(--kg-text-3)]">Planned</div>
              <div className="mt-0.5 font-medium text-[var(--kg-text-1)]">
                <RollingMoney
                  minor={summary.totalPlannedExpensesMinor}
                  currency={currency}
                  wholeUnitsOnly={wholeUnitsOnly}
                />
              </div>
            </div>
            {(summary.totalSavingsDepositsMinor > 0 || summary.totalSavingsWithdrawalsMinor > 0) && (
              <div>
                <div className="text-[var(--kg-text-3)]">
                  {summary.totalSavingsWithdrawalsMinor === 0
                    ? "To Savings"
                    : summary.totalSavingsDepositsMinor === 0
                      ? "From Savings"
                      : "Savings Net"}
                </div>
                <div className="mt-0.5 font-medium" style={{ color: "var(--kg-sig-text)" }}>
                  <RollingMoney
                    minor={summary.netSavingsMinor}
                    currency={currency}
                    wholeUnitsOnly={wholeUnitsOnly}
                    signed
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {editingHeroStart && (
          <StartingBalanceEditor
            key={`hero-${summary.periodId}-${summary.startingBalanceMinor}`}
            suggestedMinor={summary.suggestedStartingBalanceMinor}
            currentMinor={summary.startingBalanceMinor}
            overridden={summary.startingBalanceOverridden}
            currency={currency}
            wholeUnitsOnly={wholeUnitsOnly}
            onSave={(minor) => {
              onConfirmStartingBalance(minor);
              setEditingHeroStart(false);
            }}
            onResetAuto={() => {
              onResetStartingBalance();
              setEditingHeroStart(false);
            }}
            onCancel={() => setEditingHeroStart(false)}
          />
        )}

        {!isEmpty && (
          <div
            className="space-y-1.5"
            data-tooltip={`${fmtMoney(usage.outflowsMinor, currency, wholeUnitsOnly)} committed of ${fmtMoney(usage.availableMinor, currency, wholeUnitsOnly)} available`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-[var(--kg-text-3)]">Budget Used</span>
              <span
                className="font-medium tabular-nums"
                style={{ color: usageTextColor }}
              >
                {usage.label}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--kg-border)]">
              <div
                className="h-full rounded-full transition-[width] duration-200 ease-out motion-reduce:transition-none"
                style={{
                  width: `${usage.barPct}%`,
                  backgroundColor: usageColor,
                }}
              />
            </div>
          </div>
        )}

        {isEmpty ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-[var(--kg-border)] bg-[var(--kg-page)] px-4 py-8 text-center">
            <p className="text-xs text-[var(--kg-text-3)]">
              No entries logged for {summary.label} yet. Add an income or expense to plot your
              balance curve.
            </p>
            <button
              type="button"
              onClick={onOpenAdd}
              className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
            >
              <Plus size={14} />
              <span>Add First Entry</span>
            </button>
          </div>
        ) : (
          <div id="sec-ov-curve" className="scroll-mt-4">
            <BalanceCurve
              key={summary.periodId}
              points={summary.balanceCurve}
              overdraftLimitMinor={summary.overdraftLimitMinor}
              currency={currency}
              wholeUnitsOnly={wholeUnitsOnly}
              suggestedStartingBalanceMinor={summary.suggestedStartingBalanceMinor}
              startingBalanceAdjustmentMinor={summary.startingBalanceAdjustmentMinor}
              firstEntryDayIndex={summary.firstEntryDayIndex}
            />
          </div>
        )}

        {/* Clickable Savings Pool Glance Pill */}
        <button
          type="button"
          onClick={onOpenSavings}
          className="kg-focus flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs transition hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
          style={
            summary.savingsPoolNegative
              ? {
                  backgroundColor: "var(--kg-red-soft)",
                  borderColor: "var(--kg-red-border)",
                }
              : {
                  backgroundColor: "var(--kg-page)",
                  borderColor: "var(--kg-border)",
                }
          }
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <PiggyBank
              size={15}
              className="shrink-0"
              style={{
                color: summary.savingsPoolNegative
                  ? "var(--kg-red)"
                  : "var(--kg-sig-text)",
              }}
            />
            <span className="font-medium text-[var(--kg-text-1)]">Savings Pool</span>
            <span
              className="font-semibold tabular-nums"
              style={{
                color: summary.savingsPoolNegative
                  ? "var(--kg-red)"
                  : "var(--kg-sig-text)",
              }}
            >
              <RollingMoney
                minor={summary.savingsPoolAsOfPeriodMinor}
                currency={currency}
                wholeUnitsOnly={wholeUnitsOnly}
              />
            </span>
            {summary.savingsPoolNegative && (
              <span
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--kg-surface)",
                  color: "var(--kg-red)",
                }}
              >
                {summary.savingsPoolAsOfPeriodMinor < 0 ? "Negative Pool" : "Dips Below 0"}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 tabular-nums">
            <span className="hidden text-[var(--kg-text-2)] sm:inline">
              {summary.netSavingsMinor > 0
                ? `+${fmtMoney(summary.netSavingsMinor, currency, wholeUnitsOnly)} saved`
                : summary.netSavingsMinor < 0
                  ? `−${fmtMoney(Math.abs(summary.netSavingsMinor), currency, wholeUnitsOnly)} drawn`
                  : "No transfers this period"}
            </span>
            <ChevronRight size={14} className="text-[var(--kg-text-3)]" />
          </div>
        </button>
      </section>

      {/* Bento Row: Categories + Radar */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Category Breakdown */}
        <section
          id="sec-ov-categories"
          className="min-w-0 scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Category Breakdown</h2>
            <span className="text-xs text-[var(--kg-text-3)]">Vs Prior Period</span>
          </div>

          {summary.categories.length === 0 ? (
            <p className="py-4 text-xs text-[var(--kg-text-3)]">
              Category totals and period comparisons appear once you log expenses.
            </p>
          ) : (
            <div className="space-y-3">
              {summary.categories.map((cat) => {
                const barColor = resolveCategoryColor(catMap[cat.categoryId]);
                const barWidth = Math.max(4, Math.round((cat.amountMinor / maxCat) * 100));
                const delta = cat.deltaPct;
                const deltaLabel =
                  delta === null
                    ? "New"
                    : Math.abs(delta) < 0.1
                    ? "Same"
                    : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)}%`;
                const deltaColor =
                  delta === null
                    ? "var(--kg-text-3)"
                    : delta > 0.1
                    ? "var(--kg-red)"
                    : delta < -0.1
                    ? "var(--kg-green)"
                    : "var(--kg-text-3)";

                const isExpanded = expandedCats.has(cat.categoryId);
                const titleGroups = isExpanded
                  ? groupCategoryExpenses(summary.entries, cat.categoryId)
                  : [];

                return (
                  <div key={cat.categoryId} className="min-w-0 space-y-1.5">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpandedCat(cat.categoryId)}
                      className="kg-focus group w-full cursor-pointer space-y-1.5 rounded-lg p-1 -m-1 text-left transition hover:bg-[var(--kg-control)]"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <ChevronRight
                            size={14}
                            className={`shrink-0 text-[var(--kg-text-3)] transition-transform duration-150 ${
                              isExpanded ? "rotate-90" : ""
                            }`}
                          />
                          <CategoryIcon
                            name={cat.icon}
                            size={15}
                            color={barColor}
                            className="shrink-0 text-[var(--kg-text-2)]"
                          />
                          <span
                            className="truncate text-[var(--kg-text-1)]"
                            data-tooltip={cat.name}
                          >
                            {cat.name}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                          <span className="text-[var(--kg-text-3)]">
                            {Math.round(cat.sharePct)}%
                          </span>
                          <span style={{ color: deltaColor }}>{deltaLabel}</span>
                          <span
                            className="font-medium text-[var(--kg-text-1)]"
                            data-tooltip={exactMoneyTooltip(cat.amountMinor, currency, wholeUnitsOnly)}
                          >
                            {fmtMoney(cat.amountMinor, currency, wholeUnitsOnly)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--kg-border)]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${barWidth}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="ml-3 space-y-1.5 border-l border-[var(--kg-border-soft)] pt-1 pl-3">
                        {titleGroups.map((group) => {
                          if (group.occurrences.length === 1) {
                            const occ = group.occurrences[0];
                            return (
                              <button
                                key={`${occ.entryId}-${occ.periodId}-${occ.date}`}
                                type="button"
                                {...getTriggerProps({
                                  onTap: () => onEditOccurrence(occ),
                                  getItems: () => buildEntryContextMenu(occ, menuHandlers),
                                })}
                                className="kg-focus kg-long-press-target flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-[var(--kg-border)] bg-[var(--kg-page)] px-2.5 py-1.5 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
                              >
                                <div className="min-w-0">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate font-medium text-[var(--kg-text-1)]">
                                      {occ.name}
                                    </span>
                                    {occ.subtitle && (
                                      <span className="truncate text-[var(--kg-text-3)]">
                                        · {occ.subtitle}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] tabular-nums text-[var(--kg-text-3)]">
                                    {occ.date}
                                    {occ.schedule === "instalment" &&
                                    occ.instalmentIndex &&
                                    occ.totalMonths
                                      ? ` · ${occ.instalmentIndex}/${occ.totalMonths}`
                                      : occ.schedule === "recurring"
                                        ? occ.frequencyMonths && occ.frequencyMonths > 1
                                          ? ` · Every ${occ.frequencyMonths} mo`
                                          : " · Monthly"
                                        : ""}
                                  </div>
                                </div>
                                <span
                                  className="shrink-0 font-medium tabular-nums text-[var(--kg-text-1)]"
                                  data-tooltip={exactMoneyTooltip(
                                    occ.amountMinor,
                                    currency,
                                    wholeUnitsOnly,
                                  )}
                                >
                                  {fmtMoney(occ.amountMinor, currency, wholeUnitsOnly)}
                                </span>
                              </button>
                            );
                          }

                          const subKey = `${cat.categoryId}::${group.key}`;
                          const subOpen = expandedTitleGroups.has(subKey);
                          return (
                            <div key={subKey} className="space-y-1">
                              <button
                                type="button"
                                aria-expanded={subOpen}
                                onClick={() => toggleExpandedTitleGroup(subKey)}
                                className="kg-focus flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-[var(--kg-border)] bg-[var(--kg-page)] px-2.5 py-1.5 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <ChevronRight
                                    size={12}
                                    className={`shrink-0 text-[var(--kg-text-3)] transition-transform duration-150 ${
                                      subOpen ? "rotate-90" : ""
                                    }`}
                                  />
                                  <span className="truncate font-medium text-[var(--kg-text-1)]">
                                    {group.displayTitle}
                                  </span>
                                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--kg-text-3)]">
                                    · {group.occurrences.length} items
                                  </span>
                                </div>
                                <span
                                  className="shrink-0 font-medium tabular-nums text-[var(--kg-text-1)]"
                                  data-tooltip={exactMoneyTooltip(
                                    group.totalMinor,
                                    currency,
                                    wholeUnitsOnly,
                                  )}
                                >
                                  {fmtMoney(group.totalMinor, currency, wholeUnitsOnly)}
                                </span>
                              </button>
                              {subOpen && (
                                <div className="ml-3 space-y-1 border-l border-[var(--kg-border-soft)] pl-2.5">
                                  {group.occurrences.map((occ) => (
                                    <button
                                      key={`${occ.entryId}-${occ.periodId}-${occ.date}`}
                                      type="button"
                                      {...getTriggerProps({
                                        onTap: () => onEditOccurrence(occ),
                                        getItems: () => buildEntryContextMenu(occ, menuHandlers),
                                      })}
                                      className="kg-focus kg-long-press-target flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] hover:bg-[var(--kg-control)]"
                                    >
                                      <div className="flex min-w-0 items-center gap-1.5">
                                        <span className="shrink-0 tabular-nums text-[var(--kg-text-3)]">
                                          {occ.date}
                                        </span>
                                        {occ.subtitle && (
                                          <span className="truncate text-[var(--kg-text-2)]">
                                            · {occ.subtitle}
                                          </span>
                                        )}
                                        {occ.schedule === "instalment" &&
                                          occ.instalmentIndex &&
                                          occ.totalMonths && (
                                            <span className="shrink-0 rounded bg-[var(--kg-control)] px-1 text-[10px] tabular-nums text-[var(--kg-text-3)]">
                                              {occ.instalmentIndex}/{occ.totalMonths}
                                            </span>
                                          )}
                                        {occ.schedule === "recurring" && (
                                          <span className="shrink-0 rounded bg-[var(--kg-control)] px-1 text-[10px] text-[var(--kg-text-3)]">
                                            {occ.frequencyMonths && occ.frequencyMonths > 1
                                              ? `Every ${occ.frequencyMonths} mo`
                                              : "Monthly"}
                                          </span>
                                        )}
                                      </div>
                                      <span
                                        className="shrink-0 font-medium tabular-nums text-[var(--kg-text-1)]"
                                        data-tooltip={exactMoneyTooltip(
                                          occ.amountMinor,
                                          currency,
                                          wholeUnitsOnly,
                                        )}
                                      >
                                        {fmtMoney(occ.amountMinor, currency, wholeUnitsOnly)}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        <div className="flex justify-end pt-0.5">
                          <button
                            type="button"
                            onClick={() => onViewCategoryInEntries(cat.categoryId)}
                            className="kg-focus inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-[11px] font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                          >
                            <span>View in Entries</span>
                            <ArrowUpRight size={12} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Radar */}
        <section
          id="sec-ov-radar"
          className="min-w-0 scroll-mt-4 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Radar</h2>
            <div className="inline-flex flex-wrap gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5">
              {(
                [
                  { id: "upcoming", label: "Upcoming" },
                  { id: "renewals", label: "Renewals" },
                  { id: "instalments", label: "Instalments" },
                  { id: "recent", label: "Recent" },
                  ...(radar.reminders.length > 0
                    ? [{ id: "reminders" as const, label: "Reminders" }]
                    : []),
                ] as const
              ).map((seg) => (
                <button
                  key={seg.id}
                  type="button"
                  aria-pressed={effectiveRadarSeg === seg.id}
                  onClick={() => setRadarSeg(seg.id)}
                  className={`kg-focus inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${
                    effectiveRadarSeg === seg.id
                      ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  <span>{seg.label}</span>
                  {seg.id === "reminders" && (
                    <span
                      className="rounded px-1 text-[11px] tabular-nums"
                      style={{
                        backgroundColor: "var(--kg-amber-soft)",
                        color: "var(--kg-amber)",
                      }}
                    >
                      {radar.reminders.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {effectiveRadarSeg === "reminders" ? (
            <ul className="space-y-2">
              {radar.reminders.map((rem) => {
                const cat = catMap[rem.categoryId];
                return (
                  <li key={`rem-${rem.entryId}`}>
                    <button
                      type="button"
                      onClick={() => onEditReminderEntry(rem)}
                      className="kg-focus flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CategoryIcon
                          name={cat?.icon ?? "sparkles"}
                          color={resolveCategoryColor(cat)}
                          size={15}
                          className="shrink-0 text-[var(--kg-text-2)]"
                        />
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-[var(--kg-text-1)]">
                              {rem.name}
                            </span>
                            {rem.subtitle && (
                              <span className="truncate text-[var(--kg-text-3)]">
                                · {rem.subtitle}
                              </span>
                            )}
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                              style={
                                rem.isDue
                                  ? {
                                      backgroundColor: "var(--kg-amber-soft)",
                                      color: "var(--kg-amber)",
                                    }
                                  : {
                                      backgroundColor: "var(--kg-sig-soft)",
                                      color: "var(--kg-sig-text)",
                                    }
                              }
                            >
                              {rem.isDue ? "Due" : `In ${rem.daysUntilRemind}d`}
                            </span>
                          </div>
                          <div className="truncate tabular-nums text-[var(--kg-text-3)]">
                            Renews {rem.renewalDate} ·{" "}
                            {rem.isDue
                              ? `Reminded ${rem.effectiveRemindDate}`
                              : `Remind ${rem.effectiveRemindDate}`}
                            {rem.note ? ` · ${rem.note}` : ""}
                          </div>
                        </div>
                      </div>
                      <span
                        className="shrink-0 font-semibold tabular-nums text-[var(--kg-text-1)]"
                        data-tooltip={exactMoneyTooltip(rem.amountMinor, currency, wholeUnitsOnly)}
                      >
                        −{fmtMoney(rem.amountMinor, currency, wholeUnitsOnly)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : radarItems.length === 0 ? (
            <p className="py-4 text-xs text-[var(--kg-text-3)]">
              {effectiveRadarSeg === "upcoming"
                ? "No upcoming entries left in this period."
                : effectiveRadarSeg === "renewals"
                  ? "No multi-month renewals due in the next year."
                  : effectiveRadarSeg === "recent"
                    ? "Entries you add or edit show up here."
                    : "No active instalments in this period."}
            </p>
          ) : effectiveRadarSeg === "instalments" ? (
            <div className="space-y-3">
              {(
                [
                  {
                    id: "this",
                    label: "Ending This Period",
                    items: instalmentGroups.endingThisPeriod,
                    freedMinor: instalmentGroups.endingThisPeriodFreedMinor,
                  },
                  {
                    id: "next",
                    label: "Ending Next Period",
                    items: instalmentGroups.endingNextPeriod,
                    freedMinor: instalmentGroups.endingNextPeriodFreedMinor,
                  },
                  {
                    id: "ongoing",
                    label: "Ongoing",
                    items: instalmentGroups.ongoing,
                    freedMinor: 0,
                  },
                ] as const
              )
                .filter((group) => group.items.length > 0)
                .map((group) => (
                  <div key={group.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] font-medium">
                      <span className="text-[var(--kg-text-3)]">{group.label}</span>
                      {group.freedMinor > 0 && (
                        <span
                          className="rounded px-1.5 py-0.5 tabular-nums text-[var(--kg-green)]"
                          style={{ backgroundColor: "var(--kg-green-soft, rgb(34 197 94 / 0.12))" }}
                          data-tooltip={exactMoneyTooltip(group.freedMinor, currency, wholeUnitsOnly)}
                        >
                          +{fmtMoney(group.freedMinor, currency, wholeUnitsOnly)}/mo freed
                        </span>
                      )}
                    </div>
                    <ul className="space-y-2">{group.items.map((item) => renderRadarOccurrenceRow(item))}</ul>
                  </div>
                ))}
            </div>
          ) : effectiveRadarSeg === "recent" ? (
            <>
              <ul className="space-y-2">
                {radar.recent
                  .slice(0, recentRows)
                  .map((item) => renderRadarOccurrenceRow(item, item.changedAt))}
              </ul>
              {radar.recent.length > recentRows && (
                <button
                  type="button"
                  onClick={() => setRecentRows(recentRows + RECENT_ROWS)}
                  className="kg-focus h-8 w-full cursor-pointer rounded-lg text-xs font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                >
                  Show More
                </button>
              )}
            </>
          ) : (
            <ul className="space-y-2">{radarItems.map((item) => renderRadarOccurrenceRow(item))}</ul>
          )}
        </section>
      </div>

      {/* Bento Row: Income + Recurring Commitments */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        {/* Income Breakdown */}
        <section
          id="sec-ov-income"
          className="min-w-0 scroll-mt-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
        >
          <button
            type="button"
            aria-expanded={incomeOpen}
            onClick={() => setIncomeOpen((v) => !v)}
            className="kg-focus flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg text-left"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <ChevronRight
                size={15}
                className={`shrink-0 text-[var(--kg-text-3)] transition-transform duration-150 ${
                  incomeOpen ? "rotate-90" : ""
                }`}
              />
              <h2 className="text-sm font-semibold">Income</h2>
              <span className="shrink-0 text-xs tabular-nums text-[var(--kg-text-3)]">
                · {breakdowns.incomeItems.length}{" "}
                {breakdowns.incomeItems.length === 1 ? "item" : "items"}
              </span>
            </div>
            <span
              className="shrink-0 text-sm font-semibold tabular-nums text-[var(--kg-green)]"
              data-tooltip={exactMoneyTooltip(
                breakdowns.incomeTotalMinor,
                currency,
                wholeUnitsOnly,
              )}
            >
              {fmtMoney(breakdowns.incomeTotalMinor, currency, wholeUnitsOnly)}
            </span>
          </button>

          {incomeOpen && (
            <div className="mt-3 border-t border-[var(--kg-border-soft)] pt-3">
              {breakdowns.incomeItems.length === 0 ? (
                <p className="py-2 text-xs text-[var(--kg-text-3)]">
                  No active income entries in this period.
                </p>
              ) : (
                <ul className="space-y-2">
                  {breakdowns.incomeItems.map((item) => {
                    const cat = catMap[item.categoryId];
                    return (
                      <li key={`${item.entryId}-${item.periodId}-${item.date}`}>
                        <button
                          type="button"
                          {...getTriggerProps({
                            onTap: () => onEditOccurrence(item),
                            getItems: () => buildEntryContextMenu(item, menuHandlers),
                          })}
                          className="kg-focus kg-long-press-target flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <CategoryIcon
                              name={cat?.icon ?? "sparkles"}
                              color={resolveCategoryColor(cat)}
                              size={15}
                              className="shrink-0 text-[var(--kg-text-2)]"
                            />
                            <div className="min-w-0">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate font-medium text-[var(--kg-text-1)]">
                                  {item.name}
                                </span>
                                {item.subtitle && (
                                  <span className="truncate text-[var(--kg-text-3)]">
                                    · {item.subtitle}
                                  </span>
                                )}
                              </div>
                              <div className="tabular-nums text-[var(--kg-text-3)]">
                                {item.date}
                                {item.schedule === "recurring"
                                  ? item.frequencyMonths && item.frequencyMonths > 1
                                    ? ` · Every ${item.frequencyMonths} mo`
                                    : " · Monthly"
                                  : item.schedule === "instalment" &&
                                      item.instalmentIndex &&
                                      item.totalMonths
                                    ? ` · ${item.instalmentIndex}/${item.totalMonths}`
                                    : ""}
                              </div>
                            </div>
                          </div>
                          <span
                            className="shrink-0 font-semibold tabular-nums text-[var(--kg-green)]"
                            data-tooltip={exactMoneyTooltip(
                              item.amountMinor,
                              currency,
                              wholeUnitsOnly,
                            )}
                          >
                            +{fmtMoney(item.amountMinor, currency, wholeUnitsOnly)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Recurring Commitments Breakdown */}
        <section
          id="sec-ov-commitments"
          className="min-w-0 scroll-mt-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
        >
          <button
            type="button"
            aria-expanded={commitmentsOpen}
            onClick={() => setCommitmentsOpen((v) => !v)}
            className="kg-focus flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg text-left"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <ChevronRight
                size={15}
                className={`shrink-0 text-[var(--kg-text-3)] transition-transform duration-150 ${
                  commitmentsOpen ? "rotate-90" : ""
                }`}
              />
              <h2 className="text-sm font-semibold">Recurring Commitments</h2>
              <span className="shrink-0 text-xs tabular-nums text-[var(--kg-text-3)]">
                · {breakdowns.instalmentItems.length + breakdowns.recurringItems.length}{" "}
                {breakdowns.instalmentItems.length + breakdowns.recurringItems.length === 1
                  ? "item"
                  : "items"}
              </span>
            </div>
            <span
              className="shrink-0 text-sm font-semibold tabular-nums text-[var(--kg-text-1)]"
              data-tooltip={exactMoneyTooltip(
                breakdowns.commitmentsTotalMinor,
                currency,
                wholeUnitsOnly,
              )}
            >
              {fmtMoney(breakdowns.commitmentsTotalMinor, currency, wholeUnitsOnly)}
            </span>
          </button>

          {commitmentsOpen && (
            <div className="mt-3 space-y-3 border-t border-[var(--kg-border-soft)] pt-3">
              {breakdowns.instalmentItems.length === 0 &&
              breakdowns.recurringItems.length === 0 ? (
                <p className="py-2 text-xs text-[var(--kg-text-3)]">
                  No active instalments or recurring expenses in this period.
                </p>
              ) : (
                (
                  [
                    {
                      id: "instalments",
                      label: "Instalments",
                      items: breakdowns.instalmentItems,
                      subtotalMinor: breakdowns.instalmentTotalMinor,
                    },
                    {
                      id: "recurring",
                      label: "Recurring",
                      items: breakdowns.recurringItems,
                      subtotalMinor: breakdowns.recurringTotalMinor,
                    },
                  ] as const
                )
                  .filter((group) => group.items.length > 0)
                  .map((group) => (
                    <div key={group.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] font-medium">
                        <span className="text-[var(--kg-text-3)]">{group.label}</span>
                        <span
                          className="tabular-nums text-[var(--kg-text-2)]"
                          data-tooltip={exactMoneyTooltip(
                            group.subtotalMinor,
                            currency,
                            wholeUnitsOnly,
                          )}
                        >
                          {fmtMoney(group.subtotalMinor, currency, wholeUnitsOnly)}
                        </span>
                      </div>
                      <ul className="space-y-2">
                        {group.items.map((item) => {
                          const cat = catMap[item.categoryId];
                          return (
                            <li key={`${item.entryId}-${item.periodId}-${item.date}`}>
                              <button
                                type="button"
                                {...getTriggerProps({
                                  onTap: () => onEditOccurrence(item),
                                  getItems: () => buildEntryContextMenu(item, menuHandlers),
                                })}
                                className="kg-focus kg-long-press-target flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <CategoryIcon
                                    name={cat?.icon ?? "sparkles"}
                                    color={resolveCategoryColor(cat)}
                                    size={15}
                                    className="shrink-0 text-[var(--kg-text-2)]"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      <span className="truncate font-medium text-[var(--kg-text-1)]">
                                        {item.name}
                                      </span>
                                      {item.subtitle && (
                                        <span className="truncate text-[var(--kg-text-3)]">
                                          · {item.subtitle}
                                        </span>
                                      )}
                                    </div>
                                    <div className="tabular-nums text-[var(--kg-text-3)]">
                                      {item.date}
                                      {item.schedule === "instalment" &&
                                      item.instalmentIndex &&
                                      item.totalMonths
                                        ? ` · ${item.instalmentIndex}/${item.totalMonths}`
                                        : item.frequencyMonths && item.frequencyMonths > 1
                                          ? ` · Every ${item.frequencyMonths} mo`
                                          : " · Monthly"}
                                    </div>
                                  </div>
                                </div>
                                <span
                                  className="shrink-0 font-semibold tabular-nums text-[var(--kg-text-1)]"
                                  data-tooltip={exactMoneyTooltip(
                                    item.amountMinor,
                                    currency,
                                    wholeUnitsOnly,
                                  )}
                                >
                                  −{fmtMoney(item.amountMinor, currency, wholeUnitsOnly)}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
