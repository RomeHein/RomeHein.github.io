/* =====================================================================
   MOVEMENT — the clockwork of the safe (vault.js). From each knob, a
   mechanism goes to one of the lock's discs, a different one each time:
   plain gears, a chain, a planetary set, coupling rods. A train of gears
   runs under the plate to the knob it drags. All gears mesh: a gear's angle comes from the one
   before it, tooth in gap. The teeth are 1.5 px of radius each.
   ===================================================================== */
import { box, cyl, div, reduce } from "../core.js";
import { mkG } from "./kit.js";

const C = 280, // the face's middle
  M = 1.5, // a gear's radius for each of its teeth
  rad = Math.PI / 180,
  KNOB = [72, 72]; // the first knob; the others are a quarter turn further each
/* Where the arbors go, for the first corner: computed once so that everything meshes and nothing collides. The first
   arbor has a pinion on the knob's gear, the last one a wheel on the disc; [teeth, x, y] */
const TRAINS = [
    { by: "gears", at: [[26, 125.893, 75.393], [17, 180.177, 40.556], [26, 207.563, 98.954]] },
    { by: "chain", at: [[22, 122.743, 90.469], [22, 130.459, 210.268]] },
    { by: "planets", at: [[18, 117.013, 101.829], [28, 109.263, 170.393], [27, 134.806, 248.839]] },
    { by: "rods", at: [[14, 118.765, 99], [14, 199.565, 212.507]] },
  ],
  LINK = 7, // a link of the chain, and a tooth of its sprockets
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
function outline(n, c, m = M) {
  const R = n * m,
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
export function gear(g, x, y, z, n, cls, { h = 3, on = "", full = false, m = M } = {}) {
  const spin = mkG(g, x, y),
    R = n * m,
    c = R + 3,
    rim = R - 5.5,
    d = outline(n, c, m) + (full ? "" : openings(c, Math.max(4.5, R * 0.24), rim, n > 20 ? 5 : 4, 3.2));
  for (let k = 0; k < h; k++) sheet(spin, c, z + k, cls, `<path class="mv-edge" fill-rule="evenodd" d="${d}"/>`);
  sheet(
    spin,
    c,
    z + h,
    cls,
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

/* a drawing on a sheet, around the middle of `g` */
function sheet(g, c, z, cls, inside) {
  const s = div("mv-sheet " + cls, g, { left: -c, top: -c, width: 2 * c, height: 2 * c, transform: `translateZ(${z}px)` }, "svg");
  s.setAttribute("viewBox", `0 0 ${2 * c} ${2 * c}`);
  s.innerHTML = inside;
}
/* A chain around two sprockets of `r`, from a to b. Links that have gone by two are where the others were: they never go
   further than that */
function chain(g, a, b, r, z) {
  const u = Math.atan2(b.y - a.y, b.x - a.x),
    far = Math.hypot(b.x - a.x, b.y - a.y),
    half = Math.PI * r,
    n = 2 * Math.round((far + half) / LINK),
    step = (2 * (far + half)) / n,
    links = Array.from({ length: n }, (_, k) => {
      const l = mkG(g);
      box(l, k % 2 ? -4.6 : -3.5, k % 2 ? -1.5 : -2.6, k % 2 ? 9.2 : 7, k % 2 ? 3 : 5.2, k % 2 ? 1.6 : 2.4, k % 2 ? "mv-link in" : "mv-link", z);
      return l;
    });
  return angle => {
    const gone = (((angle * rad * r) % (2 * step)) + 2 * step) % (2 * step);
    links.forEach((l, k) => {
      let s = (k * step + gone) % (n * step);
      const o = s < far + half ? a : b,
        v = o === a ? u : u + Math.PI;
      if (o === b) s -= far + half;
      // around the sprocket, then straight on to the other one
      const t = v + Math.PI / 2 + Math.min(s, half) / r,
        on = Math.max(0, s - half);
      l.style.transform = `translate(${(o.x + r * Math.cos(t) + on * Math.cos(v)).toFixed(2)}px,${(o.y + r * Math.sin(t) + on * Math.sin(v)).toFixed(2)}px) rotateZ(${((t + Math.PI / 2) / rad).toFixed(1)}deg)`;
    });
  };
}
/* two rods between the cranks of two wheels that turn alike, a quarter turn apart: they stay parallel */
function rods(g, a, b, z) {
  const far = Math.hypot(b.x - a.x, b.y - a.y),
    dir = Math.atan2(b.y - a.y, b.x - a.x) / rad,
    CRANK = 13.5,
    list = [0, 1].map(q => {
      const l = mkG(g),
        r = mkG(l, 0, 0, `rotateZ(${dir}deg)`),
        up = z + 2.6 * q;
      box(r, 0, -2.2, far, 4.4, 1.8, "mv-rod", up);
      for (const x of [0, far]) {
        cyl(r, x, 0, 10, 2.2, "mv-eye", up);
        cyl(r, x, 0, 4.6, 0.8, "mv-ruby", up + 2.2);
      }
      return l;
    });
  return angle =>
    list.forEach((l, q) => {
      const t = (angle + 90 * q) * rad;
      l.style.transform = `translate(${(a.x + CRANK * Math.cos(t)).toFixed(2)}px,${(a.y + CRANK * Math.sin(t)).toFixed(2)}px)`;
    });
}
/* a wheel that is hollow, with teeth inside too: they take three planets around a sun that stands still */
const RIM = 22,
  SUN = 8,
  PLANET = 7;
function planets(g, p, z) {
  const c = p.n * M + 3,
    spin = mkG(g, p.x, p.y),
    d = outline(p.n, c) + outline(RIM, c);
  for (let k = 0; k < 3; k++) sheet(spin, c, z + k, "steel", `<path class="mv-edge" fill-rule="evenodd" d="${d}"/>`);
  sheet(spin, c, z + 3, "steel", `<path class="mv-top" fill-rule="evenodd" d="${d}"/>`);
  gear(g, p.x, p.y, z, SUN, "dark", { full: true });
  const arm = mkG(g, p.x, p.y),
    r = (SUN + PLANET) * M,
    small = [0, 120, 240].map(a => {
      const x = r * Math.cos(a * rad),
        y = r * Math.sin(a * rad),
        s = gear(arm, x, y, z, PLANET, "gold", { full: true });
      box(mkG(arm, 0, 0, `rotateZ(${a}deg)`), 0, -1.8, r, 3.6, 1.2, "mv-rod", z + 3.2);
      jewel(arm, x, y, z + 3.4);
      return [s, a];
    });
  jewel(g, p.x, p.y, z + 4.4);
  return angle => {
    spin.style.transform = `rotateZ(${(angle % 360).toFixed(2)}deg)`;
    const to = ((angle - (180 * (PLANET + 2)) / RIM) * RIM) / (RIM + SUN);
    arm.style.transform = `rotateZ(${(to % 360).toFixed(2)}deg)`;
    // (its own turn, on an arm that turns)
    for (const [s, a] of small) s.style.transform = `rotateZ(${((((to + a) * SUN) / PLANET + a + 180 + 180 / PLANET) % 360).toFixed(2)}deg)`;
  };
}

/* from disc `i` back to its knob: what turns, and the way the light takes */
export function discTrain(g, i) {
  const { n, z } = DISCS[i],
    { by, at } = TRAINS[i],
    alike = by === "chain" || by === "rods", // both arbors turn as one
    list = [], // the arbors, from the disc on
    more = []; // [what follows an arbor, which]
  let last = { n, x: C, y: C, k: 1, o: 0 };
  for (let j = at.length - 1; j >= 0; j--) {
    const [teeth, ...xy] = at[j],
      [x, y] = corner(xy, i),
      p = alike && !j ? { ...last, x, y } : mesh(last, teeth, x, y);
    if (by === "planets" && j === 1) more.push([planets(g, p, z), p]);
    else {
      if (alike && !j) p.spin = mkG(g, x, y);
      else p.spin = gear(g, x, y, z, teeth, by === "gears" ? ["steel", "gold", "dark"][j] : j ? "dark" : "steel", { full: by === "rods" });
      if (by === "chain") gear(p.spin, 0, 0, z + 3, 22, "gold", { m: LINK / (2 * Math.PI), full: !!j });
      if (by === "rods") {
        const c = 20;
        for (let k = 0; k < 3; k++) sheet(p.spin, c, z + 3 + k, "steel", `<circle class="${k < 2 ? "mv-edge" : "mv-top"}" cx="${c}" cy="${c}" r="19"/>` + (k < 2 ? "" : `<circle class="mv-line" cx="${c}" cy="${c}" r="16.5"/><circle class="mv-pit" cx="${c}" cy="${c}" r="8"/>` + [45, 135, 180, 225, 270, 315].map(q => `<circle class="mv-pit" cx="${(c + 12.4 * Math.cos(q * rad)).toFixed(1)}" cy="${(c + 12.4 * Math.sin(q * rad)).toFixed(1)}" r="2.4"/>`).join("")));
      } else jewel(g, x, y, z + (by === "chain" ? 6 : 3));
    }
    // the pinion of the first arbor, on the knob's gear
    if (!j) gear(p.spin, 0, 0, HIGH, PINION, "steel", { full: true });
    if (!j) cyl(g, x, y, 11, z + 3 - HIGH, "mv-eye", HIGH);
    list.push(p);
    last = p;
  }
  if (by === "chain") more.push([chain(g, list[1], list[0], (22 * LINK) / (2 * Math.PI), z + 3.6), list[0]]);
  if (by === "rods") more.push([rods(g, list[1], list[0], z + 5.4), list[0]]);
  const [x, y] = KNOB_AT[i],
    knob = mesh({ ...last, n: PINION }, KNOB_TEETH, x, y);
  knob.spin = gear(g, x, y, HIGH, KNOB_TEETH, "steel", { full: true });
  return {
    knob,
    path: [[x, y, HIGH + 4], ...[...list].reverse().map(p => [p.x, p.y, z + 6])],
    from: Math.atan2(list[0].y - C, list[0].x - C) / rad, // where it reaches the disc
    turn: a => {
      for (const p of [...list, knob]) if (p.spin) turnTo(p, a);
      for (const [f, p] of more) f(p.k * a + p.o);
    },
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
    sheet(frame, c, z, "", `<circle class="mv-frame${z > 3 ? " up" : ""}" cx="${c}" cy="${c}" r="19"/>`);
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
  const d = `M${c + R} ${c}A${R} ${R} 0 1 1 ${c - R} ${c}A${R} ${R} 0 1 1 ${c + R} ${c}Z` + openings(c, 4.5, R - 3.6, 3, 2.8);
  for (let k = 0; k < 3; k++) sheet(wheel, c, 6 + k, "gold", `<path class="mv-edge" fill-rule="evenodd" d="${d}"/>`);
  sheet(wheel, c, 9, "gold", `<path class="mv-top" fill-rule="evenodd" d="${d}"/>`);
  for (let k = 0; k < 6; k++) cyl(wheel, (R - 1.8) * Math.cos((k * 60 + 30) * rad), (R - 1.8) * Math.sin((k * 60 + 30) * rad), 4.4, 1.6, "mv-screw", 9);
  const spring = mkG(g, x, y);
  let s = "";
  for (let k = 0; k <= 150; k++) {
    const a = (k / 150) * 8.5 * Math.PI,
      r = 4 + (k / 150) * 12.5;
    s += `${k ? "L" : "M"}${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
  }
  sheet(spring, c, 11, "gold", `<path class="mv-spring" d="${s}"/>`);
  jewel(g, x, y, 11.4);
  return now => {
    const a = reduce ? 0 : 150 * Math.sin(now / 190);
    wheel.style.transform = `rotateZ(${a.toFixed(1)}deg)`;
    // (the spring breathes)
    spring.style.transform = `rotateZ(${(a * 0.3).toFixed(1)}deg) scale(${(1 + a * 0.0007).toFixed(4)})`;
  };
}
