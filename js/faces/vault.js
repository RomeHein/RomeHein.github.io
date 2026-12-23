/* =====================================================================
   VAULT — the cube's last face, underneath: the door of a massive safe,
   which opens in several steps. It can be reached once the four hidden
   games are won (board.js: "HAL").

   The first step: each game won leaves its rabbit on one of the columns
   around the cube (rabbits.js). Here, each rabbit shines a laser, and a
   knob in each corner of the face turns one of them. The knob also drives,
   through a train of gears (movement.js), one of the four discs of the lock:
   when its rabbit aims at the prism that has come out of the tower's top,
   the disc's gate faces the key. The prism joins the lasers that reach it
   into a white beam, sent to the ruby in the middle of the door (gem.js).
   Under the plate, each knob is linked to the next one of a chain and
   drags it along, at half its speed, and so on: they have to be set in the
   right order, another one at each visit. With all four, the gates make one
   straight channel. The bolts that hold the door draw back one by one as the
   prism fills up, then the light goes to the ruby and the lasers go out: the
   key slides in, discs and wheel turn as one, the whole clockwork with them.
   The mechanisms then swing out of the way, and
   the discs rise into a pyramid, a level each, the ruby over it (stand()).
   ===================================================================== */
import { box, capture, cyl, div, eio, eout, hurry, reduce, toWorld, tween, view } from "../core.js";
import { faces, towerTop } from "../scene.js";
import { ICONS, onSecret, wave } from "../board.js";
import { BO } from "../blackout.js";
import { Pen } from "../engine/pen.js";
import { Q, ROLL, seen, sinkCube } from "../orientation.js";
import { vaultPanel } from "../panel.js";
import { RABBITS, muzzle, rabbitBurst, rabbitDraw, rabbitGlow, rabbitShow, rabbitTurn } from "./rabbits.js";
import { mkG } from "./kit.js";
import { DISCS, KNOB_AT, balance, discTrain, gear, ring } from "./movement.js";
import { gem, gemSpin } from "./gem.js";

const C = 280, // the door's middle
  GEM = 41, // the ruby's height over it, in its claws
  LEVEL = 32, // how high each level of the pyramid is
  HOVER = 24, // how far the ruby then leaves its claws
  SWING = [-4, -58, 18, 36], // how far each mechanism swings about its knob, to clear the discs (deg)
  /* The prism, on the tower's top: a column of glass on a triangle, one edge towards the door. The lasers go in by the two
     sides next to that edge, meet in the middle and leave by it as one.
     x, y: its middle; z: the height of the light in it; r: from the middle to an edge; lo, hi: its two ends */
  PRISM = { x: 56, y: 176, z: 47, r: 43, lo: 21, hi: 66 },
  ENTRY = [[1, 0.74, 7], [1, 0.6, -5], [1, 0.36, 1], [-1, 0.8, 0]], // where each laser goes in: which side, how far from that edge, how much higher
  REACH = 16, // how near the prism's middle a beam has to pass (px)
  GEAR = 0.5, // how much a rabbit turns when its knob does
  CATCH = 3.6, // from how far it drops into place (deg): a pixel of the hand on a knob is up to 3.5
  DRAG = 0.5, // how much of its turn a knob gives the one it drags
  CHAIN = shuffled(), // the knobs, each one dragging those after it: they have to be set in this order
  NEXT = [0, 1, 2, 3].map(i => CHAIN[CHAIN.indexOf(i) + 1] ?? null), // which one a knob drags (the last one: none)
  WHITE = [255, 250, 240],
  KNOB_TOP = 19,
  GATE = 270, // where the key waits: towards the tower
  AWAY = 100, // how far
  BACK = 42, // how far a bolt draws back: out of its socket, and some way into the door
  NEXT_BOLT = 260; // from one bolt to the next (ms)
/* Another order at each visit. Not one that goes around the face, either way: whoever takes the knobs one after the other
   would open the lock at once */
