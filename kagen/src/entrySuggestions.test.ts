import { describe, expect, it } from "vitest";
import {
  buildRecentVariantsForTitle,
  buildTitleSuggestions,
  inferAutoCategory,
} from "./entrySuggestions.ts";
import type { Category, Entry, Template } from "./types.ts";

const categories: Category[] = [
  { id: "subscriptions", name: "Subscriptions", icon: "tv", sortOrder: 0, archived: false, updatedAt: 1 },
  { id: "groceries", name: "Groceries", icon: "shopping-cart", sortOrder: 1, archived: false, updatedAt: 1 },
  { id: "dining", name: "Dining", icon: "utensils", sortOrder: 2, archived: false, updatedAt: 1 },
  { id: "legacy", name: "Legacy", icon: "sparkles", sortOrder: 3, archived: true, updatedAt: 1 },
];

function makeEntry(overrides: Partial<Entry>): Entry {
  return {
    id: overrides.id ?? "e-1",
    seriesId: overrides.seriesId ?? "e",
    kind: overrides.kind ?? "expense",
    schedule: overrides.schedule ?? "one_time",
    name: overrides.name ?? "Lidl",
    subtitle: overrides.subtitle ?? null,
    categoryId: overrides.categoryId ?? "groceries",
    amountMinor: overrides.amountMinor ?? 4500,
    date: overrides.date ?? "2026-12-01",
    frequencyMonths: overrides.frequencyMonths ?? null,
    endDate: overrides.endDate ?? null,
    totalMonths: overrides.totalMonths ?? null,
    updatedAt: overrides.updatedAt ?? 100,
    instalmentOffset: overrides.instalmentOffset ?? 0,
  };
}

function makeTemplate(overrides: Partial<Template>): Template {
  return {
    id: overrides.id ?? "t-1",
    label: overrides.label ?? null,
    kind: overrides.kind ?? "expense",
    schedule: overrides.schedule ?? "one_time",
    name: overrides.name ?? "Claude",
    subtitle: overrides.subtitle ?? null,
    categoryId: overrides.categoryId ?? "subscriptions",
    amountMinor: overrides.amountMinor ?? null,
    frequencyMonths: overrides.frequencyMonths ?? null,
    totalMonths: overrides.totalMonths ?? null,
    updatedAt: overrides.updatedAt ?? 100,
  };
}

describe("buildTitleSuggestions", () => {
  it("returns empty array for blank query", () => {
    expect(buildTitleSuggestions("   ", [makeTemplate({})], [makeEntry({})])).toEqual([]);
  });

  it("places matched templates before history, ranks prefix matches, and skips empty templates", () => {
    const templates = [
      makeTemplate({ id: "blank", label: null, name: "" }),
      makeTemplate({ id: "sub", label: "My Claude", name: "Claude", subtitle: "Max", amountMinor: 9900 }),
      makeTemplate({ id: "pre", label: null, name: "Claude", subtitle: "Pro", amountMinor: 2100 }),
    ];
    const entries = [
      makeEntry({ id: "h1", name: "Super Claude", date: "2026-12-20", amountMinor: 500 }),
      makeEntry({ id: "h2", name: "Claude Code", date: "2026-12-10", amountMinor: 2000 }),
      makeEntry({ id: "h3", name: "Claude", subtitle: "Pro", date: "2026-12-05", amountMinor: 2100 }),
    ];

    const res = buildTitleSuggestions("claude", templates, entries);
    expect(res.map((r) => `${r.source}:${r.name}:${r.subtitle ?? ""}`)).toEqual([
      "template:Claude:Pro",
      "template:Claude:Max",
      "history:Claude:Pro",
      "history:Claude Code:",
      "history:Super Claude:",
    ]);
  });

  it("deduplicates history by (title, subtitle, amount) keeping most recent", () => {
    const entries = [
      makeEntry({ id: "1", name: "Google One", subtitle: "Pro", amountMinor: 2000, date: "2026-11-01" }),
      makeEntry({ id: "2", name: "Google One", subtitle: "Pro", amountMinor: 2000, date: "2026-12-06" }),
      makeEntry({ id: "3", name: "Google One", subtitle: "Ultra", amountMinor: 10000, date: "2026-12-18" }),
      makeEntry({ id: "4", name: "Google One", subtitle: "Prorata", amountMinor: 1000, date: "2026-12-18", updatedAt: 200 }),
    ];

    const res = buildTitleSuggestions("google", [], entries);
    expect(res).toHaveLength(3);
    expect(res[0]).toMatchObject({ name: "Google One", subtitle: "Prorata", amountMinor: 1000 });
    expect(res[1]).toMatchObject({ name: "Google One", subtitle: "Ultra", amountMinor: 10000 });
    expect(res[2]).toMatchObject({ name: "Google One", subtitle: "Pro", amountMinor: 2000, date: "2026-12-06" });
  });
});

describe("buildRecentVariantsForTitle", () => {
  it("scopes strictly to exact title and deduplicates subtitle + amount sorted by recency", () => {
    const entries = [
      makeEntry({ id: "1", name: "Lidl", amountMinor: 6420, date: "2026-11-22" }),
      makeEntry({ id: "2", name: "Lidl", amountMinor: 4680, date: "2026-12-14" }),
      makeEntry({ id: "3", name: "Lidl", amountMinor: 4680, date: "2026-12-01" }),
      makeEntry({ id: "4", name: "Lidl", amountMinor: 5240, date: "2026-12-21" }),
      makeEntry({ id: "5", name: "Lidl", subtitle: "Snacks", amountMinor: 1290, date: "2026-11-29" }),
      makeEntry({ id: "6", name: "Lidl Gas", amountMinor: 3000, date: "2026-12-25" }),
    ];

    const variants = buildRecentVariantsForTitle("  lidl ", entries);
    expect(variants.map((v) => `${v.subtitle ?? ""}|${v.amountMinor}`)).toEqual([
      "|5240",
      "|4680",
      "Snacks|1290",
      "|6420",
    ]);
  });
});

describe("inferAutoCategory", () => {
  it("picks most frequent matching category and breaks ties by recency, ignoring archived", () => {
    const entries = [
      makeEntry({ id: "1", name: "Lidl", categoryId: "dining", date: "2026-12-22" }),
      makeEntry({ id: "2", name: "Lidl", categoryId: "groceries", date: "2026-12-10" }),
      makeEntry({ id: "3", name: "Lidl", categoryId: "groceries", date: "2026-12-01" }),
      makeEntry({ id: "4", name: "Old", categoryId: "legacy", date: "2026-12-22" }),
      makeEntry({ id: "5", name: "Claude", categoryId: "subscriptions", date: "2026-12-01" }),
      makeEntry({ id: "6", name: "Claude", categoryId: "dining", date: "2026-12-15" }),
    ];

    expect(inferAutoCategory("Lidl", entries, categories)).toBe("groceries");
    expect(inferAutoCategory("Claude", entries, categories)).toBe("dining");
    expect(inferAutoCategory("Old", entries, categories)).toBeNull();
    expect(inferAutoCategory("Cl", entries, categories)).toBe("dining");
    expect(inferAutoCategory("C", entries, categories)).toBeNull();
  });
});
