/* =====================================================================
   VAULT — the cube's last face, underneath: the door of a massive safe,
   which opens in several steps. It can be reached once the four hidden
   games are won (board.js: "HAL").

   One rabbit cannot reach the prism: a shield stands in its way. Its laser
   has to go through the crystal over another rabbit, which sends it on where
   that one looks.
   The first step: each game won leaves its rabbit on one of the columns
   around the cube (rabbits.js). Here, each rabbit shines a laser, and a
   knob in each corner of the face turns one of them. The knob also drives,
   through a shaft and two pinions, one of the four discs of the lock: when
   its rabbit aims at the prism that has come out of the tower's top, the
   disc's gate faces the key. The prism joins the lasers that reach it into
   a white beam, sent to the lens in the middle of the door. With all four,
   (a knob also drags the next one of a chain along, at half its speed: they
   have to be set in the right order), the gates make one straight channel: the light frees the key, which slides
   in and holds the discs together; the shafts lift off, discs and wheel turn
   as one, and half of the bolts draw back.
   ===================================================================== */
import { box, capture, cyl, div, eio, eout, hurry, reduce, toWorld, tween, view } from "../core.js";
import { faces, towerTop } from "../scene.js";
import { ICONS, onSecret, wave } from "../board.js";
import { BO } from "../blackout.js";
import { Pen } from "../engine/pen.js";
import { ROLL, sinkCube } from "../orientation.js";
import { vaultPanel } from "../panel.js";
import { RABBITS, muzzle, rabbitBurst, rabbitDraw, rabbitGlow, rabbitShow, rabbitTurn } from "./rabbits.js";
import { mkG } from "./kit.js";

const C = 280, // the door's middle
  LENS = { z: 84, r: 20 }, // the lens, over it
  PRISM = { x: 56, y: 180, z: 52 }, // the prism's middle, on the tower's top
  REACH = 16, // how near the prism's middle a beam has to pass (px)
  GEAR = 0.5, // how much a rabbit turns when its knob does
  CATCH = 3.6, // from how far it drops into place (deg): a pixel of the hand on a knob is up to 3.5
  DRAG = 0.5, // how much of its turn a knob gives the one it drags
  NEXT = [null, 2, 3, 0], // which one that is: maker, web, AI, mobile (the last one drags none)
  WHITE = [255, 250, 240],
  SHIELD = { of: 2, d: 74, w: 78 }, // whose way is blocked, how far from it, how wide
  RELAY = { of: 3, z: 104 }; // who carries the crystal, and how high
/* the knobs: in the face's corners, in the order the columns stand around the cube */
const KNOB_AT = [
  [62, 62],
  [498, 62],
  [498, 498],
  [62, 498],
];
/* The lock's discs, one on the other, the widest at the bottom: each has its radius, its teeth and the height of its top.
   Teeth are 11 px apart on all of them, and a pinion has 6: they mesh. */
const DISCS = [168, 147, 126, 105].map((R, i) => ({ R, teeth: 96 - 12 * i, top: 47 + 4 * i, from: 225 + 90 * i })), // from: where its shaft comes from (deg)
  PINION = 10.5, // its radius
  HINGE = 37, // where a shaft starts, from its knob's middle
  KNOB_Z = 52, // the top of a knob's gear
  GATE = 270, // where the key waits: towards the tower
  AWAY = 112; // how far
