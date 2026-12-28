import { describe, expect, it } from "vitest";
import {
  LONG_PRESS_MOVE_TOLERANCE_PX,
  POST_LONG_PRESS_SUPPRESS_MS,
  hasExceededLongPressDrift,
  isTouchLongPressPointer,
  isWithinSuppressWindow,
} from "./touchContextMenu.ts";

describe("isTouchLongPressPointer", () => {
  it("allows only primary touch pointers", () => {
    expect(isTouchLongPressPointer("touch", true)).toBe(true);
    expect(isTouchLongPressPointer("touch", false)).toBe(false);
    expect(isTouchLongPressPointer("mouse", true)).toBe(false);
    expect(isTouchLongPressPointer("pen", true)).toBe(false);
    expect(isTouchLongPressPointer("", true)).toBe(false);
  });
});

describe("hasExceededLongPressDrift", () => {
  it("stays false within tolerance including exact boundary", () => {
    const origin = { x: 100, y: 200 };
    expect(hasExceededLongPressDrift(origin, { x: 100, y: 200 })).toBe(false);
    expect(
      hasExceededLongPressDrift(origin, { x: 100 + LONG_PRESS_MOVE_TOLERANCE_PX, y: 200 }),
    ).toBe(false);
    expect(hasExceededLongPressDrift(origin, { x: 106, y: 208 })).toBe(false);
  });

  it("returns true once pointer drifts past tolerance", () => {
    const origin = { x: 100, y: 200 };
    expect(hasExceededLongPressDrift(origin, { x: 111, y: 200 })).toBe(true);
    expect(hasExceededLongPressDrift(origin, { x: 100, y: 211 })).toBe(true);
    expect(hasExceededLongPressDrift(origin, { x: 108, y: 208 })).toBe(true);
  });
});

describe("isWithinSuppressWindow", () => {
  it("handles null, negative deltas, inside window, and expired window", () => {
    expect(isWithinSuppressWindow(null, 1000)).toBe(false);
    expect(isWithinSuppressWindow(1000, 999)).toBe(false);
    expect(isWithinSuppressWindow(1000, 1000)).toBe(true);
    expect(isWithinSuppressWindow(1000, 1000 + POST_LONG_PRESS_SUPPRESS_MS)).toBe(true);
    expect(isWithinSuppressWindow(1000, 1000 + POST_LONG_PRESS_SUPPRESS_MS + 1)).toBe(false);
  });
});
