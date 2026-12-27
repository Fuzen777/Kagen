export function computeInsightsLabelIndices(
  count: number,
  maxLabels = 7,
): Set<number> {
  const indices = new Set<number>();
  if (count <= 0) return indices;
  if (count <= maxLabels) {
    for (let i = 0; i < count; i++) indices.add(i);
    return indices;
  }

  const last = count - 1;
  indices.add(0);
  indices.add(last);

  const step = Math.max(2, Math.ceil(last / Math.max(1, maxLabels - 1)));
  const minGapToEnd = Math.max(2, Math.ceil(step / 2));
  for (let i = step; i < last; i += step) {
    if (last - i >= minGapToEnd) {
      indices.add(i);
    }
  }
  return indices;
}