export const VAULT = {
  open: false, // is the face up?
  step: 0, // how many steps are done
  busy: false, // the light is opening one
  prism: 0, // how far the prism is out, 0…1
  beam: 0, // how far the white beam has gone, 0…1
  heat: 0, // the lens taking it, 0…1
  flash: 0,
  slam: 0, // when the key got home
  blocked: 0, // when the shield last stopped a laser
  slip: 0, // when a knob last dragged a disc out of line
  knobs: [], // one for each rabbit, with all it drives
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
    if (i === 9) continue; // (the key's bed)
    const arm = mkG(g, C, C, `rotateZ(${i * 30}deg)`),
      slide = mkG(arm);
    box(slide, 150, -10, 78, 20, 15, "vt-bolt", 16);
    box(arm, 214, -17, 18, 34, 26, "vt-socket", 12);
    parts.bolts[i] = slide;
  }
  // the door
  const door = cyl(g, C, C, 380, 34, "vt-door", 6);
  div("vt-brushed", door.t);
  svgOn(door.t, 380).innerHTML =
    `<defs><path id="vtTxt" d="M190 190m-175 0a175 175 0 1 1 350 0a175 175 0 1 1 -350 0"/></defs>
    <circle class="vt-groove" cx="190" cy="190" r="187"/>
    <text class="vt-txt" font-size="10.5" letter-spacing="3.75"><textPath href="#vtTxt">RC-VAULT 05 · FOUR RABBITS, ONE LIGHT · DO NOT DRILL · RC-VAULT 05 · FOUR RABBITS, ONE LIGHT · DO NOT DRILL ·</textPath></text>`;
  // the lock: the discs, the key in its bed, then the wheel
  parts.pack = mkG(g, C, C);
  parts.discs = DISCS.map((d, i) => disc(parts.pack, d, RABBITS[i], i));
  const inner = cyl(parts.pack, 0, 0, 166, 3, "vt-ring in", 59);
  svgOn(inner.t, 166).innerHTML =
    `<circle class="vt-groove" cx="83" cy="83" r="78"/>` + Array.from({ length: 36 }, (_, i) => `<path class="vt-tick" d="M83 7v6" transform="rotate(${i * 10} 83 83)"/>`).join("");
  box(g, C - 15, 2, 30, 87, 46, "vt-bed", 0);
  for (const x of [-15, 10]) box(g, C + x, 8, 5, 84, 8, "vt-rail", 46);
  box(g, C - 15, 2, 30, 6, 17, "vt-rail", 46);
  parts.key = mkG(mkG(parts.pack, 0, 0, `rotateZ(${GATE}deg)`), 0, 0, `translateX(${AWAY}px)`);
  for (const { R, top } of DISCS) box(parts.key, R - 20, -6, R === 168 ? 19 : 21, 12, 67 - top - 1.6, "vt-key", top + 1.6);
  parts.wheel = mkG(g, C, C);
  for (let i = 0; i < 5; i++) {
    const s = mkG(parts.wheel, 0, 0, `rotateZ(${i * 72 + 18}deg)`);
    box(s, 24, -4.5, 46, 9, 8, "vt-spoke", 65);
    cyl(s, 70, 0, 19, 17, "vt-grip", 62);
  }
  cyl(parts.wheel, 0, 0, 68, 13, "vt-hub", 62);
  cyl(g, C, C, 54, 8, "vt-bezel", 75);
  const lens = cyl(g, C, C, 42, 3, "vt-lens", 82);
  parts.lens = lens.r;
  div("vt-iris", lens.t);

  const carrier = RABBITS[RELAY.of].at;
  RELAY.at = [carrier[0], carrier[1] - RELAY.z * 0.8165];
  RABBITS.forEach((r, i) => {
    r.to = i === SHIELD.of ? RELAY.at : TARGET;
    r.goal = solve(r, r.to);
    r.far = Math.hypot(...muzzle(r, 0, 0).map((v, i) => v - r.to[i]));
  });
  buildShield();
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

