import { isTransferKind } from "./savingsHelpers.ts";
import type { Category, Entry, EntryKind, EntrySchedule, Template } from "./types.ts";

export interface EntrySuggestion {
  key: string;
  source: "template" | "history";
  templateId?: string;
  displayLabel?: string | null;
  kind: EntryKind;
  schedule: EntrySchedule;
  name: string;
  subtitle: string | null;
  categoryId: string;
  accountId?: string;
  transferAccountId?: string;
  amountMinor: number | null;
  frequencyMonths: number | null;
  totalMonths: number | null;
  date: string | null;
}

function compareRecency(a: Entry, b: Entry): number {
  return b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt;
}

function normalizeSubtitle(raw?: string | null): string | null {
  const trimmed = raw?.trim() ?? "";
  return trimmed ? trimmed : null;
}

function entryToSuggestion(entry: Entry): EntrySuggestion {
  const subtitle = normalizeSubtitle(entry.subtitle);
  const fullTotalMonths =
    entry.schedule === "instalment"
      ? (entry.instalmentOffset ?? 0) + (entry.totalMonths ?? 4)
      : entry.totalMonths;

  return {
    key: `h:${entry.name.trim().toLowerCase()}|${(subtitle ?? "").toLowerCase()}|${entry.amountMinor}`,
    source: "history",
    kind: entry.kind,
    schedule: entry.schedule,
    name: entry.name.trim(),
    subtitle,
    categoryId: entry.categoryId,
    accountId: entry.accountId,
    transferAccountId: entry.transferAccountId,
    amountMinor: entry.amountMinor,
    frequencyMonths: entry.schedule === "recurring" ? (entry.frequencyMonths ?? 1) : null,
    totalMonths: entry.schedule === "instalment" ? fullTotalMonths : null,
    date: entry.date,
  };
}

function templatePrimaryLabel(tpl: Template): string {
  const label = tpl.label?.trim() ?? "";
  if (label) return label;
  return tpl.name.trim();
}

export function buildTitleSuggestions(
  query: string,
  templates: Template[],
  entries: Entry[],
): EntrySuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const matchedTemplates = templates
    .filter((tpl) => {
      const label = tpl.label?.trim() ?? "";
      const name = tpl.name.trim();
      const subtitle = tpl.subtitle?.trim() ?? "";
      if (!label && !name) return false;
      return (
        label.toLowerCase().includes(q) ||
        name.toLowerCase().includes(q) ||
        subtitle.toLowerCase().includes(q) ||
        `${name} ${subtitle}`.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const aLabel = templatePrimaryLabel(a).toLowerCase();
      const bLabel = templatePrimaryLabel(b).toLowerCase();
      const aName = a.name.trim().toLowerCase();
      const bName = b.name.trim().toLowerCase();
      const aPrefix = aLabel.startsWith(q) || aName.startsWith(q) ? 0 : 1;
      const bPrefix = bLabel.startsWith(q) || bName.startsWith(q) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      return aLabel.localeCompare(bLabel) || aName.localeCompare(bName);
    })
    .map<EntrySuggestion>((tpl) => ({
      key: `t:${tpl.id}`,
      source: "template",
      templateId: tpl.id,
      displayLabel: normalizeSubtitle(tpl.label),
      kind: tpl.kind,
      schedule: tpl.schedule,
      name: tpl.name.trim(),
      subtitle: normalizeSubtitle(tpl.subtitle),
      categoryId: tpl.categoryId,
      amountMinor: tpl.amountMinor !== null && tpl.amountMinor > 0 ? tpl.amountMinor : null,
      frequencyMonths: tpl.schedule === "recurring" ? tpl.frequencyMonths : null,
      totalMonths: tpl.schedule === "instalment" ? tpl.totalMonths : null,
      date: null,
    }));

  const sortedHistory = [...entries]
    .filter((entry) => {
      const name = entry.name.trim().toLowerCase();
      const subtitle = (entry.subtitle ?? "").trim().toLowerCase();
      return (
        name.includes(q) ||
        subtitle.includes(q) ||
        `${name} ${subtitle}`.includes(q)
      );
    })
    .sort(compareRecency);

  const seenHistory = new Set<string>();
  const dedupedHistory: EntrySuggestion[] = [];
  for (const entry of sortedHistory) {
    const suggestion = entryToSuggestion(entry);
    if (seenHistory.has(suggestion.key)) continue;
    seenHistory.add(suggestion.key);
    dedupedHistory.push(suggestion);
  }

  const rankHistory = (item: EntrySuggestion): number => {
    const name = item.name.toLowerCase();
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    return 2;
  };

  // Preserve recency order inside each match-quality bucket.
  const exact: EntrySuggestion[] = [];
  const prefix: EntrySuggestion[] = [];
  const substring: EntrySuggestion[] = [];
  for (const item of dedupedHistory) {
    const rank = rankHistory(item);
    if (rank === 0) exact.push(item);
    else if (rank === 1) prefix.push(item);
    else substring.push(item);
  }

  return [...matchedTemplates, ...exact, ...prefix, ...substring];
}

