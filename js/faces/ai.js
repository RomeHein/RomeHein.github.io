/* =====================================================================
   AI FACE — a cybernetic brain trapped in a silo under a glass lid.
   The silo, its ring and its lid are here; the brain is in brain.js, the
   lab's machines around it in ai-lab.js, wired to the ring by the face's
   copper.
   ===================================================================== */
import { $$, box, div, eio, px, reduce, tween, view } from "../core.js";
import { aiGroup, faces } from "../scene.js";
import { eCap, smdC, smdR, sot23 } from "../parts.js";
import { dist, pathD, trimVia } from "../board.js";
import { INTRO } from "../intro.js";
import { Q, seen } from "../orientation.js";
import { AL, AL_COLORS, alClose, alFrame, alKeepPart, alOpen, buildAILab } from "./ai-lab.js";
import { buildBrain, drawBrain, hideBrain } from "./brain.js";

/* zOut: the brain floats just over the ring, low enough to leave the face's far corner in view */
export const AIST = { z: -72, zIn: -72, zOut: 85, open: false, hot: null, move: null, ringA: 0, turn: 0.5, tint: null };
function aiChip(parent, o) {
  for (let x = o.x + 14; x < o.x + o.w - 4; x += 14) {
    box(parent, x - 2, o.y - 5, 4, 6, 1.5, "ic-pin");
    box(parent, x - 2, o.y + o.h - 1, 4, 6, 1.5, "ic-pin");
  }
  for (let y = o.y + 8; y < o.y + o.h - 4; y += 14) {
    box(parent, o.x - 5, y, 6, 4, 1.5, "ic-pin");
    box(parent, o.x + o.w - 1, y, 6, 4, 1.5, "ic-pin");
  }
  const b = box(parent, o.x, o.y, o.w, o.h, 5, "ic-body");
  div("ic-dot", b.t);
  div("ic-mark", b.t, { top: 14 });
  div("ic-mark", b.t, { top: 22, right: 40 });
  const t = div("", b.t, {
    position: "absolute",
    left: 12,
    bottom: 7,
    font: "8px var(--f-label)",
    color: "#7f88d8",
    letterSpacing: ".12em",
  });
  t.textContent = "NPU-02";
}
export function buildAI() {
  const g = aiGroup,
    AP = {
      ...PCB.aiParts, // the passives on the tracks the lab rewired are gone (ai-lab.js)
      res: PCB.aiParts.res.filter(alKeepPart),
      cer: PCB.aiParts.cer.filter(alKeepPart),
      elec: PCB.aiParts.elec.filter(alKeepPart),
    };
  // copper pads under the passives
  const pads = div("ai-pads", g, null, "svg");
  pads.setAttribute("viewBox", "0 0 560 560");
  pads.innerHTML = [...AP.res, ...AP.cer]
    .map(([x1, y1, x2, y2]) =>
      x1 === x2
        ? `<rect class="fx-pad" x="${x1 - 5}" y="${y1 - 1}" width="10" height="5"/><rect class="fx-pad" x="${x1 - 5}" y="${y2 - 4}" width="10" height="5"/>`
        : `<rect class="fx-pad" x="${x1 - 1}" y="${y1 - 5}" width="5" height="10"/><rect class="fx-pad" x="${x2 - 4}" y="${y1 - 5}" width="5" height="10"/>`,
    )
    .join("");
  AP.res.forEach(r => smdR(g, ...r));
  AP.cer.forEach(r => smdC(g, ...r));
  AP.sot.forEach(([x, y]) => sot23(g, x, y));
  AP.elec.forEach(([x, y, d]) => eCap(g, x, y, d));
  AP.ic.forEach(o => aiChip(g, o));
  // silo: inward-facing wall panels going down into the cube, glowing floor
  const N = 24,
    RS = 104,
    D = 190,
    pw = 2 * RS * Math.sin(Math.PI / N) + 1.2;
  for (let i = 0; i < N; i++) {
    const a = (i * 360) / N,
      shade = 0.62 + 0.38 * Math.cos(((a - 200) * Math.PI) / 180);
    div("silo-wall" + (i % 3 === 0 ? " strip" : ""), g, {
      left: px(280 - pw / 2),
      top: 280,
      width: px(pw),
      height: px(D + 6),
      transform: `translateZ(6px) rotateZ(${a}deg) translateY(-${RS}px) rotateX(-90deg)`,
    }).style.setProperty("--b0", shade.toFixed(2));
  }
  div("silo-floor", g, {
    left: px(280 - RS),
    top: px(280 - RS),
    width: px(2 * RS),
    height: px(2 * RS),
    transform: `translateZ(-${D}px)`,
  });
  // glass lid in two halves, flush with the face
  div("ai-glass l", g);
  div("ai-glass r", g);
  // the ring: raised rim with ticks, bolts and silkscreen; it turns whenever the cube turns
  const ring = div("ai-ring", g);
  AIST.ring = ring;
  const NR = 30,
    rw = 2 * 140 * Math.sin(Math.PI / NR) + 1.2;
  for (let i = 0; i < NR; i++)
    div("ring-wall", ring, {
      left: px(-rw / 2),
      top: 0,
      width: px(rw),
      height: 6,
      transform: `rotateZ(${(i * 360) / NR}deg) translateY(-140px) rotateX(90deg)`,
    }).style.setProperty("--b0", (0.6 + 0.4 * Math.cos((((i * 360) / NR - 200) * Math.PI) / 180)).toFixed(2));
  const top = div("ring-top", ring);
  for (let k = 0; k < 8; k++) {
    const a = ((k * 45 + 22.5) * Math.PI) / 180;
    div("ring-bolt", top, { left: px(140 + 118 * Math.cos(a)), top: px(140 + 118 * Math.sin(a)) });
  }
  top.insertAdjacentHTML(
    "beforeend",
    `<svg viewBox="0 0 280 280"><defs><path id="ringTxt" d="M140 140m-120 0a120 120 0 1 1 240 0a120 120 0 1 1 -240 0"/></defs>
    <text font-family="Share Tech Mono, monospace" font-size="8.5" letter-spacing="2" fill="rgba(190,200,255,.6)"><textPath href="#ringTxt">NEURAL CORE · RC-AI02 · CONTAINMENT RING · 48 TOPS · NEURAL CORE · RC-AI02 · CONTAINMENT RING ·</textPath></text></svg>`,
  );
  // data streaming along the face's traces into the ring
  let flow = "";
  PCB.faces.front.forEach(n => {
    const tq = trimVia(n.p, n.vs, n.ve),
      q = dist(tq[0], [280, 280]) < dist(tq[tq.length - 1], [280, 280]) ? [...tq].reverse() : tq;
    flow += `<path class="ai-flow live${n.lab ? " quiet" : ""}" d="${pathD(q)}"/>`; // the lab's own runs carry its pulses
  });
  faces.front.wall.insertAdjacentHTML(
    "beforeend",
    `<svg class="face-svg ai-flow-svg" viewBox="0 0 560 588">${flow}</svg>`,
  );
  buildBrain();
  buildAILab();
  view.before.push(aiTick);
}

