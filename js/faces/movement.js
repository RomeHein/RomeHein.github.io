/* =====================================================================
   MOVEMENT — the clockwork of the safe (vault.js). From each knob, a train
   of gears goes to one of the lock's discs; another runs under the plate
   to the knob it drags. All of them mesh: a gear's angle comes from the one
   before it, tooth in gap. The teeth are 1.5 px of radius each.
   ===================================================================== */
import { cyl, div, reduce } from "../core.js";
import { mkG } from "./kit.js";

const C = 280, // the face's middle
  M = 1.5, // a gear's radius for each of its teeth
  rad = Math.PI / 180,
  KNOB = [72, 72]; // the first knob; the others are a quarter turn further each
/* Where the arbors go, for the first corner: computed once so that everything meshes and nothing collides.
   A train to a disc: the wheel [teeth] that shares its arbor with a pinion on the knob's gear, then two more */
const TRAINS = [
    [[26, 125.893, 75.393], [17, 180.177, 40.556], [26, 207.563, 98.954]],
    [[22, 85.092, 124.389], [11, 74.309, 172.7], [28, 128.91, 193.7]],
    [[18, 117.013, 101.829], [28, 109.263, 170.393], [27, 134.806, 248.839]],
    [[14, 120.266, 96.216], [22, 165.278, 126.047], [28, 229.68, 164.484]],
  ],
  PINION = 12,
  // from a knob to the next one; the fourth is two gears on one arbor, which halves the speed
  EDGE = [[17, 126.261, 43.053], [17, 176.544, 51.579], [18, 228.946, 48.373], [16, 279.871, 45.605], [18, 321.856, 46.725], [16, 372.104, 38], [18, 423.015, 41]],
  HALVES = 3,
  SMALL = 10;
const KNOB_TEETH = 24,
  RING_TEETH = 30; // the ring under a knob that another one drags
/* the lock's discs, one on the other: teeth, radius, the height of its underside */
export const DISCS = [104, 88, 72, 56].map((n, i) => ({ n, R: n * M, z: 7 + 3 * i }));
const LOW = 0.5, // the height of a knob's ring
  HIGH = 4; // …and of its gear
/* a point of the first corner, `i` quarter turns further */
const corner = ([x, y], i) => {
  let a = x - C,
    b = y - C;
  for (; i > 0; i--) [a, b] = [-b, a];
  return [a + C, b + C];
};
export const KNOB_AT = [0, 1, 2, 3].map(i => corner(KNOB, i));

