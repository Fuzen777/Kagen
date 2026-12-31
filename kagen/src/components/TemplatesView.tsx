import { useMemo, useState } from "react";
import { LayoutTemplate, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { Category, Template } from "../types.ts";
import { transferLabel } from "../accounts.ts";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import { templateDisplayLabel } from "../templateHelpers.ts";

interface Props {
  templates: Template[];
  mainAccountId: string;
  categories: Category[];
  currency: string;
  wholeUnitsOnly?: boolean;
  onCreate: () => void;
  onEdit: (tpl: Template) => void;
  onDelete: (id: string) => Promise<void>;
  onUse: (tpl: Template) => void;
}

export function TemplatesView({
  templates,
  mainAccountId,
  categories,
  currency,
  wholeUnitsOnly = false,
  onCreate,
  onEdit,
  onDelete,
  onUse,
}: Props) {
  const [search, setSearch] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter((tpl) => {
      const display = templateDisplayLabel(tpl, categories).toLowerCase();
      const catName = tpl.categoryId ? (catMap[tpl.categoryId]?.name ?? "").toLowerCase() : "";
      return (
        display.includes(q) ||
        tpl.name.toLowerCase().includes(q) ||
        (tpl.subtitle ?? "").toLowerCase().includes(q) ||
        catName.includes(q)
      );
    });
  }, [templates, search, categories, catMap]);

  return (
    <div id="sec-tpl-list" className="scroll-mt-4 space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold text-[var(--kg-text-1)]">Templates</h1>
          <p className="text-xs text-[var(--kg-text-3)]">
            Reusable entry presets. Leave any field blank to fill it when you click Use.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreate}
          className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
        >
          <Plus size={14} />
          <span>New Template</span>
        </button>
      </div>

      {templates.length > 5 && (
        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--kg-text-3)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Templates…"
            className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] pr-3 pl-9 text-xs text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
          />
        </div>
      )}

      {templates.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-10 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-3)]">
            <LayoutTemplate size={18} />
          </div>
          <h2 className="text-sm font-semibold">No Templates Yet</h2>
          <p className="max-w-xs text-xs text-[var(--kg-text-3)]">
            Save presets for frequent purchases, recurring bills, or instalment splits so adding an
            entry takes one click.
          </p>
          <button
            type="button"
            onClick={onCreate}
            className="kg-focus mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
          >
            <Plus size={14} />
            <span>Create First Template</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-8 text-center text-xs text-[var(--kg-text-3)]">
          No templates match “{search}”.
        </p>
      ) : (
        <div className="space-y-2">
          {filtered.map((tpl) => {
            const cat = tpl.categoryId ? catMap[tpl.categoryId] : undefined;
            const display = templateDisplayLabel(tpl, categories);
            const scheduleLabel =
              tpl.schedule === "one_time"
                ? "One-Time"
                : tpl.schedule === "recurring"
                ? "Recurring"
                : "Instalment";
            const confirming = confirmDeleteId === tpl.id;

            return (
              <div
                key={tpl.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] px-3.5 py-3 text-xs transition hover:border-[var(--kg-accent)]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-2)]">
                    {cat ? (
                      <CategoryIcon
                        name={cat.icon}
                        color={resolveCategoryColor(cat)}
                        size={16}
                      />
                    ) : (
                      <LayoutTemplate size={16} />
                    )}
                  </span>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-medium text-[var(--kg-text-1)]" data-tooltip={display}>
                        {display}
                      </span>
                      {tpl.kind === "income" && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: "var(--kg-green-soft)", color: "var(--kg-green)" }}
                        >
                          Income
                        </span>
                      )}
                      {(tpl.kind === "transfer_out" || tpl.kind === "transfer_in") && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: "var(--kg-sig-soft)", color: "var(--kg-sig-text)" }}
                        >
                          {transferLabel({
                            kind: tpl.kind,
                            accountId: tpl.accountId ?? mainAccountId,
                            transferAccountId: tpl.transferAccountId ?? undefined,
                          })}
                        </span>
                      )}
                      {tpl.schedule === "instalment" && tpl.totalMonths && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                          style={{
                            backgroundColor: "var(--kg-sig-soft)",
                            color: "var(--kg-sig-text)",
                          }}
                        >
                          {tpl.totalMonths}×
                        </span>
                      )}
                      {tpl.schedule === "recurring" && tpl.frequencyMonths && (
                        <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-2)]">
                          Every {tpl.frequencyMonths} mo
                        </span>
                      )}
                      {tpl.requireConfirmation && (
                        <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] text-[var(--kg-text-2)]">
                          Needs Confirmation
                        </span>
                      )}
                      {tpl.startPaused && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={{
                            backgroundColor: "var(--kg-amber-soft)",
                            color: "var(--kg-amber)",
                          }}
                        >
                          Starts Paused
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[var(--kg-text-3)] tabular-nums">
                      {cat?.name ?? "No category"} · {scheduleLabel} ·{" "}
                      {tpl.amountMinor !== null && tpl.amountMinor > 0 ? (
                        <span
                          data-tooltip={exactMoneyTooltip(tpl.amountMinor, currency, wholeUnitsOnly)}
                        >
                          {fmtMoney(tpl.amountMinor, currency, wholeUnitsOnly)}
                        </span>
                      ) : (
                        <span>Amount blank</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {confirming ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDelete(tpl.id);
                        }}
                        className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-red-soft)] px-2.5 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="kg-focus h-8 cursor-pointer rounded-md px-2 text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onUse(tpl)}
                        className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-accent)] bg-[var(--kg-active)] px-3 font-medium text-[var(--kg-text-1)] hover:bg-[var(--kg-control)]"
                      >
                        Use
                      </button>
                      <button
                        type="button"
                        data-tooltip="Edit Template"
                        aria-label={`Edit ${display}`}
                        onClick={() => onEdit(tpl)}
                        className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        data-tooltip="Delete Template"
                        aria-label={`Delete ${display}`}
                        onClick={() => setConfirmDeleteId(tpl.id)}
                        className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[var(--kg-red)] hover:bg-[var(--kg-red-soft)]"
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
