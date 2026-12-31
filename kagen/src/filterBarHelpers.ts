export interface FilterOption {
  id: string;
  label: string;
}

/** One filter of the Entries views. Its first option means "everything". */
export interface FilterGroup {
  id: string;
  label: string;
  /** Short lists show every option at once; long ones open from a dropdown. */
  control: "segments" | "select";
  options: readonly FilterOption[];
  value: string;
  onChange: (next: string) => void;
}

/** An extra that widens the list, such as Show Ended. */
export interface FilterToggle {
  id: string;
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export interface ActiveFilter {
  key: string;
  label: string;
  clear: () => void;
}

/** The filters that change what is listed, in panel order, each with what removes it. */
export function collectActiveFilters(
  groups: readonly FilterGroup[],
  toggles: readonly FilterToggle[] = [],
): ActiveFilter[] {
  const active: ActiveFilter[] = [];
  for (const group of groups) {
    const everything = group.options[0]?.id;
    if (everything === undefined || group.value === everything) continue;
    active.push({
      key: group.id,
      label: group.options.find((option) => option.id === group.value)?.label ?? group.value,
      clear: () => group.onChange(everything),
    });
  }
  for (const toggle of toggles) {
    if (!toggle.checked) continue;
    active.push({ key: toggle.id, label: toggle.label, clear: () => toggle.onChange(false) });
  }
  return active;
}

export const TYPE_FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "expense", label: "Expenses" },
  { id: "income", label: "Income" },
  { id: "savings", label: "Transfers" },
] as const satisfies readonly FilterOption[];

export const SCHEDULE_FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "one_time", label: "One-Time" },
  { id: "recurring", label: "Recurring" },
  { id: "instalment", label: "Instalments" },
] as const satisfies readonly FilterOption[];

export const RULE_FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "monthly", label: "Monthly" },
  { id: "non_monthly", label: "Non-Monthly" },
  { id: "instalment", label: "Instalments" },
] as const satisfies readonly FilterOption[];

/** Archived categories are left out, unless one is the current filter. */
export function categoryFilterOptions(
  categories: readonly { id: string; name: string; archived: boolean }[],
  current: string,
): FilterOption[] {
  return [
    { id: "all", label: "All Categories" },
    ...categories
      .filter((category) => !category.archived || category.id === current)
      .map((category) => ({ id: category.id, label: category.name })),
  ];
}
