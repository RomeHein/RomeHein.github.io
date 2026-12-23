/* =====================================================================
   ORIENTATION — the cube rolls over an edge so the clicked topic's face
   comes up on top. Orientation is a quaternion, slerped; each frame the
   shaders get the cube's matrix, the light and the camera in the cube's
   own frame, and a shade and a luminance for every face. What stands on
   a face is up before the cube turns to it, and stays until it is out of
   sight.
   ===================================================================== */
import { ISO, YAW, qAxis, qMat, qSlerp, mv, mtv, rx, ry } from "./math.js";
import { AT, DEPTH, VIEW, cubeLight, cubeRig, faces } from "./scene.js";
import { build, mul, steps } from "./engine/mat.js";
import { clock } from "./engine/motion.js";
import { eio, hurry, reduce, tween, view } from "./core.js";
import { cityShadow } from "./city.js";

/* target orientation for each state: the topic's face rolls up to the top */
export const HOME = [1, 0, 0, 0];
export const FACE_UP = {
  left: qAxis(0, 0, 1, 90),
  right: qAxis(0, 0, 1, -90),
  front: qAxis(1, 0, 0, 90),
  back: qAxis(1, 0, 0, -90),
  bottom: qAxis(1, 0, 0, 180), // turned right over (past the front face)
};
const FACE_N = {
  top: [0, -1, 0],
  bottom: [0, 1, 0],
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
};
/* how much a face looks at the camera: 1 at rest, 0 on edge, less when it is turned away */
const sight = (M, k) => rx(ry(mv(M, FACE_N[k]), YAW), ISO)[2] / Math.sin(-ISO);
/* and of each face: how far what stands on it is out (0…1), until when the roll shows it, what waits until it is gone */
for (const k in faces) {
  const s = sight(qMat(HOME), k),
    out = +(s > 0);
  Object.assign(faces[k], { sight: s, out, until: 0, gone: null });
  faces[k].stage.u.uStand.value.set(...FACE_N[k], out);
}
/* the light an upright face gets, away from the lamp and towards it: only the one on top is in full light. The safe,
   all bright metal, gets a little less */
const DARK = [0.29, 0.3, 0.45],
  LIT = [0.5, 0.42, 0.66],
  PAINT = [0.54, 0.6, 0.78]; // what is painted on it
/* how much a face is on top, 0…1 */
export const onTop = k => faces[k].up;
export let Q = HOME;
let turning = null,
  lift = 0, // how low the cube is, in px of the screen (the intro raises it)
  off = 0; // how high above its pads a roll has it, in px of the cube
/* the cube's frame on screen; where a part of it is: mul(cubeRig.at, part.world) */
export function applyQ(q = Q) {
  Q = q;
  const M = qMat(q);
  cubeRig.set12(
    mul(build(steps(`translate3d(${AT.cube[0]}px, ${AT.cube[1] + lift - off * 0.8165}px, ${DEPTH.cube}px) ${VIEW}`)), [
      M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2], 0, 0, 0,
    ]),
  );
  cubeLight.uCam.value.set(...mtv(M, ry(rx([0, 0, 1], -ISO), -YAW)));
  cubeLight.uLight.value.set(...mtv(M, ry([1, 0, 0], -YAW)));
  const sky = mtv(M, [0, -1, 0]);
  for (const k in faces) {
    const n = ry(mv(M, FACE_N[k]), YAW),
      up = Math.max(0, -n[1]),
      lit = Math.min(1, Math.max(0, -1.25 * n[0])) * (1 - up),
      f = faces[k],
      { u } = f.stage;
    f.sight = sight(M, k);
    f.stage.away = f.sight <= 0;
    f.d.style.opacity = +((1 - up) * (1 - lit)).toFixed(3);
    f.l.style.opacity = +lit.toFixed(3);
    f.up = up;
    u.uLum.value.set(...DARK.map((v, i) => (v + (LIT[i] - v) * lit) * (k === "bottom" ? 0.88 : 1) * (1 - up) + up));
    u.uDim.value.set(...PAINT.map(v => v + (1 - v) * up));
    if (k === "back") u.uCalm.value = 1 - up; // Maker's yellow machines and doors: only on top
    u.uUp.value.set(...sky).multiplyScalar(1 - up);
  }
  view.dirty = true;
}
/* the whole cube, `dy` lower */
export function sinkCube(dy) {
  lift = dy;
  applyQ();
}
/* is a face in view? */
export const seen = k => faces[k].sight > 0;
/* what is drawn over a face without being hidden by the cube (light: pen.js) goes out as the face turns away: 1 … 0 */
export const glance = k => Math.min(1, Math.max(0, 2 * faces[k].sight));

