/* =====================================================================
   VAULT — the cube's last face, underneath: the door of a massive safe,
   which opens in several steps. It can be reached once the four hidden
   games are won (board.js: "HAL").

   The first step: each game won leaves its rabbit on one of the columns
   around the cube (rabbits.js). Here, each rabbit shines a laser, and a
   knob in each corner of the face turns one of them. A prism has come out
   of the tower's top: the lasers that reach it join into a white beam,
   sent to the lens in the middle of the door. With all four, the outer
   lock ring turns and half of the bolts draw back.
   ===================================================================== */
import { box, capture, cyl, div, eio, eout, hurry, reduce, toWorld, tween, view } from "../core.js";
import { faces, towerTop } from "../scene.js";
import { ICONS, onSecret, wave } from "../board.js";
import { BGC } from "../background.js";
import { Pen } from "../engine/pen.js";
import { ROLL, sinkCube } from "../orientation.js";
import { vaultPanel } from "../panel.js";
import { RABBITS, muzzle, rabbitDraw, rabbitGlow, rabbitShow, rabbitTurn } from "./rabbits.js";
import { mkG } from "./kit.js";

const C = 280, // the door's middle
  LENS = { z: 84, r: 20 }, // the lens, over it
  PRISM = { x: 56, y: 180, z: 52 }, // the prism's middle, on the tower's top
  REACH = 16, // how near the prism's middle a beam has to pass (px)
  GEAR = 0.5, // how much a rabbit turns when its knob does
  WHITE = [255, 250, 240];
/* the knobs: in the face's corners, in the order the columns stand around the cube */
const KNOB_AT = [
  [62, 62],
  [498, 62],
  [498, 498],
  [62, 498],
];
export const VAULT = {
  open: false, // is the face up?
  step: 0, // how many steps are done
  busy: false, // the light is opening one
  prism: 0, // how far the prism is out, 0…1
  beam: 0, // how far the white beam has gone, 0…1
  heat: 0, // the lens taking it, 0…1
  flash: 0,
  knobs: [],
};
const parts = {};
let pen = null,
  run = 0, // the opening that is going on (one more each time the face opens or closes)
  since = 0; // since when the four beams are in the prism
const wait = ms => new Promise(r => setTimeout(r, reduce ? 0 : ms)),
  rad = Math.PI / 180;

/* where a point of the face, or of the tower's top, is in the world (the cube at rest, this face up) */
const iso = (x, y, z, X, Y) => [X + (x + y) * Math.SQRT1_2, Y + (y - x) * 0.40825 - z * 0.8165],
  onDoor = (x, y, z) => iso(x - C, y - C, z, 600, 405.4),
  onTower = (x, y, z) => iso(x - 168, y - 168, z, 175, 53.45);
const TARGET = onTower(PRISM.x, PRISM.y, PRISM.z),
  EYE = onDoor(C, C, LENS.z);

