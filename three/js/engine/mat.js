/* =====================================================================
   MATRICES — 3D transforms as 12 numbers (the x, y and z axes, then the
   translation), in the CSS's axes: x right, y down, z towards the viewer.
   transform() reads a CSS transform and works like it: functions apply
   from left to right, each in the frame the previous ones made.
   ===================================================================== */
import { len, split } from "./css.js";

const D = Math.PI / 180;
export const IDENT = Object.freeze([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
/* a · b (b happens in a's frame) */
export function mul(a, b, o = new Array(12)) {
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11] = a;
  for (let i = 0; i < 12; i += 3) {
    const x = b[i],
      y = b[i + 1],
      z = b[i + 2];
    o[i] = a0 * x + a3 * y + a6 * z;
    o[i + 1] = a1 * x + a4 * y + a7 * z;
    o[i + 2] = a2 * x + a5 * y + a8 * z;
  }
  o[9] += a9;
  o[10] += a10;
  o[11] += a11;
  return o;
}
/* a point through a transform */
export const apply = (m, x, y, z = 0) => [
  m[0] * x + m[3] * y + m[6] * z + m[9],
  m[1] * x + m[4] * y + m[7] * z + m[10],
  m[2] * x + m[5] * y + m[8] * z + m[11],
];
export const move = (x, y, z = 0) => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z];
export const scale = (x, y = x, z = 1) => [x, 0, 0, 0, y, 0, 0, 0, z, 0, 0, 0];
export const rotX = a => {
  const c = Math.cos(a * D),
    s = Math.sin(a * D);
  return [1, 0, 0, 0, c, s, 0, -s, c, 0, 0, 0];
};
export const rotY = a => {
  const c = Math.cos(a * D),
    s = Math.sin(a * D);
  return [c, 0, -s, 0, 1, 0, s, 0, c, 0, 0, 0];
};
export const rotZ = a => {
  const c = Math.cos(a * D),
    s = Math.sin(a * D);
  return [c, s, 0, -s, c, 0, 0, 0, 1, 0, 0, 0];
};
/* the transform that undoes this one */
export function invert(m) {
  const [a, b, c, d, e, f, g, h, i, x, y, z] = m,
    A = e * i - f * h,
    B = f * g - d * i,
    C = d * h - e * g,
    k = 1 / (a * A + b * B + c * C || 1e-12),
    o = [
      A * k,
      (c * h - b * i) * k,
      (b * f - c * e) * k,
      B * k,
      (a * i - c * g) * k,
      (c * d - a * f) * k,
      C * k,
      (b * g - a * h) * k,
      (a * e - b * d) * k,
      0,
      0,
      0,
    ];
  o[9] = -(o[0] * x + o[3] * y + o[6] * z);
  o[10] = -(o[1] * x + o[4] * y + o[7] * z);
  o[11] = -(o[2] * x + o[5] * y + o[8] * z);
  return o;
}

/* ---------------- reading CSS transforms ---------------- */
/* one function and its numbers → its matrix */
const MAKE = {
  translate: (x, y = 0) => move(x, y),
  translateX: x => move(x, 0),
  translateY: y => move(0, y),
  translateZ: z => move(0, 0, z),
  translate3d: (x, y, z) => move(x, y, z),
  rotate: rotZ,
  rotateX: rotX,
  rotateY: rotY,
  rotateZ: rotZ,
  scale: (x, y = x) => scale(x, y),
  scaleX: x => scale(x, 1),
  scaleY: y => scale(1, y),
  scaleZ: z => scale(1, 1, z),
  scale3d: (x, y, z) => scale(x, y, z),
  rotate3d(x, y, z, a) {
    const n = Math.hypot(x, y, z) || 1,
      c = Math.cos(a * D),
      s = Math.sin(a * D),
      k = 1 - c;
    x /= n;
    y /= n;
    z /= n;
    return [c + x * x * k, x * y * k + z * s, x * z * k - y * s, x * y * k - z * s, c + y * y * k, y * z * k + x * s, x * z * k + y * s, y * z * k - x * s, c + z * z * k, 0, 0, 0];
  },
  skewX: a => [1, 0, 0, Math.tan(a * D), 1, 0, 0, 0, 1, 0, 0, 0],
  matrix: (a, b, c, d, x, y) => [a, b, 0, c, d, 0, 0, 0, 1, x, y, 0],
  matrix3d: (...m) => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10], m[12], m[13], m[14]],
};
/* "translateZ(5px) rotateZ(90deg)" → [["translateZ", 5], ["rotateZ", 90]]; percentages are of the part's own size */
export function steps(str, w = 0, h = 0) {
  const out = [];
  for (const f of split(str, " ")) {
    const i = f.indexOf("("),
      name = f.slice(0, i),
      args = split(f.slice(i + 1, -1));
    out.push([name, ...args.map((a, k) => len(a, name === "translateY" || k === 1 ? h : w))]);
  }
  return out;
}
export const build = list => list.reduce((m, [f, ...a]) => (m ? mul(m, MAKE[f](...a)) : MAKE[f](...a)), null) || IDENT;
const known = new Map();
export function transform(str, w, h) {
  if (!str || str === "none") return null;
  let m = known.get(str);
  if (m) return m;
  m = build(steps(str, w, h));
  if (!str.includes("%")) {
    if (known.size > 4000) known.clear();
    known.set(str, m);
  }
  return m;
}
/* the way from one transform to another, like a CSS transition: function by function when they list the same ones,
   otherwise their matrices */
export function blend(a, b, w, h) {
  const A = a && a !== "none" ? steps(a, w, h) : [],
    B = b && b !== "none" ? steps(b, w, h) : [],
    still = l => l.map(([f, ...v]) => [f, ...v.map(() => (f.startsWith("scale") ? 1 : 0))]);
  const P = A.length ? A : still(B),
    Q = B.length ? B : still(A);
  if (P.length === Q.length && P.every((s, i) => s[0] === Q[i][0] && s.length === Q[i].length))
    return t => build(P.map((s, i) => s.map((v, j) => (j ? v + (Q[i][j] - v) * t : v))));
  const m = build(P),
    n = build(Q);
  return t => m.map((v, i) => v + (n[i] - v) * t);
}
