export const AMOUNT_INPUT_TOOLTIP = "Scroll or Up/Down to step · Supports math (+ − × ÷)";
export const TOOLTIP_REARM_DISTANCE_PX = 6;

export interface PointerPoint {
  x: number;
  y: number;
}

export function isHoverTooltipPointerType(pointerType: string): boolean {
  return pointerType === "mouse" || pointerType === "pen";
}

export function isModifierOnlyKey(key: string): boolean {
  return key === "Shift" || key === "Control" || key === "Alt" || key === "Meta";
}

export interface TooltipMoveDecision {
  shouldRestore: boolean;
  nextAnchor: PointerPoint | null;
}

export function evaluateTooltipPointerMove(
  suppressed: boolean,
  pointerType: string,
  anchor: PointerPoint | null,
  current: PointerPoint,
  thresholdPx = TOOLTIP_REARM_DISTANCE_PX,
): TooltipMoveDecision {
  if (!suppressed || !isHoverTooltipPointerType(pointerType)) {
    return { shouldRestore: false, nextAnchor: anchor };
  }
  if (!anchor) {
    return { shouldRestore: false, nextAnchor: current };
  }
  const distance = Math.hypot(current.x - anchor.x, current.y - anchor.y);
  if (distance >= thresholdPx) {
    return { shouldRestore: true, nextAnchor: null };
  }
  return { shouldRestore: false, nextAnchor: anchor };
}