/* ---------------- the door ---------------- */
const ring = (r, n, f) => Array.from({ length: n }, (_, i) => f(C + r * Math.cos((i * 2 * Math.PI) / n), C + r * Math.sin((i * 2 * Math.PI) / n), i)).join("");
export function buildVault() {
  const { wall, group: g } = faces.bottom;
  // the frame it is set in: steel plates, screwed down
  const plate = div("board-svg", wall, null, "svg");
  plate.setAttribute("viewBox", "0 0 560 560");
  let seams = "";
  for (const [x, y] of KNOB_AT) {
    const a = x < C ? 14 : 432,
      b = y < C ? 14 : 432;
    seams += `<rect class="vt-panel" x="${a}" y="${b}" width="114" height="114" rx="5"/>`;
    for (const [i, j] of [[9, 9], [105, 9], [9, 105], [105, 105]]) seams += `<circle class="vt-screw" cx="${a + i}" cy="${b + j}" r="3.6"/>`;
    // its line to the lock
    const u = x < C ? 1 : -1,
      v = y < C ? 1 : -1;
    seams += [-7, 0, 7].map(d => `<path class="vt-line" d="M${x + u * (34 + d)} ${y + v * (34 - d)}l${u * 42} ${v * 42}"/>`).join("");
  }
  plate.innerHTML =
    `<rect class="vt-edge" x="5" y="5" width="550" height="550" rx="7"/>${seams}` +
    [[C, 20], [C, 540], [20, C], [540, C]].map(([x, y]) => `<circle class="vt-screw" cx="${x}" cy="${y}" r="5"/>`).join("");
  div("vt-pool", wall);

  // the collar, and the sockets the bolts go into
  const collar = cyl(g, C, C, 468, 12, "vt-collar", 0);
  const cs = svgOn(collar.t, 468);
  cs.innerHTML = `<g transform="translate(-46 -46)"><circle class="vt-gap" cx="280" cy="280" r="201"/>${ring(222, 48, (x, y) => `<circle class="vt-rivet" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.3"/>`)}</g>`;
  parts.bolts = [];
  for (let i = 0; i < 12; i++) {
    const arm = mkG(g, C, C, `rotateZ(${i * 30}deg)`),
      slide = mkG(arm);
    box(slide, 150, -10, 78, 20, 15, "vt-bolt", 16);
    box(arm, 214, -17, 18, 34, 26, "vt-socket", 12);
    parts.bolts.push(slide);
  }
  // the door
  const door = cyl(g, C, C, 380, 34, "vt-door", 6);
  div("vt-brushed", door.t);
  svgOn(door.t, 380).innerHTML =
    `<defs><path id="vtTxt" d="M190 190m-166 0a166 166 0 1 1 332 0a166 166 0 1 1 -332 0"/></defs>
    <circle class="vt-groove" cx="190" cy="190" r="184"/><circle class="vt-groove" cx="190" cy="190" r="154"/>
    <text class="vt-txt" font-size="10.5" letter-spacing="3.1"><textPath href="#vtTxt">RC-VAULT 05 · FOUR RABBITS, ONE LIGHT · DO NOT DRILL · RC-VAULT 05 · FOUR RABBITS, ONE LIGHT · DO NOT DRILL ·</textPath></text>`;
  // the outer lock ring: a window for each rabbit
  parts.ring = mkG(g, C, C);
  const outer = cyl(parts.ring, 0, 0, 292, 10, "vt-ring", 40);
  let teeth = "";
  for (let i = 0; i < 72; i++) teeth += `<path class="vt-tick${i % 6 ? "" : " big"}" d="M146 ${i % 6 ? 6 : 4}v${i % 6 ? 5 : 11}" transform="rotate(${i * 5} 146 146)"/>`;
  svgOn(outer.t, 292).innerHTML = `${teeth}<circle class="vt-groove" cx="146" cy="146" r="126"/><circle class="vt-groove" cx="146" cy="146" r="102"/>`;
  parts.lamps = RABBITS.map((r, i) => {
    const a = (225 + 90 * i) * rad,
      x = 114 * Math.cos(a),
      y = 114 * Math.sin(a);
    cyl(parts.ring, x, y, 26, 4, "vt-bezel", 50);
    const l = cyl(parts.ring, x, y, 18, 5, "vt-lamp", 50);
    l.r.style.setProperty("--c", r.color);
    return l.r;
  });
  // the inner one, for later, and the wheel
  const inner = cyl(g, C, C, 196, 9, "vt-ring in", 50);
  svgOn(inner.t, 196).innerHTML =
    `<circle class="vt-groove" cx="98" cy="98" r="90"/>` +
    Array.from({ length: 36 }, (_, i) => `<path class="vt-tick" d="M98 11v7" transform="rotate(${i * 10} 98 98)"/>`).join("");
  parts.wheel = mkG(g, C, C);
  for (let i = 0; i < 5; i++) {
    const s = mkG(parts.wheel, 0, 0, `rotateZ(${i * 72 + 18}deg)`);
    box(s, 24, -5, 92, 10, 9, "vt-spoke", 63);
    cyl(s, 118, 0, 24, 17, "vt-grip", 59);
  }
  cyl(parts.wheel, 0, 0, 74, 16, "vt-hub", 59);
  cyl(g, C, C, 54, 8, "vt-bezel", 75);
  const lens = cyl(g, C, C, 42, 3, "vt-lens", 82);
  parts.lens = lens.r;
  div("vt-iris", lens.t);

  RABBITS.forEach((r, i) => knob(g, r, i));
  buildPrism();
  pen = new Pen(330); // over everything, the column in front too
  view.before.push(tick);
  onSecret(vaultRabbit);
}
function svgOn(p, size) {
  const s = div("vt-svg", p, null, "svg");
  s.setAttribute("viewBox", `0 0 ${size} ${size}`);
  return s;
}

