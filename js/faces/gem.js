/* =====================================================================
   GEM — the ruby in the middle of the safe's wheel (vault.js): a cut
   stone, each facet a sheet of its own, so that it stays whole when the
   cube rolls. What changes as it turns is how much of the light each facet
   sends back: two more sheets on it, red and white, more or less clear.
   ===================================================================== */
import { div, reduce } from "../core.js";
import { mkG } from "./kit.js";
import { mtv, qMat } from "../math.js";
import { Q } from "../orientation.js";
import { cubeLight } from "../scene.js";

const N = 8, // sides
  TABLE = [13.5, 9], // the flat top: its radius, how high over the widest part
  GIRDLE = 25, // the widest part
  TIP = -25,
  rad = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  sub = (a, b) => a.map((v, i) => v - b[i]),
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = a => a.map(v => v / Math.hypot(...a));
const LAMP = unit([-0.9, -1.1, -0.25]); // where its light comes from, in the world
/* a direction of the cube, seen from the face */
const onFace = ([x, y, z]) => [x, -z, y];

/* its facets: around the table, between table and girdle, then down to the tip */
function facets() {
  const ring = (r, z, a) => Array.from({ length: N }, (_, k) => [r * Math.cos(((k + a) * 360 * rad) / N), r * Math.sin(((k + a) * 360 * rad) / N), z]),
    t = ring(...TABLE, 0),
    g = ring(GIRDLE, 0, 0.5),
    l = [t];
  for (let k = 0; k < N; k++) {
    const n = (k + 1) % N;
    l.push([t[k], g[k], t[n]], [g[k], g[n], t[n]], [g[k], [0, 0, TIP], g[n]]);
  }
  return l;
}
/* the stone, around the middle of `g`. Returns how it is lit: turned by `a` degrees, `heat` (0…1) of the light in it */
export function gem(g) {
  const stone = mkG(g),
    list = facets().map((p, i) => {
      const mid = [0, 1, 2].map(k => p.reduce((s, v) => s + v[k], 0) / p.length);
      let n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
      if (dot(n, sub(mid, [0, 0, -4])) < 0) n = n.map(v => -v);
      const u = unit(sub(p.at(-1), p[0])),
        v = cross(n, u),
        c = GIRDLE + 2,
        at = p.map(q => `${(c + dot(sub(q, mid), u)).toFixed(2)} ${(c + dot(sub(q, mid), v)).toFixed(2)}`).join("L"),
        f = mkG(stone, 0, 0, `matrix3d(${[...u, 0, ...v, 0, ...n, 0, ...mid, 1].map(q => q.toFixed(5)).join(",")})`),
        sheet = (cls, z) => {
          const s = div("gm-sheet", f, { left: -c, top: -c, width: 2 * c, height: 2 * c, transform: `translateZ(${z}px)` }, "svg");
          s.setAttribute("viewBox", `0 0 ${2 * c} ${2 * c}`);
          s.innerHTML = `<path class="${cls}" d="M${at}Z"/>`;
          return s;
        };
      sheet("gm-deep", 0);
      return { n, i, red: sheet("gm-red", 0.12), white: sheet("gm-white", 0.24) };
    });
  return (a, heat) => {
    stone.style.transform = `rotateZ(${(a % 360).toFixed(2)}deg)`;
    const c = Math.cos(a * rad),
      s = Math.sin(a * rad),
      // the viewer and the lamp, whichever way the cube is turned
      eye = onFace(cubeLight.uCam.value.toArray()),
      lamp = onFace(mtv(qMat(Q), LAMP)),
      half = unit(eye.map((v, i) => v + lamp[i]));
    for (const { n, i, red, white } of list) {
      const m = [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]];
      if (dot(m, eye) <= 0) continue; // (turned away)
      // what comes back from inside changes from one facet to the next
      const inside = i ? 0.5 + 0.5 * Math.sin(a * rad * 3 + i * 2.1) : 0.45;
      red.style.opacity = Math.min(1, 0.12 + 0.6 * Math.max(0, dot(m, lamp)) + 0.35 * inside + heat).toFixed(3);
      white.style.opacity = Math.min(1, 0.9 * Math.max(0, dot(m, half)) ** 22 + 0.22 * inside ** 6 + 0.75 * heat).toFixed(3);
    }
  };
}
export const gemSpin = s => (reduce ? 0 : s * 30); // how far it turns in `s` seconds
