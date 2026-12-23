/* =====================================================================
   CITY — what the cube stands in: far below, a circuit board as large as
   the view, its chips standing like buildings, light running along its
   copper. It is drawn first, in one go, with a depth of its own. The
   cube, the tower and the columns stand on it, soldered like chips.
   Its light has the colour of the open face.
   The board is one square tile, repeated: its copper goes on across the
   edges.
   ===================================================================== */
import * as THREE from "three";
import { eio, reduce, tween, view } from "./core.js";
import { AT, TOWER, VIEW, towerStage } from "./scene.js";
import { BGC } from "./background.js";
import { background, rig } from "./engine/view.js";
import { PAGE, SHARED, OVER } from "./engine/shaders.js";
import { build, steps } from "./engine/mat.js";

const FLOOR = 280, // the cube stands on it: how far under the cube's middle
  N = 64, // the tile: cells…
  G = 16, // …and px per cell
  T = N * G,
  PULSES = 46,
  TAIL = 12; // pieces of a pulse
export const UNDER = 90; // small screens: px of the view that are under the panel (panel.css)
const DIRS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
/* where a place on the ground shows, in the 1440×900 world */
const onScreen = (x, z) => [AT.cube[0] + (x + z) * 0.7071, AT.cube[1] + FLOOR * 0.8165 + (z - x) * 0.4082];
/* …and what stands at a place of the screen: the other way round */
const onGround = (sx, sy) => {
  const sum = (sx - AT.cube[0]) / 0.7071,
    gap = (sy - AT.cube[1] - FLOOR * 0.8165) / 0.4082;
  return [(sum - gap) / 2, (sum + gap) / 2];
};
/* what stands on the board: the middle of its foot, half its side, how much of its shadow is there (the intro). First
   the cube, then the tower, then the columns in their order */
const STANDS = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -1, 0)),
  WAVE = { value: 0 }, // how far the wave of the cube's landing is, 0…1 (of REACH)
  RISE = { value: 1e6 }, // ms since it landed: the buildings come up as the wave passes
  REACH = 2300, // px
  SPREAD = 1700, // ms
  MARGIN = 30; // px kept clear around each
const CITY = { routes: [], chips: [], tiles: [], pulses: [], mesh: null };

