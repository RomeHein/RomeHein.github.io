/* =====================================================================
   THREE.JS BUILD — boot: the scene tools/extract.mjs wrote (data/), drawn
   in three layers (background and tower, the cube, the front cubes), then
   a glow pass; the loop; the 1440×900 world fitted to the window like
   main.js does. Everything is written in the CSS's own coordinates (x
   right, y down, z towards the viewer, CSS pixels): one flip turns them
   into three.js's.
   Frames are drawn at the display's rate while the cube rolls or a wave
   runs, at 60 fps for the slow ambient motion (?fps=N to change that).
   ?bloom=1 adds a full-screen glow pass (the CSS has none: to measure what
   such an effect costs).
   ===================================================================== */
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { SHARED } from "./glsl.js";
import { buildCube } from "./cube.js";
import { buildBackdrop } from "./backdrop.js";
import { createNav } from "./nav.js";

THREE.ColorManagement.enabled = false; // colours stay the CSS's sRGB values, blended like the browser does
const params = new URLSearchParams(location.search);

const data = await (await fetch("data/scene.json")).json();
const loader = new THREE.TextureLoader();
const texture = file =>
  loader.loadAsync("data/" + file).then(t => {
    t.flipY = false; // rows top down, like the atlas slots
    t.premultiplyAlpha = true; // filtered premultiplied: no dark fringes
    t.generateMipmaps = false;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    return t;
  });
const [pages, tower, tubesOff, bgBack, bgFront] = await Promise.all([
  Promise.all(data.atlas.map(p => texture(p.file).then(tex => ({ ...p, tex })))),
  texture(data.tower.on.file),
  texture(data.tower.off.file),
  texture(data.bg.back.file),
  texture(data.bg.front.file),
]);

/* ---------------- renderer, camera, layers ---------------- */
const bloomOn = params.get("bloom") === "1",
  ambientFps = +params.get("fps") || 60,
  offscreen = bloomOn || params.get("aa") === "rt"; // multisampled offscreen target, then one copy to the canvas
const renderer = new THREE.WebGLRenderer({ antialias: !offscreen, powerPreference: "high-performance" });
renderer.autoClear = false;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // no conversion on the way out either
document.body.appendChild(renderer.domElement);
const camera = new THREE.OrthographicCamera(0, 1440, 0, -900, 1, 10000);
camera.position.z = 5000;
const flipped = () => {
  const g = new THREE.Group();
  g.matrixAutoUpdate = false;
  g.matrix.makeScale(1, -1, 1); // CSS y down → three.js y up
  return g;
};
const scenes = [new THREE.Scene(), new THREE.Scene(), new THREE.Scene()],
  roots = scenes.map(s => s.add(flipped()).children[0]);
const cube = buildCube(data, pages),
  backdrop = buildBackdrop(data, { tower, tubesOff, bgBack, bgFront });
roots[0].add(backdrop.back);
roots[1].add(cube.group);
roots[2].add(backdrop.front);
cube.orient([1, 0, 0, 0]);

// the layers drawn in order, straight into the (multisampled) canvas; with the glow, through an offscreen chain
let composer = null;
if (offscreen) {
  const type = bloomOn ? THREE.HalfFloatType : THREE.UnsignedByteType;
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type, samples: 4 }));
  scenes.forEach((s, i) => {
    const p = new RenderPass(s, camera);
    p.clear = i === 0;
    composer.addPass(p);
  });
  if (bloomOn) composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.35, 0.72));
  composer.addPass(new OutputPass());
}
window.__draws = 0; // frames actually drawn (the measuring scripts read it)
function draw() {
  window.__draws++;
  if (composer) return composer.render();
  renderer.clear();
  for (const s of scenes) renderer.render(s, camera);
}

/* ---------------- fit the 1440×900 composition ---------------- */
function fit() {
  const W = innerWidth,
    H = innerHeight,
    dpr = Math.min(2, devicePixelRatio || 1),
    s = Math.min(W / 1440, H / 900),
    tx = (W - 1440 * s) / 2,
    ty = (H - 900 * s) / 2;
  Object.assign(camera, { left: -tx / s, right: (W - tx) / s, top: ty / s, bottom: -(H - ty) / s });
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H);
  if (composer) {
    composer.setPixelRatio(dpr);
    composer.setSize(W, H);
  }
  SHARED.uView.value.set(dpr, H, tx, ty);
  SHARED.uScale.value = s;
  SHARED.uViewW.value = W;
}
addEventListener("resize", fit);
fit();

/* ---------------- navigation, loop ---------------- */
const nav = createNav({ cube, topics: data.topics, camera, canvas: renderer.domElement });
window.select = nav.select; // as on the DOM site (the measuring scripts drive it)
let drawn = 0;
function frame(now) {
  requestAnimationFrame(frame);
  SHARED.uTime.value = now / 1000;
  nav.tick(now);
  backdrop.tick(now, nav.rolling());
  if (!nav.rolling() && !cube.waving(now) && now - drawn < 1000 / ambientFps - 2) return;
  drawn = now;
  draw();
}
requestAnimationFrame(frame);
