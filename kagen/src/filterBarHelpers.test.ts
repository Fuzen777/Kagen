import { describe, expect, it, vi } from "vitest";
import {
  SCHEDULE_FILTER_OPTIONS,
  TYPE_FILTER_OPTIONS,
  categoryFilterOptions,
  collectActiveFilters,
  type FilterGroup,
} from "./filterBarHelpers.ts";

const group = (id: string, value: string, more: Partial<FilterGroup> = {}): FilterGroup => ({
  id,
  label: id,
  control: "segments",
  options: TYPE_FILTER_OPTIONS,
  value,
  onChange: () => {},
  ...more,
});

describe("collectActiveFilters", () => {
  it("lists nothing while every filter shows everything", () => {
    expect(
      collectActiveFilters(
        [group("type", "all")],
        [{ id: "ended", label: "Show Ended", checked: false, onChange: () => {} }],
      ),
    ).toEqual([]);
  });

  it("names each active filter and removes only that one", () => {
    const onType = vi.fn();
    const onSchedule = vi.fn();
    const onEnded = vi.fn();
    const active = collectActiveFilters(
      [
        group("type", "expense", { onChange: onType }),
        group("schedule", "one_time", { options: SCHEDULE_FILTER_OPTIONS, onChange: onSchedule }),
      ],
      [{ id: "ended", label: "Show Ended", checked: true, onChange: onEnded }],
    );
    expect(active.map((filter) => filter.label)).toEqual(["Expenses", "One-Time", "Show Ended"]);
    active[0].clear();
    expect(onType).toHaveBeenCalledWith("all");
    expect(onSchedule).not.toHaveBeenCalled();
    active[2].clear();
    expect(onEnded).toHaveBeenCalledWith(false);
  });

  it("still shows a filter whose option is gone, so it can be removed", () => {
    expect(collectActiveFilters([group("category", "deleted")])[0].label).toBe("deleted");
  });
});

describe("categoryFilterOptions", () => {
  const categories = [
    { id: "dining", name: "Dining", archived: false },
    { id: "games", name: "Games", archived: true },
  ];

  it("starts with every category and leaves archived ones out", () => {
    expect(categoryFilterOptions(categories, "all").map((option) => option.id)).toEqual([
      "all",
      "dining",
    ]);
  });

  it("keeps an archived category that is being filtered on", () => {
    expect(categoryFilterOptions(categories, "games").at(-1)).toEqual({
      id: "games",
      label: "Games",
    });
  });
});
