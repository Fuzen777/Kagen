import { describe, expect, it } from "vitest";
import {
  determineTemplateFocusTarget,
  isTemplateValid,
  templateDisplayLabel,
} from "./templateHelpers.ts";
import type { Category, Template } from "./types.ts";

const cats: Category[] = [
  { id: "groceries", name: "Groceries", icon: "shopping-cart", sortOrder: 0, archived: false, updatedAt: 1 },
];

const makeTpl = (overrides: Partial<Template> = {}): Template => ({
  id: "t1",
  kind: "expense",
  schedule: "one_time",
  name: "",
  subtitle: null,
  label: null,
  categoryId: "",
  amountMinor: null,
  frequencyMonths: null,
  totalMonths: null,
  updatedAt: 1,
  ...overrides,
});

describe("templateHelpers", () => {
  it("resolves display label from label, title/subtitle, or category/schedule fallback", () => {
    expect(templateDisplayLabel(makeTpl({ label: "PayPal 4x", schedule: "instalment", totalMonths: 4 }), cats)).toBe("PayPal 4x");
    expect(templateDisplayLabel(makeTpl({ name: "Google One", subtitle: "Pro" }), cats)).toBe("Google One · Pro");
    expect(templateDisplayLabel(makeTpl({ categoryId: "groceries", schedule: "instalment", totalMonths: 4 }), cats)).toBe("Groceries · 4× Instalment");
    expect(templateDisplayLabel(makeTpl({ kind: "income" }), cats)).toBe("Income Preset");
    expect(templateDisplayLabel(makeTpl({ kind: "savings_deposit" }), cats)).toBe(
      "Savings Deposit Preset",
    );
    expect(templateDisplayLabel(makeTpl({ kind: "savings_withdrawal" }), cats)).toBe(
      "Savings Withdrawal Preset",
    );
  });

  it("validates templates allowing blank title/amount when preset metadata exists", () => {
    expect(isTemplateValid(makeTpl())).toBe(false);
    expect(isTemplateValid(makeTpl({ label: "Quick" }))).toBe(true);
    expect(isTemplateValid(makeTpl({ categoryId: "groceries" }))).toBe(true);
    expect(isTemplateValid(makeTpl({ schedule: "instalment" }))).toBe(true);
    expect(isTemplateValid(makeTpl({ amountMinor: 1500 }))).toBe(true);
    expect(isTemplateValid(makeTpl({ kind: "savings_deposit" }))).toBe(true);
    expect(isTemplateValid(makeTpl({ kind: "savings_withdrawal" }))).toBe(true);
  });

  it("auto-focuses Title → Amount → Instalments/Frequency while skipping optional Subtitle", () => {
    expect(determineTemplateFocusTarget(makeTpl({ label: "PayPal 4x", schedule: "instalment", totalMonths: 4 }))).toBe("title");
    expect(determineTemplateFocusTarget(makeTpl({ name: "Lidl", categoryId: "groceries" }))).toBe("amount");
    expect(determineTemplateFocusTarget(makeTpl({ name: "PC", amountMinor: 20000, schedule: "instalment", totalMonths: null }))).toBe("instalments");
    expect(determineTemplateFocusTarget(makeTpl({ name: "Sub", amountMinor: 1000, schedule: "recurring", frequencyMonths: null }))).toBe("frequency");
    expect(determineTemplateFocusTarget(makeTpl({ name: "Claude", amountMinor: 9900, schedule: "recurring", frequencyMonths: 1 }))).toBeNull();
  });
});
