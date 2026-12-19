/* =====================================================================
   AI LAB — the AI face's machines, one per topic, around the neural core.
   They rise out of the face once it is up and work until it rolls away:
   · MCP: the factory turns what the brain sends down its copper into
     packages; the belt takes them past three small robot arms
     (AUTOMATION), which each add a part, and over the edge to the Web face.
   · PROMPTS → EVALS: the typewriter writes a prompt; lenses and lasers
     score it (asking the brain) and the stamp passes or fails it. A failed
     prompt goes in the bin and a pulse runs back to the typewriter, which
     tries again; a passed one goes into the acceptor, wired to the brain:
     the brain changes colour.
   · RAG: the gantry takes books out of the library, the cutter splits them
     into chunks, and the hybrid index (BM25 keywords + vectors) feeds them
     to the brain.
   The face's copper is rewired for them (alRewire): the main board's
   tracks lead into the machines, and buses tie them to the ring, the
   brain's own socket; everything they say to each other runs along it.
   One clock drives the whole line (AL.t): every position is a function of
   it, so the line can stop and start again anywhere.
   Face coordinates: x 0…560 towards the Web face, y 0…560 towards the
   cube's bottom, z up; the silo is at (280, 280). With the face on top, +x
   runs up-right on screen and +y down-right: the sides facing -x and +y show.
   ===================================================================== */
/* the line starts half-way through: a package past two arms, a book under the blade, a prompt just out of the
   typewriter (the first one reaches the brain about six seconds in) */
const AL_T0 = 5.1;
const AL = {
  open: false, // the face is up (aiOpen)…
  run: false, // …and every machine has risen: the line runs
  t: AL_T0, // the line's clock (s)
  openAt: 0,
  busy: false, // machines rising or sinking: aiTick draws every frame
  mods: [],
  pkgs: [],
  arms: [],
  books: [],
  papers: [],
  shelf: [],
  lasers: [],
  glows: [],
  names: {}, // topic → what is printed with its name (lit while its project is open in the panel)
  tr: {}, // named copper runs that carry a pulse
  cu: [], // the lab's copper on the face, lit while the line runs
  hot: null,
  acc0: 0, // prompts accepted on earlier visits: the brain keeps its colour
  color: 0, // prompts accepted so far: the brain's colour
};
/* the brain's colours, in the order accepted prompts give them */
const AL_COLORS = [
  [255, 111, 216],
  [127, 243, 255],
  [176, 140, 255],
  [255, 181, 71],
  [117, 247, 156],
];
/* MCP line: a package every T s at V px/s, on the belt (y = Y, top at Z), from inside the factory (X0) to the port (X1) */
const ALM = { T: 1.7, V: 36, X0: 300, X1: 546, Y: 492, Z: 8 };
/* the three arms, their trays and the part each one adds (centre offset on the package's top, size) */
const AL_ARMS = [
  { x: 392, y: 461, tray: [368, 449], part: { x: -2.5, y: -2.5, w: 8, d: 8, h: 1.6 } }, // the tool's schema
  { x: 444, y: 520, tray: [468, 532], part: { x: 4.6, y: -3, w: 3.5, d: 7, h: 3 } }, // a short-lived key
  { x: 496, y: 461, tray: [472, 449], part: { x: 0.5, y: 4.8, w: 5, d: 5, h: 4 } }, // the connector
];
/* arm build: upper arm, forearm, shoulder height, wrist → fingertips */
const AL_ARM = { L1: 24, L2: 22, H: 10, tip: 6.5 };
/* RAG line: a book every C s; the belt (x = X, top at Z) runs from under the gantry (Y0) through the cutter (CUT) into
   the index (IN). Each book is cut into four chunks. */
const ALR = { C: 6.4, V: 30, X: 535, Y0: 32, Z: 6, CUT: 96, IN: 163 };
const AL_BOOKS = [26, 23, 28, 24, 27, 22, 25, 28, 24].map((h, k) => ({ h, c: k % 6, x: 447.5 + 8 * k }));
const alSlot = k => (k * 4 + 2) % AL_BOOKS.length; // the book the gantry fetches on cycle k
/* a book's cycle: the gantry goes to it, grips, lifts it out, carries it to the belt (turning it flat), lowers, lets
   go; then the belt takes it under the blade, stopping for each of the three cuts (0.36 s a chop) */
const ALR_T = { go: 0.7, down: 1.1, grip: 1.25, lift: 1.75, carry: 2.6, lower: 3.0, rel: 3.15, up: 3.5 };
const ALR_CUTS = [0, 1, 2].map(j => {
  const y = ALR.CUT - 11 + 5.5 * (j + 1); // the book's centre when cut j + 1 is under the blade
  return { y, t0: ALR_T.rel + (y - ALR.Y0) / ALR.V + j * 0.36 };
});
const ALR_END = ALR_CUTS[2].t0 + 0.36; // the last chop is done: the chunks run on into the index
/* prompts: a sheet every C s, typed at the typewriter (TW, its parts scaled by S), then along the track to the evals
   (EV), the stamp (ST) and the acceptor (AC, where it has gone in); a failed one ends in the bin. On the track a sheet
   lies centred on x = X; its pivot (bottom edge) while it stands in the typewriter is P. */
const ALP = { C: 6.4, S: 1.4, TW: [40, 84], X: 94, P: 58.9, EV: 196, ST: 280, AC: 350, BIN: [40, 280] };
const ALP_T = { feed: 0.3, line: 0.95, type: 4.1, rise: 4.5, flip: 5.1, ev: 6.6, scan: 8.2, st: 8.9, stamp: 9.5 };
const AL_SHEET = { w: 25, h: 34 }; // a sheet, as the typewriter's scale makes it
const alPass = k => k % 3 !== 1; // two prompts out of three pass
const alScore = k => (alPass(k) ? 0.82 + ((k * 37) % 16) / 100 : 0.36 + ((k * 23) % 22) / 100).toFixed(2);

/* ---------------- the face's copper, rewired for the lab ----------------
   PCB.faces.front is generated (pcb-data.js); this runs before board.js draws it. Tracks that ran where the machines
   now stand go, with their passives; the main board's tracks that come over the edge are led into the typewriter,
   the library and the RAG belt; new runs tie the factory, the index, the acceptor and the evals bench to the ring,
   and wire the line itself (evals → stamp → back to the typewriter, the factory → its arms). */