/* ---------------- the lock's discs ---------------- */
/* one of them: teeth around, the gate (towards x, before it is turned), and marks that show how far it has gone */
function disc(g, { R, teeth, top }, r, i) {
  const el = mkG(g),
    c = R - 1,
    on = cyl(el, 0, 0, 2 * c, top - 40, "vt-disc", 40),
    turned = (n, f) => Array.from({ length: n }, (_, k) => f(k, `transform="rotate(${((k * 360) / n).toFixed(2)} ${c} ${c})"`)).join("");
  el.style.setProperty("--c", r.color);
  const marks = [
    () => turned(12, (k, t) => (k ? `<text class="vt-num" x="${c}" y="${c - R + 18}" transform="rotate(${k * 30 + 90} ${c} ${c})">${k * 30}</text>` : "")) + turned(12, (k, t) => `<path class="vt-tick" d="M${c + R - 19} ${c}h10" transform="rotate(${k * 30 + 15} ${c} ${c})"/>`),
    () => turned(18, (k, t) => (k ? `<circle class="vt-hole" cx="${c + R - 14}" cy="${c}" r="3.7" ${t}/>` : "")),
    () => turned(40, (k, t) => (k ? `<path class="vt-tick${k % 5 ? "" : " big"}" d="M${c + R - (k % 5 ? 14 : 19)} ${c}h${k % 5 ? 5 : 10}" ${t}/>` : "")),
    () => turned(12, (k, t) => (k ? `<path class="vt-hole" d="M${c + R - 18} ${c - 5}l8 5l-8 5z" ${t}/>` : "")),
  ][i]();
  svgOn(on.t, 2 * c).innerHTML =
    `${marks}<circle class="vt-hue" cx="${c}" cy="${c}" r="${R - 8}"/><rect class="vt-slot" x="${c + R - 21}" y="${c - 11}" width="20" height="22"/>`;
  for (let k = 2; k < teeth - 1; k++) box(mkG(el, 0, 0, `rotateZ(${((k * 360) / teeth).toFixed(3)}deg)`), R - 6, -2.6, 8, 5.2, 5, "vt-tooth", top - 3);
  for (const y of [-11.5, 8]) box(el, R - 20, y, 20, 3.5, 4, "vt-gate", top);
  box(el, R - 20, -7, 20, 14, 1.4, "vt-inlay", top);
  return el;
}
/* The shaft from a knob to its disc: a pinion on the knob's gear, one on the disc's teeth, a key along it that shows how
   fast it goes. `lean`: how much it rises */
function shaft(g, i) {
  const { R, top, from } = DISCS[i],
    [x, y] = KNOB_AT[i],
    arm = mkG(g, x, y, `rotateZ(${from + 180}deg)`),
    small = (78 * PINION) / R, // (its size makes the knob turn the disc by half of what it turns)
    z0 = KNOB_Z + small - 0.6,
    z1 = top + 2 + PINION - 2.6,
    end = Math.hypot(x - C, y - C) - (R - 2),
    lean = Math.atan2(z1 - z0, end - HINGE) / rad,
    tilt = mkG(arm, HINGE, 0),
    spin = mkG(tilt),
    rod = (at, dia, l, cls, on = spin) => cyl(mkG(on, at, 0, "rotateY(90deg)"), 0, 0, dia, l, cls, 0),
    teeth = (at, l, r, h, n) => {
      for (let k = 0; k < n; k++) box(mkG(spin, at, 0, `rotateX(${(k * 360) / n}deg)`), 0, -h * 0.55, l, h * 1.1, h, "vt-cog", r - h);
    };
  arm.style.setProperty("--c", RABBITS[i].color);
  const l = end - HINGE;
  rod(-5, 6.4, l + 11, "vt-rod", tilt);
  for (const a of [0, 180]) box(mkG(spin, 0, 0, `rotateX(${a}deg)`), 7, -1.1, l - 14, 2.2, 1.6, "vt-spline", 2.6);
  rod(-4, 2 * small - 3, 8, "vt-cog");
  teeth(-4, 8, small + 0.8, 2.4, 6);
  rod(l - 4.5, 2 * PINION - 5, 9, "vt-cog");
  teeth(l - 4.5, 9, PINION + 1.6, 4.2, 6);
  // the bearing it goes through
  const b = 102,
    z = z0 + ((b - HINGE) * (z1 - z0)) / (end - HINGE);
  box(arm, b - 6, -9, 12, 18, z - 12 + 5.5, "vt-block", 12);
  const s = { tilt, spin, lean, l, off: 0, z0, z1, end };
  lift(s, 0);
  return s;
}
/* The bar along the face's edge from a knob to the one it drags. It has the colour of the knob that turns it, and turns
   with that one only */
