import { describe, expect, it } from "vitest";
import {
  computePointTooltipPosition,
  isFollowPointerType,
  isTooltipOnLeft,
  resolveChartPointIndex,
  shouldLockHorizontalScrub,
} from "./chartScrub.ts";

describe("resolveChartPointIndex", () => {
  it("returns null for empty points or non-positive width", () => {
    expect(resolveChartPointIndex(100, 0, 320, { pointCount: 0, viewBoxWidth: 420, padX: 10 })).toBeNull();
    expect(resolveChartPointIndex(100, 0, 0, { pointCount: 5, viewBoxWidth: 420, padX: 10 })).toBeNull();
    expect(resolveChartPointIndex(100, 0, -20, { pointCount: 5, viewBoxWidth: 420, padX: 10 })).toBeNull();
  });

  it("always returns 0 for a single-point chart", () => {
    expect(resolveChartPointIndex(0, 0, 320, { pointCount: 1, viewBoxWidth: 560, padX: 20 })).toBe(0);
    expect(resolveChartPointIndex(320, 0, 320, { pointCount: 1, viewBoxWidth: 560, padX: 20 })).toBe(0);
  });

  it("maps left, mid, and right positions accurately on BalanceCurve metrics", () => {
    const metrics = { pointCount: 31, viewBoxWidth: 420, padX: 10 };
    expect(resolveChartPointIndex(10, 0, 420, metrics)).toBe(0);
    expect(resolveChartPointIndex(210, 0, 420, metrics)).toBe(15);
    expect(resolveChartPointIndex(410, 0, 420, metrics)).toBe(30);
  });

  it("maps positions accurately on SavingsCurve metrics when DOM width is scaled", () => {
    const metrics = { pointCount: 11, viewBoxWidth: 560, padX: 16 };
    const rectLeft = 24;
    const rectWidth = 320;
    const plotStart = rectLeft + (16 / 560) * rectWidth;
    const plotEnd = rectLeft + ((560 - 16) / 560) * rectWidth;
    expect(resolveChartPointIndex(plotStart, rectLeft, rectWidth, metrics)).toBe(0);
    expect(resolveChartPointIndex((plotStart + plotEnd) / 2, rectLeft, rectWidth, metrics)).toBe(5);
    expect(resolveChartPointIndex(plotEnd, rectLeft, rectWidth, metrics)).toBe(10);
  });

  it("maps positions accurately on InsightsChart metrics and clamps out-of-bounds", () => {
    const metrics = { pointCount: 12, viewBoxWidth: 560, padX: 20 };
    expect(resolveChartPointIndex(-50, 0, 560, metrics)).toBe(0);
    expect(resolveChartPointIndex(20, 0, 560, metrics)).toBe(0);
    expect(resolveChartPointIndex(540, 0, 560, metrics)).toBe(11);
    expect(resolveChartPointIndex(900, 0, 560, metrics)).toBe(11);
  });
});

describe("shouldLockHorizontalScrub", () => {
  it("ignores small jitter below threshold", () => {
    expect(shouldLockHorizontalScrub(100, 100, 104, 101)).toBe(false);
    expect(shouldLockHorizontalScrub(100, 100, 100, 105)).toBe(false);
  });

  it("does not lock on predominantly vertical swipes", () => {
    expect(shouldLockHorizontalScrub(100, 100, 108, 120)).toBe(false);
    expect(shouldLockHorizontalScrub(100, 100, 106, 107)).toBe(false);
  });

  it("locks on horizontal swipes and exact 45-degree boundary", () => {
    expect(shouldLockHorizontalScrub(100, 100, 106, 100)).toBe(true);
    expect(shouldLockHorizontalScrub(100, 100, 90, 103)).toBe(true);
    expect(shouldLockHorizontalScrub(100, 100, 106, 106)).toBe(true);
  });
});

describe("isTooltipOnLeft", () => {
  it("keeps tooltip on right for single-point charts, left half, and exact midpoint", () => {
    expect(isTooltipOnLeft(0, 1)).toBe(false);
    expect(isTooltipOnLeft(0, 5)).toBe(false);
    expect(isTooltipOnLeft(2, 5)).toBe(false);
  });

  it("flips tooltip to left once past the midpoint", () => {
    expect(isTooltipOnLeft(3, 5)).toBe(true);
    expect(isTooltipOnLeft(4, 5)).toBe(true);
    expect(isTooltipOnLeft(6, 12)).toBe(true);
  });
});

describe("isFollowPointerType", () => {
  it("returns true for mouse and pen, false for touch and unknown", () => {
    expect(isFollowPointerType("mouse")).toBe(true);
    expect(isFollowPointerType("pen")).toBe(true);
    expect(isFollowPointerType("touch")).toBe(false);
    expect(isFollowPointerType("")).toBe(false);
  });
});

describe("computePointTooltipPosition", () => {
  it("places tooltip 14 px right of a left-side point and centers vertically", () => {
    const pos = computePointTooltipPosition({
      pointSvgX: 100,
      pointSvgY: 60,
      viewBoxWidth: 400,
      viewBoxHeight: 120,
      containerWidth: 400,
      containerHeight: 120,
      tooltipWidth: 140,
      tooltipHeight: 50,
    });
    expect(pos).toEqual({ left: 114, top: 35, flippedLeft: false });
  });

  it("flips tooltip left when right placement would overflow container", () => {
    const pos = computePointTooltipPosition({
      pointSvgX: 300,
      pointSvgY: 60,
      viewBoxWidth: 400,
      viewBoxHeight: 120,
      containerWidth: 400,
      containerHeight: 120,
      tooltipWidth: 140,
      tooltipHeight: 50,
    });
    expect(pos).toEqual({ left: 146, top: 35, flippedLeft: true });
  });

  it("clamps left inside narrow containers where neither side fits", () => {
    const pos = computePointTooltipPosition({
      pointSvgX: 90,
      pointSvgY: 60,
      viewBoxWidth: 180,
      viewBoxHeight: 120,
      containerWidth: 180,
      containerHeight: 120,
      tooltipWidth: 160,
      tooltipHeight: 50,
    });
    expect(pos).toEqual({ left: 6, top: 35, flippedLeft: true });
  });

  it("clamps top for top-edge, bottom-edge, and short compact charts", () => {
    expect(
      computePointTooltipPosition({
        pointSvgX: 100,
        pointSvgY: 4,
        viewBoxWidth: 400,
        viewBoxHeight: 120,
        containerWidth: 400,
        containerHeight: 120,
        tooltipWidth: 140,
        tooltipHeight: 50,
      }).top,
    ).toBe(4);

    expect(
      computePointTooltipPosition({
        pointSvgX: 100,
        pointSvgY: 116,
        viewBoxWidth: 400,
        viewBoxHeight: 120,
        containerWidth: 400,
        containerHeight: 120,
        tooltipWidth: 140,
        tooltipHeight: 50,
      }).top,
    ).toBe(66);

    expect(
      computePointTooltipPosition({
        pointSvgX: 100,
        pointSvgY: 60,
        viewBoxWidth: 420,
        viewBoxHeight: 84,
        containerWidth: 420,
        containerHeight: 84,
        tooltipWidth: 140,
        tooltipHeight: 76,
      }).top,
    ).toBe(4);
  });
});
