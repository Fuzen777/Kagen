import { useMemo, useState } from "react";
import { useTouchContextMenu } from "../touchContextMenu.ts";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  PiggyBank,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { buildEntryContextMenu, type EntryContextMenuHandlers } from "../entryContextMenu.tsx";
import { transferLabel } from "../accounts.ts";
import { exactMoneyTooltip, fmtMoney, todayIso } from "../format.ts";
import { isTransferKind } from "../savingsHelpers.ts";
import type {
  OccurrenceView,
  SavingsAdjustment,
  SavingsSummaryView,
} from "../types.ts";
import { SavingsCurve } from "./SavingsCurve.tsx";

interface Props {
  /** The account's name, when there are several to tell apart. */
  title: string;
  savings: SavingsSummaryView | null;
  currency: string;
  wholeUnitsOnly?: boolean;
  onOpenAddAdjustment: (initialDate?: string) => void;
  onEditAdjustment: (adjustment: SavingsAdjustment) => void;
  onEditOccurrence: (occ: OccurrenceView) => void;
  onOpenAddEntry: () => void;
  menuHandlers: EntryContextMenuHandlers;
}

type HistoryFilter = "all" | "deposit" | "withdrawal" | "adjustment";

export function SavingsView({
  title,
  savings,
  currency,
  wholeUnitsOnly = false,
  onOpenAddAdjustment,
  onEditAdjustment,
  onEditOccurrence,
  onOpenAddEntry,
  menuHandlers,
}: Props) {
  const { getTriggerProps } = useTouchContextMenu();
  const [filter, setFilter] = useState<HistoryFilter>("all");

  const filteredHistory = useMemo(() => {
    if (!savings) return [];
    if (filter === "all") return savings.history;
    return savings.history.filter((item) => item.eventKind === filter);
  }, [savings, filter]);

  if (!savings) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-8 text-xs text-[var(--kg-text-3)]">
        Loading…
      </div>
    );
  }

  const heroNegative = savings.projectedBalanceMinor < 0;
  const heroColor = heroNegative ? "var(--kg-red)" : "var(--kg-sig-text)";

  return (
    <div className="space-y-4 pb-6">
      {/* Negative / Dip Inconsistency Banner */}
      {savings.hasInconsistency && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
          style={{
            backgroundColor: "var(--kg-red-soft)",
            borderColor: "var(--kg-red-border)",
          }}
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[var(--kg-red)]" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-semibold text-[var(--kg-red)]">
                {title} Goes Below Zero
              </div>
              <p className="text-[var(--kg-text-1)] tabular-nums">
                {savings.earliestDipDate
                  ? `Dips below 0 starting ${savings.earliestDipDate}`
                  : "Balance is currently below 0"}{" "}
                (lowest point{" "}
                <strong
                  data-tooltip={exactMoneyTooltip(
                    savings.minBalanceMinor,
                    currency,
                    wholeUnitsOnly,
                  )}
                >
                  {fmtMoney(savings.minBalanceMinor, currency, wholeUnitsOnly)}
                </strong>
                {savings.negativeDayCount > 1
                  ? ` across ${savings.negativeDayCount} dates`
                  : ""}
                ). Review your withdrawals or record an adjustment.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenAddAdjustment(savings.earliestDipDate ?? todayIso())}
            className="kg-focus h-8 shrink-0 cursor-pointer rounded-md border border-[var(--kg-red-border)] bg-[var(--kg-surface)] px-3 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-control)]"
          >
            Adjust Balance…
          </button>
        </div>
      )}

      {/* Balance and growth curve */}
      <section
        id="sec-sav-pool"
        className="scroll-mt-4 space-y-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--kg-text-3)]">{title}</span>
              <span
                className="rounded px-2 py-0.5 text-[11px] font-medium"
                style={
                  savings.hasInconsistency
                    ? {
                        backgroundColor: "var(--kg-red-soft)",
                        color: "var(--kg-red)",
                      }
                    : {
                        backgroundColor: "var(--kg-sig-soft)",
                        color: "var(--kg-sig-text)",
                      }
                }
              >
                {savings.hasInconsistency ? "Needs Attention" : "Healthy"}
              </span>
            </div>
            <div
              className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl"
              style={{ color: heroColor }}
            >
              <span
                data-tooltip={exactMoneyTooltip(
                  savings.projectedBalanceMinor,
                  currency,
                  wholeUnitsOnly,
                )}
              >
                {fmtMoney(savings.projectedBalanceMinor, currency, wholeUnitsOnly)}
              </span>
            </div>
            <p className="text-xs tabular-nums text-[var(--kg-text-2)]">
              As of Today:{" "}
              <span
                className="font-medium"
                style={{
                  color:
                    savings.asOfTodayMinor < 0 ? "var(--kg-red)" : "var(--kg-text-1)",
                }}
                data-tooltip={exactMoneyTooltip(
                  savings.asOfTodayMinor,
                  currency,
                  wholeUnitsOnly,
                )}
              >
                {fmtMoney(savings.asOfTodayMinor, currency, wholeUnitsOnly)}
              </span>
              <span className="text-[var(--kg-text-3)]">
                {" "}
                · Scheduled Upcoming:{" "}
                <span
                  data-tooltip={exactMoneyTooltip(
                    savings.upcomingNetMinor,
                    currency,
                    wholeUnitsOnly,
                  )}
                >
                  {savings.upcomingNetMinor > 0 ? "+" : savings.upcomingNetMinor < 0 ? "−" : ""}
                  {fmtMoney(Math.abs(savings.upcomingNetMinor), currency, wholeUnitsOnly)}
                </span>{" "}
                (through {savings.horizonEndDate})
              </span>
            </p>
          </div>

          <div className="flex flex-col items-end gap-3">
            <button
              type="button"
              onClick={() => onOpenAddAdjustment()}
              className="kg-focus inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
            >
              <Plus size={14} />
              <span>Adjust Balance</span>
            </button>
            <div className="flex flex-wrap justify-end gap-5 text-right text-xs tabular-nums">
              <div>
                <div className="text-[var(--kg-text-3)]">Deposited</div>
                <div
                  className="mt-0.5 font-medium"
                  style={{ color: "var(--kg-sig-text)" }}
                  data-tooltip={exactMoneyTooltip(
                    savings.totalDepositsMinor,
                    currency,
                    wholeUnitsOnly,
                  )}
                >
                  {fmtMoney(savings.totalDepositsMinor, currency, wholeUnitsOnly)}
                </div>
              </div>
              <div>
                <div className="text-[var(--kg-text-3)]">Withdrawn</div>
                <div
                  className="mt-0.5 font-medium text-[var(--kg-text-1)]"
                  data-tooltip={exactMoneyTooltip(
                    savings.totalWithdrawalsMinor,
                    currency,
                    wholeUnitsOnly,
                  )}
                >
                  {fmtMoney(savings.totalWithdrawalsMinor, currency, wholeUnitsOnly)}
                </div>
              </div>
              {savings.totalAdjustmentsNetMinor !== 0 && (
                <div>
                  <div className="text-[var(--kg-text-3)]">Adjustments</div>
                  <div
                    className="mt-0.5 font-medium text-[var(--kg-amber)]"
                    data-tooltip={exactMoneyTooltip(
                      savings.totalAdjustmentsNetMinor,
                      currency,
                      wholeUnitsOnly,
                    )}
                  >
                    {savings.totalAdjustmentsNetMinor > 0 ? "+" : "−"}
                    {fmtMoney(
                      Math.abs(savings.totalAdjustmentsNetMinor),
                      currency,
                      wholeUnitsOnly,
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {savings.history.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-[var(--kg-border)] bg-[var(--kg-page)] px-4 py-8 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-3)]">
              <PiggyBank size={18} />
            </div>
            <h3 className="text-sm font-semibold">No Savings Activity Yet</h3>
            <p className="max-w-sm text-xs text-[var(--kg-text-3)]">
              Set your starting savings balance with a checkpoint adjustment, or add a transfer
              to or from savings from any entry.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onOpenAddAdjustment()}
                className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
              >
                <SlidersHorizontal size={14} />
                <span>Set Starting Balance</span>
              </button>
              <button
                type="button"
                onClick={onOpenAddEntry}
                className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3.5 text-xs font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                <Plus size={14} />
                <span>Add Entry</span>
              </button>
            </div>
          </div>
        ) : (
          <div id="sec-sav-curve" className="scroll-mt-4">
            <SavingsCurve
              points={savings.curve}
              currency={currency}
              wholeUnitsOnly={wholeUnitsOnly}
            />
          </div>
        )}
      </section>

      {/* Savings History */}
      <section id="sec-sav-history" className="scroll-mt-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "deposit", label: "Deposits" },
                { id: "withdrawal", label: "Withdrawals" },
                { id: "adjustment", label: "Adjustments" },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                aria-pressed={filter === chip.id}
                onClick={() => setFilter(chip.id)}
                className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium ${
                  filter === chip.id
                    ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                    : "border border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
          <span className="text-xs tabular-nums text-[var(--kg-text-3)]">
            {filteredHistory.length} {filteredHistory.length === 1 ? "event" : "events"}
          </span>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-8 text-center text-xs text-[var(--kg-text-3)]">
            No savings events match the selected filter.
          </div>
        ) : (
          <div className="space-y-1.5">
            {filteredHistory.map((item) => {
              if (item.eventKind === "adjustment" && item.adjustment) {
                const adj = item.adjustment;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-adjustment-id={adj.id}
                    onClick={() => onEditAdjustment(adj)}
                    className="kg-focus flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-[var(--kg-surface)] px-3 py-2.5 text-left text-xs transition hover:border-[var(--kg-amber)]"
                    style={{ borderColor: "var(--kg-amber-border)" }}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                        style={{
                          backgroundColor: "var(--kg-amber-soft)",
                          color: "var(--kg-amber)",
                        }}
                      >
                        <SlidersHorizontal size={15} />
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium text-[var(--kg-text-1)]">
                            {item.name}
                          </span>
                          {item.subtitle && (
                            <span className="truncate text-[var(--kg-text-3)]">
                              · {item.subtitle}
                            </span>
                          )}
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--kg-amber-soft)",
                              color: "var(--kg-amber)",
                            }}
                          >
                            {adj.mode === "checkpoint" ? "Checkpoint" : "Delta"}
                          </span>
                        </div>
                        <div className="truncate tabular-nums text-[var(--kg-text-3)]">
                          {item.date} ·{" "}
                          {fmtMoney(item.balanceBeforeMinor, currency, wholeUnitsOnly)} →{" "}
                          {fmtMoney(item.balanceAfterMinor, currency, wholeUnitsOnly)}
                          {item.projected ? " · Scheduled" : ""}
                        </div>
                      </div>
                    </div>

                    <span
                      className="shrink-0 text-sm font-semibold tabular-nums text-[var(--kg-amber)]"
                      data-tooltip={exactMoneyTooltip(
                        item.deltaMinor,
                        currency,
                        wholeUnitsOnly,
                      )}
                    >
                      {item.deltaMinor >= 0 ? "+" : "−"}
                      {fmtMoney(Math.abs(item.deltaMinor), currency, wholeUnitsOnly)}
                    </span>
                  </button>
                );
              }

              const occ = item.occurrence;
              if (!occ) return null;
              const isDeposit = item.eventKind === "deposit";
              const isFlagged = !isDeposit && item.causesNegative;

              const rowButton = (
                <button
                  type="button"
                  {...getTriggerProps({
                    onTap: () => onEditOccurrence(occ),
                    getItems: () => buildEntryContextMenu(occ, menuHandlers),
                  })}
                  className={`kg-focus kg-long-press-target flex min-h-12 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left text-xs transition hover:bg-[var(--kg-control)] ${
                    isFlagged
                      ? "rounded-lg sm:rounded-r-none"
                      : "w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] hover:border-[var(--kg-accent)]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                      style={
                        isFlagged
                          ? {
                              backgroundColor: "var(--kg-red-soft)",
                              color: "var(--kg-red)",
                            }
                          : {
                              backgroundColor: "var(--kg-sig-soft)",
                              color: "var(--kg-sig-text)",
                            }
                      }
                    >
                      {isDeposit ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-medium text-[var(--kg-text-1)]">
                          {item.name}
                        </span>
                        {item.subtitle && (
                          <span className="truncate text-[var(--kg-text-3)]">
                            · {item.subtitle}
                          </span>
                        )}
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={{
                            backgroundColor: "var(--kg-sig-soft)",
                            color: "var(--kg-sig-text)",
                          }}
                        >
                          {isTransferKind(occ.kind)
                            ? transferLabel(occ)
                            : isDeposit
                              ? "Income"
                              : "Expense"}
                        </span>
                        {isFlagged && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--kg-red-soft)",
                              color: "var(--kg-red)",
                            }}
                          >
                            Below Zero
                          </span>
                        )}
                      </div>
                      <div className="truncate tabular-nums text-[var(--kg-text-3)]">
                        {item.date} · Balance:{" "}
                        <span
                          style={
                            item.balanceAfterMinor < 0
                              ? { color: "var(--kg-red)" }
                              : undefined
                          }
                        >
                          {fmtMoney(item.balanceAfterMinor, currency, wholeUnitsOnly)}
                        </span>
                        {item.projected ? " · Projected" : ""}
                      </div>
                    </div>
                  </div>

                  <span
                    className="shrink-0 text-sm font-semibold tabular-nums"
                    style={{
                      color: isFlagged ? "var(--kg-red)" : "var(--kg-sig-text)",
                    }}
                    data-tooltip={exactMoneyTooltip(
                      item.deltaMinor,
                      currency,
                      wholeUnitsOnly,
                    )}
                  >
                    {isDeposit ? "+" : "−"}
                    {fmtMoney(Math.abs(item.deltaMinor), currency, wholeUnitsOnly)}
                  </span>
                </button>
              );

              if (!isFlagged) {
                return <div key={item.id}>{rowButton}</div>;
              }

              return (
                <div
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-lg border bg-[var(--kg-surface)] sm:flex-row sm:items-stretch"
                  style={{ borderColor: "var(--kg-red-border)" }}
                >
                  {rowButton}
                  <div className="flex shrink-0 items-center justify-end border-t border-[var(--kg-red-border)] px-2.5 py-1.5 sm:border-t-0 sm:border-l">
                    <button
                      type="button"
                      onClick={() => onOpenAddAdjustment(item.date)}
                      className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-red-soft)] px-2.5 text-xs font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                    >
                      Adjust Balance
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
