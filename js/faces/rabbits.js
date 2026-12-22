/* =====================================================================
   RABBITS — the four of them, on the columns around the cube. Each one
   has a seat there, soldered to the column's traces (background.js), empty
   until its game is won: then a surge comes up the traces and it pops out.
   The phone's white hologram, the factory's robot, and, until their own
   games exist, two stand-ins built from the robot's boxes in their face's
   colour. They stand unlit, but for that moment and while the safe's face is
   up: there they turn, each with a laser between the eyes (vault.js).
   ===================================================================== */
import { box, cyl, div, eout, hurry, reduce, tween, view } from "../core.js";
import { VIEW, perch } from "../scene.js";
import { build, invert, steps } from "../engine/mat.js";
import { Pen } from "../engine/pen.js";
import { rgba } from "../engine/css.js";
import { MR_EAR, MR_RB } from "./maker-rabbit.js";
import { RB_COL, rbPart, rbRabbitParts } from "./rabbit.js";
import { SEAT, SEATS, columnUp } from "../background.js";
import { mkG } from "./kit.js";

/* topic: whose colour and icon; k: its size; nose: its laser, how far ahead of its middle and how high (its own units);
   start: where it looks at first (chosen so that no tour of the knobs, whatever their order (vault.js), sets them all by luck) */
const ROBOT = { k: 1.55, nose: [12, 30.5] },
  HOLO = { k: 2.3, nose: [11.5, 16] };
export const RABBITS = [
  { id: "mobile", topic: 0, start: 54, holo: true, ...HOLO },
  { id: "maker", topic: 3, start: 338, ...ROBOT },
  { id: "web", topic: 2, start: 159, look: "web", ...ROBOT },
  { id: "ai", topic: 1, start: 141, look: "ai", front: true, ...ROBOT },
].map(r => {
  const { color, icon } = TOPICS[r.topic];
  return {
    ...r,
    color,
    icon,
    rgb: rgba(color).slice(0, 3).map(v => v * 255),
    won: false,
    up: null, // coming out of its seat: a promise
    pose: { size: 0, hop: 0, tall: 1 }, // how much of it is out, how high it jumps, how stretched it is
    glow: 0, // how lit it is, 0…1
    lamp: 0, // (the last thing asked of its lamp)
    burst: null, // the light it comes out with: since when
    raw: r.start,
    hd: r.start,
    goal: 0,
    far: 1,
    on: false,
    lit: 0, // its laser
    hit: 0,
  };
});
const FOOT = 9, // the turntable's height
  SHADE = [86, 92, 190]; // the hologram's lines when nothing lights them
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
    r.at = SEATS[r.id].at;
    const g = div("mk-g vr", perch[r.front ? "front" : "back"]);
    // `dy` lower, and how much it shows: it rises with its column (intro.js)
    (SEATS[r.id].put = (dy, a) => {
      const [X, Y] = r.at,
        p = [0, 1, 2].map(i => flatten[i] * X + flatten[3 + i] * (Y + dy));
      g.style.transform = `translate3d(${p.map(v => v.toFixed(2) + "px").join(",")}) rotateX(90deg)`;
      g.style.opacity = a;
    })(0, 1);
    g.style.setProperty("--c", r.color);
    r.root = g;
    // the seat: clips on the pads, the foot they hold, the turntable
    for (const p of SEAT.pads)
      for (const [x, y, w, d] of [
        [-SEAT.out + 3, p - 2.2, 14, 4.4],
        [p - 2.2, SEAT.out - 17, 4.4, 14],
        [p - 2.2, -SEAT.out + 3, 4.4, 14],
      ])
        box(g, x, y, w, d, 2.6, "vr-clip", 0);
    cyl(g, 0, 0, 2 * SEAT.r, 5, "vr-foot", 0);
    cyl(g, 0, 0, 50, 4, "vr-plate", 5);
    r.body = mkG(g);
    r.body.style.visibility = "hidden";
    if (!r.holo) robot(mkG(r.body, 0, 0, `scale3d(${r.k},${r.k},${r.k})`), r);
    SEATS[r.id].feeds.forEach(f => (f.style.stroke = r.color));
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
  const { size, hop, tall } = r.pose,
    w = Math.max(0.01, size / Math.sqrt(tall));
  r.body.style.transform = `translateZ(${(FOOT + hop).toFixed(2)}px) scale3d(${w.toFixed(3)},${w.toFixed(3)},${Math.max(0.01, size * tall).toFixed(3)}) rotateZ(${r.hd.toFixed(2)}deg)`;
}
/* ---------------- its light ---------------- */
/* k: how lit it is; its eyes, its seat and its traces go with it, and the column comes a little out of the dark */
function light(r, k) {
  r.glow = k;
  r.root.classList.toggle("on", k > 0.5);
  SEATS[r.id].feeds.forEach(f => (f.style.opacity = +(0.8 * k).toFixed(3)));
  columnUp(SEATS[r.id], k);
}
const pause = ms => new Promise(f => setTimeout(f, reduce ? 0 : ms)),
  // a lamp that catches: [ms, how lit]
  CATCH = [
    [0, 0.8],
    [60, 0.1],
    [90, 1],
    [70, 0.25],
    [110, 1],
  ];