/* ---------------- the knobs ---------------- */
function knob(g, r, i) {
  const [x, y] = KNOB_AT[i],
    w = mkG(g, x, y);
  w.style.setProperty("--c", r.color);
  const base = cyl(w, 0, 0, 78, 5, "vt-kbase", 0);
  svgOn(base.t, 78).innerHTML = Array.from({ length: 36 }, (_, k) => `<path class="vt-tick" d="M39 3v${k % 3 ? 3 : 6}" transform="rotate(${k * 10} 39 39)"/>`).join("");
  const turn = mkG(w);
  for (let k = 0; k < 18; k++) box(mkG(turn, 0, 0, `rotateZ(${k * 20}deg)`), 22, -2.4, 5, 4.8, 16, "vt-knurl", 7);
  const cap = cyl(turn, 0, 0, 49, 21, "vt-knob", 5);
  div("vt-mark", cap.t);
  div("vt-icon", cap.t).innerHTML = ICONS[r.icon];
  const k = { r, el: w, turn, a: 0, hold: null };
  VAULT.knobs.push(k);
  w.classList.add("vt-k");
  const angle = e => {
    const [X, Y] = toWorld(e.clientX, e.clientY),
      s = (X - 600) / Math.SQRT1_2,
      d = (Y - 405.4 + 26 * 0.8165) / 0.40825;
    return Math.atan2((s + d) / 2 + C - y, (s - d) / 2 + C - x) / rad;
  };
  w.addEventListener("pointerdown", e => {
    if (e.button !== 0 || !VAULT.open) return;
    e.stopPropagation();
    capture(w, e.pointerId);
    k.hold = angle(e);
  });
  w.addEventListener("pointermove", e => {
    if (k.hold === null) return;
    const a = angle(e),
      d = ((a - k.hold + 540) % 360) - 180;
    k.hold = a;
    aim(i, r.raw + d * GEAR);
  });
  const drop = () => (k.hold = null);
  w.addEventListener("pointerup", drop);
  w.addEventListener("pointercancel", drop);
  w.addEventListener("wheel", e => {
    if (!VAULT.open) return;
    e.preventDefault();
    aim(i, r.raw + Math.max(-6, Math.min(6, e.deltaY * 0.06)));
  });
}

/* ---------------- aiming ---------------- */
/* the heading that points a rabbit at the prism: its beam is level, so where it goes on screen says it all */
function solve(r) {
  const [x, y] = muzzle(r, 0, 0),
    a = (TARGET[0] - x) / Math.SQRT1_2,
    b = (TARGET[1] - y) / 0.40825;
  return Math.atan2((a + b) / 2, (a - b) / 2) / rad;
}
const apart = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;
/* turn a rabbit; near the prism, it clicks into place */
export function aim(i, deg) {
  const r = RABBITS[i];
  if (!r.won || VAULT.step || VAULT.busy) return; // (once the step is done, they stay)
  const was = r.on;
  r.raw = ((deg % 360) + 360) % 360;
  const off = apart(r.raw, r.goal);
  r.on = Math.abs(off) < 90 && (Math.abs(Math.sin(off * rad)) * r.far < REACH || Math.abs(off) < 1.4);
  r.hd = r.on ? r.goal : r.raw;
  VAULT.knobs[i].turn.style.transform = `rotateZ(${((r.raw - r.start) / GEAR).toFixed(2)}deg)`;
  rabbitTurn(r);
  hurry(200);
  if (was !== r.on) {
    VAULT.knobs[i].el.classList.toggle("on", r.on);
    parts.lamps[i].classList.toggle("on", r.on);
    r.hit = r.on ? 1 : 0; // a flash where it enters
  }
  vaultPanel.update();
}
const linked = () => RABBITS.filter(r => r.on).length;
/* what the tower's display says while the face is up */
export const vaultHint = () =>
  !VAULT.open ? "" : VAULT.step ? "LOCK 1 OPEN" : linked() ? `${linked()} OF 4 LASERS IN THE PRISM` : "TURN THE KNOBS TO AIM THE RABBITS AT THE PRISM";

