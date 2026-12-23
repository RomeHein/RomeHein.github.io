/* =====================================================================
   VIEW — the window on the scene: the renderer, the camera (it never
   moves: orthographic, straight on), the 1440×900 world fitted to the
   window, and the loop. Everything is written in the CSS's coordinates
   (x right, y down, z towards the viewer, CSS pixels): one flip turns
   them into three.js's.
   The scene is drawn when something changed, at the display's rate while
   the cube rolls or somebody plays, at 60 fps for the slow ambient motion.
   ===================================================================== */
import * as THREE from "three";
import { PAGE, SHARED } from "./shaders.js";
import { clock, tick } from "./motion.js";
import { flush, stages } from "./stage.js";

THREE.ColorManagement.enabled = false; // colours stay the CSS's sRGB values, blended like the browser does

export const view = {
  renderer: null, // (null as well when the browser has no WebGL: everything goes on, undrawn)
  canvas: null,
  scene: new THREE.Scene(),
  root: new THREE.Group(), // the world, in the CSS's axes
  camera: new THREE.OrthographicCamera(0, 1440, 0, -900, 1, 5000),
  s: 1, // the world's scale and place in the canvas (CSS px)
  tx: 0,
  ty: 0,
  w: 1440,
  h: 900,
  dpr: 1,
  dirty: true, // draw the next frame whatever happens
  fast: 0, // until when (ms) every frame of the display is wanted
  draws: 0, // frames drawn so far (tools/ reads it)
  under: null, // what is drawn first, with a depth of its own: fn(renderer) (city.js)
  before: [], // called every frame, before the parts are updated: fn(now)
  sheets: [], // pens that draw apart first (pen.js)
  after: [], // called once a frame is drawn
};
view.root.matrixAutoUpdate = false;
view.root.matrix.makeScale(1, -1, 1);
view.scene.add(view.root);
view.camera.position.z = 2500;

/* the canvas, in `parent`. False: this browser has no WebGL */
export function createView(parent) {
  let r;
  try {
    r = view.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch {
    view.canvas = document.createElement("canvas");
    return false;
  }
  r.autoClear = false;
  r.outputColorSpace = THREE.LinearSRGBColorSpace; // no conversion on the way out either
  view.canvas = r.domElement;
  view.canvas.setAttribute("aria-hidden", "true"); // the panel says it all
  parent.appendChild(view.canvas);
  // the GPU may lose its memory (sleep, driver update): paint everything again
  view.canvas.addEventListener("webglcontextlost", e => e.preventDefault());
  view.canvas.addEventListener("webglcontextrestored", () => {
    for (const s of stages) s.repaint();
    view.dirty = true;
  });
  return true;
}
/* the page's background: one triangle over the whole view */
export function background(what = "pageBg()") {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...SHARED, uDeep: { value: new THREE.Vector4() } },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `${PAGE} void main() { gl_FragColor = vec4(${what}, 1.0); }`,
      depthTest: false,
      depthWrite: false,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = -100;
  return m;
}
/* a rigid group of the scene, its matrix given as 12 numbers (mat.js) */
export function rig(parent = view.root) {
  const g = new THREE.Group();
  g.matrixAutoUpdate = false;
  g.set12 = m => {
    g.matrix.set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1);
    g.at = m;
    g.matrixWorldNeedsUpdate = true;
    view.dirty = true;
  };
  g.set12([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  parent.add(g);
  return g;
}
let sized = "";
/* the canvas's size, and the world's scale and place in it */
export function fit({ w, h, s, tx, ty, page = w }) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  Object.assign(view, { w, h, s, tx, ty, dpr });
  Object.assign(view.camera, { left: -tx / s, right: (w - tx) / s, top: ty / s, bottom: -(h - ty) / s });
  if (!view.renderer) return;
  view.camera.updateProjectionMatrix();
  // (a new size empties the canvas: only when it is one)
  const size = `${w} ${h} ${dpr}`;
  if (sized !== size) {
    sized = size;
    view.renderer.setPixelRatio(dpr);
    view.renderer.setSize(w, h);
  }
  SHARED.uView.value.set(dpr, h, tx, ty);
  SHARED.uScale.value = s;
  SHARED.uPage.value.x = page;
  view.dirty = true;
}
/* pixels per CSS pixel the surfaces are painted at: what the screen shows, in half steps */
export const sharpness = () => Math.min(3, Math.max(1, Math.ceil(view.s * view.dpr * 2) / 2));
/* every frame of the display is wanted for the next `ms` */
export const hurry = ms => (view.fast = Math.max(view.fast, performance.now() + ms));

/* ---------------- the loop ---------------- */
const SLOW = 1000 / 60 - 2;
let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now > view.fast && now - last < SLOW) return;
  last = now;
  step(now);
}
function step(now) {
  tick(now);
  for (const fn of view.before) fn(now);
  if (!view.renderer) return;
  if (flush(view.renderer, now > view.fast ? 4 : 2)) view.dirty = true;
  if (!view.dirty) return;
  view.dirty = false;
  SHARED.uTime.value = now / 1000;
  for (const p of view.sheets) p.paint(view.renderer);
  view.renderer.clear();
  if (view.under) view.under(view.renderer);
  view.renderer.render(view.scene, view.camera);
  view.draws++;
  for (const fn of view.after) fn(now);
}
export function run() {
  clock.now = performance.now();
  requestAnimationFrame(frame);
}
