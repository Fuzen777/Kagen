import { describe, expect, it } from "vitest";
import {
  evaluateTooltipPointerMove,
  isHoverTooltipPointerType,
  isModifierOnlyKey,
} from "./amountTooltip.ts";

describe("isHoverTooltipPointerType", () => {
  it("returns true for mouse and pen, false for touch and unknown", () => {
    expect(isHoverTooltipPointerType("mouse")).toBe(true);
    expect(isHoverTooltipPointerType("pen")).toBe(true);
    expect(isHoverTooltipPointerType("touch")).toBe(false);
    expect(isHoverTooltipPointerType("")).toBe(false);
  });
});

describe("isModifierOnlyKey", () => {
  it("identifies standalone modifier keys only", () => {
    expect(isModifierOnlyKey("Shift")).toBe(true);
    expect(isModifierOnlyKey("Control")).toBe(true);
    expect(isModifierOnlyKey("Alt")).toBe(true);
    expect(isModifierOnlyKey("Meta")).toBe(true);
    expect(isModifierOnlyKey("1")).toBe(false);
    expect(isModifierOnlyKey("+")).toBe(false);
    expect(isModifierOnlyKey("ArrowUp")).toBe(false);
    expect(isModifierOnlyKey("=")).toBe(false);
    expect(isModifierOnlyKey("Backspace")).toBe(false);
  });
});

describe("evaluateTooltipPointerMove", () => {
  it("is a no-op when not suppressed or for touch events", () => {
    const anchor = { x: 100, y: 100 };
    expect(evaluateTooltipPointerMove(false, "mouse", anchor, { x: 200, y: 200 })).toEqual({
      shouldRestore: false,
      nextAnchor: anchor,
    });
    expect(evaluateTooltipPointerMove(true, "touch", anchor, { x: 200, y: 200 })).toEqual({
      shouldRestore: false,
      nextAnchor: anchor,
    });
  });

  it("captures the first pointer position as anchor without restoring", () => {
    const first = { x: 40, y: 80 };
    expect(evaluateTooltipPointerMove(true, "mouse", null, first)).toEqual({
      shouldRestore: false,
      nextAnchor: first,
    });
  });

  it("ignores small jitter below threshold and restores once threshold is met", () => {
    const anchor = { x: 100, y: 100 };
    expect(evaluateTooltipPointerMove(true, "mouse", anchor, { x: 103, y: 104 })).toEqual({
      shouldRestore: false,
      nextAnchor: anchor,
    });
    expect(evaluateTooltipPointerMove(true, "mouse", anchor, { x: 106, y: 100 })).toEqual({
      shouldRestore: true,
      nextAnchor: null,
    });
    expect(evaluateTooltipPointerMove(true, "pen", anchor, { x: 104, y: 105 })).toEqual({
      shouldRestore: true,
      nextAnchor: null,
    });
  });
});