function bar(g, i) {
  if (NEXT[i] === null) return null;
  const [x, y] = KNOB_AT[i],
    [u, v] = KNOB_AT[NEXT[i]],
    l = Math.hypot(u - x, v - y),
    out = 31, // from the line between the two knobs, towards the edge
    ox = x === u ? Math.sign(x - C) * out : 0,
    oy = y === v ? Math.sign(y - C) * out : 0,
    arm = mkG(g, x + ox, y + oy, `rotateZ(${Math.atan2(v - y, u - x) / rad}deg)`),
    lie = mkG(arm, 0, 0, "translateZ(15px)"),
    spin = mkG(lie);
  arm.style.setProperty("--c", RABBITS[i].color);
  cyl(mkG(lie, 26, 0, "rotateY(90deg)"), 0, 0, 7, l - 52, "vt-rod", 0);
  for (const a of [0, 180]) box(mkG(spin, 0, 0, `rotateX(${a}deg)`), 48, -1.3, l - 96, 2.6, 1.8, "vt-spline", 2.8);
  for (const at of [34, l / 2 - 6, l - 46]) box(arm, at, -8, 12, 16, 22, "vt-block", 0);
  return spin;
}
/* off its disc, `k` (0…1) */
function lift(s, k) {
  s.off = k;
  s.tilt.style.transform = `translateZ(${s.z0.toFixed(2)}px) rotateY(${(-s.lean - (Math.atan2(11, s.l) / rad) * k).toFixed(3)}deg)`;
}

/* ---------------- the knobs ---------------- */
function knob(g, r, i) {
  const [x, y] = KNOB_AT[i],
    w = mkG(g, x, y);
  w.style.setProperty("--c", r.color);
  // a turret, a gear, and the knob on it
  cyl(w, 0, 0, 94, 6, "vt-kbase", 0);
  cyl(w, 0, 0, 84, 30, "vt-turret", 6);
  cyl(w, 0, 0, 86, 3.5, "vt-band", 36);
  cyl(w, 0, 0, 84, 4.5, "vt-turret", 39.5);
  const turn = mkG(w);
  cyl(turn, 0, 0, 72, KNOB_Z - 47, "vt-gear", 44);
  for (let k = 0; k < 40; k++) box(mkG(turn, 0, 0, `rotateZ(${k * 9}deg)`), 33, -1.6, 7, 3.2, KNOB_Z - 45.5, "vt-tooth", 45.5);
  for (let k = 0; k < 18; k++) box(mkG(turn, 0, 0, `rotateZ(${k * 20}deg)`), 22, -2.4, 5, 4.8, 16, "vt-knurl", 50);
  const cap = cyl(turn, 0, 0, 49, 22, "vt-knob", 49);
  div("vt-mark", cap.t);
  div("vt-icon", cap.t).innerHTML = ICONS[r.icon];
  // own, shown: how far a hand has turned it in all, and how far its bar has followed
  // pos, v: where the mechanism is (as its rabbit's heading) and how fast it goes; link: when its laser reached the prism
  const k = { r, el: w, turn, shaft: shaft(g, i), bar: bar(g, i), own: 0, shown: 0, hold: null, pos: r.start, v: 0, link: 0 };
  VAULT.knobs.push(k);
  w.classList.add("vt-k");
  drive(i);
  const angle = e => {
    const [X, Y] = toWorld(e.clientX, e.clientY),
      s = (X - 600) / Math.SQRT1_2,
      d = (Y - 405.4 + 71 * 0.8165) / 0.40825;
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
    crank(i, d * GEAR);
  });
  const drop = () => (k.hold = null);
  w.addEventListener("pointerup", drop);
  w.addEventListener("pointercancel", drop);
  w.addEventListener("wheel", e => {
    if (!VAULT.open) return;
    e.preventDefault();
    crank(i, Math.max(-6, Math.min(6, e.deltaY * 0.06)));
  });
}

