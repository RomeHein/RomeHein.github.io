/* =====================================================================
   NAVIGATION — select() runs a topic's sequence (roll the cube back
   home, fire the wave, roll the topic's face up), as main.js does; keys,
   clicks on the modules (picked on the GPU's geometry), hover cursor.
   ===================================================================== */
import * as THREE from "three";
import { qAxis, qSlerp, eio } from "./math.js";

const FACES = ["left", "front", "right", "back"];
const HOME = [1, 0, 0, 0];
const FACE_UP = {
  left: qAxis(0, 0, 1, 90),
  right: qAxis(0, 0, 1, -90),
  front: qAxis(1, 0, 0, 90),
  back: qAxis(1, 0, 0, -90),
};

export function createNav({ cube, topics, camera, canvas }) {
  let Q = HOME,
    roll = null,
    current = null,
    seq = 0;
  const isHome = () => Math.abs(Q[0]) > 0.9999;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* the cube rolls to `to` in `dur` ms; a new roll takes over from where this one is */
  function rollTo(to, dur) {
    if (roll) roll.done();
    return new Promise(done => (roll = { from: Q, to, t0: performance.now(), dur, done }));
  }
  function tick(now) {
    if (!roll) return;
    const t = Math.min(1, (now - roll.t0) / roll.dur);
    Q = qSlerp(roll.from, roll.to, eio(t));
    cube.orient(Q);
    if (t >= 1) {
      const r = roll;
      roll = null;
      r.done();
    }
  }
  async function select(i, press = false) {
    if (i === current) return;
    current = i;
    const my = ++seq;
    cube.setActive(i);
    if (!isHome()) {
      await rollTo(HOME, 900);
      if (my !== seq) return;
    }
    cube.wave(i >= 0 ? topics[i].color : "#63c6dc", i >= 0 ? ["top", FACES[i]] : ["top", "front", "left"]);
    if (i < 0) return;
    await sleep(650);
    if (my !== seq) return;
    await rollTo(FACE_UP[FACES[i]], 1400);
  }

  addEventListener("keydown", e => {
    if (/^[1-4]$/.test(e.key)) select(+e.key - 1, true);
    else if (e.key === "ArrowRight") select(((current ?? -1) + 1) % 4, true);
    else if (e.key === "ArrowLeft") select(((current ?? 0) + 3) % 4, true);
    else if (e.key === "Escape") select(-1);
  });
  // a part under the pointer: its action (a module's index, 4 the core chip), or -1
  const ray = new THREE.Raycaster(),
    ndc = new THREE.Vector2();
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(ndc, camera);
    for (const h of ray.intersectObjects(cube.pickables, false)) {
      const a = cube.actionOf(h.object, h.instanceId);
      if (a !== null) return a;
    }
    return -1;
  }
  canvas.addEventListener("pointermove", e => (canvas.style.cursor = pick(e) >= 0 ? "pointer" : ""));
  canvas.addEventListener("click", e => {
    const a = pick(e);
    if (a >= 0) select(a === 4 ? -1 : a, true);
  });
  return { select, tick, rolling: () => !!roll, orientation: () => Q };
}