/* ---------------- each frame ---------------- */
let last = performance.now(),
  n = 0,
  lastQ = null;
function aiTick(now) {
  // nothing to draw while the AI face is turned away, or in the dark of the intro
  if (!seen("front") || INTRO.dark) {
    last = now;
    return hideBrain();
  }
  // closed brain on a still cube: a third of the frame rate is plenty (the lid dims it anyway)
  const still = lastQ === Q;
  lastQ = Q;
  if (!AIST.open && still && !AL.busy && n++ % 3) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  alFrame(now, dt); // the lab's machines and what travels along their lines
  // the brain takes the colour of the prompts the lab has accepted
  const to = AL_COLORS[AL.color % AL_COLORS.length];
  AIST.tint = AIST.tint ? AIST.tint.map((v, i) => v + (to[i] - v) * Math.min(1, dt * 2.6)) : [...to];
  if (AIST.open) AIST.turn += dt * 0.12; // slow turn only while the AI face is up
  const z = AIST.z + (AIST.open ? Math.sin(now / 900) * 6 : 0);
  drawBrain({
    z,
    risen: Math.max(0, Math.min(1, (z - 10) / (AIST.zOut - 10))),
    turn: AIST.turn,
    tint: AIST.tint,
    open: AIST.open,
    glow: AIST.hot === "AGENTS" ? 2.2 : 1, // its project is open
    now,
    dt,
  });
}
function aiMoveBrain(to, dur, delay = 0) {
  if (AIST.move) AIST.move.stop();
  clearTimeout(AIST.delay);
  if (reduce) return void (AIST.z = to);
  AIST.delay = setTimeout(() => {
    const from = AIST.z;
    AIST.move = tween(dur, t => (AIST.z = from + (to - from) * t), eio);
  }, delay);
}
function aiSpinRing(dur) {
  // the ring turns with every roll of the cube
  AIST.ringA += 180;
  AIST.ring.style.transitionDuration = dur + "ms";
  AIST.ring.style.transform = `rotateZ(${AIST.ringA}deg)`;
}
/* now and then one trace talks to the core: a single pulse runs along it into the ring */
export function aiChatter() {
  const paths = $$(".ai-flow").filter(p => !p.classList.contains("quiet"));
  const send = () => {
    if (AIST.open && paths.length && !reduce) {
      const el = paths[Math.floor(Math.random() * paths.length)],
        len = el.getTotalLength(),
        seg = 26;
      el.style.strokeDasharray = `${seg} ${len + seg}`;
      el.animate(
        [
          { strokeDashoffset: seg, opacity: 1 },
          { strokeDashoffset: -len, opacity: 1 },
        ],
        { duration: len * 4.2, easing: "ease-in" },
      );
    }
    setTimeout(send, 700 + Math.random() * 1800);
  };
  send();
}
export function aiOpen() {
  if (AIST.open) return;
  AIST.open = true;
  if (AIST.ring) aiSpinRing(1400);
  aiGroup.classList.add("open");
  aiMoveBrain(AIST.zOut, 1800, 450);
  alOpen();
}
export function aiClose() {
  if (!AIST.open) return;
  AIST.open = false;
  aiGroup.classList.remove("open");
  aiMoveBrain(AIST.zIn, 900, 0);
  alClose();
}