/* ---------------- a gear ---------------- */
/* its outline: teeth that get narrower, around (c, c), the first one towards x */
function outline(n, c) {
  const R = n * M,
    at = (r, a) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`,
    p = (2 * Math.PI) / n;
  let d = "";
  for (let k = 0; k < n; k++)
    for (const [r, a] of [[R - 1.9, -0.3], [R + 1.4, -0.13], [R + 1.4, 0.13], [R - 1.9, 0.3]]) d += (d ? "L" : "M") + at(r, (k + a) * p);
  return d + "Z";
}
/* the openings between its spokes */
function openings(c, r0, r1, spokes, wide) {
  let d = "";
  if (r1 - r0 < 5) return d;
  const at = (r, a) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
  for (let k = 0; k < spokes; k++) {
    const a = (k * 2 * Math.PI) / spokes,
      b = a + (2 * Math.PI) / spokes,
      e = wide / 2 / r0,
      f = wide / 2 / r1;
    d += `M${at(r0, a + e)}L${at(r1, a + f)}A${r1} ${r1} 0 0 1 ${at(r1, b - f)}L${at(r0, b - e)}A${r0} ${r0} 0 0 0 ${at(r0, a + e)}Z`;
  }
  return d;
}
/* A gear cut in a plate `h` thick: its drawing, on itself. `on`: more of it, on its top; `full`: no spokes */
export function gear(g, x, y, z, n, cls, { h = 3, on = "", full = false } = {}) {
  const spin = mkG(g, x, y),
    R = n * M,
    c = R + 3,
    rim = R - 5.5,
    d = outline(n, c) + (full ? "" : openings(c, Math.max(4.5, R * 0.24), rim, n > 20 ? 5 : 4, 3.2)),
    sheet = (up, inside) => {
      const s = div("mv-sheet " + cls, spin, { left: -c, top: -c, width: 2 * c, height: 2 * c, transform: `translateZ(${up}px)` }, "svg");
      s.setAttribute("viewBox", `0 0 ${2 * c} ${2 * c}`);
      s.innerHTML = inside;
    };
  for (let k = 0; k < h; k++) sheet(z + k, `<path class="mv-edge" fill-rule="evenodd" d="${d}"/>`);
  sheet(
    z + h,
    `<path class="mv-top" fill-rule="evenodd" d="${d}"/>` +
      (full ? "" : `<circle class="mv-line" cx="${c}" cy="${c}" r="${(R - 3.7).toFixed(1)}"/><circle class="mv-line" cx="${c}" cy="${c}" r="${Math.max(3.4, R * 0.18).toFixed(1)}"/>`) +
      on,
  );
  return spin;
}
/* the arbor's end, in its ruby */
function jewel(g, x, y, z) {
  cyl(g, x, y, 9, 1.2, "mv-chaton", z);
  cyl(g, x, y, 5.6, 0.8, "mv-ruby", z + 1.2);
}

/* ---------------- the trains ---------------- */
/* A gear's angle is k · a + o, `a` being that of the train's first one. The next one, `n` teeth, further towards (x, y): */
function mesh(from, n, x, y) {
  const to = Math.atan2(y - from.y, x - from.x) / rad,
    q = from.n / n;
  return { n, x, y, k: -q * from.k, o: to + 180 + 180 / n - q * (from.o - to) };
}
const turnTo = (p, a) => (p.spin.style.transform = `rotateZ(${((p.k * a + p.o) % 360).toFixed(2)}deg)`);

/* from disc `i` back to its knob: what turns, and the way the light takes */
export function discTrain(g, i) {
  const { n, z } = DISCS[i],
    list = [];
  let last = { n, x: C, y: C, k: 1, o: 0 };
  for (let j = 2; j >= 0; j--) {
    const [teeth, ...at] = TRAINS[i][j],
      p = mesh(last, teeth, ...corner(at, i));
    p.spin = gear(g, p.x, p.y, z, teeth, ["gold", "steel", "rose"][(i + j) % 3]);
    if (j === 0) {
      // the pinion under it, on the knob's gear
      const low = gear(p.spin, 0, 0, HIGH, PINION, "steel", { h: z - HIGH, full: true });
      low.style.transform = "rotateZ(0deg)";
    }
    jewel(g, p.x, p.y, z + 3);
    list.push(p);
    last = p;
  }
  const [x, y] = KNOB_AT[i],
    knob = mesh({ ...last, n: PINION }, KNOB_TEETH, x, y);
  knob.spin = gear(g, x, y, HIGH, KNOB_TEETH, "steel", { full: true });
  list.push(knob);
  return {
    knob,
    path: [[x, y, HIGH + 4], ...[...list].slice(0, 3).reverse().map(p => [p.x, p.y, z + 5])],
    from: Math.atan2(list[0].y - C, list[0].x - C) / rad, // where it reaches the disc
    turn: a => list.forEach(p => turnTo(p, a)),
  };
}
/* From the gear of knob `i` to the ring under the next one, which turns half as fast. The train runs under the plate: all
   that shows of it is the gear in the middle, small, through a window, and the ring */
export function edgeTrain(g, i, knob, hue) {
  let last = knob,
    seen = null;
  EDGE.forEach(([teeth, ...at], j) => {
    const p = mesh(last, teeth, ...corner(at, i));
    if (j === HALVES) seen = p;
    last = j === HALVES ? { ...p, n: SMALL } : p;
  });
  seen.spin = gear(g, seen.x, seen.y, 0.3, 10, "hue", { h: 1 });
  const c = 21,
    frame = mkG(g, seen.x, seen.y);
  for (const z of [0.8, 1.6, 2.4, 3.2]) {
    const s = div("mv-sheet", frame, { left: -c, top: -c, width: 2 * c, height: 2 * c, transform: `translateZ(${z}px)` }, "svg");
    s.setAttribute("viewBox", `0 0 ${2 * c} ${2 * c}`);
    s.innerHTML = `<circle class="mv-frame${z > 3 ? " up" : ""}" cx="${c}" cy="${c}" r="19"/>`;
  }
  const [x, y] = KNOB_AT[(i + 1) % 4],
    ring = mesh(last, RING_TEETH, x, y);
  ring.spin = gear(g, x, y, LOW, RING_TEETH, "hue", { full: true });
  for (const p of [seen, ring]) p.spin.style.setProperty("--c", hue);
  return a => (turnTo(seen, a), turnTo(ring, a));
}
/* where the windows are, in the plate */
export const windowAt = i => corner(EDGE[HALVES].slice(1), i);

/* ---------------- the balance ---------------- */
/* it swings while the face is up: a rim, its hairspring, and the cock that holds it */
export function balance(g) {
  const x = 331,
    y = 47,
    R = 25,
    c = R + 2,
    wheel = mkG(g, x, y);
  const sheet = (on, up, inside) => {
    const s = div("mv-sheet gold", on, { left: -c, top: -c, width: 2 * c, height: 2 * c, transform: `translateZ(${up}px)` }, "svg");
    s.setAttribute("viewBox", `0 0 ${2 * c} ${2 * c}`);
    s.innerHTML = inside;
  };
  const d = `M${c + R} ${c}A${R} ${R} 0 1 1 ${c - R} ${c}A${R} ${R} 0 1 1 ${c + R} ${c}Z` + openings(c, 4.5, R - 3.6, 3, 2.8);
  for (let k = 0; k < 3; k++) sheet(wheel, 6 + k, `<path class="mv-edge" fill-rule="evenodd" d="${d}"/>`);
  sheet(wheel, 9, `<path class="mv-top" fill-rule="evenodd" d="${d}"/>`);
  for (let k = 0; k < 6; k++) cyl(wheel, (R - 1.8) * Math.cos((k * 60 + 30) * rad), (R - 1.8) * Math.sin((k * 60 + 30) * rad), 4.4, 1.6, "mv-screw", 9);
  const spring = mkG(g, x, y);
  let s = "";
  for (let k = 0; k <= 150; k++) {
    const a = (k / 150) * 8.5 * Math.PI,
      r = 4 + (k / 150) * 12.5;
    s += `${k ? "L" : "M"}${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
  }
  sheet(spring, 11, `<path class="mv-spring" d="${s}"/>`);
  jewel(g, x, y, 11.4);
  return now => {
    const a = reduce ? 0 : 150 * Math.sin(now / 190);
    wheel.style.transform = `rotateZ(${a.toFixed(1)}deg)`;
    // (the spring breathes)
    spring.style.transform = `rotateZ(${(a * 0.3).toFixed(1)}deg) scale(${(1 + a * 0.0007).toFixed(4)})`;
  };
}
