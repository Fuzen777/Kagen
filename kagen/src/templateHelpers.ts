import type { Category, Template } from "./types.ts";

export type TemplateFocusTarget = "title" | "amount" | "instalments" | "frequency" | null;

export function templateDisplayLabel(tpl: Template, categories: Category[]): string {
  const label = tpl.label?.trim();
  if (label) return label;

  const name = tpl.name.trim();
  const sub = tpl.subtitle?.trim();
  if (name) {
    return sub ? `${name} · ${sub}` : name;
  }
  if (sub) return sub;

  const parts: string[] = [];
  if (tpl.categoryId.trim()) {
    const cat = categories.find((c) => c.id === tpl.categoryId);
    parts.push(cat?.name ?? tpl.categoryId);
  }
  if (tpl.schedule === "instalment") {
    parts.push(tpl.totalMonths ? `${tpl.totalMonths}× Instalment` : "Instalment");
  } else if (tpl.schedule === "recurring") {
    parts.push(
      tpl.frequencyMonths && tpl.frequencyMonths > 1
        ? `Every ${tpl.frequencyMonths} mo`
        : "Recurring",
    );
  } else if (parts.length === 0) {
    parts.push(
      tpl.kind === "income"
        ? "Income Preset"
        : tpl.kind === "savings_deposit"
          ? "Savings Deposit Preset"
          : tpl.kind === "savings_withdrawal"
            ? "Savings Withdrawal Preset"
            : "Expense Preset",
    );
  }
  return parts.join(" · ");
}

export function isTemplateValid(tpl: Pick<
  Template,
  | "label"
  | "name"
  | "subtitle"
  | "categoryId"
  | "amountMinor"
  | "schedule"
  | "kind"
  | "frequencyMonths"
  | "totalMonths"
  | "startPaused"
  | "requireConfirmation"
>): boolean {
  return Boolean(
    tpl.label?.trim() ||
      tpl.name.trim() ||
      tpl.subtitle?.trim() ||
      tpl.categoryId.trim() ||
      (tpl.amountMinor !== null && tpl.amountMinor > 0) ||
      tpl.totalMonths !== null ||
      tpl.frequencyMonths !== null ||
      tpl.schedule !== "one_time" ||
      tpl.kind !== "expense" ||
      tpl.startPaused ||
      tpl.requireConfirmation,
  );
}

/**
 * Determines which field to auto-focus after applying a template.
 * Order: Title → Amount → Instalments/Frequency (deliberately skipping optional Subtitle).
 */
export function determineTemplateFocusTarget(tpl: Template): TemplateFocusTarget {
  if (!tpl.name.trim()) return "title";
  if (tpl.amountMinor === null || tpl.amountMinor <= 0) return "amount";
  if (tpl.schedule === "instalment" && (!tpl.totalMonths || tpl.totalMonths < 2)) {
    return "instalments";
  }
  if (tpl.schedule === "recurring" && (!tpl.frequencyMonths || tpl.frequencyMonths < 1)) {
    return "frequency";
  }
  return null;
}
