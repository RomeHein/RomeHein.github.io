/* =====================================================================
   RABBITS — the four of them, on the columns around the cube. Each game
   won leaves its rabbit there: the phone's white hologram, the factory's
   robot, and, until their own games exist, two stand-ins built from the
   robot's boxes in their face's colour. They turn on themselves, and each
   has a laser between the eyes (vault.js aims them).
   ===================================================================== */
import { box, cyl, div, reduce, tween, view } from "../core.js";
import { VIEW, perch } from "../scene.js";
import { build, invert, steps } from "../engine/mat.js";
import { Pen } from "../engine/pen.js";
import { rgba } from "../engine/css.js";
import { MR_EAR, MR_RB } from "./maker-rabbit.js";
import { RB_COL, rbPart, rbRabbitParts } from "./rabbit.js";
import { mkG } from "./kit.js";

/* at: where it stands on its column (world); topic: whose colour and icon; k: its size; nose: its laser, how far
   ahead of its middle and how high (its own units); start: where it looks at first */
const ROBOT = { k: 1.55, nose: [12, 30.5] },
  HOLO = { k: 2.3, nose: [11.5, 16] };
export const RABBITS = [
  { id: "mobile", topic: 0, at: [470, 96], start: 70, holo: true, ...HOLO },
  { id: "maker", topic: 3, at: [930, 122], start: 355, ...ROBOT },
  { id: "web", topic: 2, at: [1392, 672], start: 120, look: "web", ...ROBOT },
  { id: "ai", topic: 1, at: [66, 822], start: 95, look: "ai", front: true, ...ROBOT },
].map(r => {
  const { color, icon } = TOPICS[r.topic];
  return { ...r, color, icon, rgb: rgba(color).slice(0, 3).map(v => v * 255), won: false, size: 0, raw: r.start, hd: r.start, goal: 0, far: 1, on: false, lit: 0, hit: 0 };
});
const FOOT = 9; // the turntable's height
let pen = null,
  drawn = "";

/* where a rabbit's laser comes out, on screen, when it looks at `deg`; or `d` further along */
export function muzzle(r, deg, d) {
  const a = (deg * Math.PI) / 180,
    l = d === 0 ? 0 : r.nose[0] * r.k + (d || 0);
  return [
    r.at[0] + (Math.cos(a) + Math.sin(a)) * l * Math.SQRT1_2,
    r.at[1] + (Math.sin(a) - Math.cos(a)) * l * 0.40825 - (r.nose[1] * r.k + FOOT) * 0.8165,
  ];
}

export function buildRabbits() {
  const flatten = invert(build(steps(VIEW))); // a point of the screen → one of the turned frame
  for (const r of RABBITS) {
    const [X, Y] = r.at,
      p = [0, 1, 2].map(i => flatten[i] * X + flatten[3 + i] * Y);
    const g = div("mk-g vr", perch[r.front ? "front" : "back"], { transform: `translate3d(${p.map(v => v.toFixed(2) + "px").join(",")}) rotateX(90deg)` });
    g.style.setProperty("--c", r.color);
    r.el = mkG(g, 0, 0, "scale3d(0.01,0.01,0.01)");
    g.style.visibility = "hidden";
    r.root = g;
    cyl(r.el, 0, 0, 62, 5, "vr-foot", 0);
    cyl(r.el, 0, 0, 50, 4, "vr-plate", 5);
    r.body = mkG(r.el);
    if (!r.holo) robot(mkG(r.body, 0, 0, `translateZ(${FOOT}px) scale3d(${r.k},${r.k},${r.k})`), r);
    rabbitTurn(r);
  }
  pen = new Pen(195, { sheet: true });
}
function robot(g, r) {
  g.classList.add("vr-bot");
  if (r.look) g.classList.add(r.look);
  const put = (p, [x0, y0, z0, x1, y1, z1, cls], as = cls) => box(p, x0, y0, x1 - x0, y1 - y0, z1 - z0, as, z0);
  let z = 0;
  for (const D of MR_RB) {
    const s = mkG(g, 0, 0, `translateZ(${z}px)`);
    D.boxes.forEach(b => put(s, b));
    if (D.ears)
      for (const sd of [1, -1]) {
        const e = mkG(s, 0, 0, `translate3d(${D.ears[0]}px,${sd * D.ears[1]}px,${D.ears[2]}px) rotateX(${-sd * 10}deg) rotateY(-12deg)`);
        MR_EAR.forEach(b => put(e, b));
      }
    D.leds.forEach(b => put(s, b, "vr-eye"));
    z += D.h;
  }
}
export function rabbitTurn(r) {
  r.body.style.transform = `rotateZ(${r.hd.toFixed(2)}deg)`;
}
export const rabbitGlow = (r, on) => r.root.classList.toggle("on", on);
/* it appears: growing out of its column */
export function rabbitShow(r) {
  r.won = true;
  r.root.style.visibility = "";
  const c = 1.4;
  tween(
    900,
    t => {
      r.size = Math.max(0.01, t);
      r.el.style.transform = `scale3d(${r.size},${r.size},${r.size})`;
    },
    t => 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2,
  );
}

/* the hologram: drawn again when it turns, or breathes (while the safe's face is up) */
export function rabbitDraw(now, lively) {
  const r = RABBITS.find(q => q.holo);
  if (!r.won) return;
  const ph = lively && !reduce ? Math.round(now / 60) * 0.12 : 0,
    key = [r.hd.toFixed(2), r.size.toFixed(3), ph.toFixed(2), r.lit > 0].join();
  if (key === drawn) return;
  drawn = key;
  const a = (r.hd * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    k = r.k * r.size,
    [X, Y] = r.at;
  // its own frame: x across, y ahead, z up
  const M = ([x, y, z]) => {
    const u = (y * c - x * s) * k,
      v = (y * s + x * c) * k;
    return [X + (u + v) * Math.SQRT1_2, Y + (v - u) * 0.40825 - (z * k + FOOT * r.size) * 0.8165];
  };
  pen.clear();
  pen.area(X - 80, Y - 100, X + 80, Y + 40);
  pen.scan(0, 0.2);
  const I = r.lit > 0 ? 0.72 : 0.5;
  pen.disc(X, Y - FOOT * 0.8165, 26 * r.size, [...r.rgb, 0.4 * I], [...r.rgb, 0]);
  for (const [lines, col] of rbRabbitParts(ph, false, true)) rbPart(pen, M, lines, col, I, col === RB_COL.ear ? 0 : 0.07, RB_COL.rabbit);
  pen.send();
  view.dirty = true;
}