const alRim = (y, side) => +(280 + side * Math.sqrt(140 * 140 - (y - 280) ** 2)).toFixed(2); // the ring's edge at y
const alRimY = x => +(280 + Math.sqrt(140 * 140 - (x - 280) ** 2)).toFixed(2); // … at x, on its front half
const AL_CU = {
  // tracks by their first point
  drop: [
    [434, 72],
    [462, 100],
    [70, 118],
    [84, 146],
    [98, 118],
    [532, 154],
    [546, 182],
    [140.7, 294],
    [50, 364],
    [142.8, 308],
    [50, 392],
    [266, 419.3],
    [294, 419.3],
    [322, 413.6],
    [266, 490],
    [294, 476],
    [322, 490],
    [350, 401.2],
    [364, 392],
    [448, 483],
    [504, 483],
    [238, 413.6],
    [238, 476],
    [196, 392],
    [210, 401.2],
  ],
  lead: {
    "70,0": [
      [70, 0],
      [70, 6],
      [34, 42],
      [34, 50],
    ], // the typewriter
    "84,0": [
      [84, 0],
      [84, 6],
      [48, 42],
      [48, 50],
    ],
    "98,0": [
      [98, 0],
      [98, 6],
      [62, 42],
      [62, 50],
    ],
    "434,0": [
      [434, 0],
      [434, 8],
      [444, 18],
      [444, 26],
    ], // the library
    "462,0": [
      [462, 0],
      [462, 26],
    ],
    "532,0": [
      [532, 0],
      [532, 26],
    ], // the RAG belt
    "546,0": [
      [546, 0],
      [546, 26],
    ],
  },
  // named runs carry pulses; each starts at the ring when it has one end there. The buses reach their machines on a
  // side the camera sees (-x or +y): from behind, the machine would hide them.
  add: {
    mcp0: [
      [252, alRimY(252)],
      [252, 470],
      [258, 476],
    ],
    mcp1: [
      [240, alRimY(240)],
      [240, 482],
      [246, 488],
      [258, 488],
    ],
    mcp2: [
      [228, alRimY(228)],
      [228, 494],
      [234, 500],
      [258, 500],
    ],
    rag0: [
      [alRim(206, 1), 206],
      [472, 206],
    ],
    rag1: [
      [alRim(220, 1), 220],
      [472, 220],
    ],
    rag2: [
      [alRim(234, 1), 234],
      [472, 234],
    ],
    acc0: [
      [193.74, 390.26],
      [166, 418],
      [120, 418],
      [116, 414],
      [116, 411],
    ], // up and away to the ring at 45°
    acc1: [
      [203.65, 397.35],
      [171, 430],
      [108, 430],
      [104, 426],
      [104, 411],
    ],
    acc2: [
      [214.35, 403.65],
      [176, 442],
      [96, 442],
      [92, 438],
      [92, 411],
    ],
    judge: [
      [alRim(166.6, -1), 166.6],
      [127.6, 166.6],
    ],
    verdict: [
      [124.8, 228.2],
      [124.8, 272],
    ],
    fb: [
      [124, 288],
      [124, 296],
      [118, 302],
      [24, 302],
      [12, 290],
      [12, 120],
    ],
    armAC: [
      [334, 466],
      [490, 466],
    ],
    armB: [
      [334, 524],
      [438, 524],
    ],
  },
  // the passives on the dropped tracks: [x1, y1, x2, y2] or an electrolytic's [x, y, d]
  parts: [
    [434, 50, 434, 72],
    [462, 78, 462, 100],
    [70, 96, 70, 118],
    [84, 124, 84, 146],
    [98, 96, 98, 118],
    [50, 364, 72, 364],
    [50, 392, 72, 392],
    [532, 140, 532, 154],
    [546, 168, 546, 182],
    [266, 476, 266, 490],
    [294, 462, 294, 476],
    [322, 476, 322, 490],
    [238, 462, 238, 476],
    [452, 470, 26],
    [506, 470, 26],
  ],
};
const alKeepPart = r => !AL_CU.parts.some(q => q.join() === r.join());
(function alRewire() {
  const F = PCB.faces.front,
    near = (p, q) => Math.abs(p[0] - q[0]) < 0.06 && Math.abs(p[1] - q[1]) < 0.06,
    linked = AI_LINK.map(i => F[i]); // the Software face addresses these by index
  const kept = F.filter(n => !AL_CU.drop.some(q => near(n.p[0], q)));
  kept.forEach(n => {
    const l = AL_CU.lead[n.p[0].join()];
    if (l) Object.assign(n, { p: l, vs: 0, ve: 0, lead: 1 });
  });
  Object.entries(AL_CU.add).forEach(([lab, p]) => kept.push({ p, vs: 0, ve: 0, lab }));
  F.splice(0, F.length, ...kept);
  linked.forEach((n, k) => (AI_LINK[k] = F.indexOf(n)));
})();

/* ---- helpers: groups, and style writes skipped when nothing changed ---- */
const alG = (parent, x = 0, y = 0, z = 0, s = 1) =>
  div("al-g", parent, { transform: `translate3d(${x}px,${y}px,${z}px)` + (s !== 1 ? ` scale3d(${s},${s},${s})` : "") });
function alT(el, tr) {
  if (el._tr !== tr) el.style.transform = el._tr = tr;
}
function alV(el, on) {
  if (el._on === on) return;
  el._on = on;
  el.style.visibility = on ? "" : "hidden";
}
function alC(el, cls, on) {
  const k = "_c" + cls;
  if (el[k] === on) return;
  el[k] = on;
  el.classList.toggle(cls, on);
}
const at3 = (x, y, z) => `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,${z.toFixed(2)}px)`;
const alK = v => Math.max(0, Math.min(1, v));
const alS = (t, a, b) => alK((t - a) / (b - a)); // progress of t through [a, b]
const alL = (a, b, s) => a + (b - a) * s;
const alTxt = (parent, text, cls, css) => {
  const el = div("al-txt " + cls, parent, css);
  el.textContent = text;
  return el;
};
/* a topic's name, printed on its machine or on the board; it lights up while its project is open in the panel */
const alName = (topic, el) => ((AL.names[topic] = AL.names[topic] || []).push(el), el);

function buildAILab() {
  const g = $("#aiGroup");
  alCopper(g);
  const root = div("al-root", g);
  root.style.display = "none";
  root.setAttribute("aria-hidden", "true"); // scenery: the panel says what each machine is
  AL.root = root;
  AL.items = alG(root); // what travels along the lines: packages, books and their chunks, sheets
  const mod = (key, depth, delay) => {
    const el = alG(root, 0, 0, -depth);
    AL.mods.push({ key, el, depth, delay, lv: 0 });
    return el;
  };
  alBuildMCP(mod);
  alBuildRAG(mod);
  alBuildPrompts(mod);
  alBuildItems();
  // each topic's ground lights up too
  [
    ["MCP", 220, 428, 140, 128],
    ["AUTOMATION", 346, 430, 196, 128],
    ["RAG", 412, 0, 148, 254],
    ["PROMPTS", 0, 18, 96, 136],
    ["EVALS", 16, 150, 130, 262],
  ].forEach(([n, x, y, w, h]) =>
    AL.glows.push({ n, el: div("al-glow", root, { left: px(x), top: px(y), width: px(w), height: px(h) }) }),
  );
}

/* on the face, whether the machines are up or not: their footprints, the names of what is not a machine (the core,
   the arms), and the glow that runs along a named track when something goes through it */