/* ---------------- aiming ---------------- */
/* the heading that points a rabbit at the prism, or at the crystal: its beam is level, so where it goes on screen says it all */
function solve(r, to) {
  const [x, y] = muzzle(r, 0, 0),
    a = (to[0] - x) / Math.SQRT1_2,
    b = (to[1] - y) / 0.40825;
  return Math.atan2((a + b) / 2, (a - b) / 2) / rad;
}
const apart = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;
/* the knob, its shaft, its disc and its rabbit, where the mechanism is */
function drive(i) {
  const k = VAULT.knobs[i],
    { R, teeth, from } = DISCS[i],
    disc = GATE - (k.pos - k.r.goal);
  k.r.hd = k.pos;
  rabbitTurn(k.r);
  k.turn.style.transform = `rotateZ(${((k.pos - k.r.start) / GEAR).toFixed(2)}deg)`;
  parts.discs[i].style.transform = `rotateZ(${disc.toFixed(2)}deg)`;
  // (a gap of the disc's faces a tooth of the pinion's)
  k.shaft.spin.style.transform = `rotateX(${(((-R / PINION) * (disc - from + 180 / teeth)) % 360).toFixed(1)}deg)`;
}
/* it follows the hand with some weight, and drops into place with a knock */
function settle(dt) {
  VAULT.knobs.forEach((k, i) => {
    if (k.bar && k.shown !== k.own) {
      k.shown = reduce || Math.abs(k.own - k.shown) < 0.02 ? k.own : k.shown + (k.own - k.shown) * Math.min(1, dt * 20);
      k.bar.style.transform = `rotateX(${((k.shown * 7) % 360).toFixed(1)}deg)`;
      hurry(150);
    }
    const { r } = k,
      to = k.pos + apart(r.on ? r.goal : r.raw, k.pos);
    if (Math.abs(to - k.pos) < 0.01 && Math.abs(k.v) < 0.5) {
      if (k.pos !== to) (k.pos = to), (k.v = 0), drive(i);
      return;
    }
    if (reduce) k.pos = to;
    for (let n = 0; n < 4 && !reduce; n++) {
      k.v += ((to - k.pos) * 700 - k.v * (r.on ? 20 : 48)) * (dt / 4);
      k.pos += k.v * (dt / 4);
    }
    drive(i);
    hurry(150);
  });
}
/* a hand turns a knob, so many degrees of its rabbit: the one it drags follows */
function crank(i, by) {
  if (!RABBITS[i].won || VAULT.step || VAULT.busy) return; // (once the step is done, they stay)
  const n = NEXT[i];
  VAULT.knobs[i].own += by;
  point(i, RABBITS[i].raw + by);
  if (n !== null && RABBITS[n].won) {
    const was = RABBITS[n].on;
    point(n, RABBITS[n].raw + by * DRAG);
    if (was && !RABBITS[n].on) {
      VAULT.slip = performance.now();
      knock(-1.2, 200);
    }
  }
  vaultPanel.update();
}
/* the same, up to a heading (the short way round) */
export const aim = (i, deg) => crank(i, apart(deg, RABBITS[i].raw));
/* where a rabbit looks; near its goal, it clicks into place */
function point(i, deg) {
  const r = RABBITS[i],
    was = r.on;
  r.raw = ((deg % 360) + 360) % 360;
  const off = apart(r.raw, r.goal);
  r.on = Math.abs(off) < 90 && (Math.abs(Math.sin(off * rad)) * r.far < REACH || Math.abs(off) < CATCH);
  hurry(200);
  if (was !== r.on) {
    VAULT.knobs[i].el.classList.toggle("on", r.on);
    parts.discs[i].classList.toggle("on", r.on);
    VAULT.knobs[i].link = r.on ? performance.now() : 0;
    if (r.on) knock(1.6, 260);
    r.hit = r.on ? 1 : 0; // a flash where it enters
  }
}
/* something heavy falls into place: the whole cube feels it */
const knock = (px, ms) => !ROLL.active && tween(ms, t => !ROLL.active && sinkCube(t < 1 ? px * Math.sin(t * 14) * (1 - t) : 0));
const linked = () => RABBITS.filter(r => r.on).length;
/* does its light get to the prism? */
const arrives = (r, i) => r.on && (i !== SHIELD.of || RABBITS[RELAY.of].on);
const lately = t => t > 0 && performance.now() - t < 9000;
/* what the tower's display says while the face is up */
export const vaultHint = () =>
  !VAULT.open ? "" : VAULT.step ? "LOCK 1 OPEN" : lately(VAULT.slip) ? "THAT KNOB DRAGS ANOTHER DISC" : lately(VAULT.blocked) && !RABBITS[SHIELD.of].on ? "NO WAY THROUGH: TRY THE CRYSTAL" : linked() ? `${linked()} OF 4 DISCS LINED UP` : "TURN THE KNOBS TO AIM THE RABBITS AT THE PRISM";

