/* =====================================================================
   BOARD — the cube's top face: copper traces, the four push-button
   modules, the core chip, LEDs and the LCD screen.
   ===================================================================== */
import { Part, div, box, cyl, capture, eout, hurry, pick, reduce, tween } from "./core.js";
import { board, faces, html } from "./scene.js";
import { chamferBox, buttonBase, capacitor, resistor, smd, regulator, led } from "./parts.js";
import { natural, widthOf } from "./engine/layout.js";
import { select, HAL } from "./main.js";

/* =====================================================================
   GEOMETRY  (board 560×560, pinwheel layout)
   Topic i lives on edge FACES[i]. Resting angle A = 45 − 90·i puts
   that edge on the lit front-left side: always true isometric.
   ===================================================================== */
export const FACES = ["left", "front", "right", "back"];
const EDGE_ROT = [90, 0, -90, 180];
/* module placement, measured on the original illustration (frame 224×64, flip = button first) */
const MODS = [
  { c: [68, 150], flip: false },
  { c: [400, 492], flip: true },
  { c: [510, 280], flip: false },
  { c: [300, 68], flip: true },
];
const CHIP_C = [280, 280]; // the core chip sits dead centre
export const ICONS = {
  mobile:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
  proj: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 3v18M6 6h7M9 11h10M8 16h8"/></svg>',
  ai: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 6l7 6-7 6M19 6l-7 6 7 6M5 6v12M19 6v12"/><circle cx="5" cy="6" r="2" fill="currentColor"/><circle cx="5" cy="18" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><circle cx="19" cy="6" r="2" fill="currentColor"/><circle cx="19" cy="18" r="2" fill="currentColor"/></svg>',
  soft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="19" height="17" rx="1.5"/><path d="M2.5 8h19M9.5 12l-3 2.5 3 2.5M14.5 12l3 2.5-3 2.5"/></svg>',
  elec: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12h4l2-5 3 10 3-10 3 10 2-5h5"/></svg>',
  linkedin:
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3zM9 9h3.8v1.7h.05c.53-1 1.83-2.05 3.77-2.05 4.03 0 4.78 2.65 4.78 6.1V21h-4v-5.6c0-1.34-.03-3.05-1.86-3.05-1.86 0-2.14 1.45-2.14 2.95V21H9z"/></svg>',
  github:
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.73.5.5 5.73.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5z"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 6l9 7 9-7"/></svg>',
};

/* ---------------- board ---------------- */
/* The AI face's three link lines (out of its SOT-23s) used to stop on vias; they now run on to the edge it shares
   with the Software face (x 560), through AC-coupling caps, and continue there into Kubernetes (see SWL.link). */
