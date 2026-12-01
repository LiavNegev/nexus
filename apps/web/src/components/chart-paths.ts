// SVG path builders shared by the hand-written charts.

export interface XY {
  x: number;
  y: number;
}

const f = (value: number) => value.toFixed(1);

/** -1, 0 or 1. */
const sign = (value: number) => (value > 0 ? 1 : value < 0 ? -1 : 0);

/**
 * A smooth curve through the points that never overshoots them (Steffen's
 * monotone cubic, the same idea as d3's curveMonotoneX): between two points
 * the curve stays within their values, so a balance never seems to dip lower
 * or peak higher than it really did. Points must be in increasing x.
 */
export function smoothPath(points: readonly XY[]): string {
  const n = points.length;
  if (n === 0) return "";
  const first = points[0]!;
  if (n === 1) return `M${f(first.x)},${f(first.y)}`;
  if (n === 2) return `M${f(first.x)},${f(first.y)}L${f(points[1]!.x)},${f(points[1]!.y)}`;

  const h: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h[i] = points[i + 1]!.x - points[i]!.x;
    s[i] = h[i] === 0 ? 0 : (points[i + 1]!.y - points[i]!.y) / h[i]!;
  }

  const tangent: number[] = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const h0 = h[i - 1]!;
    const h1 = h[i]!;
    const s0 = s[i - 1]!;
    const s1 = s[i]!;
    const p = h0 + h1 === 0 ? 0 : (s0 * h1 + s1 * h0) / (h0 + h1);
    tangent[i] = (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  }
  // Ends: aim along the first and last segment, bent by the neighbouring tangent, without turning back.
  const end = (secant: number, neighbour: number) => {
    const t = (3 * secant - neighbour) / 2;
    if (sign(t) !== sign(secant)) return 0;
    return Math.abs(t) > 3 * Math.abs(secant) ? 3 * secant : t;
  };
  tangent[0] = end(s[0]!, tangent[1]!);
  tangent[n - 1] = end(s[n - 2]!, tangent[n - 2]!);

  let d = `M${f(first.x)},${f(first.y)}`;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const third = h[i]! / 3;
    d += `C${f(a.x + third)},${f(a.y + tangent[i]! * third)},${f(b.x - third)},${f(b.y - tangent[i + 1]! * third)},${f(b.x)},${f(b.y)}`;
  }
  return d;
}

/** Straight lines, or steps that hold each value until the next point. */
export function linePath(points: readonly XY[], step = false): string {
  return points
    .map((p, i) => {
      if (i === 0) return `M${f(p.x)},${f(p.y)}`;
      return step ? `H${f(p.x)}V${f(p.y)}` : `L${f(p.x)},${f(p.y)}`;
    })
    .join("");
}

/**
 * A bar from `base` up (or down) to `top`, with the far corners rounded so
 * bars look soft. The radius shrinks for short or narrow bars.
 */
export function roundedBarPath(x: number, width: number, base: number, top: number, radius = 6): string {
  const height = Math.abs(base - top);
  if (height < 0.5 || width <= 0) return "";
  const r = Math.max(0, Math.min(radius, width / 2, height));
  const up = top < base;
  const edge = up ? top + r : top - r;
  return (
    `M${f(x)},${f(base)}V${f(edge)}` +
    `Q${f(x)},${f(top)} ${f(x + r)},${f(top)}` +
    `H${f(x + width - r)}` +
    `Q${f(x + width)},${f(top)} ${f(x + width)},${f(edge)}` +
    `V${f(base)}Z`
  );
}