/* on: it flickers, then stays; off: it dies down */
export async function rabbitGlow(r, on) {
  const my = ++r.lamp;
  if (on === r.glow > 0.5) return light(r, on ? 1 : 0);
  if (!on) {
    const from = r.glow;
    return tween(420, t => my === r.lamp && light(r, from * (1 - t)));
  }
  for (const [ms, k] of reduce ? [[0, 1]] : CATCH) {
    await pause(ms);
    if (my !== r.lamp) return;
    light(r, k);
  }
}
/* its game is won: the surge comes up the traces, and out it pops; lit for a moment, unless `stay()` */
export function rabbitShow(r, stay) {
  r.won = true;
  return (r.up = r.up || pop(r, stay));
}
async function pop(r, stay) {
  const my = ++r.lamp,
    set = o => (Object.assign(r.pose, o), rabbitTurn(r));
  hurry(3200);
  if (!reduce) {
    for (const f of SEATS[r.id].feeds) {
      const l = f.getTotalLength(),
        dash = l * 0.45;
      f.style.strokeDasharray = `${dash} ${l + dash}`;
      f.animate([{ strokeDashoffset: dash, opacity: 0.9 }, { strokeDashoffset: -l * 0.9, opacity: 1 }], { duration: 620, easing: "ease-in" });
    }
    await pause(560);
    SEATS[r.id].feeds.forEach(f => (f.style.strokeDasharray = ""));
  }
  if (my === r.lamp) light(r, 1);
  r.burst = performance.now();
  r.body.style.visibility = "";
  // up, stretched; down, squashed; and it settles
  await tween(330, t => set({ size: Math.min(1, 0.15 + 1.1 * t), hop: 30 * Math.sin((t * Math.PI) / 2), tall: 1 + 0.5 * Math.sin(t * Math.PI) }), eout);
  await tween(230, t => set({ size: 1, hop: 30 * (1 - t * t), tall: 1 + 0.12 * t }));
  await tween(520, t => set({ hop: 0, tall: 1 - 0.34 * Math.exp(-5 * t) * Math.cos(t * 13) * (1 - t) }));
  await pause(1500);
  if (my === r.lamp && !stay()) rabbitGlow(r, false);
}
/* the burst it comes out with: a shaft of light from the seat, a ring, sparks. Says whether there is one */
export function rabbitBurst(pen, r, now) {
  if (r.burst === null) return false;
  const t = (now - r.burst) / 1100;
  if (t >= 1 || reduce) {
    r.burst = null;
    return false;
  }
  if (t < 0) return true;
  const [X, Y0] = r.at,
    Y = Y0 - FOOT * 0.8165,
    k = (1 - t) ** 2;
  pen.glow(X, Y, X, Y - 95 * Math.min(1, t * 5), 34, 11, [...r.rgb, 0.55 * k]);
  pen.disc(X, Y - 14, 34 + 60 * t, [255, 255, 255, 0.75 * k], [...r.rgb, 0]);
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4,
      v = 46 + 34 * ((i * 0.618) % 1),
      s = q => {
        const d = v * q * 1.3,
          z = (120 + 70 * ((i * 0.37) % 1)) * q - 230 * q * q;
        return [X + (Math.cos(a) + Math.sin(a)) * d * Math.SQRT1_2, Y + (Math.sin(a) - Math.cos(a)) * d * 0.40825 - Math.max(0, z) * 0.8165];
      };
    pen.line(...s(t), ...s(Math.max(0, t - 0.05)), 1.5, [...r.rgb.map(c => 255 - (255 - c) * 0.6), Math.min(1, 2.4 * (1 - t))], 3);
  }
  return true;
}

/* the hologram: drawn again when it turns, or breathes (while the safe's face is up) */
export function rabbitDraw(now, lively) {
  const r = RABBITS.find(q => q.holo);
  if (!r.won) return;
  const ph = lively && !reduce ? Math.round(now / 60) * 0.12 : 0,
    { size, hop, tall } = r.pose,
    lit = Math.round(r.glow * 20) / 20,
    key = [r.hd.toFixed(2), size.toFixed(3), hop.toFixed(1), tall.toFixed(2), ph.toFixed(2), lit].join();
  if (key === drawn) return;
  drawn = key;
  const a = (r.hd * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    k = (r.k * size) / Math.sqrt(tall),
    kz = r.k * size * tall,
    [X, Y] = r.at;
  // its own frame: x across, y ahead, z up
  const M = ([x, y, z]) => {
    const u = (y * c - x * s) * k,
      v = (y * s + x * c) * k;
    return [X + (u + v) * Math.SQRT1_2, Y + (v - u) * 0.40825 - (z * kz + FOOT + hop) * 0.8165];
  };
  pen.clear();
  if (!size) return pen.send();
  pen.area(X - 80, Y - 130, X + 80, Y + 40);
  pen.scan(0, 0.2);
  const I = 0.3 + 0.42 * lit,
    ink = c => c.map((v, i) => SHADE[i] + (v - SHADE[i]) * lit);
  if (lit) pen.disc(X, Y - FOOT * 0.8165, 26 * size, [...r.rgb, 0.3 * lit], [...r.rgb, 0]);
  for (const [lines, col] of rbRabbitParts(ph, false, true)) rbPart(pen, M, lines, ink(col), I, col === RB_COL.ear ? 0 : 0.07 * lit, ink(RB_COL.rabbit));
  pen.send();
  view.dirty = true;
}