export const AI_LINK = []; // Software-face line k → index of the AI-face trace it continues
PCB.faces.front.forEach((n, i) => {
  const e = n.p[n.p.length - 1],
    k = [350, 322, 266].indexOf(e[1]);
  if (n.ve && e[0] === 518 && k >= 0) {
    n.p.push([560, e[1]]);
    n.ve = 0;
    AI_LINK[k] = i;
  }
});
PCB.aiParts.cer.push([528, 266, 542, 266], [528, 322, 542, 322], [528, 350, 542, 350]);
const WAVE = []; // every copper path, oriented from the chip outward
export const pathD = p => "M" + p.map(q => q.join(" ")).join("L");
/* traces that start / end on a via stop on its ring (r = 5.5), not at its centre */
export function trimVia(p, vs, ve, r = 5.5) {
  if (!vs && !ve) return p;
  const q = p.map(v => v.slice()),
    cut = (a, b) => {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        L = Math.hypot(dx, dy);
      return L <= r ? a : [+(a[0] + (dx * r) / L).toFixed(2), +(a[1] + (dy * r) / L).toFixed(2)];
    };
  if (vs && q.length > 1) q[0] = cut(q[0], q[1]);
  if (ve && q.length > 1) q[q.length - 1] = cut(q[q.length - 1], q[q.length - 2]);
  return q;
}
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/* where a list of numbers starts and ends, with room for the tracks' width */
const ends = l => [Math.floor(Math.min(...l)) - 4, Math.ceil(Math.max(...l)) + 4];
export function buildTraces() {
  let pads = "",
    base = "",
    feeds = TOPICS.map(() => ({ ink: "", at: [] })),
    vias = "",
    pulses = [];
  // chip pads: 9 per side, pink on the west/north, teal on the east/south (as in the original)
  for (let k = 0; k < 7; k++) {
    const c = 238 + 14 * k;
    pads += `<rect class="pad-chip-p" x="213" y="${c - 3.5}" width="15" height="7"/><rect class="pad-chip-t" x="332" y="${c - 3.5}" width="15" height="7"/>`;
    pads += `<rect class="pad-chip-p" x="${c - 3.5}" y="213" width="7" height="15"/><rect class="pad-chip-t" x="${c - 3.5}" y="332" width="7" height="15"/>`;
  }
  PCB.board.forEach(n => {
    (n.sp || []).forEach(([x, y, d]) => {
      pads +=
        d === 0 || d === 4
          ? `<rect class="pad-scr" x="${d === 0 ? x - 3 : x - 7}" y="${y - 3.5}" width="10" height="7"/>`
          : `<rect class="pad-scr" x="${x - 3.5}" y="${d === 2 ? y - 3 : y - 7}" width="7" height="10"/>`;
    });
    const tp = trimVia(n.p, n.vs, n.ve);
    const el = `<path class="tr" d="${pathD(tp)}"/>`;
    if (n.f) {
      feeds[n.t].ink += el + `<path class="flow" d="${pathD(tp)}"/>`;
      feeds[n.t].at.push(...tp);
    } else base += el;
    if (n.vs) vias += `<circle class="via" cx="${n.p[0][0]}" cy="${n.p[0][1]}" r="5.5"/>`;
    if (n.ve) {
      const q = n.p[n.p.length - 1];
      vias += `<circle class="via" cx="${q[0]}" cy="${q[1]}" r="5.5"/>`;
    }
    const o = dist(tp[tp.length - 1], CHIP_C) < dist(tp[0], CHIP_C) ? [...tp].reverse() : tp;
    pulses.push({ d: pathD(o), d0: Math.max(0, dist(o[0], CHIP_C) - 70) });
  });
  const reg = '<path class="tr" d="M490 101V114M504 101V114M518 101V114"/>';
  const s = div("board-svg", board, null, "svg");
  s.setAttribute("viewBox", "0 0 560 560");
  s.innerHTML =
    pads +
    reg +
    base +
    vias +
    `<g class="pulses">${pulses.map(q => `<path class="pulse" d="${q.d}"/>`).join("")}</g>`;
  // a topic's own tracks, in a drawing of their own: they light up without the whole board being painted again
  feeds.forEach(({ ink, at }, i) => {
    const [x0, x1] = ends(at.map(p => p[0])),
      [y0, y1] = ends(at.map(p => p[1])),
      f = div("board-svg feed", board, { left: x0, top: y0, width: x1 - x0, height: y1 - y0 }, "svg");
    f.setAttribute("viewBox", `${x0} ${y0} ${x1 - x0} ${y1 - y0}`);
    f.innerHTML = ink;
    f.style.setProperty("--c", TOPICS[i].color);
  });
  s.querySelectorAll(".pulse").forEach((el, k) => WAVE.push({ el, d0: pulses[k].d0, face: "top" }));
  // copper on the four sides of the cube: the wave continues over the edge
  const exitPt = {
    front: fx => [fx, 560],
    right: fx => [560, 560 - fx],
    back: fx => [560 - fx, 0],
    left: fx => [0, fx],
  };
  ["front", "right", "back", "left"].forEach(k => {
    const f = faces[k].wall;
    let h = "",
      pl = "",
      pp = [],
      up = [];
    PCB.faces[k].forEach(n => {
      const tp = trimVia(n.p, n.vs, n.ve);
      h += `<path class="fx-tr" d="${pathD(tp)}"/>`;
      if (n.vs) h += `<circle class="fx-via" cx="${n.p[0][0]}" cy="${n.p[0][1]}" r="5.5"/>`;
      if (n.ve) {
        const q = n.p[n.p.length - 1];
        h += `<circle class="fx-via" cx="${q[0]}" cy="${q[1]}" r="5.5"/>`;
      }
      up.push(280 + 588 - Math.max(...n.p.map(q => q[1])));
      pp.push(Math.max(0, dist(exitPt[k](n.p[0][0]), CHIP_C) - 70 + n.p[0][1]));
      pl += `<path class="fx-pulse" d="${pathD(tp)}"/>`;
    });
    f.insertAdjacentHTML(
      "beforeend",
      `<svg class="face-svg" viewBox="0 0 560 588">${h}<g class="fx-pulses">${pl}</g></svg>`,
    );
    f.querySelectorAll(".fx-pulse").forEach((el, j) => WAVE.push({ el, d0: pp[j], d1: up[j], face: k }));
  });
  WAVE.forEach(w => {
    w.len = w.el.getTotalLength();
    w.el.style.strokeDasharray = `${SEG} ${w.len + SEG}`;
    w.el.style.strokeDashoffset = SEG;
  });
}
const SEG = 64;
/* the core chip fires: a pulse runs along every track in the module's colour.
   back: from the safe, under the cube, to the board */
