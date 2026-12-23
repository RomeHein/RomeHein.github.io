/* =====================================================================
   SCENE — the tree everything hangs from, as the page's markup had it:
   the tower and the cube, one stage per face, the background cubes. The
   parts around the stages (world, tower, cube) are never drawn: they carry
   the names and custom properties the rules look at.
   ===================================================================== */
import * as THREE from "three";
import { Part, div } from "./engine/part.js";
import { ground, Stage } from "./engine/stage.js";
import { rig, sharpness } from "./engine/view.js";
import { build, steps } from "./engine/mat.js";
import { addSheet } from "./engine/style.js";
import { ISO, D2R } from "./math.js";

/* the rules of every part, in cascade order (index.html fetches them) */
(await Promise.all(PART_STYLES)).forEach(addSheet);

/* ---------------- the tree ---------------- */
export const html = new Part("html");
const world = div("world", div("", html, null, "body")),
  cams = ["tower", "cube"].map(n => div(`cam ${n}-cam`, world)),
  cube = div("rig cube", cams[1]);
export const tower = div("rig tower", cams[0]);
world.setAttribute("id", "world");
tower.setAttribute("id", "tower");
cube.setAttribute("id", "cube");
html.join(ground);

/* ---------------- where things stand ---------------- */
/* depths that keep the layers apart (nothing shows them: the camera looks straight on) */
export const DEPTH = { back: -2400, tower: -1500, glass: -850, cube: 0, words: 1700, front: 2300 };
export const AT = { tower: [175, 625], cube: [600, 634] };
const m = str => build(steps(str));
export const VIEW = `rotateX(${ISO / D2R}deg) rotateY(45deg)`;
export const cubeRig = rig();
const towerRig = rig(),
  glassRig = rig(),
  backRig = rig(),
  wordsRig = rig(),
  frontRig = rig();
/* light and camera, in the frame of what they light; what goes down into the mist */
const lights = (deep = [0, 0, 0, 0]) => ({
  uLight: { value: new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2) },
  uCam: { value: new THREE.Vector3(-0.57735, -0.57735, 0.57735) },
  uDeep: { value: new THREE.Vector4(...deep) },
});
// the tower and the cube go down into the mist: from how deep, to how deep (shaders.js, sunk)
const towerLight = lights([AT.tower[1], DEPTH.tower, -130, 110]);
export const cubeLight = lights([AT.cube[1], DEPTH.cube, 40, 240]);
/* the tower and what goes with it, `dy` lower (the intro raises it) */
export function placeTower(dy = 0) {
  towerRig.set12(m(`translate3d(${AT.tower[0]}px, ${AT.tower[1] + dy}px, ${DEPTH.tower}px) ${VIEW}`));
  glassRig.set12(m(`translate3d(0, ${dy}px, ${DEPTH.glass}px)`));
}
placeTower();
backRig.set12(m(`translateZ(${DEPTH.back}px)`));
wordsRig.set12(m(`translateZ(${DEPTH.words}px)`));
frontRig.set12(m(`translateZ(${DEPTH.front}px)`));

/* ---------------- stages ---------------- */
const at = (name, root, light, r, o) => new Stage(name, root, light, r, { k: sharpness(), ...o });
/* the tower: its frame is the stage's (its rig turns it) */
tower.set("transform", "none");
export const towerLeft = div("face side f-left", tower),
  towerFront = div("face side f-front", tower),
  towerTop = div("face top", tower),
  overlay = div("nx-overlay", world);
export const towerStage = at("tower", tower, towerLight, towerRig, { order: 1 });
export const glassStage = at("glass", overlay, lights(), glassRig, { order: 2, room: 1024 });

/* the cube: a stage per face, holding the wall (.cf) and what is built on it */
const GROUP = { front: "aigroup", left: "mobgroup", back: "makgroup", right: "swgroup", bottom: "vaultgroup" };
const FACE_KEYS = ["bottom", "front", "right", "back", "left", "top"];
export const faces = {}; // name → { wall, group, stage, d, l: its two shades }
for (const k of FACE_KEYS) {
  const wrap = div("wrap", cube),
    side = k === "top" || k === "bottom" ? k : `side f-${k}`,
    wall = div(`face cf ${side}`, wrap);
  wall.setAttribute("data-face", k);
  const d = div("shade d", wall),
    l = div("shade l", wall),
    group = GROUP[k] ? div(GROUP[k], wrap) : null;
  faces[k] = { wall, group, wrap, d, l };
}
faces.top.wall.setAttribute("id", "board");
FACE_KEYS.forEach((k, i) => (faces[k].stage = at(k, faces[k].wrap, cubeLight, cubeRig, { order: 3 + i })));
export const board = faces.top.wall,
  aiGroup = faces.front.group;

/* lettering that floats over the cube with the holograms (kit.js: caption), in the world's own frame */
export const words = div("words", world);
at("words", words, lights(), wordsRig, { order: 9.47, room: 1024 });

/* the cubes around: behind everything, and one in front */
export const bgBack = div("bg-cubes back", world),
  bgFront = div("bg-cubes front", world);
at("back", bgBack, lights(), backRig, { order: 0, room: 1024 });
at("front", bgFront, lights(), frontRig, { order: 20, room: 1024 });

/* what stands on those columns (faces/rabbits.js), in a frame turned like the tower's: behind it, or in front of all */
export const perch = {};
for (const [k, z, order] of [
  ["back", -2000, 0.5],
  ["front", 2400, 21],
]) {
  const r = rig();
  r.set12(m(`translateZ(${z}px) ${VIEW}`));
  perch[k] = div("perch", world);
  at("perch " + k, perch[k], lights(), r, { order, room: 512 });
}
