import { useId, useState, type ReactNode } from "react";
import { SegmentedControl, Select } from "@fuzen/ui/react";
import { ChevronDown, ListFilter, Search, X } from "lucide-react";
import {
  collectActiveFilters,
  type FilterGroup,
  type FilterToggle,
} from "../filterBarHelpers.ts";

interface Props {
  id?: string;
  search: string;
  onSearch: (next: string) => void;
  searchPlaceholder: string;
  /** What the list holds after filtering, such as "17 entries". */
  count: number;
  countLabel: string;
  groups: readonly FilterGroup[];
  toggles?: readonly FilterToggle[];
  /** Buttons after Filters, such as Sort. */
  actions?: ReactNode;
  /** A list option kept in the panel that isn't a filter, such as Group by Category. */
  panelExtra?: ReactNode;
}

/** Search, one Filters button for everything else, and a removable chip for each active filter. */
export function EntryFilterBar({
  id,
  search,
  onSearch,
  searchPlaceholder,
  count,
  countLabel,
  groups,
  toggles = [],
  actions,
  panelExtra,
}: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const active = collectActiveFilters(groups, toggles);
  const clearAll = () => active.forEach((filter) => filter.clear());

  return (
    <div id={id} className="scroll-mt-4 space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--kg-text-3)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] pr-10 pl-9 text-xs text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)] sm:pr-32"
          />
          <span
            aria-live="polite"
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs tabular-nums text-[var(--kg-text-3)]"
          >
            <span className="sm:hidden">{count}</span>
            <span className="hidden sm:inline">{countLabel}</span>
          </span>
        </div>

        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen((shown) => !shown)}
          className={`kg-focus inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${
            open
              ? "border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
              : "border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
          }`}
        >
          <ListFilter size={14} />
          <span>Filters</span>
          {active.length > 0 && (
            <span className="min-w-[18px] rounded-full bg-[var(--kg-sig-fill)] px-1.5 py-0.5 text-center text-[11px] leading-none font-medium tabular-nums text-white">
              {active.length}
            </span>
          )}
          <ChevronDown
            size={13}
            className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          />
        </button>
        {actions}
      </div>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Filters"
          className="space-y-2.5 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3 text-xs"
        >
          {groups.map((group) => (
            <div key={group.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="w-full text-[var(--kg-text-3)] sm:w-[68px]">{group.label}</span>
              {group.control === "segments" ? (
                <SegmentedControl
                  className="kg-touch-segments max-w-full"
                  size="sm"
                  ariaLabel={group.label}
                  value={group.value}
                  onChange={group.onChange}
                  options={group.options.map((option) => ({
                    value: option.id,
                    label: option.label,
                  }))}
                />
              ) : (
                <div className="kg-filter-select w-full sm:w-56">
                  <Select
                    searchable={group.options.length > 8}
                    searchPlaceholder={`Search ${group.label}…`}
                    ariaLabel={group.label}
                    value={group.value}
                    onChange={group.onChange}
                    options={group.options.map((option) => ({
                      value: option.id,
                      label: option.label,
                    }))}
                  />
                </div>
              )}
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--kg-border-soft)] pt-2.5 empty:hidden">
            {toggles.map((toggle) => (
              <label
                key={toggle.id}
                className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 text-[var(--kg-text-2)]"
              >
                <input
                  type="checkbox"
                  className="accent-[var(--kg-sig-fill)]"
                  checked={toggle.checked}
                  onChange={(e) => toggle.onChange(e.target.checked)}
                />
                <span>{toggle.label}</span>
              </label>
            ))}
            {panelExtra}
            {active.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="kg-focus ml-auto h-7 cursor-pointer rounded-md px-2 font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>
      )}

      {!open && active.length > 0 && (
        <div role="group" aria-label="Active Filters" className="flex flex-wrap items-center gap-1.5">
          {active.map((filter) => (
            <button
              key={filter.key}
              type="button"
              onClick={filter.clear}
              aria-label={`Remove Filter ${filter.label}`}
              className="kg-focus inline-flex h-7 max-w-full cursor-pointer items-center gap-1 rounded border px-2 text-xs font-medium text-[var(--kg-sig-text)] pointer-coarse:h-9"
              style={{
                backgroundColor: "color-mix(in srgb, var(--kg-sig-fill) 14%, transparent)",
                borderColor: "color-mix(in srgb, var(--kg-sig-fill) 34%, transparent)",
              }}
            >
              <span className="truncate">{filter.label}</span>
              <X size={12} className="shrink-0" />
            </button>
          ))}
          {active.length > 1 && (
            <button
              type="button"
              onClick={clearAll}
              className="kg-focus h-7 cursor-pointer rounded px-2 text-xs font-medium text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] pointer-coarse:h-9"
            >
              Clear All
            </button>
          )}
        </div>
      )}
    </div>
  );
}
