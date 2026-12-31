import { useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import { confirmLabel } from "../paymentHelpers.ts";
import { isCheckingInflow } from "../savingsHelpers.ts";
import type { Category, OccurrenceView } from "../types.ts";
import { ConfirmationBadge } from "./ConfirmationBadge.tsx";
import { PausedBadge } from "./PausedBadge.tsx";

type Act = (occ: OccurrenceView) => void;

interface Props {
  /** Payments whose day has passed without being confirmed. */
  unconfirmed: readonly OccurrenceView[];
  /** One-time entries whose date has passed while paused. */
  paused: readonly OccurrenceView[];
  catMap: Record<string, Category | undefined>;
  currency: string;
  wholeUnitsOnly: boolean;
  onConfirmToday: Act;
  onConfirmOnDate: Act;
  onPause: Act;
  onSkip: Act;
  onResumeToday: Act;
  onUnpause: Act;
  onEdit: Act;
  onDelete: Act;
}

const LOOKS = {
  primary: "bg-[var(--kg-sig-fill)] px-2.5 text-white hover:bg-[var(--kg-sig-fill-hover)]",
  secondary:
    "border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]",
  quiet: "px-2 text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]",
  danger: "px-2 text-[var(--kg-red)] hover:bg-[var(--kg-red-soft)]",
} as const;

function Action({
  look,
  onClick,
  children,
}: {
  look: keyof typeof LOOKS;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`kg-focus h-8 cursor-pointer rounded-md font-medium ${LOOKS[look]}`}
    >
      {children}
    </button>
  );
}

/** What is past its day and still open, from every period, with what can be done about it. */
export function NeedsAttention(props: Props) {
  const { unconfirmed, paused, catMap, currency, wholeUnitsOnly } = props;
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const total = unconfirmed.length + paused.length;
  if (total === 0) return null;

  const row = (occ: OccurrenceView, badge: ReactNode, actions: ReactNode) => {
    const cat = catMap[occ.categoryId];
    return (
      <div
        key={`${occ.entryId}-${occ.periodId}`}
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <CategoryIcon
            name={cat?.icon ?? "sparkles"}
            color={resolveCategoryColor(cat)}
            size={15}
            className="shrink-0 text-[var(--kg-text-2)]"
          />
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="truncate font-medium text-[var(--kg-text-1)]">{occ.name}</span>
              {occ.subtitle && (
                <span className="truncate text-[var(--kg-text-3)]">· {occ.subtitle}</span>
              )}
              {badge}
              {occ.instalmentIndex && occ.totalMonths && (
                <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-2)]">
                  {occ.instalmentIndex}/{occ.totalMonths}
                </span>
              )}
            </div>
            <div className="tabular-nums text-[var(--kg-text-3)]">
              {occ.date} ·{" "}
              <span
                className="font-medium text-[var(--kg-text-1)]"
                data-tooltip={exactMoneyTooltip(occ.amountMinor, currency, wholeUnitsOnly)}
              >
                {isCheckingInflow(occ.kind) ? "+" : "−"}
                {fmtMoney(occ.amountMinor, currency, wholeUnitsOnly)}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
      </div>
    );
  };

  return (
    <section
      aria-label="Needs Attention"
      className="space-y-2.5 rounded-xl border bg-[var(--kg-surface)] p-3.5 text-xs"
      style={{ borderColor: "var(--kg-amber-border)" }}
    >
      <div className="flex items-center gap-2">
        <AlertTriangle size={15} className="shrink-0 text-[var(--kg-amber)]" />
        <h2 className="text-sm font-semibold text-[var(--kg-text-1)]">Needs Attention</h2>
        <span
          className="rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
          style={{ backgroundColor: "var(--kg-amber-soft)", color: "var(--kg-amber)" }}
        >
          {total}
        </span>
      </div>

      <div className="space-y-2">
        {unconfirmed.map((occ) =>
          row(
            occ,
            <ConfirmationBadge state="overdue" />,
            <>
              <Action look="primary" onClick={() => props.onConfirmToday(occ)}>
                {confirmLabel(occ.kind)} Today
              </Action>
              <Action look="secondary" onClick={() => props.onConfirmOnDate(occ)}>
                Confirm on Date…
              </Action>
              <Action look="quiet" onClick={() => props.onPause(occ)}>
                {occ.schedule === "one_time" ? "Pause" : "Pause…"}
              </Action>
              {occ.schedule === "one_time" ? (
                <Action look="quiet" onClick={() => props.onEdit(occ)}>
                  Edit
                </Action>
              ) : (
                <Action look="quiet" onClick={() => props.onSkip(occ)}>
                  Skip
                </Action>
              )}
            </>,
          ),
        )}
        {paused.map((occ) =>
          row(
            occ,
            <PausedBadge />,
            deletingId === occ.entryId ? (
              <>
                <Action
                  look="danger"
                  onClick={() => {
                    setDeletingId(null);
                    props.onDelete(occ);
                  }}
                >
                  Confirm Delete
                </Action>
                <Action look="quiet" onClick={() => setDeletingId(null)}>
                  Keep
                </Action>
              </>
            ) : (
              <>
                <Action look="primary" onClick={() => props.onResumeToday(occ)}>
                  Resume Today
                </Action>
                <Action look="secondary" onClick={() => props.onUnpause(occ)}>
                  Unpause
                </Action>
                <Action look="quiet" onClick={() => props.onEdit(occ)}>
                  Edit
                </Action>
                <Action look="danger" onClick={() => setDeletingId(occ.entryId)}>
                  Delete
                </Action>
              </>
            ),
          ),
        )}
      </div>
    </section>
  );
}