function alCopper(g) {
  const NS = "http://www.w3.org/2000/svg",
    s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 560 560");
  s.setAttribute("class", "al-cu");
  s.setAttribute("aria-hidden", "true");
  const R = (x, y, w, h, r = 4) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`,
    kind = n => (/^(mcp|rag|judge)/.test(n) ? "brain" : n === "fb" ? "fb" : /^acc/.test(n) ? "acc" : "ctl");
  s.innerHTML =
    `<g class="al-outl">${R(256, 453, 77, 76)}${R(298, 476, 238, 32, 2)}${R(434, 12, 90, 36)}${R(519, 14, 32, 150, 2)}` +
    `${R(475, 157, 80, 82)}${R(3, 39, 74, 90)}${R(74, 48, 40, 304, 2)}${R(63, 323, 62, 91)}` +
    `<circle cx="${ALP.BIN[0]}" cy="${ALP.BIN[1]}" r="17"/></g>` +
    PCB.faces.front
      .filter(n => n.lab)
      .map(n => `<path class="al-pk ${kind(n.lab)}" data-k="${n.lab}" d="${pathD(n.p)}"/>`)
      .join("");
  const silk = (x, y, text, topic) => {
    const t = document.createElementNS(NS, "text");
    t.setAttribute("x", x);
    t.setAttribute("y", y);
    t.setAttribute("text-anchor", "middle");
    t.textContent = text;
    s.appendChild(t);
    alName(topic, t);
  };
  silk(358, 424, "AGENTS", "AGENTS");
  silk(386, 548, "AUTOMATION", "AUTOMATION");
  g.appendChild(s);
  s.querySelectorAll(".al-pk").forEach(el => (AL.tr[el.dataset.k] = { el, len: el.getTotalLength(), on: false }));
  // the lab's copper on the face itself (board.js draws PCB.faces.front in order): lit while the line runs
  const paths = document.querySelectorAll('.cube .side[data-face="front"] .face-svg .fx-tr');
  AL.cu = PCB.faces.front.map((n, i) => (n.lab || n.lead) && paths[i]).filter(Boolean);
}

/* ---------------- MCP: factory, belt, port; the AUTOMATION arms ---------------- */
function alBuildMCP(mod) {
  const fx = 265,
    fy = 456,
    fw = 65,
    fd = 70,
    fh = 30;
  const f = mod("fac", 54, 0);
  box(f, fx, fy - 3, fw + 3, fd + 6, 3, "al-plinth");
  const body = box(f, fx, fy, fw, fd, fh - 3, "al-fac", 3);
  const fr = body.r.querySelector(".bx-front");
  alName("MCP", alTxt(fr, "MCP", "al-sign", { inset: "3px 0 auto 0", height: "15px" }));
  AL.facLed = div("al-led-strip", fr, { left: "12px", right: "12px", bottom: "5px" });
  const lf = body.r.querySelector(".bx-left"); // the side facing -x (its x runs up): a loading door and vents
  div("al-door", lf, { left: "0", top: "34px", width: "17px", height: "20px" });
  [10, 18].forEach(y => div("al-vent", lf, { left: "16px", top: px(y), width: "6px", height: "4px" }));
  // saw-tooth roof: three bays rising towards the viewer, glazed on their +y side
  const bay = fd / 3,
    rise = 9;
  for (let i = 0; i < 3; i++) {
    const y0 = fy + i * bay;
    div("al-roof", f, {
      left: px(fx),
      top: px(y0),
      width: px(fw),
      height: px(Math.hypot(bay, rise)),
      transform: `translateZ(${fh}px) rotateX(${Math.atan2(rise, bay).toFixed(4)}rad)`,
    });
    div("al-saw", f, {
      left: px(fx),
      top: px(y0 + bay - rise),
      width: px(fw),
      height: px(rise),
      transform: `translateZ(${fh}px) rotateX(-90deg)`,
    });
    div("bx-s al-gable", f, {
      left: px(fx),
      top: px(y0),
      width: px(rise),
      height: px(bay),
      transform: `translateZ(${fh}px) rotateY(-90deg)`,
    }).style.setProperty("--b", "270deg");
  }
  // the header on its side the core's bus plugs into
  box(f, 258, 464, 7, 40, 5, "al-header");

  // ---- the belt, from inside the factory to the port on the Web face's edge
  const b = mod("mbelt", 34, 140);
  AL.mBelt = box(b, ALM.X0, ALM.Y - 11, 236, 22, ALM.Z, "al-belt ax").t;
  box(b, ALM.X0, ALM.Y - 14, 236, 3, ALM.Z + 2, "al-rail");
  box(b, ALM.X0, ALM.Y + 11, 236, 3, ALM.Z + 2, "al-rail");
  const port = box(b, 536, 474, 24, 36, 30, "al-port");
  div("al-hole", port.r.querySelector(".bx-left"), { left: "0", top: "7px", width: "19px", height: "22px" });
  alTxt(port.r.querySelector(".bx-front"), "WEB", "al-tag", { inset: "4px 0 auto 0", height: "9px" });
  AL.portLed = div("al-led-dot", port.t, { left: "4px", top: "4px" });

  // ---- AUTOMATION: three small arms on either side of the belt, each with its tray of parts
  const a = mod("arms", 52, 260);
  AL_ARMS.forEach((o, i) => {
    const [tx, ty] = o.tray,
      P = o.part;
    box(a, tx - 8, ty - 8, 16, 16, 4, "al-tray");
    [
      [-4, -3],
      [3, 2],
    ].forEach(([dx, dy]) => box(a, tx + dx - P.w / 2, ty + dy - P.d / 2, P.w, P.d, P.h, "al-part p" + i, 4));
    const arm = alBuildArm(a, o.x, o.y);
    arm.held = alG(AL.items); // the part in its fingers
    box(arm.held, -P.w / 2, -P.d / 2, P.w, P.d, P.h, "al-part p" + i);
    AL.arms.push(arm);
  });
}
/* a small arm: base, turntable, two links and a wrist whose fingers always point down */
function alBuildArm(parent, x, y) {
  const { L1, L2 } = AL_ARM,
    root = alG(parent, x, y, 0);
  cyl(root, 0, 0, 16, 3, "al-arm-base", 0);
  const tt = alG(root, 0, 0, 3);
  box(tt, -5, -5, 10, 10, 5, "al-arm-j");
  const sh = alG(tt, 0, 0, 7);
  box(sh, -3, -3.5, 6, 7, 5, "al-arm-j", -2.5);
  box(sh, -2, -2, 4, 4, L1 + 2, "al-metal", -1);
  const el = alG(sh, 0, 0, L1);
  box(el, -2.5, -3, 5, 6, 5, "al-arm-j", -2.5);
  box(el, -1.5, -1.5, 3, 3, L2 + 1, "al-metal", -0.5);
  const wr = alG(el, 0, 0, L2);
  box(wr, -3, -3, 6, 6, 3, "al-arm-j", -1.5);
  box(wr, -3.4, -1, 1.3, 2, 5, "al-metal", 1.5);
  box(wr, 2.1, -1, 1.3, 2, 5, "al-metal", 1.5);
  const arm = { x, y, tt, sh, el, wr, R: null };
  alArmPose(arm, [Math.PI, 14, 30]);
  return arm;
}
/* wrist at [θ, r, z] around the arm's base (z: the wrist's height), fingers straight down */
function alArmPose(arm, [th, r, z]) {
  const { L1, L2, H } = AL_ARM,
    hz = z - H,
    d = Math.min(L1 + L2 - 0.5, Math.max(Math.abs(L1 - L2) + 0.5, Math.hypot(r, hz)));
  const phi = Math.atan2(r, hz),
    k = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)),
    a = phi - k,
    a2 = Math.atan2(r - L1 * Math.sin(a), hz - L1 * Math.cos(a));
  alT(arm.tt, `translateZ(3px) rotateZ(${th.toFixed(3)}rad)`);
  alT(arm.sh, `translateZ(7px) rotateY(${a.toFixed(3)}rad)`);
  alT(arm.el, `translateZ(${L1}px) rotateY(${(a2 - a).toFixed(3)}rad)`);
  alT(arm.wr, `translateZ(${L2}px) rotateY(${(Math.PI - a2).toFixed(3)}rad)`);
  // the sides' light follows the turntable (a few degrees at a time: the variable cascades through the arm)
  const deg = Math.round(th / D2R / 4) * 4;
  if (arm.R !== deg) {
    arm.R = deg;
    arm.tt.style.setProperty("--R", deg + "deg");
  }
}

/* ---------------- RAG: library, gantry, belt and cutter, hybrid index ---------------- */
function alBuildRAG(mod) {
  const L = mod("lib", 104, 380);
  box(L, 440, 16, 80, 30, 4, "al-wood");
  box(L, 440, 16, 80, 3, 42, "al-wood", 4);
  box(L, 440, 16, 3, 30, 42, "al-wood", 4);
  box(L, 517, 16, 3, 30, 42, "al-wood", 4);
  const sign = box(L, 448, 13, 64, 3, 12, "al-sign-box", 46);
  alName("RAG", alTxt(sign.r.querySelector(".bx-front"), "RAG", "al-sign sm"));
  AL_BOOKS.forEach(o => {
    const g = alG(L);
    box(g, o.x - 3.5, 21, 7, 22, o.h, "al-book c" + o.c, 4);
    AL.shelf.push({ ...o, g });
  });
  // the gantry over the shelf: its trolley runs to the belt, the gripper's rod slides through it
  box(L, 430, 29, 4, 6, 92, "al-metal");
  box(L, 550, 29, 4, 6, 92, "al-metal");
  box(L, 430, 29, 124, 6, 5, "al-frame", 92);
  AL.trolley = alG(L, ALR.X, ALR.Y0, 0);
  box(AL.trolley, -6, -5, 12, 10, 6, "al-arm-j", 86);
  AL.grip = alG(L, ALR.X, ALR.Y0, 76);
  box(AL.grip, -1, -1, 2, 2, 46, "al-metal", 4);
  box(AL.grip, -5.5, -4, 11, 8, 4, "al-arm-j");
  box(AL.grip, -5.5, -1, 1.5, 2, 6, "al-metal", -6);
  box(AL.grip, 4, -1, 1.5, 2, 6, "al-metal", -6);

  // ---- belt and cutter
  const b = mod("rbelt", 40, 440);
  AL.rBelt = box(b, ALR.X - 11, 18, 22, 145, ALR.Z, "al-belt ay").t;
  box(b, ALR.X - 14, 18, 3, 145, ALR.Z + 2, "al-rail");
  box(b, ALR.X + 11, 18, 3, 145, ALR.Z + 2, "al-rail");
  box(b, ALR.X - 20, ALR.CUT - 4, 5, 8, 32, "al-metal");
  box(b, ALR.X + 15, ALR.CUT - 4, 5, 8, 32, "al-metal");
  box(b, ALR.X - 20, ALR.CUT - 4, 40, 8, 5, "al-frame", 32);
  AL.blade = alG(b, ALR.X, ALR.CUT, 18);
  box(AL.blade, -13, -0.8, 26, 1.6, 10, "al-blade");
  box(AL.blade, -9, -2.5, 18, 5, 4, "al-frame", 10);

  // ---- the hybrid index: a BM25 drawer cabinet and a glass cube of vectors; the header on its side feeds the core
  const h = mod("hyb", 56, 500);
  const body = box(h, 478, 160, 74, 76, 20, "al-hyb");
  const hf = body.r.querySelector(".bx-front");
  alTxt(hf, "HYBRID SEARCH", "al-tag", { inset: "3px 0 auto 0", height: "8px" });
  AL.hybLed = div("al-led-strip", hf, { left: "10px", right: "10px", bottom: "4px" });
  box(h, 472, 198, 6, 44, 5, "al-header");
  const cab = box(h, 484, 194, 30, 30, 22, "al-cab", 20);
  alTxt(cab.t, "BM25", "al-tag", { inset: "auto 0 3px 0", height: "8px" });
  const cf = cab.r.querySelector(".bx-front");
  AL.drawers = [...Array(6)].map((_, i) =>
    div("al-drawer", cf, {
      left: px(3 + (i % 2) * 13),
      top: px(2 + Math.floor(i / 2) * 6.6),
      width: "11px",
      height: "5.2px",
    }),
  );
  box(h, 520, 192, 28, 28, 28, "al-glass", 20);
  const spin = div("al-g al-spin", alG(h, 534, 206, 34));
  let sd = 7;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  AL.dots = [...Array(12)].map(() => {
    const a = rnd() * Math.PI * 2,
      r = 3 + rnd() * 8;
    return div("al-dot", spin, {
      transform: `translate3d(${(Math.cos(a) * r).toFixed(1)}px,${(Math.sin(a) * r).toFixed(1)}px,${(rnd() * 20 - 10).toFixed(1)}px)`,
    });
  });
  alTxt(body.t, "VECTORS", "al-tag xs", { left: "42px", top: "62px", width: "28px", height: "8px" });
}

/* ---------------- PROMPTS & EVALS: typewriter, track, evals bench, stamp, bin, acceptor ---------------- */
function alBuildPrompts(mod) {
  const [tx, ty] = ALP.TW,
    ev = ALP.EV,
    st = ALP.ST;
  // ---- the typewriter, built at its own scale (the typist sits at -x)
  const T = alG(mod("tw", 44, 620), tx, ty, 0, ALP.S);
  const tb = box(T, -24, -30, 48, 60, 12, "al-tw");
  alName(
    "PROMPTS",
    alTxt(tb.r.querySelector(".bx-front"), "PROMPTS", "al-sign tw", {
      inset: "3px auto auto 2px",
      width: "30px",
      height: "7px",
    }),
  ); // clear of the carriage's overhang
  box(T, -26, -27, 3, 54, 5, "al-tw-lip");
  const kb = div("al-keys", T, {
    left: "-22px",
    top: "-26px",
    width: "20px",
    height: "52px",
    transform: "translateZ(12.3px) rotateY(-12deg)",
  });
  AL.keyHit = div("al-keyhit", kb);
  box(T, -25, -13, 3, 26, 2, "al-metal", 6); // space bar
  [-21, 21].forEach(dy => cyl(T, 1, dy, 9, 2.5, "al-spool", 12)); // ribbon spools
  AL.twLamp = cyl(T, -18, -24, 5, 3, "al-lamp red", 12);
  // the carriage slides along y as a line is typed: frame, platen, knobs, return lever, paper bail
  AL.carr = alG(T, 0, 0, 12);
  box(AL.carr, 4, -36, 18, 72, 5, "al-metal");
  box(AL.carr, 9.5, -32, 8, 64, 8, "al-roller", 5);
  cyl(AL.carr, 13.5, -35.5, 7, 4, "al-knob", 7);
  cyl(AL.carr, 13.5, 35.5, 7, 4, "al-knob", 7);
  box(AL.carr, 2, -44, 3, 9, 2, "al-metal", 12);
  box(AL.carr, 7, -11, 2, 22, 1.6, "al-metal", 13);

  const K = mod("track", 10, 680);
  box(K, 76, 50, 36, 300, 5.6, "al-track");

  // ---- the evals bench: a frame over the track carrying its name, two lens heads, a magnifier, the score display
  const E = mod("eval", 70, 740);
  [
    [60.4, ev - 32.2],
    [122, ev - 32.2],
    [60.4, ev + 26.6],
    [122, ev + 26.6],
  ].forEach(([x, y]) => box(E, x, y, 5.6, 5.6, 53.2, "al-metal"));
  box(E, 60.4, ev - 32.2, 67.2, 5.6, 5.6, "al-frame", 53.2);
  const beam = box(E, 60.4, ev + 26.6, 67.2, 5.6, 11.2, "al-frame", 53.2);
  alName("EVALS", alTxt(beam.r.querySelector(".bx-front"), "EVALS", "al-sign xs"));
  box(E, 60.4, ev - 26.6, 5.6, 53.2, 5.6, "al-frame", 53.2);
  box(E, 122, ev - 26.6, 5.6, 53.2, 5.6, "al-frame", 53.2);
  box(E, 66, ev - 2.8, 56, 5.6, 5.6, "al-metal", 53.2);
  AL.lenses = [84.2, 103.8].map(x => cyl(E, x, ev, 14, 7, "al-lens", 58.8));
  box(E, 92.6, ev - 1.4, 2.8, 2.8, 19.6, "al-metal", 33.6);
  div("al-mag", E, { left: "80px", top: px(ev - 14), width: "28px", height: "28px", transform: "translateZ(33.6px)" });
  const lcd = box(E, 71.6, ev + 32.2, 44.8, 4.2, 14, "al-lcd", 39.2);
  AL.lcd = alTxt(lcd.r.querySelector(".bx-front"), "READY", "al-lcd-txt");

  // ---- the stamp: a press over the track, its lamp; the pusher at its foot sweeps a failed sheet into the bin
  const S = mod("stamp", 80, 800);
  box(S, 118.6, st - 8, 10.8, 16, 64, "al-metal");
  box(S, 84, st - 5.6, 45.4, 11.2, 8.4, "al-body", 64);
  box(S, 85, st - 9, 18, 18, 12, "al-body", 52);
  AL.stLamp = cyl(S, 124, st, 8.4, 4.2, "al-lamp", 72.4);
  AL.head = alG(S, 94, st, 30);
  box(AL.head, -2.8, -2.8, 5.6, 5.6, 38, "al-metal", 8);
  box(AL.head, -9.1, -9.1, 18.2, 18.2, 8, "al-stamp");
  AL.pusher = alG(S);
  box(AL.pusher, 112, st - 15, 4.4, 30, 6, "al-amber", 6.2);
  box(AL.pusher, 116.4, st - 1.4, 2.4, 2.8, 2.8, "al-metal", 8);
  cyl(S, ALP.BIN[0], ALP.BIN[1], 30, 16, "al-bin", 0);

  // ---- the acceptor: the sheet goes in through its mouth; a lamp, the brain's colours on its side, the core's header
  const A = mod("acc", 44, 860);
  const ab = box(A, 66, 335, 56, 70, 36, "al-acc");
  box(A, 68, 326, 4, 9, 15, "al-dark");
  box(A, 116, 326, 4, 9, 15, "al-dark");
  box(A, 68, 326, 52, 9, 4.6, "al-dark", 15);
  alTxt(ab.r.querySelector(".bx-front"), "ACCEPT", "al-tag lg", { inset: "6px 0 auto 0", height: "11px" });
  AL.accLamp = cyl(A, 82, 356, 17, 5.6, "al-lamp green", 36);
  box(A, 86, 405, 36, 6, 5, "al-header");
  const sw = ab.r.querySelector(".bx-left");
  AL.swatches = AL_COLORS.map((c, i) =>
    div("al-swatch", sw, { left: "12px", top: px(9 + 11 * i), background: `rgb(${c.join(",")})` }),
  );
}
/* the loose items, pooled: they only show while the line runs */
function alBuildItems() {
  const I = AL.items;
  for (let i = 0; i < 6; i++) {
    const g = alG(I);
    box(g, -8, -8, 16, 16, 12, "al-pkg");
    const parts = AL_ARMS.map((o, k) => {
      const P = o.part;
      return box(g, P.x - P.w / 2, P.y - P.d / 2, P.w, P.d, P.h, "al-part p" + k, 12).r;
    });
    AL.pkgs.push({ g, parts });
  }
  // a book lying flat, in four chunks along y (chunk 0 leads); it is turned upright while it stands in the shelf
  for (let i = 0; i < 2; i++) {
    const g = alG(I),
      chunks = [0, 1, 2, 3].map(j => {
        const cg = alG(g);
        box(cg, -13, 11 - 5.5 * (j + 1), 26, 5.5, 8, "al-chunk");
        return cg;
      });
    AL.books.push({ g, chunks, c: -1 });
  }
  for (let i = 0; i < 2; i++) {
    const el = div("al-paper", I),
      lines = [0, 1, 2, 3].map(k => div("", el, { top: px(5.6 + 5.6 * k) }, "i")),
      mark = div("al-mark", el);
    AL.papers.push({ el, lines, mark, k: null });
  }
  AL.lasers = [0, 1].map(() => {
    const g = alG(I);
    div("al-beam", g);
    div("al-beam b2", g);
    return { g, spot: div("al-spot", I) };
  });
  alHideItems();
}
function alHideItems() {
  [
    ...AL.pkgs.map(p => p.g),
    ...AL.books.map(b => b.g),
    ...AL.papers.map(p => p.el),
    ...AL.arms.map(a => a.held),
  ].forEach(el => alV(el, false));
  AL.lasers.forEach(l => {
    alV(l.g, false);
    alV(l.spot, false);
  });
  alPulses({});
  if (AIST.ring) alC(AIST.ring, "ping", false);
}

/* ---------------- deploy / retract ---------------- */
const AL_RISE = 1050; // the machines start rising this long after the roll begins: they come up as it lands
function alOpen() {
  if (AL.open || !AL.root) return;
  AL.open = true;
  AL.openAt = performance.now();
  AL.busy = true;
  if (reduce) alSnap(1);
}
function alClose() {
  if (!AL.open) return;
  AL.open = false;
  AL.busy = true;
  if (AL.run) AL.acc0 = AL.color; // the brain keeps its colour; the line starts afresh next time
  AL.run = false;
  AL.t = AL_T0;
  alHideItems();
  AL.cu.forEach(el => el.classList.remove("al-on"));
  if (reduce) alSnap(0);
}
/* every machine straight up or down (reduced motion) */
function alSnap(lv) {
  AL.root.style.display = lv ? "" : "none";
  AL.mods.forEach(m => {
    m.lv = lv;
    alT(m.el, `translate3d(0px,0px,${lv ? 0 : -m.depth}px)`);
  });
}
/* every frame the AI face is in view (aiFrame): machines up or down, then the line */
function alFrame(now, dt) {
  if (!AL.root) return;
  if (AL.busy) {
    let up = true,
      down = true;
    const since = now - AL.openAt - AL_RISE;
    if (AL.open && since > -40) AL.root.style.display = "";
    for (const m of AL.mods) {
      if (AL.open) {
        if (since > m.delay) m.lv = Math.min(1, m.lv + dt / 0.7);
      } else m.lv = Math.max(0, m.lv - dt / 0.45);
      const e = m.lv * m.lv * (3 - 2 * m.lv);
      alT(m.el, `translate3d(0px,0px,${(-m.depth * (1 - e)).toFixed(1)}px)`);
      if (m.lv < 1) up = false;
      if (m.lv > 0) down = false;
    }
    if (AL.open && up) {
      AL.busy = false;
      AL.run = true;
      AL.cu.forEach(el => el.classList.add("al-on"));
    } else if (AL.open) {
      // while they rise, the arms, the gantry and the carriage already stand where the line will start them
      alLine(AL.t, false);
      alHideItems();
    }
    if (!AL.open && down) {
      AL.busy = false;
      AL.root.style.display = "none";
    }
  }
  if (AL.hot !== AIST.hot) {
    AL.hot = AIST.hot;
    AL.glows.forEach(g => alC(g.el, "hot", g.n === AL.hot));
    for (const n in AL.names) AL.names[n].forEach(el => alC(el, "hot", n === AL.hot));
  }
  if (!AL.run) return;
  if (!reduce) AL.t += dt;
  alLine(reduce ? 9.4 : AL.t); // reduced motion: one still moment of the line, every machine at work
}
/* the three lines at time t, and (once they run) what goes along the copper between the machines and the core */
function alLine(t, live = true) {
  const P = {};
  alMCP(t, P);
  alRAG(t, P);
  alPrompts(t, P);
  if (!live || reduce) return;
  alPulses(P);
  // the ring flashes as a message leaves the core or reaches it
  const ping = Object.entries(P).some(([k, [p, back]]) => /^(mcp|rag|acc|judge)/.test(k) && (back ? p > 0.8 : p < 0.2));
  alC(AIST.ring, "ping", ping);
}
/* the glow along a named track: P maps its name to [progress 0…1, from its far end?, how far it goes (0…1), colour] */
function alPulses(P) {
  for (const k in AL.tr) {
    const T = AL.tr[k],
      q = P[k];
    if (!q) {
      if (T.on) T.el.style.opacity = 0;
      T.on = false;
      continue;
    }
    const [p, back, upTo = 1, col] = q,
      L = T.len * upTo,
      seg = Math.min(28, T.len * 0.6),
      s = p * (back ? L + seg : L);
    T.el.style.strokeDasharray = `${seg} ${T.len + seg}`;
    T.el.style.strokeDashoffset = (back ? -(L - s) : seg - s).toFixed(1);
    if (col && T.col !== col) T.el.style.color = T.el.style.stroke = T.col = col;
    if (!T.on) T.el.style.opacity = 1;
    T.on = true;
  }
}
/* a pulse due on track k over [t0, t0 + dur], if it is on now */
function alPulse(P, k, t, t0, dur, back = false, upTo = 1, col) {
  const u = (t - t0) / dur;
  if (u >= 0 && u < 1) P[k] = [u, back, upTo, col];
}

/* ---------------- MCP line ---------------- */
function alMCP(t, P) {
  const { T, V, X0, X1, Y, Z } = ALM,
    n = AL.pkgs.length,
    kNow = Math.floor(t / T);
  AL.pkgs.forEach((p, s) => {
    const k = kNow - ((((kNow - s) % n) + n) % n),
      age = t - k * T,
      x = X0 + V * age,
      on = k >= 0 && x <= X1;
    alV(p.g, on);
    if (!on) return;
    alT(p.g, at3(x, Y, Z));
    p.parts.forEach((el, i) => alV(el, age >= (AL_ARMS[i].x - X0) / V));
  });
  AL.mBelt.style.backgroundPosition = `${((V * t) % 14).toFixed(1)}px 0`;
  // the core sends each package's order down its bus just before the factory makes it; the factory then cues each arm
  // as the package comes up to it (packages up to four back are still on their way to the last arm)
  alPulse(P, "mcp" + ((kNow + 1) % 3), t, (kNow + 1) * T - 0.65, 0.4);
  for (let k = kNow - 4; k <= kNow + 1; k++)
    AL_ARMS.forEach((A, i) => {
      const ta = k * T + (A.x - X0) / V;
      alPulse(P, i === 1 ? "armB" : "armAC", t, ta - 0.75, 0.3, false, i === 0 ? 0.37 : 1);
    });
  const ph = t - kNow * T,
    trip = (X1 - X0) / V;
  alC(AL.facLed, "on", ph > T - 0.25 || ph < 0.2);
  alC(AL.portLed, "on", t > trip && (((t - trip) % T) + T) % T < 0.3);
  AL.arms.forEach((arm, i) => alArmTick(arm, AL_ARMS[i], t));
}
/* each arm takes a part from its tray, puts it on the package going by (following it along the belt) and goes back */
function alArmTick(arm, A, t) {
  const { T, V, X0, Y, Z } = ALM,
    P = A.part,
    ta0 = (A.x - X0) / V,
    k = Math.round((t - ta0) / T),
    ph = t - (k * T + ta0); // 0: the part goes on
  const pos = (x, y, z) => [Math.atan2(y - A.y, x - A.x), Math.hypot(x - A.x, y - A.y), z];
  const Wd = pos(X0 + V * (t - k * T) + P.x, Y + P.y, Z + 12 + AL_ARM.tip),
    Wu = [Wd[0], Wd[1], Wd[2] + 7],
    Td = pos(A.tray[0], A.tray[1], 4 + AL_ARM.tip),
    Tu = [Td[0], Td[1], Td[2] + 13];
  const mix = (a, b, s) => {
    s = eio(s);
    const dth = ((b[0] - a[0] + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    return [a[0] + dth * s, alL(a[1], b[1], s), alL(a[2], b[2], s)];
  };
  let pose = Tu,
    hold = true;
  if (k < 0 || ph < -0.72 || ph >= 0.82)
    pose = Tu; // waiting above its tray, a part in hand
  else if (ph < -0.36) pose = mix(Tu, Wu, alS(ph, -0.72, -0.36));
  else if (ph < -0.04) pose = mix(Wu, Wd, alS(ph, -0.36, -0.04));
  else if (ph < 0.1) {
    pose = Wd;
    hold = ph < 0;
  } else if (ph < 0.38) {
    pose = mix(Wd, Tu, alS(ph, 0.1, 0.38));
    hold = false;
  } else if (ph < 0.56) {
    pose = mix(Tu, Td, alS(ph, 0.38, 0.56));
    hold = false;
  } else if (ph < 0.66) {
    pose = Td;
    hold = ph >= 0.61;
  } else pose = mix(Td, Tu, alS(ph, 0.66, 0.82));
  alArmPose(arm, pose);
  alV(arm.held, hold);
  if (hold)
    alT(arm.held, at3(A.x + pose[1] * Math.cos(pose[0]), A.y + pose[1] * Math.sin(pose[0]), pose[2] - AL_ARM.tip));
}

/* ---------------- RAG line ---------------- */
/* the book's centre on the belt, τ s into its cycle: it waits under the blade for each cut */
function alBookY(tau) {
  let wait = 0;
  for (const c of ALR_CUTS) {
    if (tau < c.t0) return ALR.Y0 + ALR.V * Math.max(0, tau - ALR_T.rel - wait);
    if (tau < c.t0 + 0.36) return c.y;
    wait += 0.36;
  }
  return ALR.Y0 + ALR.V * (tau - ALR_T.rel - wait);
}
/* while the gantry has book o: the height of its top, and how flat it lies (0 upright … 1 flat) */
function alBookHold(tau, o) {
  const TT = ALR_T,
    top = 4 + o.h,
    mid = 46 + o.h / 2; // it turns flat about its centre
  if (tau < TT.grip) return [top, 0];
  if (tau < TT.lift) return [top + 42 * eio(alS(tau, TT.grip, TT.lift)), 0];
  if (tau < TT.carry) {
    const f = eio(alS(tau, TT.lift, TT.carry));
    return [mid + alL(o.h / 2, 3.5, f), f];
  }
  return [alL(mid + 3.5, ALR.Z + 7.3, eio(alS(tau, TT.carry, TT.lower))), 1];
}
/* when chunk j goes into the index, in its book's cycle */
function alChunkIn(j) {
  const ahead = 17.25 - 8.5 * j; // chunk j's centre, ahead of the book's centre once the four have parted
  return ALR_END + (ALR.IN - ahead - ALR_CUTS[2].y) / ALR.V;
}
const ALR_TRIP = ALR_CUTS[2].y + ALR.V * (alChunkIn(3) - ALR_END) - ALR.Y0; // how far the belt runs per book
function alRAG(t, P) {
  const C = ALR.C,
    TT = ALR_T,
    kNow = Math.floor(t / C),
    tc = t - kNow * C;
  // ---- the gantry works for the current cycle's book
  const B = AL_BOOKS[alSlot(kNow)],
    hi = 76;
  let gx = ALR.X,
    gz = hi;
  if (tc < TT.go) gx = alL(ALR.X, B.x, eio(tc / TT.go));
  else if (tc < TT.lift) gx = B.x;
  else if (tc < TT.carry) gx = alL(B.x, ALR.X, eio(alS(tc, TT.lift, TT.carry)));
  if (tc >= TT.go && tc < TT.down) gz = alL(hi, B.h + 5, eio(alS(tc, TT.go, TT.down)));
  else if (tc >= TT.down && tc < TT.rel) {
    const [tp, fl] = alBookHold(tc, B);
    gz = tp + 1 + 5 * fl;
  } else if (tc >= TT.rel && tc < TT.up) gz = alL(ALR.Z + 13.3, hi, eio(alS(tc, TT.rel, TT.up)));
  alT(AL.trolley, at3(gx, ALR.Y0, 0));
  alT(AL.grip, at3(gx, ALR.Y0, gz));
  // ---- the shelf: the book being fetched leaves its slot; a few seconds later a new one rises into it
  AL.shelf.forEach((o, s) => {
    let z = 0,
      on = true;
    for (const k of [kNow, kNow - 1]) {
      if (k < 0 || alSlot(k) !== s) continue;
      const tau = t - k * C;
      if (tau >= TT.grip && tau < 4.4) on = false;
      else if (tau >= 4.4 && tau < 5.2) z = -(o.h + 6) * (1 - eout(alS(tau, 4.4, 5.2)));
    }
    alV(o.g, on);
    alT(o.g, at3(0, 0, z));
  });
  // ---- the books in flight: in the gripper, on the belt, through the cutter, into the index
  AL.books.forEach((bk, s) => {
    const k = kNow - ((((kNow - s) % 2) + 2) % 2),
      tau = t - k * C,
      on = k >= 0 && tau >= TT.grip && tau < alChunkIn(3) + 0.1;
    alV(bk.g, on);
    if (!on) return;
    const o = AL_BOOKS[alSlot(k)];
    if (bk.c !== o.c) {
      bk.c = o.c;
      bk.g.className = "al-g al-bk c" + o.c;
    }
    const [tp, fl] = tau < TT.rel ? alBookHold(tau, o) : [ALR.Z + 7.3, 1],
      x = tau < TT.lift ? o.x : tau < TT.carry ? alL(o.x, ALR.X, eio(alS(tau, TT.lift, TT.carry))) : ALR.X,
      y = tau < TT.rel ? ALR.Y0 : alBookY(tau),
      z = tp - alL(o.h / 2, 3.5, fl);
    alT(
      bk.g,
      `${at3(x, y, z)} rotateY(${(-90 * (1 - fl)).toFixed(1)}deg) scale3d(${(o.h / 26).toFixed(3)},1,.875) translateZ(-4px)`,
    );
    // the chunks part as they are cut, and go into the index one after the other
    bk.chunks.forEach((cg, j) => {
      let gap = 0;
      ALR_CUTS.forEach((c, i) => {
        if (j <= i) gap += 3 * eout(alS(tau, c.t0 + 0.12, c.t0 + 0.3));
      });
      alV(cg, y + 8.25 - 5.5 * j + gap < ALR.IN);
      alT(cg, `translate3d(0px,${gap.toFixed(2)}px,0px)`);
    });
    // the belt runs with the book it carries
    if (tau >= TT.rel) AL.rBelt.style.backgroundPosition = `0 ${((y - ALR.Y0 + k * ALR_TRIP) % 14).toFixed(1)}px`;
  });
  // ---- the blade comes down for each cut
  let bz = 18;
  for (const k of [kNow, kNow - 1]) {
    const tau = t - k * C;
    ALR_CUTS.forEach(c => {
      const u = tau - c.t0;
      if (u >= 0 && u < 0.36) bz = u < 0.12 ? alL(18, 6.4, (u / 0.12) ** 2) : alL(6.4, 18, eout((u - 0.12) / 0.24));
    });
  }
  alT(AL.blade, at3(ALR.X, ALR.CUT, bz));
  // ---- the index: each chunk opens a drawer (keywords) and lights a point in the cube (vectors), then goes to the
  // core along the bus
  const open = new Set(),
    lit = new Set();
  for (const k of [kNow, kNow - 1, kNow - 2]) {
    if (k < 0) continue;
    const tau = t - k * C;
    for (let j = 0; j < 4; j++) {
      const te = alChunkIn(j);
      if (tau >= te && tau < te + 0.5) open.add((4 * k + j) % 6);
      if (tau >= te && tau < te + 2.4) lit.add((4 * k + j) % AL.dots.length);
      alPulse(P, "rag" + (j % 3), tau, te + 0.1, 0.45, true);
    }
  }
  AL.drawers.forEach((d, i) => alC(d, "out", open.has(i)));
  AL.dots.forEach((d, i) => alC(d, "on", lit.has(i)));
  alC(AL.hybLed, "on", open.size > 0);
}

/* ---------------- prompt line ---------------- */
function alPrompts(t, P) {
  const C = ALP.C,
    TP = ALP_T,
    S = ALP.S,
    [tx, ty] = ALP.TW,
    X = ALP.X,
    half = AL_SHEET.h / 2,
    kNow = Math.floor(t / C),
    tc = t - kNow * C;
  // ---- the typewriter types the current sheet: the carriage steps along, and returns at the end of each line
  let c = 8,
    keyOn = false;
  if (tc >= TP.feed && tc < TP.type) {
    const li = Math.min(3, Math.floor((tc - TP.feed) / TP.line)),
      lt = tc - TP.feed - li * TP.line;
    if (lt < 0.8) {
      const step = Math.floor((lt / 0.8) * 12);
      c = 8 - (16 * step) / 12;
      keyOn = lt * 15 - Math.floor(lt * 15) < 0.55;
      if (keyOn) {
        const h = (step * 7 + li * 13 + kNow * 5) % 40; // a key of the 4 × 10 grid
        alT(AL.keyHit, `translate3d(${1 + 5 * (h % 4)}px,${(1.1 + 5.2 * (h >> 2)).toFixed(1)}px,0.2px)`);
      }
    } else c = -8 + 16 * eout(alK((lt - 0.8) / 0.15));
  }
  alT(AL.carr, `translate3d(0px,${c.toFixed(2)}px,12px)`);
  alV(AL.keyHit, keyOn);
  // ---- the sheets
  let scan = null,
    stamp = null;
  AL.papers.forEach((pp, s) => {
    const k = kNow - ((((kNow - s) % 2) + 2) % 2),
      tau = t - k * C,
      pass = alPass(k),
      on = k >= 0 && tau < TP.stamp + (pass ? 1.0 : 0.85);
    alV(pp.el, on);
    if (!on) return;
    if (pp.k !== k) {
      pp.k = k;
      alC(pp.el, "ball", false);
      alC(pp.mark, "pass", pass);
      alC(pp.mark, "fail", !pass);
    }
    // the lines, as they are typed
    pp.lines.forEach((el, i) => {
      const lt = tau - TP.feed - i * TP.line,
        f = lt <= 0 ? 0 : Math.floor(Math.min(1, lt / 0.8) * 12) / 12,
        w = ([18, 15, 18, 11][i] * f).toFixed(1) + "px";
      if (el._w !== w) el.style.width = el._w = w;
    });
    alC(pp.mark, "on", tau >= TP.st + 0.15);
    let tr;
    if (tau < TP.rise) {
      // standing in the platen, facing the typist: it feeds in, then climbs a line at each carriage return
      let zb = -20 + 25 * eout(alS(tau, 0, TP.feed));
      if (tau >= TP.feed) {
        let adv = 0;
        for (let i = 0; i < 4; i++) adv += eout(alS(tau, TP.feed + i * TP.line + 0.8, TP.feed + (i + 1) * TP.line));
        zb = 5 + 4 * adv + 11 * eout(alS(tau, TP.type, TP.rise));
      }
      tr = `${at3(ALP.P, ty + S * (tau < TP.type ? c : 8), S * zb)} rotateZ(90deg) rotateX(-90deg)`;
    } else if (tau < TP.flip) {
      // out of the typewriter, it tips over onto the track
      const s2 = alS(tau, TP.rise, TP.flip),
        e = eio(s2);
      tr = `${at3(alL(ALP.P, X - half, e), ty + S * 8 * (1 - e), alL(S * 32, 6.2, s2 * s2))} rotateZ(90deg) rotateX(${(-90 * (1 - e)).toFixed(1)}deg)`;
    } else {
      // along the track (placed by its centre, so it can spin about it): evals, stamp, then the acceptor, or the bin
      let x = X,
        y = ALP.ST,
        z = 6.2,
        sc = 1,
        spin = 0;
      if (tau < TP.ev) y = alL(ty, ALP.EV, eio(alS(tau, TP.flip, TP.ev)));
      else if (tau < TP.scan) y = ALP.EV;
      else if (tau < TP.st) y = alL(ALP.EV, ALP.ST, eio(alS(tau, TP.scan, TP.st)));
      else if (tau >= TP.stamp && pass) y = alL(ALP.ST, ALP.AC, eio(alS(tau, TP.stamp, TP.stamp + 1.0)));
      if (!pass && tau >= TP.stamp) {
        const s1 = alS(tau, TP.stamp, TP.stamp + 0.25),
          s2 = alS(tau, TP.stamp + 0.25, TP.stamp + 0.85);
        x -= Math.max(0, 18 * eio(s1) - 1); // the pusher shoves it over the track's edge…
        if (s2 > 0) {
          // …and, crumpled, it flies into the bin
          alC(pp.el, "ball", true);
          x = alL(X - 17, ALP.BIN[0], s2);
          y = alL(ALP.ST, ALP.BIN[1], s2);
          z = 6.2 + 60 * s2 * (1 - s2) - 10 * s2 * s2;
          sc = alL(1, 0.3, Math.min(1, s2 * 2.5));
          spin = 540 * s2;
        }
      }
      tr = `${at3(x, y, z)} rotateZ(${(90 + spin).toFixed(1)}deg) scale3d(${sc.toFixed(3)},${sc.toFixed(3)},${sc.toFixed(3)}) translateY(${half}px)`;
      if (tau >= TP.ev && tau < TP.scan) scan = tau;
      if (tau >= TP.st && tau < TP.stamp) stamp = tau;
    }
    alT(pp.el, tr);
  });
  // ---- evals: two lasers raster the sheet through the lenses; the score comes up on the display
  AL.lasers.forEach((L, i) => {
    alV(L.g, scan !== null);
    alV(L.spot, scan !== null);
    if (scan === null) return;
    const s2 = alS(scan, TP.ev, TP.scan),
      zig = Math.abs(((s2 * 5 + i * 0.5) % 2) - 1);
    alLaser(
      L,
      [i ? 103.8 : 84.2, ALP.EV, 53.2],
      [X - 14 + 28 * (i ? 1 - zig : zig), ALP.EV - 10 + 20 * (i ? 1 - s2 : s2), 6.5],
    );
  });
  AL.lenses.forEach(l => alC(l.r, "on", scan !== null));
  const ek = Math.floor((t - TP.ev) / C),
    eu = t - ek * C - TP.ev,
    scanning = ek >= 0 && eu < TP.scan - TP.ev;
  const txt =
    ek < 0
      ? "READY"
      : scanning
        ? "SCAN " + "▮".repeat(1 + Math.floor((eu / (TP.scan - TP.ev)) * 4))
        : `${alScore(ek)} ${alPass(ek) ? "PASS" : "FAIL"}`;
  if (AL.lcd.textContent !== txt) AL.lcd.textContent = txt;
  alC(AL.lcd, "pass", ek >= 0 && !scanning && alPass(ek));
  alC(AL.lcd, "fail", ek >= 0 && !scanning && !alPass(ek));
  // ---- the stamp comes down
  let hz = 30;
  if (stamp !== null) {
    const u = stamp - TP.st;
    hz = u < 0.15 ? alL(30, 6.4, (u / 0.15) ** 2) : u < 0.3 ? 6.4 : alL(6.4, 30, eout((u - 0.3) / 0.3));
  }
  alT(AL.head, at3(94, ALP.ST, hz));
  // ---- the copper of each sheet's run: the bench asks the core while it scans, hands its verdict to the stamp; the
  // stamp reports a failure back to the typewriter; the acceptor sends a passed prompt to the core, in the colour it
  // will give the brain
  const next = `rgb(${AL_COLORS[(AL.color + 1) % AL_COLORS.length].join(",")})`;
  for (const k of [kNow - 2, kNow - 1, kNow]) {
    if (k < 0) continue;
    const b = k * C;
    alPulse(P, "judge", t, b + TP.ev + 0.1, 0.45, true);
    alPulse(P, "judge", t, b + TP.ev + 0.95, 0.45);
    alPulse(P, "verdict", t, b + TP.scan, 0.35);
    if (alPass(k)) ["acc0", "acc1", "acc2"].forEach(a => alPulse(P, a, t, b + TP.stamp + 0.95, 0.85, true, 1, next));
    else alPulse(P, "fb", t, b + TP.stamp + 0.1, 1.0);
  }
  // ---- the latest stamped sheet: the press's lamp, the pusher, the typewriter's lamp, the acceptor's
  const sk = Math.floor((t - TP.st) / C),
    sT = t - sk * C,
    sPass = sk >= 0 && alPass(sk),
    sFail = sk >= 0 && !alPass(sk);
  alC(AL.stLamp.r, "on", sk >= 0 && sT >= TP.st + 0.15 && sT < TP.stamp + 0.5);
  alC(AL.stLamp.r, "green", sPass);
  alC(AL.stLamp.r, "red", sFail);
  const push = sFail ? alS(sT, TP.stamp, TP.stamp + 0.25) - alS(sT, TP.stamp + 0.3, TP.stamp + 0.65) : 0;
  alT(AL.pusher, at3(-18 * eio(Math.max(0, push)), 0, 0));
  alC(AL.twLamp.r, "on", sFail && sT >= TP.stamp + 1.1 && sT < TP.stamp + 1.7);
  alC(AL.accLamp.r, "on", sPass && sT >= TP.stamp + 0.95 && sT < TP.stamp + 1.8);
  // ---- the brain's colour: one step for each prompt accepted, once its pulse has reached the core
  const kd = Math.floor((t - (TP.stamp + 1.8)) / C);
  AL.color = AL.acc0 + (kd < 0 ? 0 : kd + 1 - Math.floor((kd + 2) / 3)); // passes among sheets 0…kd
  AL.swatches.forEach((el, i) => alC(el, "on", i === AL.color % AL_COLORS.length));
}
/* a laser from the lens at A to the spot B on the sheet: two crossed planes along the beam */
function alLaser(L, A, B) {
  const dx = B[0] - A[0],
    dy = B[1] - A[1],
    dz = B[2] - A[2],
    len = Math.hypot(dx, dy, dz);
  alT(
    L.g,
    `${at3(...A)} rotateZ(${Math.atan2(-dx, dy).toFixed(3)}rad) rotateX(${Math.asin(dz / len).toFixed(3)}rad) scale3d(1,${(len / 40).toFixed(3)},1)`,
  );
  alT(L.spot, at3(...B));
}
