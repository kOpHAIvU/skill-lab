/** Small, dependency-free statistics helpers for G3 scoring (spec §9.2). */

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 on erf, |error| < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** z with normalCdf(z) = p, by bisection (only used for a handful of fixed levels). */
export function normalQuantile(p: number): number {
  let lo = -10;
  let hi = 10;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Upper tail of the chi-square distribution with 1 degree of freedom. */
export function chiSquare1Sf(x: number): number {
  if (x <= 0) return 1;
  return 2 * (1 - normalCdf(Math.sqrt(x)));
}

function logGamma(x: number): number {
  const g = [
    676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905,
    -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  x -= 1;
  let a = 0.9999999999998099;
  const t = x + 7.5;
  for (let i = 0; i < g.length; i++) a += g[i]! / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularized incomplete beta I_x(a, b) (Numerical Recipes continued fraction). */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  let f = 1;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1 / d;
  f = d;
  for (let m = 1; m <= 200; m++) {
    const m2 = 2 * m;
    let num = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + num * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + num / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    f *= d * c;
    num = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + num * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + num / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const delta = d * c;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-12) break;
  }
  return (front * f) / a;
}

/** P(T <= t) for Student's t with df degrees of freedom. */
export function studentTCdf(t: number, df: number): number {
  const x = df / (df + t * t);
  const tail = 0.5 * incompleteBeta(x, df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

/** Wilson score interval for k successes out of n, at the given two-sided level. */
export function wilson(k: number, n: number, level = 0.95): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const z = normalQuantile(1 - (1 - level) / 2);
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

function logChoose(n: number, k: number): number {
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/**
 * One-sided Fisher exact test that the first group's success rate is lower than the second's:
 * P(X <= a) for a 2×2 table [[a, n1 - a], [b, n2 - b]] with fixed margins.
 */
export function fisherLess(a: number, n1: number, b: number, n2: number): number {
  const k = a + b;
  const n = n1 + n2;
  const lo = Math.max(0, k - n2);
  let p = 0;
  for (let x = lo; x <= a; x++) p += Math.exp(logChoose(n1, x) + logChoose(n2, k - x) - logChoose(n, k));
  return Math.min(1, p);
}

export interface Stratum {
  /** Successes and runs in the first ("with") group. */
  a: number;
  n1: number;
  /** Successes and runs in the second ("without") group. */
  b: number;
  n2: number;
}

/**
 * Cochran–Mantel–Haenszel test across strata, with continuity correction, two-sided.
 * Strata with a single arm or no variation in outcome add nothing. Returns p = 1 when no stratum is informative.
 */
export function cmh(strata: readonly Stratum[]): { statistic: number; p: number } {
  let diff = 0;
  let variance = 0;
  for (const s of strata) {
    const n = s.n1 + s.n2;
    const m1 = s.a + s.b;
    if (s.n1 === 0 || s.n2 === 0 || n < 2) continue;
    diff += s.a - (s.n1 * m1) / n;
    variance += (s.n1 * s.n2 * m1 * (n - m1)) / (n * n * (n - 1));
  }
  if (variance === 0) return { statistic: 0, p: 1 };
  const statistic = Math.max(0, Math.abs(diff) - 0.5) ** 2 / variance;
  return { statistic, p: chiSquare1Sf(statistic) };
}

/**
 * Mantel–Haenszel weighted risk difference (first − second) across strata, with a variance from the
 * Agresti–Caffo adjusted rates (one success and one failure added per arm) so unanimous strata keep some spread.
 */
export function riskDifference(strata: readonly Stratum[]): { delta: number; se: number } {
  let wsum = 0;
  let num = 0;
  let varNum = 0;
  for (const s of strata) {
    if (s.n1 === 0 || s.n2 === 0) continue;
    const w = (s.n1 * s.n2) / (s.n1 + s.n2);
    const p1 = (s.a + 1) / (s.n1 + 2);
    const p2 = (s.b + 1) / (s.n2 + 2);
    wsum += w;
    num += w * (s.a / s.n1 - s.b / s.n2);
    varNum += w * w * ((p1 * (1 - p1)) / (s.n1 + 2) + (p2 * (1 - p2)) / (s.n2 + 2));
  }
  if (wsum === 0) return { delta: 0, se: Number.POSITIVE_INFINITY };
  return { delta: num / wsum, se: Math.sqrt(varNum) / wsum };
}

/** One-sided Welch t-test that mean(x) < mean(y). Returns p = 1 when either sample has fewer than 2 values. */
export function welchLess(x: readonly number[], y: readonly number[]): number {
  if (x.length < 2 || y.length < 2) return 1;
  const mean = (v: readonly number[]) => v.reduce((s, n) => s + n, 0) / v.length;
  const vari = (v: readonly number[], m: number) => v.reduce((s, n) => s + (n - m) ** 2, 0) / (v.length - 1);
  const mx = mean(x);
  const my = mean(y);
  const vx = vari(x, mx) / x.length;
  const vy = vari(y, my) / y.length;
  if (vx + vy === 0) return mx < my ? 0 : 1;
  const t = (mx - my) / Math.sqrt(vx + vy);
  const df = (vx + vy) ** 2 / ((vx * vx) / (x.length - 1) + (vy * vy) / (y.length - 1));
  return studentTCdf(t, df);
}