/* ---------------- the prism ---------------- */
function buildPrism() {
  const g = mkG(towerTop, PRISM.x, PRISM.y);
  parts.hatch = div("vp-hatch", g);
  parts.stand = mkG(g, 0, 0, "translateZ(-40px)");
  cyl(parts.stand, 0, 0, 46, 8, "vt-hub", 0);
  cyl(parts.stand, 0, 0, 30, 9, "vt-bezel", 8);
  g.style.visibility = "hidden";
  parts.prism = g;
}
function setPrism(k) {
  VAULT.prism = k;
  parts.prism.style.visibility = k > 0 ? "" : "hidden";
  parts.hatch.style.transform = `translateZ(.4px) scale(${Math.min(1, k * 2.5).toFixed(3)})`;
  parts.stand.style.transform = `translateZ(${(-40 * (1 - Math.max(0, k * 1.5 - 0.5))).toFixed(2)}px)`;
}
/* a triangular prism of glass, `a` how far it is turned; what it glows with */
function drawPrism(k, a, now) {
  const up = Math.max(0, k * 1.5 - 0.5);
  if (up <= 0) return;
  const c = Math.cos(a),
    s = Math.sin(a),
    lift = PRISM.z - 60 * (1 - up) + (reduce ? 0 : 1.5 * Math.sin(now / 900)),
    P = (u, z, d) => onTower(PRISM.x + u * c - d * s, PRISM.y + u * s + d * c, lift + z),
    tri = [[-33, -23], [33, -23], [0, 34]],
    F = tri.map(([u, z]) => P(u, z, 15)),
    B = tri.map(([u, z]) => P(u, z, -15)),
    n = linked(),
    faint = [150, 185, 255];
  const area = q => q.reduce((t, p, i) => t + p[0] * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * p[1], 0);
  const sides = [F, [...B].reverse(), ...[0, 1, 2].map(i => [B[i], B[(i + 1) % 3], F[(i + 1) % 3], F[i]])],
    front = sides.filter(q => area(q) * FRONT > 0),
    back = sides.filter(q => area(q) * FRONT <= 0);
  pen.alpha = up;
  for (const q of back) {
    pen.poly(q, [...faint, 0.13]);
    pen.path([...q, q[0]], 0.8, [...faint, 0.35]);
  }
  pen.add = true;
  // the light it holds: a disc for each beam, then white
  RABBITS.forEach((r, i) => {
    if (!r.on) return;
    const w = now / 700 + (i * Math.PI) / 2,
      x = TARGET[0] + 6 * Math.cos(w),
      y = TARGET[1] + 5 * Math.sin(w);
    pen.disc(x, y, 22 + 26 * r.hit, [...r.rgb, 0.42 + 0.4 * r.hit], [...r.rgb, 0]);
  });
  if (n) pen.disc(...TARGET, 8 + 4 * n, [...WHITE, 0.12 * n + 0.2 * VAULT.beam], [...WHITE, 0]);
  pen.add = false;
  front.forEach((q, i) => {
    pen.poly(q, [...faint, [0.16, 0.24, 0.1][i % 3]]);
    pen.path([...q, q[0]], 1.2, [225, 238, 255, 0.85]);
  });
  pen.alpha = 1;
}
const FRONT = -1; // which way round a side facing the viewer goes, on screen

/* ---------------- opening and closing the face ---------------- */
/* the columns come a little out of the dark while their rabbits work */
function columns(on) {
  BGC.cubes.forEach(({ g, c }) => {
    const from = g._dim ?? c.dim,
      to = on ? Math.min(0.95, c.dim + 0.32) : c.dim;
    g._dim = to;
    if (from !== to) tween(700, t => (g.style.opacity = +(from + (to - from) * t).toFixed(3)), eio);
  });
}
export async function vaultOpen() {
  if (VAULT.open) return;
  const my = ++run;
  VAULT.open = true;
  since = 0;
  RABBITS.forEach(r => {
    r.goal = solve(r);
    r.far = Math.hypot(...muzzle(r, 0, 0).map((v, i) => v - TARGET[i]));
  });
  columns(true);
  vaultPanel.update();
  hurry(2500);
  await tween(1100, t => my === run && setPrism(Math.max(VAULT.prism, t)), eio);
  for (const r of RABBITS) {
    if (my !== run) return;
    if (!r.won) continue;
    tween(500, t => my === run && (r.lit = t), eout);
    rabbitGlow(r, true);
    await wait(260);
  }
  if (my === run && VAULT.step) {
    await tween(500, t => my === run && (VAULT.beam = t));
    if (my === run) VAULT.heat = 1;
  }
}
export function vaultClose() {
  if (!VAULT.open) return;
  const my = ++run,
    lit = RABBITS.map(r => r.lit),
    { prism, beam, heat } = VAULT;
  VAULT.open = false;
  VAULT.knobs.forEach(k => (k.hold = null));
  columns(false);
  RABBITS.forEach(r => rabbitGlow(r, false));
  tween(260, t => {
    if (my !== run) return;
    RABBITS.forEach((r, i) => (r.lit = lit[i] * (1 - t)));
    VAULT.beam = beam * (1 - t);
    VAULT.heat = heat * (1 - t);
  });
  tween(600, t => my === run && setPrism(prism * (1 - t)), eio);
}
/* a game is won: its rabbit takes its place on its column */
function vaultRabbit(id) {
  const r = RABBITS.find(q => q.id === id);
  if (!r || r.won) return;
  rabbitShow(r);
}

