import { DMath } from './dmath';
export interface Vec {
  x: number;
  y: number;
}

export const TAU = Math.PI * 2;

export const vec = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const len = (a: Vec): number => DMath.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => DMath.hypot(a.x - b.x, a.y - b.y);
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const fromAngle = (a: number, l = 1): Vec => ({ x: DMath.cos(a) * l, y: DMath.sin(a) * l });
export const angleOf = (a: Vec): number => DMath.atan2(a.y, a.x);
export const angleTo = (from: Vec, to: Vec): number => DMath.atan2(to.y - from.y, to.x - from.x);

export function norm(a: Vec): Vec {
  const l = len(a);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Wrap an angle into (-PI, PI]. */
export function wrapAngle(a: number): number {
  a = a % TAU;
  if (a <= -Math.PI) a += TAU;
  else if (a > Math.PI) a -= TAU;
  return a;
}

/** Signed smallest difference target - current, in (-PI, PI]. */
export const angleDiff = (current: number, target: number): number => wrapAngle(target - current);

/** Distance from point p to segment ab. */
export function pointSegmentDist(p: Vec, a: Vec, b: Vec): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = l2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2 : 0;
  t = clamp(t, 0, 1);
  return DMath.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}
