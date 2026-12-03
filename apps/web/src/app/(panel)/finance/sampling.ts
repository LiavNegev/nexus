/**
 * At most about `target` points, evenly spaced, for drawing a long daily series
 * as a calm, rounded curve: with a point every few days the curve has room to
 * bend instead of jumping a whole balance change within a few pixels. The
 * newest point is always kept, and every point kept is a real one, never an
 * average, so hovering always shows a true balance.
 */
export function evenlySpaced<T>(points: readonly T[], target = 32): T[] {
  if (points.length <= target) return [...points];
  const every = Math.ceil((points.length - 1) / (target - 1));
  const result: T[] = [];
  // Count back from the newest so today is always on the chart.
  for (let i = points.length - 1; i >= 0; i -= every) result.push(points[i]!);
  if (result[result.length - 1] !== points[0]) result.push(points[0]!);
  return result.reverse();
}
