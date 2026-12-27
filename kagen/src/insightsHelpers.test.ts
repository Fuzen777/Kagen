import { describe, expect, it } from "vitest";
import { computeInsightsLabelIndices } from "./insightsHelpers.ts";

describe("computeInsightsLabelIndices", () => {
  it("shows every label when point count fits within maxLabels", () => {
    expect([...computeInsightsLabelIndices(0)]).toEqual([]);
    expect([...computeInsightsLabelIndices(1)]).toEqual([0]);
    expect([...computeInsightsLabelIndices(6)]).toEqual([0, 1, 2, 3, 4, 5]);
    expect([...computeInsightsLabelIndices(7)]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("always includes first and last labels and thins wider ranges cleanly", () => {
    for (const count of [12, 24, 36]) {
      const idxs = [...computeInsightsLabelIndices(count, 7)].sort((a, b) => a - b);
      expect(idxs[0]).toBe(0);
      expect(idxs[idxs.length - 1]).toBe(count - 1);
      expect(idxs.length).toBeLessThanOrEqual(7);
      // Ensure adjacent labels have comfortable spacing so text does not collide.
      for (let i = 1; i < idxs.length; i++) {
        expect(idxs[i] - idxs[i - 1]).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