export function wave(color, faces = null, { back = false } = {}) {
  // (the glow is the ink's own: css/parts/board.css)
  const v = reduce ? 1e6 : 0.62; // px per ms
  WAVE.forEach(w => {
    if (faces && !faces.includes(w.face)) return; // only the faces that matter for this move
    w.el.getAnimations().forEach(a => a.cancel());
    w.el.style.stroke = color;
    if (reduce) return;
    w.el.animate(back ? [{ strokeDashoffset: -w.len }, { strokeDashoffset: SEG }] : [{ strokeDashoffset: SEG }, { strokeDashoffset: -w.len }], {
      duration: (w.len + SEG) / v,
      delay: (back ? w.d1 : w.d0) / v,
      easing: "linear",
    });
  });
}

/* shrink text until it fits its box; wrap to two lines as a last resort */
function fitText(el, max, min = 7) {
  let s = max,
    wrap = false;
  const over = () => {
    const w = el.offsetWidth,
      pad = parseFloat(el.cs.paddingLeft) * 2 || 0,
      [tw, th] = natural(el, wrap ? w : 1e4);
    return tw - pad > w + 1 || th > el.offsetHeight + 0.5;
  };
  const shrink = () => {
    el.style.whiteSpace = wrap ? "normal" : "nowrap";
    el.style.fontSize = s = max;
    while (over() && s > min) el.style.fontSize = s -= 0.5;
  };
  shrink();
  if (over()) {
    wrap = true;
    shrink();
  }
}
/* Chip lettering, sized by measurement: the name and ENGINEER each span the full inner width; V2X takes what
   height is left. */
function fitChip(box) {
  const W = 88,
    H = box.offsetHeight - 6,
    gap = 4;
  // a line's width at 100px
  const natural = el =>
    widthOf(el.textContent, Object.assign(Object.create(el.cs), { fontSize: 100, letterSpacing: ((el.cs.letterSpacing || 0) / el.cs.fontSize) * 100 })) || 1;
  const [name, title, rev] = box.children;
  let sN = (W / natural(name)) * 100,
    sT = (W / natural(title)) * 100,
    sR = Math.min(sT * 0.9, (W / natural(rev)) * 100 * 0.45);
  const lh = 1.12,
    used = () => (sN + sT + sR) * lh + gap * 2;
  if (used() > H) sR = Math.max(6, (H - gap * 2) / lh - sN - sT); // V2X gives way first
  if (used() > H) {
    const f = H / used();
    sN *= f;
    sT *= f;
    sR *= f;
  } // then everything, together
  [
    [name, sN],
    [title, sT],
    [rev, sR],
  ].forEach(([el, sz]) => {
    el.style.fontSize = Math.floor(sz * 4) / 4;
    el.style.whiteSpace = "nowrap";
  });
}
export function fitAll() {
  html.querySelectorAll(".lcd-win").forEach(el => fitText(el, 14, 8));
  html.querySelectorAll(".chip-txt").forEach(fitChip);
}
/* press a knob: its cap comes down `depth` px and springs back.
   Cap position: 0 = up, depth = pressed (the foot stays on the plate: nothing sinks into the base) */
