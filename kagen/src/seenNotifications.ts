/** Whether someone is likely looking at Kagen: it is on screen and has the keyboard. */
export function isInFront(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

/**
 * Whether a message goes into the history already read, so the bell doesn't count it. With Kagen in front, only warnings
 * and errors count, until they are pointed at or tapped. Behind other windows, everything does.
 */
export function isSeenAtOnce(tone: "info" | "success" | "warning" | "error", inFront: boolean): boolean {
  return inFront && (tone === "info" || tone === "success");
}
