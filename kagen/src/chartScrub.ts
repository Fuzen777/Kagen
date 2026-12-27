import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

export type ChartPointerMode = "follow" | "corner";

export interface ChartAxisMetrics {
  pointCount: number;
  viewBoxWidth: number;
  padX: number;
}

export interface PointTooltipPositionInput {
  pointSvgX: number;
  pointSvgY: number;
  viewBoxWidth: number;
  viewBoxHeight: number;
  containerWidth: number;
  containerHeight: number;
  tooltipWidth: number;
  tooltipHeight: number;
  offsetX?: number;
  edgePadX?: number;
  edgePadY?: number;
}

export interface PointTooltipPosition {
  left: number;
  top: number;
  flippedLeft: boolean;
}

export function isFollowPointerType(pointerType: string): boolean {
  return pointerType === "mouse" || pointerType === "pen";
}

export function computePointTooltipPosition(
  input: PointTooltipPositionInput,
): PointTooltipPosition {
  const offsetX = input.offsetX ?? 14;
  const edgePadX = input.edgePadX ?? 6;
  const edgePadY = input.edgePadY ?? 4;
  const safeViewW = Math.max(input.viewBoxWidth, 1);
  const safeViewH = Math.max(input.viewBoxHeight, 1);
  const pointPxX = (input.pointSvgX / safeViewW) * input.containerWidth;
  const pointPxY = (input.pointSvgY / safeViewH) * input.containerHeight;
  const maxLeft = Math.max(edgePadX, input.containerWidth - input.tooltipWidth - edgePadX);
  const maxTop = Math.max(edgePadY, input.containerHeight - input.tooltipHeight - edgePadY);
  const preferRight =
    pointPxX + offsetX + input.tooltipWidth <= input.containerWidth - edgePadX;
  const rawLeft = preferRight
    ? pointPxX + offsetX
    : pointPxX - input.tooltipWidth - offsetX;
  const left = Math.min(maxLeft, Math.max(edgePadX, rawLeft));
  const top = Math.min(maxTop, Math.max(edgePadY, pointPxY - input.tooltipHeight / 2));
  return { left, top, flippedLeft: !preferRight };
}

export function resolveChartPointIndex(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  metrics: ChartAxisMetrics,
): number | null {
  if (metrics.pointCount <= 0 || rectWidth <= 0) {
    return null;
  }
  if (metrics.pointCount === 1) {
    return 0;
  }
  const svgX = ((clientX - rectLeft) / rectWidth) * metrics.viewBoxWidth;
  const plotWidth = Math.max(metrics.viewBoxWidth - metrics.padX * 2, 1);
  const ratio = Math.min(1, Math.max(0, (svgX - metrics.padX) / plotWidth));
  return Math.round(ratio * (metrics.pointCount - 1));
}

export function shouldLockHorizontalScrub(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx = 6,
): boolean {
  const dx = Math.abs(currentX - startX);
  const dy = Math.abs(currentY - startY);
  return dx >= thresholdPx && dx >= dy;
}

export function isTooltipOnLeft(activeIndex: number, pointCount: number): boolean {
  return pointCount > 1 && activeIndex / (pointCount - 1) > 0.5;
}

interface GestureState {
  pointerId: number | null;
  startX: number;
  startY: number;
  lockedHorizontal: boolean;
  priorIndex: number | null;
}

export interface ChartScrubResult {
  containerRef: RefObject<HTMLDivElement | null>;
  activeIndex: number | null;
  pointerMode: ChartPointerMode;
  svgProps: {
    onPointerDown: (e: ReactPointerEvent<SVGSVGElement>) => void;
    onPointerMove: (e: ReactPointerEvent<SVGSVGElement>) => void;
    onPointerUp: (e: ReactPointerEvent<SVGSVGElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<SVGSVGElement>) => void;
    onPointerLeave: (e: ReactPointerEvent<SVGSVGElement>) => void;
  };
}

export function useChartScrub(metrics: ChartAxisMetrics): ChartScrubResult {
  const [rawActiveIndex, setRawActiveIndex] = useState<number | null>(null);
  const [isPinned, setIsPinned] = useState(false);
  const [pointerMode, setPointerMode] = useState<ChartPointerMode>("follow");

  const containerRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<GestureState>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lockedHorizontal: false,
    priorIndex: null,
  });

  const activeIndex =
    rawActiveIndex !== null && rawActiveIndex >= 0 && rawActiveIndex < metrics.pointCount
      ? rawActiveIndex
      : null;

  useEffect(() => {
    if (!isPinned) {
      return;
    }
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setRawActiveIndex(null);
        setIsPinned(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown, true);
    };
  }, [isPinned]);

  const indexFromEvent = (e: ReactPointerEvent<SVGSVGElement>): number | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    return resolveChartPointIndex(e.clientX, rect.left, rect.width, metrics);
  };

  const releaseCaptureSafely = (target: SVGSVGElement, pointerId: number) => {
    try {
      if (target.hasPointerCapture(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore synthetic events without active pointer capture.
    }
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const idx = indexFromEvent(e);
    if (idx === null) {
      return;
    }
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lockedHorizontal: false,
      priorIndex: activeIndex,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported synthetic pointer capture calls.
    }
    const follow = isFollowPointerType(e.pointerType);
    setRawActiveIndex(idx);
    setPointerMode(follow ? "follow" : "corner");
    setIsPinned(!follow);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (isFollowPointerType(e.pointerType)) {
      const idx = indexFromEvent(e);
      setPointerMode("follow");
      setIsPinned(false);
      setRawActiveIndex(idx);
      return;
    }
    if (gestureRef.current.pointerId !== e.pointerId) {
      return;
    }
    if (
      !gestureRef.current.lockedHorizontal &&
      shouldLockHorizontalScrub(
        gestureRef.current.startX,
        gestureRef.current.startY,
        e.clientX,
        e.clientY,
      )
    ) {
      gestureRef.current.lockedHorizontal = true;
    }
    const idx = indexFromEvent(e);
    if (idx !== null) {
      setPointerMode("corner");
      setRawActiveIndex(idx);
    }
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (gestureRef.current.pointerId !== e.pointerId) {
      return;
    }
    releaseCaptureSafely(e.currentTarget, e.pointerId);
    const idx = indexFromEvent(e);
    gestureRef.current.pointerId = null;

    if (isFollowPointerType(e.pointerType)) {
      const rect = e.currentTarget.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        setRawActiveIndex(null);
      } else {
        setRawActiveIndex(idx);
      }
      return;
    }

    if (idx !== null) {
      setRawActiveIndex(idx);
    }
  };

  const onPointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (gestureRef.current.pointerId !== e.pointerId) {
      return;
    }
    releaseCaptureSafely(e.currentTarget, e.pointerId);
    const { lockedHorizontal, priorIndex } = gestureRef.current;
    gestureRef.current.pointerId = null;

    if (!isFollowPointerType(e.pointerType) && !lockedHorizontal) {
      setRawActiveIndex(priorIndex);
      setIsPinned(priorIndex !== null);
    }
  };

  const onPointerLeave = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (
      isFollowPointerType(e.pointerType) &&
      gestureRef.current.pointerId === null &&
      !isPinned
    ) {
      setRawActiveIndex(null);
    }
  };

  return {
    containerRef,
    activeIndex,
    pointerMode,
    svgProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
    },
  };
}