/* ---------------- the plan: chips on the grid, copper around them ---------------- */
function plan() {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    int = (a, b) => a + Math.floor(rnd() * (b - a + 1)),
    used = new Uint8Array(N * N),
    at = (x, z) => (((z % N) + N) % N) * N + (((x % N) + N) % N);
  const free = (x, z, w, d) => {
    for (let i = -1; i <= w; i++) for (let j = -1; j <= d; j++) if (used[at(x + i, z + j)]) return false;
    return true;
  };
  // kind: 0 a flat chip, 1 a tower with lit windows, 2 a heat sink
  const put = (kind, w, d, h) => {
    for (let n = 0; n < 60; n++) {
      const x = int(0, N - 1),
        z = int(0, N - 1);
      if (!free(x, z, w, d)) continue;
      for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) used[at(x + i, z + j)] = 1;
      CITY.chips.push({ kind, x, z, w, d, h, seed: rnd() });
      return;
    }
  };
  for (let i = 0; i < 9; i++) put(0, int(5, 8), int(5, 8), int(9, 15));
  for (let i = 0; i < 7; i++) put(2, int(4, 6), int(4, 6), int(22, 40));
  for (let i = 0; i < 46; i++) put(1, int(2, 4), int(2, 4), int(26, 80) + (rnd() < 0.25 ? 60 : 0));
  for (let i = 0; i < 40; i++) put(0, int(1, 3), int(1, 2), int(5, 12));
  // copper: buses of a few lines side by side, turning by 45°, until something is in the way
  for (let n = 0; n < 420; n++) {
    let d = 2 * int(0, 3);
    const lines = int(1, 4),
      side = DIRS[(d + 2) % 8],
      x0 = int(0, N - 1),
      z0 = int(0, N - 1),
      turns = [],
      long = int(6, 30);
    for (let i = 0; i < long; i++) {
      if (i > 2 && rnd() < 0.16) d = (d + (rnd() < 0.5 ? 1 : 7)) % 8;
      turns.push(d);
    }
    for (let l = 0; l < lines; l++) {
      let x = x0 + side[0] * l,
        z = z0 + side[1] * l;
      if (used[at(x, z)]) continue;
      const pts = [[x, z]],
        mine = [at(x, z)];
      for (const t of turns) {
        const [dx, dz] = DIRS[t];
        if (used[at(x + dx, z + dz)] || (dx && dz && used[at(x + dx, z)] && used[at(x, z + dz)])) break;
        x += dx;
        z += dz;
        pts.push([x, z]);
        mine.push(at(x, z));
      }
      if (pts.length < 4) continue;
      mine.forEach(k => (used[k] = 1));
      CITY.routes.push(pts.map(p => p.map(v => (v + 0.5) * G)));
    }
  }
}
/* the tile's picture. Red: the board's own relief; green: copper; blue: what shines */
function paint() {
  const K = 2,
    c = document.createElement("canvas"),
    g = c.getContext("2d");
  c.width = c.height = T * K;
  g.scale(K, K);
  g.fillStyle = "#400000";
  g.fillRect(0, 0, T, T);
  g.globalCompositeOperation = "lighter";
  g.lineJoin = g.lineCap = "round";
  // what crosses an edge of the tile is drawn on its other side too
  const around = (x0, z0, x1, z1, fn) => {
    for (const dx of [-T, 0, T])
      for (const dz of [-T, 0, T]) {
        if (x1 + dx < 0 || x0 + dx > T || z1 + dz < 0 || z0 + dz > T) continue;
        g.save();
        g.translate(dx, dz);
        fn();
        g.restore();
      }
  };
  const ring = ([x, z]) => {
    g.beginPath();
    g.arc(x, z, 3.6, 0, 7);
    g.stroke();
  };
  for (const pts of CITY.routes) {
    const xs = pts.map(p => p[0]),
      zs = pts.map(p => p[1]);
    around(Math.min(...xs) - 8, Math.min(...zs) - 8, Math.max(...xs) + 8, Math.max(...zs) + 8, () => {
      g.strokeStyle = "#00c800";
      g.lineWidth = 2.6;
      g.beginPath();
      pts.forEach(p => g.lineTo(...p));
      g.stroke();
      g.lineWidth = 2;
      ring(pts[0]);
      ring(pts[pts.length - 1]);
      g.fillStyle = "#0000b0";
      g.beginPath();
      g.arc(...pts[pts.length - 1], 1.7, 0, 7);
      g.fill();
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.flipY = false;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/* ---------------- drawing ---------------- */
/* how the city is lit, and how it goes away in the distance; p: a place in the cube's upright frame */
const AIR = /* glsl */ `
${PAGE}
uniform vec4 uStands[6];
uniform float uWave;
varying vec3 vP;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float rect(vec2 p, vec2 half_) { vec2 q = abs(p) - half_; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
// the light left by what stands there: dark at its foot, and its shadow away from the light, to the right
float shade() {
  float left = 1.0, up = ${FLOOR}.0 - vP.y;
  for (int i = 0; i < 6; i++) {
    vec4 s = uStands[i];
    if (s.z < 0.0) continue;
    vec2 p = vP.xz - s.xy;
    float reach = max(260.0 * s.w - up, 40.0), foot = exp(-max(rect(p, vec2(s.z)), 0.0) / 20.0) * exp(-up / 30.0),
      thrown = (1.0 - smoothstep(-8.0, 12.0, rect(p - vec2(0.5 * reach, 0.0), vec2(s.z + 0.5 * reach, s.z)))) * (1.0 - smoothstep(0.0, reach, p.x - s.z));
    left *= 1.0 - s.w * max(0.72 * foot, 0.6 * thrown);
  }
  return left;
}
float around() { return length(vP.xz); }
float power() { return smoothstep(0.0, 260.0, uPower * 2400.0 - around()); }
// the wave that runs through the board when the cube lands
float wave() { float d = around() - uWave * ${REACH}.0; return uWave <= 0.0 ? 0.0 : exp(-d * d / (d > 0.0 ? 900.0 : 26000.0)) * (1.0 - uWave); }
float pool() { float d = around() / 760.0; return exp(-d * d); }
vec3 air(vec3 c) {
  vec2 w = worldPx();
  return mix(c, pageBg(), smoothstep(620.0, -60.0, w.y) * 0.62);
}`;
/* how far out of the board a building is: 0 under it, 1 in place, a little more on its way (at: its place, seed: its own
   0…1). The wave slows down as it goes: cityWave */
const RISEN = /* glsl */ `
uniform float uRise;
float risen(vec2 at, float seed) {
  float reached = ${SPREAD}.0 * (1.0 - sqrt(max(0.0, 1.0 - length(at) / ${REACH}.0)));
  float t = clamp((uRise - reached - 90.0 * seed) / 520.0, 0.0, 1.0) - 1.0;
  return 1.0 + 2.9 * t * t * t + 1.9 * t * t;
}`;
const uniforms = u => ({ ...SHARED, uStands: { value: STANDS }, uWave: WAVE, uRise: RISE, ...u });
function ground(map) {
  const g = new THREE.PlaneGeometry(1, 1),
    m = new THREE.ShaderMaterial({
      uniforms: uniforms({ uMap: { value: map } }),
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() {
          vP = vec3(position.x * 7000.0, ${FLOOR}.0, position.y * 7000.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${AIR}
        uniform sampler2D uMap;
        void main() {
          vec3 t = texture2D(uMap, vP.xz / ${T}.0).rgb;
          float on = power(), p = pool() * on, pad = 0.0, ink = 0.0;
          // around each foot: bare board, a row of pads, an outline in white ink
          for (int i = 0; i < 6; i++) {
            vec4 s = uStands[i];
            if (s.z < 0.0) continue;
            vec2 q = vP.xz - s.xy, a = abs(q);
            float d = rect(q, vec2(s.z)), along = a.x > a.y ? q.y : q.x, w = 1.2 / (uView.x * uScale);
            if (d > ${MARGIN + 2}.0) continue;
            t = mix(t, vec3(0.3, 0.0, 0.0), 1.0 - smoothstep(${MARGIN}.0 - 1.0, ${MARGIN}.0, d));
            pad = max(pad, (1.0 - smoothstep(5.0 - w, 5.0 + w, abs(mod(along, 22.0) - 11.0))) * (1.0 - smoothstep(15.0 - w, 15.0 + w, d)) * smoothstep(-14.0 - w, -14.0 + w, d) * step(abs(along), s.z - 8.0));
            pad = max(pad, 0.3 * (1.0 - smoothstep(-0.3 * s.z - w, -0.3 * s.z + w, d))); // (under it, seen while the cube turns)
            ink = max(ink, 1.0 - smoothstep(0.8, 0.8 + w, abs(d - 22.0)));
          }
          vec3 c = vec3(0.06, 0.065, 0.3) * (0.45 + 2.2 * t.r) * (0.75 + 0.9 * p);
          c = mix(c, vec3(0.2, 0.21, 0.58) * (0.7 + 0.5 * p) + uGlow * 0.42 * p, t.g * (0.6 + 0.4 * on));
          c += (uGlow * 0.8 + 0.15) * t.b * on * (0.6 + 1.2 * p);
          c += (uGlow * 0.9 + 0.1) * wave() * (0.1 + 1.1 * t.g + t.b);
          c = mix(c, vec3(0.36, 0.33, 0.72) + uGlow * 0.3 * p, pad * 0.9);
          c = mix(c, vec3(0.6, 0.62, 0.95), ink * 0.35);
          gl_FragColor = vec4(air(c * shade()), 1.0);
        }`,
      side: THREE.DoubleSide,
    });
  return new THREE.Mesh(g, m);
}
/* small screens: the view ends under the panel; on both sides of it, its last pixels fade into the page */
function foot() {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: uniforms(),
      vertexShader: "void main() { gl_Position = vec4(position.x, position.y < 0.0 ? -1.0 : -0.4, 0.0, 1.0); }",
      fragmentShader: `${PAGE} void main() { float a = smoothstep(${UNDER}.0, 20.0, gl_FragCoord.y / uView.x); gl_FragColor = vec4(pageBg() * a, a); }`,
      depthTest: false,
      depthWrite: false,
      ...OVER,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 400;
  view.before.push(() => {
    m.visible = innerWidth <= 1100;
    STANDS[1].z = towerStage.visible ? TOWER.half : -1; // (they do without the tower)
  });
  return m;
}
/* is a chip in the way of what stands there: on its place, or in front of it and tall enough to show over it? (Everything
   that stands there is drawn over the city.) h px up is, on screen, h px further right and back on the board */
function hides(v, x, z, { w, d, h }) {
  const over = (up, room) => Math.abs(x + up - v.x) < v.z + room + (w * G) / 2 && Math.abs(z - up - v.y) < v.z + room + (d * G) / 2;
  if (over(0, MARGIN)) return true;
  for (let up = 0; up <= h; up += 8) if (over(up, 0)) return true;
  return false;
}
function buildings() {
  const g = new THREE.InstancedBufferGeometry(),
    b = new THREE.BoxGeometry(1, 1, 1),
    where = [],
    size = [];
  g.index = b.index;
  g.setAttribute("position", b.attributes.position);
  g.setAttribute("normal", b.attributes.normal);
  for (const [tx, tz] of CITY.tiles)
    for (const c of CITY.chips) {
      const x = tx * T + (c.x + c.w / 2) * G,
        z = tz * T + (c.z + c.d / 2) * G;
      if (STANDS.some(v => hides(v, x, z, c))) continue;
      where.push(x, z, c.kind, c.seed);
      size.push(c.w * G - 6, c.h, c.d * G - 6);
    }
  g.setAttribute("iAt", new THREE.InstancedBufferAttribute(new Float32Array(where), 4));
  g.setAttribute("iSize", new THREE.InstancedBufferAttribute(new Float32Array(size), 3));
  g.instanceCount = where.length / 4;
  const m = new THREE.ShaderMaterial({
    uniforms: uniforms(),
    vertexShader: /* glsl */ `
      attribute vec4 iAt;
      attribute vec3 iSize;
      ${RISEN}
      varying vec3 vP;
      varying vec2 vF; // on the face, in px
      flat varying vec3 vN, vS;
      flat varying vec2 vK;
      void main() {
        vec3 q = position * iSize;
        float r = risen(iAt.xy, iAt.w);
        vP = vec3(iAt.x, ${FLOOR}.0 - 0.5 * iSize.y, iAt.y) + q;
        vP.y += (iSize.y + 2.0) * (1.0 - min(r, 1.0)) - max(r - 1.0, 0.0) * iSize.y * (0.5 - position.y); // (it stretches: no gap under it)
        vN = normal;
        vS = iSize;
        vK = iAt.zw;
        vF = abs(normal.y) > 0.5 ? q.xz : vec2(abs(normal.x) > 0.5 ? q.z : q.x, q.y + 0.5 * iSize.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${AIR}
      varying vec2 vF;
      flat varying vec3 vN, vS;
      flat varying vec2 vK;
      void main() {
        float on = power(), p = pool() * on;
        vec3 c;
        if (abs(vN.y) > 0.5) { // its top: an edge that catches the light, fins on a heat sink
          vec2 e = 0.5 * vS.xz - abs(vF);
          float edge = 1.0 - smoothstep(1.2, 2.4, min(e.x, e.y));
          c = vec3(0.115, 0.125, 0.4);
          if (vK.x > 1.5) c *= 0.6 + 0.75 * smoothstep(0.35, 0.5, abs(fract(vF.x / 9.0) - 0.5) * 1.6);
          else if (vK.x < 0.5) c = mix(c * 0.62, vec3(0.2, 0.22, 0.6), 1.0 - smoothstep(1.6, 2.8, length(vF + 0.5 * vS.xz - 8.0)));
          c += (vec3(0.1, 0.1, 0.24) + uGlow * 0.12 * on) * edge;
        } else { // its sides: violet to the left, night blue to the right, like the cube's
          bool left = vN.x < -0.5;
          float down = vF.y / vS.y;
          c = left ? mix(vec3(0.25, 0.14, 0.52), vec3(0.14, 0.07, 0.36), down) : mix(vec3(0.05, 0.06, 0.32), vec3(0.03, 0.035, 0.22), down);
          if (vK.x > 1.5) c *= 0.75 + 0.4 * step(0.5, fract(vF.x / 9.0));
          if (vK.x > 0.5 && vK.x < 1.5) { // windows, some of them lit
            vec2 cell = vec2(7.0, 8.0), i = floor(vF / cell), f = (fract(vF / cell) - 0.5) * cell;
            float h = hash(i + vK.y * 371.0 + (left ? 17.0 : 53.0)),
              pane = (1.0 - smoothstep(1.6, 2.4, abs(f.x))) * (1.0 - smoothstep(0.9, 1.7, abs(f.y))) * step(4.0, vF.y) * step(5.0, 0.5 * (abs(vN.x) > 0.5 ? vS.z : vS.x) + 3.0 - abs(vF.x));
            float lit = step(0.6, h) * (0.55 + 0.45 * sin(uTime * (0.25 + h) + h * 90.0));
            vec3 lamp = fract(h * 57.0) < 0.22 ? vec3(1.0, 0.68, 0.36) : mix(uGlow, vec3(0.62, 0.6, 1.0), 0.35);
            c += lamp * pane * lit * on * (left ? 0.85 : 1.0);
          }
          c += uGlow * (p * 0.3 + wave() * 0.7) * down; // the board's light from below
        }
        gl_FragColor = vec4(air(c * shade()), 1.0);
      }`,
    side: THREE.DoubleSide,
  });
  return [soldered(g), new THREE.Mesh(g, m)];
}
/* under each building: its pins (a tower: a line around it), and the dark at its foot */
function soldered(chips) {
  const g = new THREE.InstancedBufferGeometry(),
    q = new THREE.PlaneGeometry(1, 1);
  g.index = q.index;
  g.setAttribute("position", q.attributes.position);
  for (const k of ["iAt", "iSize"]) g.setAttribute(k, chips.attributes[k]);
  g.instanceCount = chips.instanceCount;
  const m = new THREE.ShaderMaterial({
    uniforms: uniforms(),
    vertexShader: /* glsl */ `
      attribute vec4 iAt;
      attribute vec3 iSize;
      varying vec3 vP;
      ${RISEN}
      varying vec2 vF;
      flat varying vec3 vS;
      flat varying float vKind, vUp;
      void main() {
        vUp = clamp(risen(iAt.xy, iAt.w), 0.0, 1.0);
        vF = position.xy * (iSize.xz + 28.0);
        vP = vec3(iAt.x + vF.x, ${FLOOR}.0 - 0.3, iAt.y + vF.y);
        vS = iSize;
        vKind = iAt.z;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${AIR}
      varying vec2 vF;
      flat varying vec3 vS;
      flat varying float vKind, vUp;
      void main() {
        vec2 a = abs(vF), half_ = 0.5 * vS.xz;
        float d = rect(vF, half_), p = pool() * power(), w = max(fwidth(vF.x) + fwidth(vF.y), 0.02) * 0.6,
          // (its shadow falls to the right)
          dark = 0.6 * vUp * (1.0 - smoothstep(0.0, 9.0, rect(vF - vec2(3.0, 0.0), half_ + vec2(2.0, 0.0)))), along = a.x - half_.x > a.y - half_.y ? vF.y : vF.x, edge = a.x - half_.x > a.y - half_.y ? half_.y : half_.x, k;
        if (vKind > 0.5 && vKind < 1.5) k = 0.45 * (1.0 - smoothstep(0.7, 0.7 + w, abs(d - 8.0)));
        else k = (1.0 - smoothstep(1.6 - w, 1.6 + w, abs(mod(along + 4.0, 8.0) - 4.0))) * (1.0 - smoothstep(8.0 - w, 8.0 + w, d)) * step(abs(along), edge - 2.0);
        vec3 c = (vec3(0.2, 0.21, 0.58) * (1.0 + 0.5 * p) + uGlow * 0.3 * p) * k;
        float o = max(dark, k);
        if (o < 0.004) discard;
        gl_FragColor = vec4(air(c / max(o, 0.01) * shade()) * o, o);
      }`,
    side: THREE.DoubleSide,
    depthWrite: false,
    ...OVER,
  });
  return new THREE.Mesh(g, m);
}
/* light running along the copper: each pulse a row of short pieces, brightest at its head */
function sparks() {
  const g = new THREE.InstancedBufferGeometry(),
    n = PULSES * TAIL;
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
    b = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
  a.setUsage(THREE.DynamicDrawUsage);
  b.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("iA", a);
  g.setAttribute("iLit", b);
  g.instanceCount = n;
  const m = new THREE.ShaderMaterial({
    uniforms: uniforms(),
    vertexShader: /* glsl */ `
      attribute vec4 iA; // from, to (x, z)
      attribute float iLit;
      varying vec3 vP;
      varying float vAcross;
      flat varying float vLit;
      void main() {
        vec2 d = iA.zw - iA.xy, n = normalize(vec2(-d.y, d.x) + 1e-5), q = mix(iA.xy, iA.zw, position.x) + n * position.y * 6.0;
        vP = vec3(q.x, ${FLOOR}.0 - 0.6, q.y);
        vAcross = position.y * 6.0;
        vLit = iLit;
        gl_Position = iLit <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${AIR}
      varying float vAcross;
      flat varying float vLit;
      void main() {
        float d = abs(vAcross), core = 1.0 - smoothstep(1.0, 2.0, d), halo = exp(-d * d / 7.0) * 0.4;
        float far = 1.0 - smoothstep(620.0, -60.0, worldPx().y) * 0.6;
        gl_FragColor = vec4((mix(uGlow, vec3(1.0), 0.45) * core + uGlow * halo) * vLit * far * power(), 0.0);
      }`,
    side: THREE.DoubleSide,
    ...OVER,
    depthWrite: false,
  });
  return (CITY.mesh = new THREE.Mesh(g, m));
}
/* a pulse sets off on a route in view, from either end */
function launch(p, wait) {
  const any = list => list[Math.floor(Math.random() * list.length)],
    { left, right } = view.camera;
  for (let n = 0; n < 12; n++) {
    const pts = any(CITY.routes),
      [tx, tz] = any(CITY.tiles);
    p.pts = (Math.random() < 0.5 ? [...pts].reverse() : pts).map(([x, z]) => [x + tx * T, z + tz * T]);
    const [x, z] = p.pts[p.pts.length >> 1],
      [sx, sy] = onScreen(x, z);
    // (the cube hides what is behind it)
    if (sx > left && sx < right && sy > 0 && sy < 900 && !(Math.abs(sx - AT.cube[0]) < 380 && sy > 200)) break;
  }
  p.at = -wait;
  p.v = 0.09 + Math.random() * 0.1; // px per ms
}
/* where the pulses are, `dt` ms later */
function runPulses(dt) {
  const { iA, iLit } = CITY.mesh.geometry.attributes,
    P = 7; // px: a piece
  let i = 0;
  for (const p of CITY.pulses) {
    p.at += dt * p.v;
    const steps = p.pts.map((q, k) => (k ? Math.hypot(q[0] - p.pts[k - 1][0], q[1] - p.pts[k - 1][1]) : 0));
    const total = steps.reduce((a, b) => a + b, 0),
      spot = d => {
        d = Math.max(0, Math.min(total, d));
        let k = 1;
        while (k < steps.length - 1 && d > steps[k]) d -= steps[k++];
        const [a, b] = [p.pts[k - 1], p.pts[k]],
          t = d / steps[k];
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      };
    let to = spot(p.at);
    for (let n = 0; n < TAIL; n++, i++) {
      const d = p.at - n * P,
        from = spot(d - P);
      iA.setXYZW(i, ...from, ...to);
      iLit.setX(i, d > 0 && d - P < total ? (1 - n / TAIL) ** 1.6 : 0);
      to = from;
    }
    if (p.at - TAIL * P > total) launch(p, Math.random() * 260);
  }
  iA.needsUpdate = iLit.needsUpdate = true;
}

/* ---------------- what the rest of the site calls ---------------- */
export function buildCity() {
  if (!view.renderer) return;
  // the tiles that can show, on the widest windows too
  for (let x = -3; x <= 4; x++)
    for (let z = -4; z <= 3; z++) {
      const [sx, sy] = onScreen((x + 0.5) * T, (z + 0.5) * T);
      if (sx > -1150 && sx < 2600 && sy > -430 && sy < 1330) CITY.tiles.push([x, z]);
    }
  STANDS[0].set(0, 0, 280, 1);
  STANDS[1].set(...onGround(AT.tower[0], AT.tower[1] + TOWER.foot * 0.8165), TOWER.half, 1);
  BGC.cubes.forEach(({ c }, i) => STANDS[2 + i].set(...onGround(c.cx, c.cy + c.H * 0.8165), c.S / 2, 1));
  plan();
  const scene = new THREE.Scene(),
    root = new THREE.Group(),
    camera = new THREE.OrthographicCamera(0, 1, 0, -1, -9000, 9000);
  root.matrixAutoUpdate = false;
  root.matrix.makeScale(1, -1, 1);
  const upright = rig(root);
  upright.set12(build(steps(`translate3d(${AT.cube[0]}px, ${AT.cube[1]}px, 0px) ${VIEW}`)));
  [ground(paint()), ...buildings(), sparks()].forEach((m, i) => {
    m.frustumCulled = false;
    m.renderOrder = i;
    upright.add(m);
  });
  scene.add(background(), root);
  view.scene.add(foot());
  for (let i = 0; i < PULSES; i++) launch((CITY.pulses[i] = {}), Math.random() * 500);
  if (reduce) CITY.mesh.visible = false;
  let last = 0;
  view.before.push(now => {
    if (reduce) return;
    runPulses(Math.min(50, now - last));
    last = now;
    view.dirty = true;
  });
  view.under = r => {
    const { left, right, top, bottom } = view.camera;
    Object.assign(camera, { left, right, top, bottom });
    camera.updateProjectionMatrix();
    r.render(scene, camera);
    r.clearDepth();
  };
}
/* the city's light takes the colour of what is open (#rrggbb) */
let tinting = null;
export function cityTint(color) {
  const glow = SHARED.uGlow.value,
    from = glow.clone(),
    to = new THREE.Vector3(...[1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255));
  if (tinting) tinting.stop();
  tinting = tween(
    1400,
    t => {
      glow.lerpVectors(from, to, t);
      view.dirty = true;
    },
    eio,
  );
}
/* the shadow of what lands there (its place in STANDS), 0…1 */
export function cityShadow(i, k) {
  STANDS[i].w = k;
  view.dirty = true;
}
/* the wave of the cube's landing, `ms` after it: the buildings come up on its way (0: none is there yet) */
export const WAVE_MS = SPREAD + 700;
export function cityWave(ms) {
  const k = Math.min(1, ms / SPREAD);
  WAVE.value = k < 1 ? k * (2 - k) : 0;
  RISE.value = ms < WAVE_MS ? ms : 1e6;
  view.dirty = true;
}
/* how far its light has spread, 0…1 */
export function cityPower(k) {
  SHARED.uPower.value = k;
  view.dirty = true;
}