function knobSet(k, dd) {
  if (!k || !k.h) return;
  const from = k.up ?? k.h,
    to = k.h - dd;
  if (k.going) k.going.stop();
  if (from === to) return;
  hurry(120);
  k.going = tween(
    90,
    t => {
      k.up = from + (to - from) * t;
      k.body.style.height = k.up;
      if (k.t) k.t.style.transform = `translateZ(${k.up}px)`;
    },
    eout,
  );
}
/* quick press, for keyboard / panel activation */
export function pressKnob(k, depth = 5, hold = 150) {
  if (!k || !k.h) return;
  knobSet(k, depth);
  clearTimeout(k._pt);
  k._pt = setTimeout(() => knobSet(k, 0), hold);
}
/* real push-button behaviour: down while held, up when the pointer slides off, action only on release over the button */
export function pushButton(els, k, depth, onRelease) {
  let down = false;
  const over = e => {
    const t = pick(e.clientX, e.clientY);
    return !!t && els.some(el => el.contains(t.part));
  };
  els.forEach(el => {
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      down = true;
      capture(el, e.pointerId);
      knobSet(k, depth);
      e.stopPropagation();
    });
    el.addEventListener("pointermove", e => {
      if (down) knobSet(k, over(e) ? depth : 0);
    });
    el.addEventListener("pointerup", e => {
      if (!down) return;
      down = false;
      knobSet(k, 0);
      if (onRelease && over(e)) onRelease(e);
    });
    el.addEventListener("pointercancel", () => {
      down = false;
      knobSet(k, 0);
    });
    el.addEventListener("click", e => e.stopPropagation());
  });
}
export const modules = [];
export function buildModules() {
  TOPICS.forEach((t, i) => {
    const {
        c: [cx, cy],
        flip,
      } = MODS[i],
      rot = EDGE_ROT[i];
    const m = div("module", board, { left: cx - 112, top: cy - 32, transform: `rotate(${rot}deg)` });
    m.style.setProperty("--c", t.color);
    const lx = flip ? 74 : 0,
      bx = flip ? 0 : 160;
    [lx + 38, lx + 70].forEach(x => div("pad", m, { left: x, top: 70, width: 22, height: 7 }));
    const lcd = box(m, lx, 9, 150, 46, 10, "lcd");
    div("lcd-win", lcd.t).textContent = t.label;
    div("lcd-led", lcd.t);
    const zb = buttonBase(m, bx, 0, 64);
    const k = cyl(m, bx + 32, 32, 50, 20, "knob", zb);
    m._knob = k;
    m.style.setProperty("--hd", i * 0.7 + "s");
    k.t.innerHTML = `<span style="display:grid;transform:rotate(${90}deg)">${ICONS[t.icon]}</span>`;
    pushButton([m], k, 6, () => select(i, false));
    modules.push(m);
  });
}

let displayEl,
  dispTitle,
  dispLines,
  dispCode,
  dispRot,
  sleds = [];