/* ---------------- the shield and the crystal ---------------- */
function buildShield() {
  const r = RABBITS[SHIELD.of],
    n = 7,
    w = SHIELD.w / n;
  SHIELD.dir = solve(r, TARGET);
  const g = (parts.shield = mkG(mkG(r.root, SHIELD.d * Math.cos(SHIELD.dir * rad), SHIELD.d * Math.sin(SHIELD.dir * rad), `rotateZ(${SHIELD.dir}deg)`)));
  box(g, -6, -SHIELD.w / 2 - 4, 12, SHIELD.w + 8, 5, "vt-block", 0);
  for (let i = 0; i < n; i++) box(g, -2.5, -SHIELD.w / 2 + i * w, 5, w, 72, i % 2 ? "vt-plate dark" : "vt-plate", 5);
  for (const y of [-SHIELD.w / 2 - 4, SHIELD.w / 2]) box(g, -4, y, 8, 4, 80, "vt-rail", 5);
}
/* where a laser meets the shield: how far from the rabbit's middle (0: it does not) */
function stopped(r, i) {
  if (i !== SHIELD.of || r.on || VAULT.prism < 1) return 0;
  const off = apart(r.hd, SHIELD.dir) * rad;
  return Math.abs(off) < 1.2 && Math.abs(Math.tan(off)) * SHIELD.d < SHIELD.w / 2 + 3 ? (SHIELD.d - 3) / Math.cos(off) : 0;
}
/* the crystal, in the colour of the light it is there for, and what it sends on */
function relay(now) {
  const r = RABBITS[SHIELD.of],
    by = RABBITS[RELAY.of],
    up = Math.max(0, VAULT.prism * 1.5 - 0.5) * by.glow;
  if (up <= 0) return;
  const [X, Y0] = RELAY.at,
    Y = Y0 + (reduce ? 0 : 2 * Math.sin(now / 700)),
    a = reduce ? 0.6 : now / 1300,
    P = q => [X + 10 * Math.cos(a + (q * Math.PI) / 2), Y + 5 * Math.sin(a + (q * Math.PI) / 2)],
    got = r.on ? r.lit : 0;
  pen.alpha = up;
  pen.add = true;
  pen.disc(X, Y, 24 + 16 * got + (reduce ? 0 : 3 * Math.sin(now / 350)), [...r.rgb, 0.3 + 0.45 * got], [...r.rgb, 0]);
  if (got) {
    const from = muzzle(by, by.hd),
      far = muzzle(by, by.hd, 2400),
      to = by.on ? TARGET : [X + far[0] - from[0], Y + far[1] - from[1]],
      t = reduce ? 1 : Math.min(1, Math.max(0, (now - VAULT.knobs[SHIELD.of].link - 120) / 260));
    beam([X, Y], [X + (to[0] - X) * t, Y + (to[1] - Y) * t], r.rgb, got * (by.on ? 1 : 0.8), now, 5);
  }
  pen.add = false;
  for (const z of [-15, 15])
    for (let q = 0; q < 4; q++) {
      const f = [P(q), P(q + 1), [X, Y + z]];
      pen.poly(f, [...r.rgb.map(c => c + (255 - c) * 0.35), 0.2 + 0.2 * got]);
      pen.path([...f, f[0]], 0.9, [225, 240, 255, 0.8]);
    }
  pen.alpha = 1;
}