/* ---------------- what stands on the faces ----------------
   The tall parts of a face show past the cube's edges well before the face itself, and long after it. So a face is
   drawn from before the roll that brings it into view until after the one that takes it away. Three faces are always
   behind: at rest, nothing of them shows, what stands on them is down in the cube. It comes up behind the cube before
   it starts to turn (bring), and goes down once the face is out of sight. */
const UP = 400, // ms
  DOWN = 380;
let coming = null,
  at = 1; // where the roll is, 0…1
/* the next face to come up (null: none) */
export const bring = k => void (coming = k);
/* fn() as soon as a face is out of sight */
export const whenGone = (k, fn) => void (faces[k].gone = fn);
function standUp() {
  for (const k in faces) {
    const f = faces[k],
      s = f.stage,
      up = f.sight > 0 || f.until > at || k === coming;
    if (k === coming && f.sight <= 0 && !turning && s.unpainted()) continue; // (it is painted first: stage.js, soon)
    const o = reduce ? +up : up ? Math.min(1, f.out + clock.dt / UP) : Math.max(0, f.out - clock.dt / DOWN);
    if (o !== f.out) {
      f.out = o;
      s.u.uStand.value.w = o * o * (3 - 2 * o);
      view.dirty = true;
    }
    s.show(f.sight > 0 || o > 0);
    if (f.gone && !s.visible) {
      const fn = f.gone;
      f.gone = null;
      fn();
    }
  }
}
view.before.push(standUp);

/* During a roll only the face we leave and the face we go to keep animating; the rest (other faces, the tower, the
   background cubes) pauses. */
export const ROLL = { active: false, keep: new Set() };
function upFace(q) {
  const M = qMat(q);
  let best = "top",
    bv = -2;
  for (const k in FACE_N) {
    const v = -ry(mv(M, FACE_N[k]), YAW)[1];
    if (v > bv) {
      bv = v;
      best = k;
    }
  }
  return best;
}
/* The cube leaves its pads just before it turns, high enough for its corners to clear the board (they reach 116 px under
   it), and is set down as the turn ends. */
const HIGH = 126, // px
  LEAVE = 280, // ms: on its way up…
  TURN = 170, // …when it starts to turn
  LAND = 340, // on its way down…
  AFTER = 150; // …until this long after the turn
function raise(h) {
  off = h;
  cityShadow(0, Math.max(0, 1 - h / 420) ** 2);
}
export function rollTo(target, dur = 1400) {
  if (turning && turning.to === target) return turning.end; // it is on its way there
  if (turning) turning.stop();
  if (reduce) {
    if (off) raise(0);
    applyQ(target);
    return Promise.resolve();
  }
  // how far into the roll each face is seen for the last time
  for (const k in faces) faces[k].until = 0;
  for (let i = 1; i <= 24; i++)
    for (const k in faces) if (sight(qMat(qSlerp(Q, target, i / 24)), k) > 0) faces[k].until = i / 24;
  at = 0;
  ROLL.active = true;
  ROLL.keep = new Set([upFace(Q), upFace(target)]);
  const from = Q,
    low = off, // (it may be in the air already)
    all = TURN + dur + AFTER;
  hurry(all + 100);
  const my = (turning = tween(
    all,
    t => {
      const ms = t * all,
        up = Math.min(1, ms / LEAVE),
        down = Math.max(0, (ms - all + LAND) / LAND);
      raise((low + (HIGH - low) * up * (2 - up)) * (1 - down * down * (3 - 2 * down)));
      at = eio(Math.min(1, Math.max(0, (ms - TURN) / dur)));
      applyQ(qSlerp(from, target, at));
    },
    t => t,
  ));
  my.to = target;
  return (my.end = my.then(done => {
    if (turning === my) {
      ROLL.active = false;
      turning = null;
    }
    return done;
  }));
}
