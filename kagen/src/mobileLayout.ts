export function isCompactMobileLandscapeViewport(
  isDesktop: boolean,
  width: number,
  height: number,
): boolean {
  return !isDesktop && width >= 768 && height <= 520;
}