function shuffled() {
  for (;;) {
    const l = [0, 1, 2, 3];
    for (let i = 3; i; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    const steps = l.slice(1).map((k, i) => (k - l[i] + 4) % 4);
    if (steps.some(s => s !== steps[0])) return l;
  }
}
export const VAULT = {
  chain: CHAIN,
  open: false, // is the face up?
  step: 0, // how many steps are done
  busy: false, // the light is opening one
  prism: 0, // how far the prism is out, 0…1
  freed: 0, // how many bolts are back, 0…1: the prism fills up with them
  beam: 0, // how far the white beam has gone, 0…1
  tail: 0, // how far its end has followed, once the lasers are out
  heat: 0, // the ruby taking it, 0…1
  shine: 0, // the ruby's own light, while the face is up
  loose: false, // the discs are free to rise
  tall: 0, // how far they have risen, 0…1
  flash: 0,
  slam: 0, // when the key got home
  turned: 0, // how far the open lock has turned, with all the gears (deg)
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
/* a point of the prism, from its middle, and how high */
const inPrism = (u, v, z) => onTower(PRISM.x + u, PRISM.y + v, z),
  FOOT = [[0, 1], [0.866, -0.5], [-0.866, -0.5]].map(p => p.map(v => v * PRISM.r)),
  CORE = inPrism(0, 0, PRISM.z),
  EXIT = inPrism(...FOOT[0], PRISM.z),
  EYE = onDoor(C, C, GEM);

/* ---------------- the door ---------------- */
const around = (r, n, f) => Array.from({ length: n }, (_, i) => f(C + r * Math.cos((i * 2 * Math.PI) / n), C + r * Math.sin((i * 2 * Math.PI) / n), i)).join("");
export function buildVault() {
  const { wall, group: g } = faces.bottom;
  // the plate everything is set on, with the well of the door
  const [plate, lines] = ["board-svg", "board-svg vt-lines"].map(cls => div(cls, wall, null, "svg"));
  for (const s of [plate, lines]) s.setAttribute("viewBox", "0 0 560 560");
  plate.innerHTML = `<rect class="vt-panel" x="12" y="12" width="536" height="536" rx="5"/>`;
  lines.innerHTML =
    `<rect class="vt-edge" x="5" y="5" width="550" height="550" rx="7"/>` +
    [222, 240, 258].map(r => `<circle class="vt-wave" cx="280" cy="280" r="${r}"/>`).join("") +
    KNOB_AT.map(([x, y]) => `<circle class="vt-sink" cx="${x}" cy="${y}" r="50"/>`).join("") +
    [[20, 20], [540, 20], [540, 540], [20, 540]].map(([x, y]) => `<circle class="vt-screw" cx="${x}" cy="${y}" r="4.6"/><path class="vt-cut" d="M${x - 3} ${y - 3}l6 6"/>`).join("") +
    `<circle class="vt-pool" cx="280" cy="280" r="229"/>`;

  // the collar, the door, and the bolts that hold it: they lie in its grooves and go into the collar's sockets
  svgOn(cyl(g, C, C, 450, 2, "vt-collar", 0.4).t, 450).innerHTML =
    `<g transform="translate(-55 -55)"><circle class="vt-gap" cx="280" cy="280" r="198"/>${around(212, 48, (x, y) => `<circle class="vt-rivet" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.8"/>`)}</g>`;
  const door = cyl(g, C, C, 386, 4.4, "vt-door", 0.6),
    angles = Array.from({ length: 11 }, (_, i) => GATE + 30 * (i + 1)); // (all around, but where the key lies)
  div("vt-brushed", door.t);
  svgOn(door.t, 386).innerHTML =
    `<circle class="vt-groove" cx="193" cy="193" r="189.5"/>` + angles.map(a => `<rect class="vt-bay" x="343" y="183" width="50" height="20" transform="rotate(${a} 193 193)"/>`).join("");
  parts.bolts = angles.map(a => {
    const arm = mkG(g, C, C, `rotateZ(${a}deg)`),
      slide = mkG(arm);
    box(slide, 150, -8, 68, 16, 5.4, "vt-bolt", 0.8);
    box(arm, 204, -14, 17, 28, 6, "vt-socket", 0.8);
    box(arm, 211, -6, 3.5, 12, 0.1, "vt-lamp", 6.8);
    return { arm, slide };
  });
  // the lock: the discs, the key in its bed, then the wheel
  parts.pack = mkG(g, C, C);
  // (each on its level: what rises with it, and the wall under it, which waits inside the cube)
  parts.levels = DISCS.map(() => mkG(parts.pack));
  parts.walls = DISCS.map(({ R, z }, i) => {
    const w = mkG(parts.levels[i]);
    w.style.setProperty("--c", RABBITS[i].color);
    cyl(w, 0, 0, 2 * R - 5, LEVEL + 0.5, "vt-wall", z - LEVEL - 0.5);
    cyl(w, 0, 0, 2 * R - 2, 2.4, "vt-neon", z - LEVEL + 1.5);
    w.style.visibility = "hidden";
    return w;
  });
  parts.discs = DISCS.map((d, i) => disc(parts.levels[i], d, RABBITS[i], i));
  const inner = cyl(parts.levels[3], 0, 0, 134, 4, "vt-ring in", 16);
  svgOn(inner.t, 134).innerHTML =
    `<circle class="vt-groove" cx="67" cy="67" r="63"/>` + Array.from({ length: 36 }, (_, i) => `<path class="vt-tick" d="M67 6v5" transform="rotate(${i * 10} 67 67)"/>`).join("");
  box(g, C - 12, 14, 24, 104, 7, "vt-bed", 0);
  for (const x of [-12, 8.5]) box(g, C + x, 17, 3.5, 101, 4, "vt-rail", 7);
  box(g, C - 12, 14, 24, 4, 9, "vt-rail", 7);
  // (the key is in four pieces, one for each disc)
  parts.key = DISCS.map(({ R, z }, i) => {
    const k = mkG(mkG(parts.levels[i], 0, 0, `rotateZ(${GATE}deg)`), 0, 0, `translateX(${AWAY}px)`);
    box(k, R - 23, -5, 24, 10, 22 - z - 3.6, "vt-key", z + 3.6);
    return k;
  });
  parts.top = mkG(g, C, C);
  parts.wheel = mkG(parts.top);
  for (let i = 0; i < 5; i++) {
    const s = mkG(parts.wheel, 0, 0, `rotateZ(${i * 72 + 18}deg)`);
    box(s, 20, -3.5, 33, 7, 3.5, "vt-spoke", 21.5);
    cyl(s, 53, 0, 15, 7, "vt-grip", 20.5);
  }
  cyl(parts.wheel, 0, 0, 54, 6.5, "vt-hub", 20.5);
  cyl(parts.wheel, 0, 0, 43, 3.5, "vt-bezel", 27);
  for (let i = 0; i < 5; i++) box(mkG(parts.wheel, 0, 0, `rotateZ(${i * 72 + 18}deg)`), 18.5, -2.2, 4.5, 4.4, 9, "vt-claw", 29);
  parts.stone = mkG(parts.top, 0, 0, `translateZ(${GEM}px)`);
  parts.gem = gem(parts.stone);
  parts.gem(gemAt, 0);
  parts.balance = balance(g);

  RABBITS.forEach((r, i) => {
    const [side, f, up] = ENTRY[i],
      [a, b] = [FOOT[0], FOOT[side > 0 ? 1 : 2]];
    r.to = inPrism(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, PRISM.z + up);
    r.goal = solve(r);
    r.far = Math.hypot(...muzzle(r, 0, 0).map((v, j) => v - r.to[j]));
  });
  parts.rings = [];
  RABBITS.forEach((r, i) => knob(g, r, i));
  RABBITS.forEach((_, i) => drive(i));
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
/* one of them: the gate (towards x, before it is turned), and marks that show how far it has gone */
function disc(g, { n, R, z }, r, i) {
  const c = R + 3,
    turned = (n, f) => Array.from({ length: n }, (_, k) => (k ? f(k, `transform="rotate(${((k * 360) / n).toFixed(2)} ${c} ${c})"`) : "")).join(""),
    marks = [
      () => turned(48, (k, t) => `<path class="vt-tick${k % 4 ? "" : " big"}" d="M${c + R - (k % 4 ? 13 : 17)} ${c}h${k % 4 ? 5 : 9}" ${t}/>`),
      () => turned(24, (k, t) => `<circle class="vt-hole" cx="${c + R - 13}" cy="${c}" r="2.9" ${t}/>`),
      () => turned(40, (k, t) => `<path class="vt-tick${k % 5 ? "" : " big"}" d="M${c + R - (k % 5 ? 13 : 17)} ${c}h${k % 5 ? 5 : 9}" ${t}/>`),
      () => turned(12, (k, t) => `<path class="vt-hole" d="M${c + R - 17} ${c - 4}l7 4l-7 4z" ${t}/>`),
    ][i](),
    on = `<circle class="vt-hue" cx="${c}" cy="${c}" r="${R - 4.6}"/>${marks}<rect class="vt-slot" x="${c + R - 23}" y="${c - 8}" width="25" height="16"/><path class="vt-lip" d="M${c + R - 23} ${c - 8}h25M${c + R - 23} ${c + 8}h25"/>`,
    el = gear(g, 0, 0, z, n, "disc", { full: true, on });
  el.style.setProperty("--c", r.color);
  box(el, R - 23, -5.5, 24, 11, 0.6, "vt-inlay", z + 3);
  return el;
}

/* ---------------- the knobs ---------------- */
function knob(g, r, i) {
  const [x, y] = KNOB_AT[i],
    w = mkG(g, x, y);
  w.style.setProperty("--c", r.color);
  // a foot (or the ring of the knob that drags it), its gear (movement.js), and the knob on it
  const by = NEXT.indexOf(i);
  if (by >= 0) parts.rings[i] = ring(g, i, RABBITS[by].color);
  else cyl(w, 0, 0, 84, 3, "vt-kbase", 0.5);
  const turn = mkG(w);
  cyl(turn, 0, 0, 56, 1.6, "vt-band", 7);
  for (let k = 0; k < 24; k++) box(mkG(turn, 0, 0, `rotateZ(${k * 15}deg)`), 21, -1.7, 3.4, 3.4, 8, "vt-knurl", 8.6);
  const cap = cyl(turn, 0, 0, 45, KNOB_TOP - 8.6, "vt-knob", 8.6),
    // its mechanism, which can swing about it
    arm = mkG(g, x, y),
    train = discTrain(mkG(arm, -x, -y), i);
  div("vt-mark", cap.t);
  div("vt-icon", cap.t).innerHTML = ICONS[r.icon];
  // pos, v: where the mechanism is (as its rabbit's heading) and how fast it goes; link: when its laser reached the prism
  const k = { r, el: w, turn, arm, train, hold: null, pos: r.start, v: 0, link: 0 };
  VAULT.knobs.push(k);
  div("vt-hit", w); // the gear under it can be taken too
  w.classList.add("vt-k");
  const angle = e => {
    const [X, Y] = toWorld(e.clientX, e.clientY),
      s = (X - 600) / Math.SQRT1_2,
      d = (Y - 405.4 + KNOB_TOP * 0.8165) / 0.40825;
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
/* the heading that points a rabbit at its place on the prism: its beam is level, so where it goes on screen says it all */
function solve(r) {
  const [x, y] = muzzle(r, 0, 0),
    a = (r.to[0] - x) / Math.SQRT1_2,
    b = (r.to[1] - y) / 0.40825;
  return Math.atan2((a + b) / 2, (a - b) / 2) / rad;
}
const apart = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;
/* the knob, its disc, all the gears between and after them, and its rabbit, where the mechanism is */
function drive(i) {
  const k = VAULT.knobs[i],
    a = GATE + k.pos - k.r.goal, // the disc: a train of an even number of gears, it goes the way of its knob
    all = a + VAULT.turned;
  k.r.hd = k.pos;
  rabbitTurn(k.r);
  const own = (k.pos - k.r.start + VAULT.turned) / GEAR,
    under = parts.rings[NEXT[i]];
  k.turn.style.transform = `rotateZ(${own.toFixed(2)}deg)`;
  if (under) under.style.transform = `rotateZ(${(own * DRAG).toFixed(2)}deg)`;
  parts.discs[i].style.transform = `rotateZ(${a.toFixed(2)}deg)`;
  k.train.turn(all);
}
/* it follows the hand with some weight, and drops into place with a knock */
function settle(dt) {
  VAULT.knobs.forEach((k, i) => {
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
/* a hand turns a knob, so many degrees of its rabbit: the one it drags follows, which drags the next */
function crank(i, by) {
  if (!RABBITS[i].won || VAULT.step || VAULT.busy) return; // (once the step is done, they stay)
  point(i, RABBITS[i].raw + by);
  for (let n = NEXT[i], d = by * DRAG; n !== null && RABBITS[n].won; n = NEXT[n], d *= DRAG) {
    const was = RABBITS[n].on;
    point(n, RABBITS[n].raw + d);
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
const lately = t => t > 0 && performance.now() - t < 9000;
/* what the tower's display says while the face is up */
export const vaultHint = () =>
  !VAULT.open ? "" : VAULT.step ? "LOCK 1 OPEN" : VAULT.busy ? "THE BOLTS DRAW BACK" : lately(VAULT.slip) ? "THAT KNOB DRAGS ANOTHER DISC" : linked() ? `${linked()} OF 4 DISCS LINED UP` : "TURN THE KNOBS TO AIM THE RABBITS AT THE PRISM";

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
  parts.hatch.style.transform = `translateZ(.4px) scale(${Math.min(1, k * 2.5).toFixed(3)})`;
  parts.stand.style.transform = `translateZ(${(-40 * (1 - Math.max(0, k * 1.5 - 0.5))).toFixed(2)}px)`;
}
/* the glass, and the light in it: the lasers bend towards its middle, and leave as one */
function drawPrism(k) {
  const up = Math.max(0, k * 1.5 - 0.5);
  if (up <= 0) return;
  const sink = 62 * (1 - up),
    [low, high] = [PRISM.lo, PRISM.hi].map(z => FOOT.map(([u, v]) => inPrism(u, v, z - sink))),
    side = i => [low[i], low[(i + 1) % 3], high[(i + 1) % 3], high[i]],
    faint = [150, 185, 255],
    n = linked();
  pen.alpha = up;
  // behind: the foot and the two sides turned away
  for (const [q, a] of [[low, 0.14], [side(0), 0.1], [side(1), 0.2]]) {
    pen.poly(q, [...faint, a]);
    pen.path([...q, q[0]], 0.8, [...faint, 0.45]);
  }
  pen.add = true;
  RABBITS.forEach(r => {
    if (!r.on || !r.lit) return;
    pen.path([r.to, CORE], 1.5, [...r.rgb.map(c => 255 - (255 - c) * 0.6), 0.9 * r.lit], 3);
    pen.glow(...r.to, ...CORE, 6, 5, [...r.rgb, 0.6 * r.lit]);
    pen.disc(...r.to, 9 + 24 * r.hit, [...r.rgb, 0.75], [...r.rgb, 0]);
  });
  if (n) pen.disc(...CORE, 5 + 2 * n + 14 * VAULT.freed, [...WHITE, Math.min(1, 0.14 * n + 0.4 * VAULT.freed)], [...WHITE, 0]);
  pen.add = false;
  // in front: the third side and the top
  for (const [q, a] of [[side(2), 0.13], [high, 0.3]]) {
    pen.poly(q, [...faint, a]);
    pen.path([...q, q[0]], 1.2, [225, 238, 255, 0.85]);
  }
  pen.alpha = 1;
}

/* ---------------- opening and closing the face ---------------- */
export async function vaultOpen() {
  if (VAULT.open) return;
  const my = ++run;
  VAULT.open = true;
  since = 0;
  vaultPanel.update();
  hurry(2500);
  tween(700, t => my === run && (VAULT.shine = Math.max(VAULT.shine, t)));
  // (once the first lock is open, the light has done its work)
  if (VAULT.step) stand();
  else await tween(1100, t => my === run && setPrism(Math.max(VAULT.prism, t)), eio);
  for (const r of RABBITS) {
    if (my !== run) return;
    if (!r.won) continue;
    if (!r.up) rabbitShow(r, stay);
    rabbitGlow(r, true).then(() => my === run && !VAULT.step && tween(500, t => my === run && (r.lit = t), eout));
    await wait(260);
  }
}
export function vaultClose() {
  if (!VAULT.open) return;
  const my = ++run,
    lit = RABBITS.map(r => r.lit),
    { prism, beam, heat, shine } = VAULT;
  VAULT.open = false;
  stand();
  VAULT.knobs.forEach(k => (k.hold = null));
  RABBITS.forEach(r => rabbitGlow(r, false));
  tween(260, t => {
    if (my !== run) return;
    RABBITS.forEach((r, i) => (r.lit = lit[i] * (1 - t)));
    VAULT.beam = beam * (1 - t);
    VAULT.heat = heat * (1 - t);
    VAULT.shine = shine * (1 - t);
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
/* a bolt draws back into the door (t: 0…1), and its socket lights up */
function draw({ arm, slide }, t) {
  slide.style.transform = `translateX(${(-BACK * t).toFixed(1)}px)`;
  arm.classList.toggle("free", t >= 1);
}
/* the cube turned away before the light had done its work: all is locked again, and starts anew when it comes back */
function relock() {
  VAULT.freed = 0;
  parts.bolts.forEach(b => draw(b, 0));
  parts.discs.forEach(d => d.classList.remove("hot"));
  VAULT.busy = false;
}
async function unlock() {
  const my = ++run,
    going = () => my === run;
  VAULT.busy = true;
  hurry(12000);
  // the bolts, one after the other, from the key around the door; each one is felt
  const all = parts.bolts.length;
  for (const [i, b] of parts.bolts.entries()) {
    tween(400, t => going() && draw(b, t), t => t * t * (3 - 2 * t)).then(() => {
      if (!going()) return;
      VAULT.freed = (i + 1) / all;
      knock(1.5, 200);
    });
    await wait(NEXT_BOLT);
    if (!going()) return relock();
  }
  await wait(420);
  if (!going()) return relock();
  // then the light leaves the prism
  await tween(650, t => going() && (VAULT.beam = t), t => t * t);
  // the light goes down the channel, disc after disc, as the ruby fills up
  if (!going()) return relock();
  parts.discs.forEach((d, i) => setTimeout(() => going() && d.classList.add("hot"), reduce ? 0 : 250 + 230 * (3 - i)));
  await tween(1300, t => going() && (VAULT.heat = t));
  if (!going()) return relock();
  // whatever happens now, the lock is open
  VAULT.step = 1;
  VAULT.busy = false;
  VAULT.flash = 1;
  vaultPanel.update();
  wave("#ff5a78", ["front", "right", "back", "left"], { back: true });
  tween(900, t => (VAULT.flash = 1 - t));
  // the lasers go out, the ruby takes what is left of the beam, and the prism goes home
  tween(260, t => going() && RABBITS.forEach(r => (r.lit = Math.min(r.lit, 1 - t))));
  tween(420, t => going() && (VAULT.tail = t), t => t * t).then(() => {
    VAULT.beam = VAULT.tail = 0;
    if (going()) tween(900, t => going() && setPrism(1 - t), eio);
  });
  tween(2600, t => going() && (VAULT.heat = 1 - t), eout);
  // the key slides home…
  await wait(450);
  const slide = x => parts.key.forEach(k => (k.style.transform = `translateX(${x.toFixed(1)}px)`));
  await tween(620, t => slide(AWAY * (1 - t)), t => t * t * t);
  knock(4, 380);
  VAULT.slam = performance.now();
  await wait(320);
  // …and everything turns together, the clockwork too
  tween(1900, t => {
    VAULT.turned = -90 * t;
    parts.pack.style.transform = `rotateZ(${VAULT.turned.toFixed(2)}deg)`;
    parts.wheel.style.transform = `rotateZ(${(-162 * t).toFixed(2)}deg)`;
    for (let i = 0; i < 4; i++) drive(i);
  }, eio);
  await wait(1950);
  knock(5, 420);
  // the mechanisms let go of the discs: up, aside, and down again
  await tween(1000, t => VAULT.knobs.forEach((k, i) => (k.arm.style.transform = `translateZ(${(13 * Math.sin(Math.PI * t)).toFixed(2)}px) rotateZ(${(SWING[i] * t).toFixed(2)}deg)`)), eio);
  VAULT.loose = true;
  stand();
}
/* the pyramid: up while the face is, flat again when the cube turns away */
let standing = null;
function stand() {
  if (!VAULT.loose) return;
  const from = VAULT.tall,
    to = VAULT.open ? 1 : 0;
  standing?.stop();
  hurry(2600);
  standing = tween(to ? 2300 : 520, t => {
    VAULT.tall = from + (to - from) * t;
    lift(performance.now());
  }, eio);
  standing.then(done => done && to && knock(3, 380));
}
/* its levels, the top one first */
function lift(now) {
  let up = 0;
  DISCS.forEach((_, i) => {
    const t = Math.max(0, Math.min(1, VAULT.tall * 1.9 - 0.3 * (3 - i)));
    up += LEVEL * t * t * (3 - 2 * t);
    parts.levels[i].style.transform = `translateZ(${up.toFixed(2)}px)`;
    parts.walls[i].style.visibility = VAULT.tall > 0 ? "" : "hidden";
    parts.discs[i].classList.toggle("up", VAULT.tall > 0.5);
  });
  parts.top.style.transform = `translateZ(${up.toFixed(2)}px)`;
  const float = reduce ? 0 : 2.5 * Math.sin(now / 620) * VAULT.tall;
  high = up + GEM + HOVER * VAULT.tall + float;
  parts.stone.style.transform = `translateZ(${(GEM + HOVER * VAULT.tall + float).toFixed(2)}px)`;
}

/* ---------------- each frame ---------------- */
function beam(from, to, rgb, k, now, seed) {
  const f = reduce ? 1 : 0.92 + 0.08 * Math.sin(now / 47 + seed) * Math.sin(now / 131 + seed * 3);
  pen.glow(...from, ...to, 9, 7, [...rgb, 0.55 * k * f]);
  pen.glow(...from, ...to, 4, 2.2, [...rgb, 0.8 * k * f]);
  pen.line(...from, ...to, 1.5, [...rgb.map(v => 255 - (255 - v) * 0.35), 0.95 * k * f], 3);
}
/* the light a linked knob sends to its disc's gate: from gear to gear, then around the disc */
function feed(i, now) {
  const k = VAULT.knobs[i],
    { r, train } = k;
  if (!k.link || VAULT.step) return;
  const { R, z } = DISCS[i],
    from = train.from,
    t = reduce ? 1 : Math.min(1, (now - k.link) / 620),
    turn = apart(GATE, from),
    pts = train.path.map(p => onDoor(...p)),
    n = Math.ceil(Math.abs(turn) / 6);
  for (let q = 0; q <= n; q++) {
    const b = (from + (turn * q) / n) * rad;
    pts.push(onDoor(C + (R - 4.6) * Math.cos(b), C + (R - 4.6) * Math.sin(b), z + 4));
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
  const gate = onDoor(C, C - R + 11, z + 4),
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
/* where the ruby is over the door, and there on screen */
let high = GEM; // (lift())
const eye = () => onDoor(C, C, high);
/* its halo, and a star where a facet catches the light */
function shine(now) {
  const [x, y] = eye(),
    q = VAULT.shine,
    h = VAULT.heat;
  // (around it, not over it: its facets stay sharp)
  pen.disc(x, y, 52 + 18 * VAULT.tall + 30 * h, [255, 50, 84, 0.3 * h * q], [255, 30, 70, 0], [255, 40, 76, (0.26 + 0.12 * VAULT.tall + 0.3 * h) * q], 0.45);
  if (h > 0) pen.disc(x, y, 20 + 26 * h, [...WHITE, 0.8 * h * q], [255, 150, 160, 0]);
  if (reduce) return;
  for (let i = 0; i < 2; i++) {
    const t = (now / 1700 + i * 0.55) % 1,
      turn = Math.floor(now / 1700 + i * 0.55) + i * 3,
      k = Math.max(0, Math.sin(t * Math.PI * 2.2)) * (t < 0.46) * q,
      a = turn * 2.4,
      sx = x + 13 * Math.cos(a),
      sy = y - 6 + 7 * Math.sin(a),
      l = 11 * k;
    if (k <= 0) continue;
    for (const [dx, dy] of [[l, 0], [0, l]]) {
      pen.line(sx - dx, sy - dy, sx + dx, sy + dy, 1.2, [255, 255, 255, 0.9 * k], 3);
      pen.glow(sx - dx / 2, sy - dy / 2, sx + dx / 2, sy + dy / 2, 2, 2, [255, 190, 205, 0.7 * k]);
    }
    pen.disc(sx, sy, 5 * k + 1, [255, 255, 255, k], [255, 255, 255, 0]);
  }
}
let then = 0,
  gemAt = 20, // how far the ruby has turned (deg): it stops while the face is not up
  gemLit = ""; // what it was last lit for
function tick(now) {
  const dt = Math.min(0.034, (now - then) / 1000);
  if (VAULT.open) settle(dt);
  then = now;
  if (VAULT.open) {
    parts.balance(now);
    gemAt += gemSpin(dt);
  }
  // its facets catch the light as the cube rolls, too
  const lit = `${gemAt} ${VAULT.heat} ${Q}`;
  if (lit !== gemLit && (VAULT.open || seen("bottom"))) parts.gem(gemAt, VAULT.heat), (gemLit = lit);
  if (VAULT.tall > 0) lift(now);
  rabbitDraw(now, VAULT.open);
  const popping = RABBITS.some(r => r.burst !== null),
    idle = !VAULT.open && VAULT.prism <= 0 && VAULT.shine <= 0 && !popping && RABBITS.every(r => !r.lit);
  if (idle && !pen.was) return;
  pen.clear();
  if (!idle) {
    pen.add = true;
    if (popping) for (const r of RABBITS) rabbitBurst(pen, r, now);
    for (let i = 0; i < 4; i++) feed(i, now);
    if (VAULT.slam) sparks(onDoor(C, C - 62, 22), (now - VAULT.slam) / 620, WHITE, 26, 80);
    for (const [i, r] of RABBITS.entries()) {
      r.hit = Math.max(0, r.hit - 0.03);
      if (!r.lit) continue;
      const from = muzzle(r, r.hd),
        far = muzzle(r, r.hd, 2400),
        to = r.on ? r.to : far;
      beam(from, from.map((v, j) => v + (to[j] - v) * r.lit), r.rgb, 0.55 + 0.45 * r.lit * (r.on ? 1 : 0.55), now, i * 2);
      pen.disc(...from, 13, [...r.rgb, 0.9 * r.lit], [...r.rgb, 0]);
      pen.disc(...from, 3, [255, 255, 255, r.lit], [255, 255, 255, 0]);
    }
    pen.add = false;
    drawPrism(VAULT.prism);
    pen.add = true;
    if (VAULT.beam > 0) {
      // from the middle of the glass to its edge, then on to the door
      const way = q => EXIT.map((v, j) => v + (EYE[j] - v) * q),
        to = way(VAULT.beam),
        from = way(VAULT.tail);
      if (!VAULT.tail) beam(CORE, EXIT, WHITE, 1, now, 9);
      beam(from, to, WHITE, 1, now, 9);
      pen.glow(...from, ...to, 9, 5, [...WHITE, 0.4]);
      pen.disc(...from, 9, [...WHITE, 0.8], [...WHITE, 0]);
      pen.disc(...to, 16, [...WHITE, 0.9], [...WHITE, 0]);
    }
    if (VAULT.shine > 0) shine(now);
    if (VAULT.flash > 0) pen.disc(...eye(), 80 + 330 * (1 - VAULT.flash), [255, 235, 235, 0.75 * VAULT.flash], [255, 60, 90, 0]);
  }
  pen.send();
  // the four of them, held for a moment
  if (!VAULT.open || VAULT.step || VAULT.busy || linked() < 4 || RABBITS.some(r => r.lit < 1) || VAULT.knobs.some(k => k.hold !== null)) since = 0;
  else if (!since) since = now;
  else if (now - since > 700) unlock();
}
