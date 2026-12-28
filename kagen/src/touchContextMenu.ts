import { useCallback, useEffect, useRef } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useContextMenu, type ReactContextMenuEntry } from "@fuzen/ui/react";

export const LONG_PRESS_DELAY_MS = 450;
export const LONG_PRESS_FEEDBACK_DELAY_MS = 80;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10;
export const POST_LONG_PRESS_SUPPRESS_MS = 650;
export const LONG_PRESS_HAPTIC_MS = 15;

export interface TouchOrigin {
  x: number;
  y: number;
}

export function isTouchLongPressPointer(pointerType: string, isPrimary = true): boolean {
  return pointerType === "touch" && isPrimary;
}

export function hasExceededLongPressDrift(
  origin: TouchOrigin,
  current: TouchOrigin,
  tolerancePx = LONG_PRESS_MOVE_TOLERANCE_PX,
): boolean {
  return Math.hypot(current.x - origin.x, current.y - origin.y) > tolerancePx;
}

export function isWithinSuppressWindow(
  triggeredAtMs: number | null,
  nowMs: number,
  windowMs = POST_LONG_PRESS_SUPPRESS_MS,
): boolean {
  return triggeredAtMs !== null && nowMs >= triggeredAtMs && nowMs - triggeredAtMs <= windowMs;
}

interface ActiveLongPress {
  pointerId: number;
  element: HTMLButtonElement;
  origin: TouchOrigin;
  feedbackTimer: number | null;
  fireTimer: number | null;
  detachScroll: () => void;
}

interface LastTriggered {
  element: HTMLButtonElement;
  atMs: number;
  consumedClick: boolean;
}

export interface TouchContextMenuTriggerOptions {
  onTap: () => void;
  getItems: () => ReactContextMenuEntry[];
}

export interface TouchContextMenuTriggerProps {
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}

export function useTouchContextMenu(): {
  getTriggerProps: (options: TouchContextMenuTriggerOptions) => TouchContextMenuTriggerProps;
} {
  const { openContextMenu } = useContextMenu();
  const activeRef = useRef<ActiveLongPress | null>(null);
  const lastTriggeredRef = useRef<LastTriggered | null>(null);

  const cancelActive = useCallback(() => {
    const active = activeRef.current;
    if (!active) return;
    if (active.feedbackTimer !== null) {
      window.clearTimeout(active.feedbackTimer);
    }
    if (active.fireTimer !== null) {
      window.clearTimeout(active.fireTimer);
    }
    delete active.element.dataset.longPressing;
    active.detachScroll();
    activeRef.current = null;
  }, []);

  useEffect(() => cancelActive, [cancelActive]);

  const getTriggerProps = useCallback(
    ({ onTap, getItems }: TouchContextMenuTriggerOptions): TouchContextMenuTriggerProps => ({
      onPointerDown: (event) => {
        if (event.pointerType === "mouse") {
          lastTriggeredRef.current = null;
          return;
        }
        if (!isTouchLongPressPointer(event.pointerType, event.isPrimary)) {
          return;
        }
        cancelActive();
        const element = event.currentTarget;
        const pointerId = event.pointerId;
        const origin: TouchOrigin = { x: event.clientX, y: event.clientY };

        const onScroll = () => cancelActive();
        window.addEventListener("scroll", onScroll, { capture: true, passive: true });
        const detachScroll = () => {
          window.removeEventListener("scroll", onScroll, { capture: true });
        };

        const feedbackTimer = window.setTimeout(() => {
          if (activeRef.current?.pointerId === pointerId) {
            element.dataset.longPressing = "true";
          }
        }, LONG_PRESS_FEEDBACK_DELAY_MS);

        const fireTimer = window.setTimeout(() => {
          cancelActive();
          lastTriggeredRef.current = {
            element,
            atMs: Date.now(),
            consumedClick: false,
          };
          try {
            window.getSelection()?.removeAllRanges();
          } catch {
            // Ignore environments without selection APIs.
          }
          try {
            if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
              navigator.vibrate(LONG_PRESS_HAPTIC_MS);
            }
          } catch {
            // Ignore blocked vibration calls.
          }
          openContextMenu(origin, getItems());
        }, LONG_PRESS_DELAY_MS);

        activeRef.current = {
          pointerId,
          element,
          origin,
          feedbackTimer,
          fireTimer,
          detachScroll,
        };
      },
      onPointerMove: (event) => {
        const active = activeRef.current;
        if (!active || active.pointerId !== event.pointerId) return;
        if (hasExceededLongPressDrift(active.origin, { x: event.clientX, y: event.clientY })) {
          cancelActive();
        }
      },
      onPointerUp: (event) => {
        if (activeRef.current?.pointerId === event.pointerId) {
          cancelActive();
        }
      },
      onPointerCancel: (event) => {
        if (activeRef.current?.pointerId === event.pointerId) {
          cancelActive();
        }
      },
      onClick: (event) => {
        const last = lastTriggeredRef.current;
        if (
          last &&
          last.element === event.currentTarget &&
          !last.consumedClick &&
          isWithinSuppressWindow(last.atMs, Date.now())
        ) {
          last.consumedClick = true;
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        onTap();
      },
      onContextMenu: (event) => {
        const last = lastTriggeredRef.current;
        if (
          last &&
          last.element === event.currentTarget &&
          isWithinSuppressWindow(last.atMs, Date.now())
        ) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        openContextMenu(event, getItems());
      },
    }),
    [cancelActive, openContextMenu],
  );

  return { getTriggerProps };
}
