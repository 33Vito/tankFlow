/**
 * Deterministic math: bit-identical results in every JavaScript engine.
 *
 * ECMAScript only *approximates* Math.sin/cos/atan2/hypot/exp/log/pow, and
 * real engines differ in the last bit (Chrome 157 vs Node 24 disagree on
 * ~2-20% of the sin/cos/atan2 calls a match makes). In a chaotic simulation one
 * ulp becomes a different winner. These ports of the fdlibm kernels use only
 * + - * / and sqrt, which IEEE-754 requires to be correctly rounded, so a
 * seed replays identically in any browser, Node, Deno or Bun.
 *
 * All simulation code (engine, brains, narration, modes) must use DMath
 * instead of the transcendental Math functions; a test enforces this.
 */

// Cody-Waite split of pi/2 for argument reduction (fdlibm pio2_1 / pio2_1t).
const PIO2_1 = 1.5707963267341256e0;
const PIO2_1T = 6.077100506506192e-11;
const INV_PIO2 = 6.366197723675814e-1;

const S1 = -1.6666666666666632e-1;
const S2 = 8.33333333332249e-3;
const S3 = -1.984126982985795e-4;
const S4 = 2.7557313707070068e-6;
const S5 = -2.5050760253406863e-8;
const S6 = 1.58969099521155e-10;

const C1 = 4.1666666666666602e-2;
const C2 = -1.388888888887411e-3;
const C3 = 2.480158728947673e-5;
const C4 = -2.7557314351390663e-7;
const C5 = 2.087572321298175e-9;
const C6 = -1.1359647557788195e-11;

function kSin(x: number): number {
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x + v * (S1 + z * r);
}

function kCos(x: number): number {
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  return 1 - (0.5 * z - z * r);
}

/** Reduce x to r in [-pi/4, pi/4] with x = r + n*pi/2. Accurate for |x| < ~1e6. */
function reduce(x: number): [number, number] {
  const n = Math.round(x * INV_PIO2);
  const r = x - n * PIO2_1 - n * PIO2_1T;
  return [r, ((n % 4) + 4) % 4];
}

export function sin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const [r, q] = reduce(x);
  switch (q) {
    case 0:
      return kSin(r);
    case 1:
      return kCos(r);
    case 2:
      return -kSin(r);
    default:
      return -kCos(r);
  }
}

export function cos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const [r, q] = reduce(x);
  switch (q) {
    case 0:
      return kCos(r);
    case 1:
      return -kSin(r);
    case 2:
      return -kCos(r);
    default:
      return kSin(r);
  }
}

const ATAN_HI = [4.636476090008061e-1, 7.853981633974483e-1, 9.827937232473291e-1, 1.5707963267948966e0];
const ATAN_LO = [2.2698777452961687e-17, 3.061616997868383e-17, 1.3903311031230998e-17, 6.123233995736766e-17];
const AT = [
  3.333333333333293e-1, -1.9999999999876483e-1, 1.4285714272503466e-1, -1.1111110405462356e-1, 9.090887133436507e-2,
  -7.691876205044831e-2, 6.661073137387531e-2, -5.833570133790573e-2, 4.9768779946159324e-2, -3.6531572744216916e-2,
  1.628582011536578e-2,
];

export function atan(x: number): number {
  if (Number.isNaN(x)) return NaN;
  const neg = x < 0;
  let a = neg ? -x : x;
  if (a > 7.378697629483821e19) return neg ? -ATAN_HI[3] : ATAN_HI[3];
  let id: number;
  if (a < 0.4375) {
    if (a < 3.725290298461914e-9) return x;
    id = -1;
  } else if (a < 1.1875) {
    if (a < 0.6875) {
      id = 0;
      a = (2 * a - 1) / (2 + a);
    } else {
      id = 1;
      a = (a - 1) / (a + 1);
    }
  } else if (a < 2.4375) {
    id = 2;
    a = (a - 1.5) / (1 + 1.5 * a);
  } else {
    id = 3;
    a = -1 / a;
  }
  const z = a * a;
  const w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) {
    const r = a - a * (s1 + s2);
    return neg ? -r : r;
  }
  const r = ATAN_HI[id] - (a * (s1 + s2) - ATAN_LO[id] - a);
  return neg ? -r : r;
}

const PI = 3.141592653589793;
const PI_LO = 1.2246467991473532e-16;

export function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (y === 0) {
    // atan2(±0, +x) = ±0 ; atan2(±0, -x) = ±pi
    const xNeg = x < 0 || (x === 0 && 1 / x < 0);
    return xNeg ? (1 / y < 0 ? -PI : PI) : y;
  }
  if (x === 0) return y > 0 ? PI / 2 : -PI / 2;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Math.atan2(y, x); // exact special cases (±pi/4 multiples)
  const z = atan(Math.abs(y / x));
  if (x > 0) return y > 0 ? z : -z;
  return y > 0 ? PI - (z - PI_LO) : z - PI_LO - PI;
}

/** sqrt is correctly rounded by IEEE-754, so this is deterministic (no overflow care needed here). */
export function hypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

export const DMath = { sin, cos, atan, atan2, hypot, PI };
