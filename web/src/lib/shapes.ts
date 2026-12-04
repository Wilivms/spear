import { PAYOFFS } from "./payoff";
import type { ProductKey } from "./feed";

export type Point = [number, number];

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function along(points: Point[], count: number, from: Point, to: Point, jitter: number, rand: () => number, dash = 0) {
  for (let i = 0; i < count; i++) {
    const t = rand();
    if (dash && Math.floor(t * dash) % 2 === 1) continue;
    points.push([from[0] + (to[0] - from[0]) * t + (rand() - 0.5) * jitter, from[1] + (to[1] - from[1]) * t + (rand() - 0.5) * jitter]);
  }
}

export function spear(count: number): Point[] {
  const rand = seeded(7);
  const points: Point[] = [];
  const tail: Point = [0.06, 0.94];
  const neck: Point = [0.7, 0.3];
  const tip: Point = [0.94, 0.06];
  along(points, Math.floor(count * 0.38), tail, neck, 0.012, rand);
  const axis: Point = [tip[0] - neck[0], tip[1] - neck[1]];
  const length = Math.hypot(axis[0], axis[1]);
  const normal: Point = [-axis[1] / length, axis[0] / length];
  while (points.length < count * 0.92) {
    const t = rand();
    const half = Math.sin(Math.PI * Math.pow(t, 0.75)) * 0.07 * (1 - t * 0.35);
    const w = (rand() * 2 - 1) * half;
    points.push([neck[0] + axis[0] * t + normal[0] * w, neck[1] + axis[1] * t + normal[1] * w]);
  }
  along(points, count - points.length, [neck[0] - 0.05, neck[1] + 0.05], [neck[0] + 0.01, neck[1] - 0.01], 0.03, rand);
  return points;
}

const X_MAX = 1.8;
const Y_MAX = 150;
const toX = (f: number) => 0.06 + (f / X_MAX) * 0.9;
const toY = (v: number) => 0.92 - (v / Y_MAX) * 0.84;

export function payoff(key: ProductKey, count: number): Point[] {
  const spec = PAYOFFS[key];
  const rand = seeded(key.length * 31 + key.charCodeAt(0));
  const points: Point[] = [];
  along(points, Math.floor(count * 0.1), [0.06, 0.92], [0.97, 0.92], 0.004, rand);
  along(points, Math.floor(count * 0.07), [0.06, 0.92], [0.06, 0.06], 0.004, rand);
  for (const mark of spec.marks) {
    if (mark.x !== undefined) along(points, Math.floor(count * 0.06), [toX(mark.x), 0.92], [toX(mark.x), 0.08], 0.003, rand, 18);
    if (mark.y !== undefined) along(points, Math.floor(count * 0.06), [0.06, toY(mark.y)], [0.97, toY(mark.y)], 0.003, rand, 22);
  }
  const altShare = spec.hitLabel ? 0.18 : 0;
  const mainCount = count - points.length - Math.floor(count * altShare);
  for (let i = 0; i < mainCount; i++) {
    const f = rand() * X_MAX;
    points.push([toX(f) + (rand() - 0.5) * 0.004, toY(spec.curve(f, false)) + (rand() - 0.5) * 0.008]);
  }
  while (points.length < count) {
    const f = rand() * Math.min(X_MAX, 1.3);
    const t = rand();
    if (Math.floor(t * 40) % 2 === 1) continue;
    points.push([toX(f), toY(spec.curve(f, true)) + (rand() - 0.5) * 0.006]);
  }
  return points;
}

export function payoffAxes() {
  return { toX, toY, X_MAX, Y_MAX };
}
