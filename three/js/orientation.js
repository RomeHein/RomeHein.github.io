/* =====================================================================
   ORIENTATION — the cube rolls over an edge so the clicked topic's face
   comes up on top. Orientation is a quaternion, slerped; each frame the
   shaders get the cube's matrix, the light and the camera in the cube's
   own frame, and a shade and a luminance for every face.
   ===================================================================== */
import { D2R, ISO, YAW, qAxis, qMat, qSlerp, mv, mtv, rx, ry } from "./math.js";
import { AT, DEPTH, VIEW, cubeLight, cubeRig, faces } from "./scene.js";
import { build, mul, steps } from "./engine/mat.js";
import { eio, hurry, reduce, tween, view } from "./core.js";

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
export let Q = HOME;
let turning = null,
  lift = 0; // how low the cube still is (the intro raises it)
/* the cube's frame on screen; where a part of it is: mul(cubeRig.at, part.world) */
export function applyQ(q = Q) {
  Q = q;
  const M = qMat(q);
  cubeRig.set12(
    mul(build(steps(`translate3d(${AT.cube[0]}px, ${AT.cube[1] + lift}px, ${DEPTH.cube}px) ${VIEW}`)), [
      M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2], 0, 0, 0,
    ]),
  );
  cubeLight.uCam.value.set(...mtv(M, ry(rx([0, 0, 1], -ISO), -YAW)));
  cubeLight.uLight.value.set(...mtv(M, ry([1, 0, 0], -YAW)));
  for (const k in faces) {
    const n = ry(mv(M, FACE_N[k]), YAW),
      up = Math.max(0, -n[1]),
      lit = Math.min(1, Math.max(0, -1.25 * n[0])) * (1 - up),
      f = faces[k],
      lum = Math.min(1, 0.42 + 0.58 * up + 0.38 * lit);
    // three faces always point away from the camera: they are neither updated nor drawn
    f.stage.show(rx(n, ISO)[2] > -0.02);
    f.d.style.opacity = +((1 - up) * (1 - lit)).toFixed(3);
    f.l.style.opacity = +lit.toFixed(3);
    f.stage.u.uLum.value = lum < 0.985 ? lum : 1;
  }
  view.dirty = true;
}
/* the whole cube, `dy` lower */
export function sinkCube(dy) {
  lift = dy;
  applyQ();
}
/* where a face stands: is it seen at all? */
export const seen = k => faces[k].stage.visible;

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
export function rollTo(target, dur = 1400) {
  if (turning) turning.stop();
  if (reduce) {
    applyQ(target);
    return Promise.resolve();
  }
  ROLL.active = true;
  ROLL.keep = new Set([upFace(Q), upFace(target)]);
  hurry(dur + 100);
  const from = Q,
    my = (turning = tween(dur, t => applyQ(qSlerp(from, target, t)), eio));
  return my.then(done => {
    if (turning === my) ROLL.active = false;
    return done;
  });
}
export const D = D2R;