export { displayEl };
export function buildScreen() {
  // rectangular display where the grey panel was in the original, three status LEDs on its front side
  const s = box(board, 44, 344, 140, 196, 16, "scr");
  displayEl = div("display", s.t);
  dispRot = div("disp-rot", displayEl);
  const inner = div("disp-inner", dispRot);
  inner.innerHTML = `<div class="disp-head"><span id="dispCode">RC-BOARD</span><span>V2X</span></div><div class="disp-title" id="dispTitle"></div><div class="disp-lines" id="dispLines"></div>`;
  div("scan", displayEl);
  dispTitle = inner.querySelector("#dispTitle");
  dispLines = inner.querySelector("#dispLines");
  dispCode = inner.querySelector("#dispCode");
  const front = s.r.querySelector(".bx-front");
  sleds = [8, 17, 26].map(x => div("sled", front, { left: x }));
}
export function blinkScreenLeds(color) {
  sleds.forEach((l, k) => {
    l.style.setProperty("--sc", color);
    setTimeout(() => l.classList.add("on"), 120 * k);
    setTimeout(() => l.classList.remove("on"), 700 + 120 * k);
  });
  setTimeout(() => {
    sleds[0].style.setProperty("--sc", "#fff");
    sleds[0].classList.add("on");
  }, 1200);
}

const leds = {};
export function buildParts() {
  // the core chip, where the original read "SOFTWARE ENGINEER V1X"
  const chip = chamferBox(board, 224, 224, 112, 112, 14, 12, "chip");
  CHIPBOX = chip;
  const ci = div("chip-in", chip.t);
  ci.innerHTML = `<div class="chip-txt"><span>ROMAIN CAYZAC</span><b>ENGINEER</b><i>V2X</i></div>`;
  chip.r.setAttribute("title", "Overview");
  chip.r.addEventListener("click", () => select(-1));
  chipEl = chip.r;

  capacitor(board, 150, 110);
  resistor(board, 392, 140, 446, 140);
  resistor(board, 392, 168, 446, 168);
  resistor(board, 224, 460, 224, 514);
  resistor(board, 252, 460, 252, 514); // in front of the LEDs
  smd(board, 416, 380, 46, 26, [
    ["N", 430, "pink"],
    ["N", 444, "pink"],
    ["S", 434, "teal"],
    ["S", 448, "teal"],
  ]);
  regulator(board, 364, 48);
  [
    ["blue", 224, 400, "#4fb8f0"],
    ["pink", 252, 400, "#e064c8"],
  ].forEach(([k, x, y, c]) => {
    const g = div("glow", board, { left: x - 50, top: y - 50, width: 100, height: 100 });
    g.style.setProperty("--lc", c);
    leds[k] = { el: led(board, x, y, c), g };
  });
}
let chipEl;
export let CHIPBOX = null;
export function chipFlash(color) {
  chipEl.style.setProperty("--flash", color);
  chipEl.classList.remove("flash");
  void chipEl.offsetWidth;
  chipEl.classList.add("flash");
}
export const setLed = (k, on) => {
  leds[k].el.classList.toggle("on", on);
  leds[k].g.classList.toggle("on", on);
};

/* ---------------- screen typing ---------------- */
const newCursor = () => new Part("span", "cursor");
let token = 0;
export async function typeScreen(title, code, lines) {
  const my = ++token;
  const wait = ms => new Promise(r => setTimeout(r, reduce ? 0 : ms));
  displayEl.classList.remove("glitch");
  void displayEl.offsetWidth;
  displayEl.classList.add("glitch");
  dispTitle.textContent = title;
  dispCode.textContent = code;
  dispLines.innerHTML = "";
  await wait(500);
  for (const line of lines) {
    if (my !== token) return;
    const row = div("", dispLines),
      cur = newCursor();
    for (let c = 0; c <= line.length; c++) {
      if (my !== token) return;
      row.textContent = line.slice(0, c);
      row.appendChild(cur);
      setLed("blue", c % 3 !== 0);
      await wait(20);
    }
    cur.remove();
    await wait(80);
  }
  if (my !== token) return;
  const cur = newCursor();
  dispLines.lastElementChild && dispLines.lastElementChild.appendChild(cur);
  setLed("blue", false);
}

/* ---------------- the screen as a terminal ---------------- */
/* Once booted, the screen takes what the visitor types on the prompt line (letters and the like: the keys the
   topics and the games use are left to them). Enter runs it; one word, "HAL", turns the cube over to its last
   face, underneath, even without Enter, once the four hidden games are won. The secrets line counts the hidden games solved. */
