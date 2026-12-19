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

/* the rules of every part, in cascade order */
const SHEETS = ["base", "board", "ai", "mobile", "maker", "software", "scene", "tower"];
await Promise.all(SHEETS.map(n => fetch(new URL(`../css/parts/${n}.css`, import.meta.url)).then(r => (r.ok ? r.text() : "")))).then(l => l.forEach(addSheet));

/* ---------------- the tree ---------------- */
export const html = new Part("html"),
  body = div("", html, null, "body"),
  world = div("world", body),
  tower = div("rig tower", div("cam tower-cam", world)),
  cube = div("rig cube", div("cam cube-cam", world));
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
export const towerRig = rig(),
  glassRig = rig(),
  cubeRig = rig(),
  backRig = rig(),
  wordsRig = rig(),
  frontRig = rig();
const nowhere = [9, 10]; // no fade
/* light and camera, in the frame of what they light; what fades out (view.js) */
const lights = fade => ({
  uLight: { value: new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2) },
  uCam: { value: new THREE.Vector3(-0.57735, -0.57735, 0.57735) },
  uFade: { value: new THREE.Vector2(...fade) },
});
export const towerLight = lights(nowhere),
  cubeLight = lights([0.62, 0.93]);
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
export const glassStage = at("glass", overlay, lights(nowhere), glassRig, { order: 2, room: 1024 });

/* the cube: a stage per face, holding the wall (.cf) and what is built on it */
const GROUP = { front: "aigroup", left: "mobgroup", back: "makgroup", right: "swgroup" };
export const FACE_KEYS = ["bottom", "front", "right", "back", "left", "top"];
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
FACE_KEYS.forEach((k, i) => (faces[k].stage = at(k, faces[k].wrap, cubeLight, cubeRig, { order: 3 + i, room: k === "bottom" ? 512 : undefined })));
export const board = faces.top.wall,
  aiGroup = faces.front.group,
  mobGroup = faces.left.group,
  makGroup = faces.back.group,
  swGroup = faces.right.group;

/* lettering that floats over the cube with the holograms (kit.js: caption), in the world's own frame */
export const words = div("words", world);
at("words", words, lights(nowhere), wordsRig, { order: 9.47, room: 1024 });

/* the cubes around: behind everything, and one in front */
export const bgBack = div("bg-cubes back", world),
  bgFront = div("bg-cubes front", world);
export const backStage = at("back", bgBack, lights([0.55, 0.92]), backRig, { order: 0, room: 1024 }),
  frontStage = at("front", bgFront, lights(nowhere), frontRig, { order: 20, room: 512 });