/* ---------------- the prism ---------------- */
function buildPrism() {
  const g = mkG(towerTop, PRISM.x, PRISM.y);
  parts.hatch = div("vp-hatch", g);
  parts.stand = mkG(g, 0, 0, "translateZ(-40px)");
  cyl(parts.stand, 0, 0, 46, 8, "vt-hub", 0);
  cyl(parts.stand, 0, 0, 30, 9, "vt-bezel", 8);
  g.style.visibility = "hidden";
  parts.prism = g;
  setPrism(0);
}
function setPrism(k) {
  VAULT.prism = k;
  parts.prism.style.visibility = k > 0 ? "" : "hidden";
  parts.shield.style.visibility = k > 0 ? "" : "hidden";
  parts.shield.style.transform = `scale3d(1,1,${Math.max(0.01, k).toFixed(3)})`;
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
    n = RABBITS.filter(arrives).length,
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
    if (!arrives(r, i)) return;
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
export async function vaultOpen() {
  if (VAULT.open) return;
  const my = ++run;
  VAULT.open = true;
  since = 0;
  vaultPanel.update();
  hurry(2500);
  await tween(1100, t => my === run && setPrism(Math.max(VAULT.prism, t)), eio);
  for (const r of RABBITS) {
    if (my !== run) return;
    if (!r.won) continue;
    if (!r.up) rabbitShow(r, stay);
    rabbitGlow(r, true).then(() => my === run && tween(500, t => my === run && (r.lit = t), eout));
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
  RABBITS.forEach(r => rabbitGlow(r, false));
  tween(260, t => {
    if (my !== run) return;
    RABBITS.forEach((r, i) => (r.lit = lit[i] * (1 - t)));
    VAULT.beam = beam * (1 - t);
    VAULT.heat = heat * (1 - t);
  });
  tween(600, t => my === run && setPrism(prism * (1 - t)), eio);
}
/* a game is won: once the lights are back (blackout.js), its rabbit pops out of its column */
const stay = () => VAULT.open;
async function vaultRabbit(id) {
  const r = RABBITS.find(q => q.id === id);
  if (!r || r.won) return;
  r.won = true;
  do await new Promise(f => setTimeout(f, 60));
  while (BO.run);
  rabbitShow(r, stay);
}

/* ---------------- the first step ---------------- */
async function unlock() {
  const my = ++run,
    going = () => my === run;
  VAULT.busy = true;
  hurry(6000);
  await tween(650, t => going() && (VAULT.beam = t), t => t * t);
  // the light goes down the channel, disc after disc
  parts.discs.forEach((d, i) => setTimeout(() => d.classList.add("hot"), reduce ? 0 : 250 + 230 * (3 - i)));
  await tween(1300, t => going() && (VAULT.heat = t));
  // whatever happens now, the lock is open
  VAULT.step = 1;
  VAULT.busy = false;
  VAULT.flash = 1;
  vaultPanel.update();
  parts.lens.classList.add("on");
  wave("#fff6e0", ["bottom", "front", "left"]);
  tween(900, t => (VAULT.flash = 1 - t));
  // the key slides home…
  await wait(350);
  await tween(620, t => (parts.key.style.transform = `translateX(${(AWAY * (1 - t)).toFixed(1)}px)`), t => t * t * t);
  knock(4, 380);
  VAULT.slam = performance.now();
  await wait(320);
  // …the shafts let go of the discs…
  tween(420, t => VAULT.knobs.forEach(k => lift(k.shaft, t)), eio);
  await wait(480);
  // …and everything turns together, drawing back every other bolt
  tween(1900, t => {
    parts.pack.style.transform = `rotateZ(${(-90 * t).toFixed(2)}deg)`;
    parts.wheel.style.transform = `rotateZ(${(-162 * t).toFixed(2)}deg)`;
  }, eio);
  await wait(500);
  parts.bolts.forEach((b, i) => {
    if (i % 2) return;
    setTimeout(() => tween(620, t => (b.style.transform = `translateX(${(-42 * t).toFixed(1)}px)`), eio), reduce ? 0 : i * 70);
  });
  await wait(1450);
  knock(5, 420);
}

/* ---------------- each frame ---------------- */
function beam(from, to, rgb, k, now, seed) {
  const f = reduce ? 1 : 0.92 + 0.08 * Math.sin(now / 47 + seed) * Math.sin(now / 131 + seed * 3);
  pen.glow(...from, ...to, 9, 7, [...rgb, 0.55 * k * f]);
  pen.glow(...from, ...to, 4, 2.2, [...rgb, 0.8 * k * f]);
  pen.line(...from, ...to, 1.5, [...rgb.map(v => 255 - (255 - v) * 0.35), 0.95 * k * f], 3);
}
/* the light a linked knob sends to its disc's gate: along the shaft, then around the disc */
function feed(i, now) {
  const k = VAULT.knobs[i],
    { r, shaft: s } = k;
  if (!k.link || VAULT.step) return;
  const { R, top, from } = DISCS[i],
    [x, y] = KNOB_AT[i],
    t = reduce ? 1 : Math.min(1, (now - k.link) / 620),
    a = from * rad,
    turn = apart(GATE, from),
    pts = [onDoor(x - HINGE * Math.cos(a), y - HINGE * Math.sin(a), s.z0 + 4), onDoor(C + R * Math.cos(a), C + R * Math.sin(a), s.z1 + 4)],
    n = Math.ceil(Math.abs(turn) / 6);
  for (let q = 0; q <= n; q++) {
    const b = (from + (turn * q) / n) * rad;
    pts.push(onDoor(C + (R - 7.6) * Math.cos(b), C + (R - 7.6) * Math.sin(b), top + 1));
  }
  // as much of it as the light has run
  const at = [0];
  for (let q = 1; q < pts.length; q++) at.push(at[q - 1] + Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]));
  const to = at.at(-1) * t,
    last = at.findIndex(v => v >= to - 1e-6) || 1,
    f = (to - at[last - 1]) / (at[last] - at[last - 1]),
    tip = pts[last].map((v, j) => pts[last - 1][j] + (v - pts[last - 1][j]) * f),
    run = [...pts.slice(0, last), tip],
    q = VAULT.prism * (0.55 + 0.45 * Math.exp((620 - (now - k.link)) / 500) * (t === 1));
  pen.path(run, 1.6, [...r.rgb, Math.min(1, 0.75 * q)], 3);
  for (let j = 1; j < run.length; j += 1) pen.glow(...run[j - 1], ...run[j], 4, 3.4, [...r.rgb, 0.34 * q]);
  if (t < 1) return pen.disc(...tip, 13, [255, 255, 255, 0.95], [...r.rgb, 0]);
  // the gate is lit; sparks when it got there
  const gate = onDoor(C, C - R + 11, top + 3),
    age = (now - k.link - 620) / 520;
  pen.disc(...gate, 17 + 16 * Math.max(0, 1 - age), [...r.rgb, 0.5 * VAULT.prism], [...r.rgb, 0]);
  sparks(gate, age, r.rgb, 12, 38);
}
function sparks([x, y], t, rgb, n, v) {
  if (t < 0 || t >= 1 || reduce) return;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4,
      w = v * (0.6 + 0.8 * ((i * 0.618) % 1)),
      s = q => [x + Math.cos(a) * w * q * 1.6, y + Math.sin(a) * w * q * 0.7 - 60 * q * ((i * 0.37) % 1) + 70 * q * q];
    pen.line(...s(t), ...s(Math.max(0, t - 0.07)), 1.3, [...rgb.map(c => 255 - (255 - c) * 0.5), 1 - t], 3);
  }
}
let then = 0;
function tick(now) {
  if (VAULT.open) settle(Math.min(0.034, (now - then) / 1000));
  then = now;
  rabbitDraw(now, VAULT.open);
  const popping = RABBITS.some(r => r.burst !== null),
    idle = !VAULT.open && VAULT.prism <= 0 && !popping && RABBITS.every(r => !r.lit);
  if (idle && !pen.was) return;
  pen.clear();
  if (!idle) {
    pen.add = true;
    if (popping) for (const r of RABBITS) rabbitBurst(pen, r, now);
    for (let i = 0; i < 4; i++) feed(i, now);
    if (VAULT.slam) sparks(onDoor(C, C - 84, 64), (now - VAULT.slam) / 620, WHITE, 26, 80);
    for (const [i, r] of RABBITS.entries()) {
      r.hit = Math.max(0, r.hit - 0.03);
      if (!r.lit) continue;
      const from = muzzle(r, r.hd),
        wall = stopped(r, i),
        far = muzzle(r, r.hd, wall ? wall - r.nose[0] * r.k : 2400),
        to = r.on ? r.to : far;
      if (wall && r.lit === 1) {
        VAULT.blocked = performance.now();
        pen.disc(...far, 17, [...r.rgb, 0.85], [...r.rgb, 0]);
        sparks(far, (now % 380) / 380, r.rgb, 9, 26);
      }
      beam(from, from.map((v, j) => v + (to[j] - v) * r.lit), r.rgb, 0.55 + 0.45 * r.lit * (r.on ? 1 : 0.55), now, i * 2);
      pen.disc(...from, 13, [...r.rgb, 0.9 * r.lit], [...r.rgb, 0]);
      pen.disc(...from, 3, [255, 255, 255, r.lit], [255, 255, 255, 0]);
    }
    pen.add = false;
    relay(now);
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