export function buildRecentVariantsForTitle(
  title: string,
  entries: Entry[],
): EntrySuggestion[] {
  const q = title.trim().toLowerCase();
  if (!q) return [];

  const matching = [...entries]
    .filter((entry) => entry.name.trim().toLowerCase() === q)
    .sort(compareRecency);

  const seen = new Set<string>();
  const variants: EntrySuggestion[] = [];
  for (const entry of matching) {
    const subtitle = normalizeSubtitle(entry.subtitle);
    const dedupeKey = `${(subtitle ?? "").toLowerCase()}|${entry.amountMinor}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    variants.push(entryToSuggestion(entry));
  }

  return variants;
}

export function inferAutoCategory(
  title: string,
  entries: Entry[],
  categories: Category[],
): string | null {
  const q = title.trim().toLowerCase();
  if (!q) return null;

  const activeSet = new Set(categories.filter((c) => !c.archived).map((c) => c.id));
  const exactMatches = entries.filter(
    (entry) =>
      !isTransferKind(entry.kind) &&
      entry.name.trim().toLowerCase() === q &&
      activeSet.has(entry.categoryId),
  );

  const pool =
    exactMatches.length > 0
      ? exactMatches
      : q.length >= 2
        ? entries.filter(
            (entry) =>
              !isTransferKind(entry.kind) &&
              entry.name.trim().toLowerCase().startsWith(q) &&
              activeSet.has(entry.categoryId),
          )
        : [];

  if (pool.length === 0) return null;

  const stats = new Map<
    string,
    { count: number; latestDate: string; latestUpdatedAt: number }
  >();
  for (const entry of pool) {
    const existing = stats.get(entry.categoryId);
    if (!existing) {
      stats.set(entry.categoryId, {
        count: 1,
        latestDate: entry.date,
        latestUpdatedAt: entry.updatedAt,
      });
      continue;
    }
    existing.count += 1;
    const isNewer =
      entry.date.localeCompare(existing.latestDate) > 0 ||
      (entry.date === existing.latestDate &&
        entry.updatedAt > existing.latestUpdatedAt);
    if (isNewer) {
      existing.latestDate = entry.date;
      existing.latestUpdatedAt = entry.updatedAt;
    }
  }

  let bestId: string | null = null;
  let best: { count: number; latestDate: string; latestUpdatedAt: number } | null =
    null;
  for (const [catId, info] of stats.entries()) {
    if (!best) {
      bestId = catId;
      best = info;
      continue;
    }
    const beats =
      info.count > best.count ||
      (info.count === best.count &&
        (info.latestDate.localeCompare(best.latestDate) > 0 ||
          (info.latestDate === best.latestDate &&
            info.latestUpdatedAt > best.latestUpdatedAt)));
    if (beats) {
      bestId = catId;
      best = info;
    }
  }

  return bestId;
}
