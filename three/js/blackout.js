/* =====================================================================
   BLACKOUT — a face's hidden game is solved: the power fails over the
   whole page (dim: everything still shows), the game's clue warms up in
   the dark, then the lights come back and a surge runs through the
   copper. The dark is a canvas over the page; it lets what lights up
   show through (the clue's own parts, under it), its glow spilling
   around. Each game tells its own part of the story (see blackout()).
   ===================================================================== */
import { eio, outlineOf, reduce } from "./core.js";
import { wave } from "./board.js";

const BO_DARK = 0.8, // how dark it gets
  BO_OUT = [
    [0, 0.85],
    [80, 0.25],
    [150, 1],
    [270, 0.6],
    [340, 1],
  ], // the lights failing (ms, darkness: a share of BO_DARK)…
  BO_BACK = [
    [0, 0.3],
    [90, 1],
    [200, 0.1],
    [300, 0],
  ], // …and coming back
  BO_FLICK = [
    [0, 1],
    [0.08, 0.25],
    [0.14, 1],
    [0.22, 0.5],
    [0.3, 0.08],
    [0.38, 0.9],
    [0.46, 0.35],
    [0.54, 1],
  ]; // something warming up: its brightness through @keyframes flick (0.7 s, steps)
const boStep = (keys, t) => keys.reduce((v, [k, a]) => (t >= k ? a : v), keys[0][1]);
export const BO = { cv: null, run: null };
/* g, the game's part:
   T, calm: ms after the win when the lights fail (out), the clue starts to light up (clue), the lights come back
     (back), and all is done (end); calm is for reduced motion (slow fades, no flicker)
   out(), clue(), back(): what happens on the face then
   lit(): the parts lit so far: each shows through the dark (flickering while it has .flick)
   glow: their light [r, g, b]; color: the surge's */
export function blackout(g) {
  if (!BO.cv) {
    BO.cv = document.createElement("canvas");
    BO.cv.className = "bo-dark";
    BO.cv.hidden = true;
    document.body.appendChild(BO.cv);
  }
  blackoutStop();
  BO.run = { g, t0: performance.now(), T: reduce ? g.calm : g.T, did: {}, on: new Map() };
  BO.run.raf = requestAnimationFrame(boTick);
}
/* the power is back in a hurry (the face closes): no more dark */
export function blackoutStop() {
  if (!BO.run) return;
  cancelAnimationFrame(BO.run.raf);
  BO.run = null;
  BO.cv.hidden = true;
}
function boTick(now) {
  const B = BO.run,
    g = B.g,
    T = B.T,
    t = now - B.t0,
    once = (k, fn) => !B.did[k] && (B.did[k] = true) && fn && fn();
  if (t >= T.end) return blackoutStop();
  B.raf = requestAnimationFrame(boTick);
  if (t >= T.out) once("out", g.out);
  if (t >= T.clue) once("clue", g.clue);
  if (t >= T.back)
    once("back", () => {
      if (g.back) g.back();
      if (!reduce) wave(g.color); // a surge through every track
    });
  // how dark: stuttering out and back in (or fading, with reduced motion)
  const calm = (a, b, k) => a + (b - a) * eio(Math.max(0, Math.min(1, k))),
    dark = reduce
      ? t < T.back
        ? calm(0, BO_DARK, (t - T.out) / 700)
        : calm(BO_DARK, 0, (t - T.back) / 900)
      : t < T.out
        ? 0
        : t < T.back
          ? BO_DARK * boStep(BO_OUT, t - T.out)
          : BO_DARK * boStep(BO_BACK, t - T.back);
  const cv = BO.cv,
    dpr = Math.min(2, devicePixelRatio || 1),
    W = innerWidth,
    H = innerHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  cv.hidden = dark <= 0;
  if (dark <= 0) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = `rgba(2,3,16,${dark.toFixed(3)})`; // a night blue
  ctx.fillRect(0, 0, W, H);
  // what is lit shows through the dark (from the moment it lit up: its flicker), its glow spilling around it
  const lit = g.lit(),
    [r, gr, b] = g.glow;
  for (const el of B.on.keys()) if (!lit.includes(el)) B.on.delete(el);
  for (const el of lit) {
    if (!B.on.has(el)) B.on.set(el, now);
    const q = outlineOf(el);
    if (!q.width) continue;
    const since = now - B.on.get(el),
      I = reduce
        ? Math.min(1, since / 600)
        : el.classList.contains("flick") && since < 700
          ? boStep(BO_FLICK, since / 700)
          : 1,
      c = [(q.left + q.right) / 2, (q.top + q.bottom) / 2],
      rx = q.width / 2 + 4,
      ry = q.height / 2 + 4,
      sp = 1.7 * Math.max(rx, ry);
    boSpot(ctx, c, rx, ry, "destination-out", `rgba(0,0,0,${(0.96 * I).toFixed(3)})`);
    boSpot(ctx, c, sp, sp, "lighter", `rgba(${r},${gr},${b},${(0.2 * I * dark).toFixed(3)})`);
  }
}
/* a soft elliptic spot on the dark (rx × ry around c), drawn with a composite operation */
function boSpot(ctx, c, rx, ry, op, col) {
  ctx.save();
  ctx.globalCompositeOperation = op;
  ctx.translate(c[0], c[1]);
  ctx.scale(rx / ry, 1);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ry);
  g.addColorStop(0, col);
  g.addColorStop(0.45, col);
  g.addColorStop(1, col.replace(/[\d.]+\)$/, "0)"));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, ry, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