export const TERM = { on: false, buf: "", say: 0, auto: 0 };
const TERM_COLS = 26, // what fits after the prompt
  SECRETS = { mobile: false, maker: false, web: false, ai: false }; // a hidden game on each topic's face
const dotted = (label, value) => `${label} ${".".repeat(Math.max(1, 18 - label.length - value.length))} ${value}`,
  termRow = start => [...dispLines.children].find(r => r.textContent.startsWith(start));
function termCursor() {
  return dispLines.querySelector(".cursor") || newCursor();
}
/* the prompt line, the cursor after what has been typed (its end, if it is long) */
function termPrompt() {
  const row = dispLines.lastElementChild;
  row.textContent = "$ " + TERM.buf.slice(-TERM_COLS);
  row.appendChild(termCursor());
}
/* the screen answers on the hint's line, typed out, then the hint comes back */
async function termSay(text, ms) {
  const my = ++TERM.say,
    row = termRow(">"),
    wait = t => new Promise(r => setTimeout(r, reduce ? 0 : t));
  const type = async line => {
    for (let c = 0; c <= line.length; c++) {
      if (my !== TERM.say) return false;
      row.textContent = line.slice(0, c);
      setLed("blue", c % 3 !== 0);
      await wait(18);
    }
    setLed("blue", false);
    return true;
  };
  if (!row || !(await type(text))) return;
  await new Promise(r => setTimeout(r, ms));
  if (my === TERM.say) type(SCREEN_HINT);
}
function termRun() {
  const cmd = TERM.buf.trim().toUpperCase();
  clearTimeout(TERM.auto);
  TERM.buf = "";
  termPrompt();
  if (cmd === "HAL" && secretsLeft()) termSay(`> not yet: ${secretsLeft()} secrets left`, 3200);
  else if (cmd === "HAL") {
    termSay("> opening the pod bay doors", 5000);
    select(HAL);
  } else termSay("> access denied", 2200);
}
const won = []; // who wants to know
export const onSecret = fn => void won.push(fn);
/* a hidden game is solved: one more secret on the screen */
export function secretFound(id) {
  if (!(id in SECRETS) || SECRETS[id]) return;
  SECRETS[id] = true;
  for (const fn of won) fn(id);
  secretsShow();
}
const secretsLeft = () => Object.values(SECRETS).filter(v => !v).length;
/* ?safe in the address: as if the four games were won, one after the other, to try the last face */
export async function secretsAll(gap) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  while (!TERM.on) await wait(200);
  for (const id in SECRETS) {
    secretFound(id);
    await wait(gap);
  }
}
function secretsShow() {
  const n = Object.values(SECRETS).filter(Boolean).length,
    row = termRow("secrets");
  if (!row) return;
  row.textContent = dotted("secrets", `${n}/${Object.keys(SECRETS).length}`);
  row.classList.remove("hot");
  void row.offsetWidth;
  row.classList.add("hot");
}
addEventListener("keydown", e => {
  if (!TERM.on || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const el = e.target,
    at = sel => !!(el && el.closest && el.closest(sel));
  if (at("input, textarea, select, [contenteditable]")) return;
  const k = e.key,
    pressing = at("button, a"); // Space and Enter press what has the focus
  if (k === "Backspace") {
    if (!TERM.buf) return;
    TERM.buf = TERM.buf.slice(0, -1);
  } else if (k === "Enter") {
    if (!TERM.buf || pressing) return;
    e.preventDefault();
    return termRun();
  } else if (k.length === 1 && !/[1-4]/.test(k)) {
    if (k === " " && (!TERM.buf || pressing)) return; // and a space alone may scroll the page
    TERM.buf = (TERM.buf + k).slice(-60);
  } else return; // 1–4, the arrows, Escape: the topics'
  e.preventDefault();
  termPrompt();
  clearTimeout(TERM.auto);
  if (TERM.buf.trim().toUpperCase() === "HAL") TERM.auto = setTimeout(termRun, reduce ? 0 : 700);
});
