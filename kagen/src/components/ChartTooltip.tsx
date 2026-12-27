import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import {
  computePointTooltipPosition,
  isTooltipOnLeft,
  type ChartPointerMode,
} from "../chartScrub.ts";

interface ChartTooltipProps {
  containerRef: RefObject<HTMLDivElement | null>;
  activeIndex: number;
  pointCount: number;
  pointerMode: ChartPointerMode;
  pointSvgX: number;
  pointSvgY: number;
  viewBoxWidth: number;
  viewBoxHeight: number;
  cornerTop?: string;
  className?: string;
  children: ReactNode;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function ChartTooltip({
  containerRef,
  activeIndex,
  pointCount,
  pointerMode,
  pointSvgX,
  pointSvgY,
  viewBoxWidth,
  viewBoxHeight,
  cornerTop = "0px",
  className = "px-2.5 py-1.5",
  children,
}: ChartTooltipProps) {
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const wasFollowingRef = useRef(false);
  const repositionOnResizeRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const applyPosition = (allowGlide: boolean) => {
      const tooltip = tooltipRef.current;
      const container = containerRef.current;
      if (!tooltip) {
        return;
      }

      if (pointerMode === "corner") {
        wasFollowingRef.current = false;
        tooltip.style.transition = "none";
        tooltip.style.top = cornerTop;
        if (isTooltipOnLeft(activeIndex, pointCount)) {
          tooltip.style.left = "0.5rem";
          tooltip.style.right = "";
        } else {
          tooltip.style.right = "0.5rem";
          tooltip.style.left = "";
        }
        return;
      }

      if (!container) {
        return;
      }

      const { left, top } = computePointTooltipPosition({
        pointSvgX,
        pointSvgY,
        viewBoxWidth,
        viewBoxHeight,
        containerWidth: container.clientWidth,
        containerHeight: container.clientHeight,
        tooltipWidth: tooltip.offsetWidth,
        tooltipHeight: tooltip.offsetHeight,
      });

      const shouldGlide = allowGlide && wasFollowingRef.current && !prefersReducedMotion();
      tooltip.style.transition = shouldGlide ? "left 70ms ease-out, top 70ms ease-out" : "none";
      tooltip.style.right = "";
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
      wasFollowingRef.current = true;
    };

    repositionOnResizeRef.current = () => applyPosition(false);
    applyPosition(true);
  }, [
    containerRef,
    activeIndex,
    pointCount,
    pointerMode,
    pointSvgX,
    pointSvgY,
    viewBoxWidth,
    viewBoxHeight,
    cornerTop,
  ]);

  useEffect(() => {
    if (pointerMode !== "follow" || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    let lastWidth = container.clientWidth;
    let lastHeight = container.clientHeight;
    const observer = new ResizeObserver(() => {
      const nextWidth = container.clientWidth;
      const nextHeight = container.clientHeight;
      if (nextWidth === lastWidth && nextHeight === lastHeight) {
        return;
      }
      lastWidth = nextWidth;
      lastHeight = nextHeight;
      repositionOnResizeRef.current?.();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, pointerMode]);

  return (
    <div
      ref={tooltipRef}
      className={`pointer-events-none absolute z-10 w-max max-w-[calc(100%-0.75rem)] rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] text-xs shadow-lg ${className}`}
    >
      {children}
    </div>
  );
}