/* ---------------- the first step ---------------- */
async function unlock() {
  const my = ++run,
    going = () => my === run;
  VAULT.busy = true;
  hurry(6000);
  await tween(650, t => going() && (VAULT.beam = t), t => t * t);
  await tween(1300, t => going() && (VAULT.heat = t));
  // whatever happens now, the lock is open
  VAULT.step = 1;
  VAULT.busy = false;
  VAULT.flash = 1;
  vaultPanel.update();
  parts.lens.classList.add("on");
  wave("#fff6e0", ["bottom", "front", "left"]);
  tween(900, t => (VAULT.flash = 1 - t));
  await wait(250);
  tween(1700, t => (parts.ring.style.transform = `rotateZ(${(45 * t).toFixed(2)}deg)`), eio);
  await wait(500);
  parts.bolts.forEach((b, i) => {
    if (i % 2) return;
    setTimeout(() => tween(620, t => (b.style.transform = `translateX(${(-42 * t).toFixed(1)}px)`), eio), reduce ? 0 : i * 70);
  });
  await wait(1250);
  // so heavy that the whole cube feels it
  if (going() && !ROLL.active) tween(420, t => !ROLL.active && sinkCube(t < 1 ? 5 * Math.sin(t * 14) * (1 - t) : 0));
}

/* ---------------- each frame ---------------- */
function beam(from, to, rgb, k, now, seed) {
  const f = reduce ? 1 : 0.92 + 0.08 * Math.sin(now / 47 + seed) * Math.sin(now / 131 + seed * 3);
  pen.glow(...from, ...to, 9, 7, [...rgb, 0.55 * k * f]);
  pen.glow(...from, ...to, 4, 2.2, [...rgb, 0.8 * k * f]);
  pen.line(...from, ...to, 1.5, [...rgb.map(v => 255 - (255 - v) * 0.35), 0.95 * k * f], 3);
}
function tick(now) {
  rabbitDraw(now, VAULT.open);
  const idle = !VAULT.open && VAULT.prism <= 0 && RABBITS.every(r => !r.lit);
  if (idle && !pen.was) return;
  pen.clear();
  if (!idle) {
    pen.add = true;
    for (const [i, r] of RABBITS.entries()) {
      r.hit = Math.max(0, r.hit - 0.03);
      if (!r.lit) continue;
      const from = muzzle(r, r.hd),
        far = muzzle(r, r.hd, 2400),
        to = r.on ? TARGET : far;
      beam(from, from.map((v, j) => v + (to[j] - v) * r.lit), r.rgb, 0.55 + 0.45 * r.lit * (r.on ? 1 : 0.55), now, i * 2);
      pen.disc(...from, 13, [...r.rgb, 0.9 * r.lit], [...r.rgb, 0]);
      pen.disc(...from, 3, [255, 255, 255, r.lit], [255, 255, 255, 0]);
    }
    pen.add = false;
    // it turns until it holds the four beams
    drawPrism(VAULT.prism, reduce || VAULT.step || linked() === 4 ? Math.PI / 4 : Math.PI / 4 + 0.5 * Math.sin(now / 2600), now);
    pen.add = true;
    if (VAULT.beam > 0) {
      const to = TARGET.map((v, j) => v + (EYE[j] - v) * VAULT.beam);
      beam(TARGET, to, WHITE, 1, now, 9);
      pen.glow(...TARGET, ...to, 9, 5, [...WHITE, 0.4]);
      pen.disc(...to, 16, [...WHITE, 0.9], [...WHITE, 0]);
    }
    if (VAULT.heat > 0) {
      const q = VAULT.heat * (reduce ? 1 : 0.94 + 0.06 * Math.sin(now / 60));
      pen.disc(...EYE, 26 + 34 * q, [...WHITE, 0.75 * q], [255, 220, 160, 0]);
    }
    if (VAULT.flash > 0) pen.disc(...EYE, 80 + 330 * (1 - VAULT.flash), [...WHITE, 0.75 * VAULT.flash], [255, 220, 160, 0]);
  }
  pen.send();
  // the four of them, held for a moment
  if (!VAULT.open || VAULT.step || VAULT.busy || linked() < 4 || VAULT.knobs.some(k => k.hold !== null)) since = 0;
  else if (!since) since = now;
  else if (now - since > 700) unlock();
}
