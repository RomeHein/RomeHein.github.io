/* =====================================================================
   BRAIN — the neural core: a wireframe brain with real depth, and the
   cord it hangs on. Its folds are computed once and stay on the GPU,
   which turns and lights them; what runs along them (impulses, packets
   on the cord) is drawn anew at each frame, with a pen.
   It is drawn over the cube: above the face nothing hides it, below the
   face it is only seen through the silo's opening.
   ===================================================================== */
import * as THREE from "three";
import { HOLE, LIGHT, Pen } from "../engine/pen.js";
import { OVER, SHARED } from "../engine/shaders.js";
import { view } from "../engine/view.js";
import { apply } from "../engine/mat.js";
import { cubeLight, cubeRig } from "../scene.js";
import { onTop } from "../orientation.js";

/* ---- 3D brain: anatomical hemispheres (frontal / temporal lobes, Sylvian fissure), folded cortex
   drawn as contour lines of a meander field (marching squares on the surface), cerebellum with its
   folia, brain stem. Brain space: x → front, y → right, z → up; the stem sits on the silo axis. ---- */
function makeBrain() {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const segs = [],
    blobs = [],
    SHIFT = 20;
  const norm = v => {
    const l = Math.hypot(...v) || 1;
    return v.map(c => c / l);
  };
  // cortex surface point for one hemisphere, (φ from front tip to back tip, θ around the long axis)
  const cortex = (side, th, ph) => {
    const u = [Math.cos(ph), Math.sin(ph) * Math.cos(th), Math.sin(ph) * Math.sin(th)];
    let x = 66 * u[0],
      y = 31 * u[1],
      z = 45 * u[2];
    const lateral = side * u[1] > 0;
    if (!lateral) y *= 0.22; // flat medial face → fissure
    if (z < 0) z *= 0.7;
    const tl = Math.max(0, -u[2]) * Math.max(0, 1 - Math.abs(x - 14) / 52);
    if (lateral) {
      y *= 1 + 0.22 * tl;
      z -= 13 * tl;
    } // temporal lobe
    if (x < -24 && z < 0) z *= 0.4; // room for the cerebellum
    if (x > 30) {
      const f = (x - 30) / 36;
      z *= 1 - 0.12 * f;
    } // rounder, lower frontal pole
    const d = z - (-0.3 * x - 1),
      dent = Math.exp(-(d * d) / 26) * (x > -38 && x < 52 ? 1 : 0);
    if (lateral) y *= 1 - 0.2 * dent; // Sylvian fissure
    const n = norm([x / (66 * 66), (lateral ? y : y / 0.28) / (31 * 31), z / (45 * 45)]);
    return { p: [x + SHIFT, y + side * 9, z + 8], n: [n[0], n[1] * (lateral ? 1 : 0.5), n[2]] }; // hemispheres close, narrow fissure
  };
  const field = ([x, y, z], side) =>
    Math.sin(0.2 * x + 1.5 * Math.sin(0.085 * z + 0.05 * y + side)) +
    Math.sin(0.23 * z + 1.3 * Math.sin(0.075 * x - 0.06 * y)) +
    0.7 * Math.sin(0.17 * y * side + 0.15 * x - 0.11 * z + 0.6);
  const cereb = (th, ph) => {
    const u = [Math.cos(ph), Math.sin(ph) * Math.cos(th), Math.sin(ph) * Math.sin(th)];
    const p = [-48 + 24 * u[0] * 0.9, 40 * u[1], -24 + 15 * u[2]];
    return { p: [p[0] + SHIFT - 2, p[1], p[2]], n: norm([u[0] / 24, u[1] / 44, u[2] / 15]) };
  };
  // marching squares over a (θ, φ) grid, producing 3D segments on the level set f = 0
  const march = (surf, f, NT, NP, kind) => {
    const G = [];
    for (let i = 0; i <= NT; i++) {
      G.push([]);
      for (let j = 0; j <= NP; j++) {
        const s0 = surf((i / NT) * Math.PI * 2, 0.04 + (j / NP) * (Math.PI - 0.08));
        s0.v = f(s0.p);
        G[i].push(s0);
      }
    }
    const lerp = (A, B) => {
      const t = A.v / (A.v - B.v);
      return { p: A.p.map((c, k) => c + (B.p[k] - c) * t), n: A.n.map((c, k) => c + (B.n[k] - c) * t) };
    };
    for (let i = 0; i < NT; i++)
      for (let j = 0; j < NP; j++) {
        const a = G[i][j],
          b = G[i + 1][j],
          c = G[i + 1][j + 1],
          d = G[i][j + 1];
        const e = [];
        [
          [a, b],
          [b, c],
          [c, d],
          [d, a],
        ].forEach(([P, Q]) => {
          if (P.v > 0 !== Q.v > 0) e.push(lerp(P, Q));
        });
        for (let k = 0; k + 1 < e.length; k += 2)
          segs.push({ a: e[k].p, b: e[k + 1].p, n: norm(e[k].n.map((c, m) => c + e[k + 1].n[m])), kind });
      }
    for (let i = 0; i < NT; i += 3) for (let j = 1; j < NP; j += 3) blobs.push({ p: G[i][j].p, n: G[i][j].n });
  };
  march(
    (th, ph) => cortex(-1, th, ph),
    p => field(p, -1),
    110,
    64,
    0,
  );
  march(
    (th, ph) => cortex(1, th, ph),
    p => field(p, 1),
    110,
    64,
    0,
  );
  march(cereb, ([x, y, z]) => Math.sin(0.75 * z + 0.2 * Math.sin(0.12 * y) + 0.06 * x), 70, 34, 1);
  for (let k = 0; k < 6; k++) {
    // brain stem → spine
    const a = (k / 6) * Math.PI * 2,
      cx = Math.cos(a) * 8,
      cy = Math.sin(a) * 8;
    segs.push({
      a: [SHIFT - 16 + cx, cy, -14],
      b: [cx * 0.8, cy * 0.8, -44],
      n: [Math.cos(a), Math.sin(a), 0],
      kind: 2,
    });
  }
  // chain the cortex segments into polylines so impulses can travel along the folds
  const key = p => p.map(c => c.toFixed(1)).join(","),
    ends = new Map();
  segs.forEach((sg, i) => {
    if (sg.kind !== 0) return;
    [key(sg.a), key(sg.b)].forEach(k => {
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push(i);
    });
  });
  const used = new Set(),
    chains = [];
  segs.forEach((sg, i) => {
    if (sg.kind !== 0 || used.has(i)) return;
    const pts = [sg.a, sg.b];
    used.add(i);
    for (let dir = 0; dir < 2; dir++) {
      let guard = 0;
      while (guard++ < 400) {
        const endP = dir ? pts[0] : pts[pts.length - 1],
          nxt = (ends.get(key(endP)) || []).find(k => !used.has(k));
        if (nxt === undefined) break;
        used.add(nxt);
        const o = segs[nxt],
          np = key(o.a) === key(endP) ? o.b : o.a;
        dir ? pts.unshift(np) : pts.push(np);
      }
    }
    if (pts.length > 8) chains.push(pts);
  });
  const pulses = [];
  for (let k = 0; k < 60; k++) pulses.push({ c: Math.floor(rnd() * chains.length), t: rnd(), v: 6 + rnd() * 10 });
  const cortexPts = segs.filter(sg => sg.kind === 0);
  const axons = [];
  for (let k = 0; k < 16; k++)
    axons.push([
      cortexPts[Math.floor(rnd() * cortexPts.length)].a,
      [SHIFT + (rnd() - 0.5) * 30, (rnd() - 0.5) * 10, 4 + (rnd() - 0.5) * 16],
      cortexPts[Math.floor(rnd() * cortexPts.length)].b,
    ]);
  const nodes = [];
  chains.forEach(ch => {
    for (let k = 4; k < ch.length; k += 11) nodes.push(ch[k]);
  });
  return { segs, blobs, chains, pulses, axons, nodes, rnd };
}

/* ---------------- on the GPU ---------------- */
const FOLD = 0,
  FLESH = 1, // the organ's volume: soft blobs
  NODE = 2,
  AXON = 3;
const material = u =>
  new THREE.ShaderMaterial({
    uniforms: { ...SHARED, uCam: cubeLight.uCam, ...u },
    vertexShader: /* glsl */ `
      attribute vec4 iA, iB; // where it starts and ends, in the brain's axes; what it is, the height of an axon's middle
      attribute vec3 iN; // which way it faces
      uniform vec4 uView, uTurn; // cosine and sine of its turn, scale, height
      uniform vec3 uCam, uTint;
      uniform float uScale, uShut;
      varying vec2 vP, vL;
      flat varying vec4 vColor;
      flat varying vec3 vKind; // half its width, soft or not, below the face or not
      vec3 at(vec3 p) { return vec3((p.x * uTurn.x - p.y * uTurn.y) * uTurn.z, (p.x * uTurn.y + p.y * uTurn.x) * uTurn.z, uTurn.w + p.z * uTurn.z); }
      vec2 seen(vec3 p) { vec4 q = modelViewMatrix * vec4(p, 1.0); return q.xy; }
      void main() {
        float kind = iA.w, px = 1.0 / (uView.x * uScale);
        vec3 A = at(iA.xyz), B = at(iB.xyz);
        float f = dot(uCam, vec3(iN.x * uTurn.x - iN.y * uTurn.y, iN.x * uTurn.y + iN.y * uTurn.x, iN.z)), h = A.z, w = 0.0, soft = 0.0;
        bool on = true;
        vec4 c;
        if (kind < 0.5) {
          // folds: bright where they face the viewer, faint at the back
          vec3 s = f < -0.1 ? vec3(0.15, 0.04, 0.7) : f < 0.15 ? vec3(0.05, 0.2, 0.9) : f < 0.4 ? vec3(0.12, 0.42, 1.1) : f < 0.7 ? vec3(0.35, 0.66, 1.35) : vec3(0.7, 0.85, 1.6);
          c = vec4(mix(uTint, vec3(1.0), s.x), s.y);
          w = 0.5 * s.z * uTurn.z;
          h = 0.5 * (A.z + B.z);
        } else if (kind < 1.5) {
          c = vec4(0.8 * uTint, 0.075);
          w = 8.0 * uTurn.z;
          soft = 1.0;
          on = f >= -0.05;
        } else if (kind < 2.5) {
          c = vec4(0.588, 0.961, 1.0, 0.75);
          w = 1.5 * uTurn.z;
          on = dot(uCam, A - vec3(0.0, 0.0, uTurn.w)) >= -10.0;
        } else {
          c = vec4(0.498, 0.953, 1.0, 0.16);
          w = 0.4;
          h = uTurn.w + iB.w * uTurn.z;
        }
        vec2 p = seen(A);
        if (kind < 0.5 || kind > 2.5) {
          vec2 d = seen(B) - p;
          float len = length(d);
          d = len > 1e-5 ? d / len : vec2(1.0, 0.0);
          vL = vec2(0.0, position.y * (w + px));
          p += d * (position.x < 0.0 ? 0.0 : len) + vec2(-d.y, d.x) * vL.y;
        } else {
          vL = position.xy * (w + px);
          p += vL;
        }
        vP = vec2(p.x, -p.y); // the world's axes
        vColor = vec4(c.rgb, c.a * (h < 0.0 ? uShut : 1.0));
        vKind = vec3(w, soft, h < 0.0 ? 1.0 : 0.0);
        gl_Position = on ? projectionMatrix * vec4(p, -2500.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${HOLE}
      ${LIGHT}
      uniform vec4 uView;
      uniform float uScale;
      varying vec2 vP, vL;
      flat varying vec4 vColor;
      flat varying vec3 vKind;
      void main() {
        float px = 1.0 / (uView.x * uScale), d = length(vL), a = clamp((vKind.x - d) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * vKind.x / px);
        if (vKind.y > 0.5) a = max(0.0, 1.0 - d / vKind.x);
        a *= vColor.a;
        if (vKind.z > 0.5) a *= hole(vP);
        if (a < 0.002) discard;
        gl_FragColor = light(vColor.rgb, a, true);
      }`,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...OVER,
  });

const ORDER = 190, // over the whole cube, under the cube of the foreground (see stage.js)
  VEIL = 0.2, // where its two passes come among those of its pen
  SHINE = 0.7,
  R = 103; // the opening it is seen through
let B = null, // the brain's geometry
  meshes = [],
  pen = null,
  u = null;
export function buildBrain() {
  B = makeBrain();
  const a = [],
    b = [],
    n = [],
    put = (p, q, m, kind, x = 0) => {
      a.push(...p, kind);
      b.push(...q, x);
      n.push(...m);
    };
  for (const q of B.blobs) put(q.p, q.p, q.n, FLESH);
  for (const s of B.segs) put(s.a, s.b, s.n, FOLD);
  for (const [p, q, r] of B.axons) {
    const N = 14,
      at = t => p.map((v, i) => (1 - t) * (1 - t) * v + 2 * t * (1 - t) * q[i] + t * t * r[i]);
    for (let i = 0; i < N; i++) put(at(i / N), at((i + 1) / N), [0, 0, 1], AXON, q[2]);
  }
  for (const p of B.nodes) put(p, p, [0, 0, 1], NODE);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("iA", new THREE.InstancedBufferAttribute(new Float32Array(a), 4));
  g.setAttribute("iB", new THREE.InstancedBufferAttribute(new Float32Array(b), 4));
  g.setAttribute("iN", new THREE.InstancedBufferAttribute(new Float32Array(n), 3));
  g.instanceCount = a.length / 4;
  pen = new Pen(ORDER);
  u = { uTurn: { value: new THREE.Vector4() }, uTint: { value: new THREE.Vector3() }, uShut: { value: 1 }, ...pen.u };
  meshes = [VEIL, SHINE].map(at => {
    const mesh = new THREE.Mesh(g, material({ ...u, uVeil: { value: at === VEIL ? 1 : 0 } }));
    mesh.frustumCulled = false;
    mesh.renderOrder = ORDER + at;
    mesh.position.set(0, 0, 280.5); // the front face's plane, in the cube
    mesh.visible = false;
    cubeRig.add(mesh);
    return mesh;
  });
}
export function hideBrain() {
  if (!meshes[0].visible) return;
  meshes.forEach(m => (m.visible = false));
  pen.clear();
  pen.send();
  view.dirty = true;
}
/* `z`: its height over the face; `risen`: how far it is out, 0…1; `turn`: its angle; `tint`: its colour (0…255);
   `glow`: how strong its halo is */
export function drawBrain({ z, risen, turn, tint, glow, now, dt }) {
  const t = now / 1000,
    pulse = 1 + 0.035 * Math.sin(t * 2.9),
    sc = (0.8 + 0.2 * risen) * pulse * 1.18,
    c = Math.cos(turn),
    s = Math.sin(turn),
    m = cubeRig.at,
    cam = cubeLight.uCam.value,
    o = apply(m, 0, 0, 280.5),
    // a point of the face (the silo's axis at 0, 0) → the world; a point of the brain → the face
    S = (x, y, h) => [o[0] + m[0] * x + m[3] * y + m[6] * h, o[1] + m[1] * x + m[4] * y + m[7] * h],
    F = p => [(p[0] * c - p[1] * s) * sc, (p[0] * s + p[1] * c) * sc, z + p[2] * sc],
    white = (k, a) => [...tint.map(v => v + (255 - v) * k), a];
  meshes.forEach(m => (m.visible = true));
  u.uTurn.value.set(c, s, sc, z);
  u.uTint.value.set(tint[0] / 255, tint[1] / 255, tint[2] / 255);
  const dim = 0.45 + 0.55 * onTop("front"); // on the side, and under the glass
  u.uShut.value = dim;
  pen.clear();
  pen.add = true;
  pen.hole(o[0], o[1], [m[0] * R, m[1] * R], [m[3] * R, m[4] * R]);
  const below = h => {
    pen.mask = h < 0;
    pen.alpha = h < 0 ? dim : 1;
  };
  // the cord: three fine fibres, and a few packets going up
  if (risen > 0.02) {
    const top = z - 44 * sc,
      bottom = -185,
      N = 20,
      step = (top - bottom) / N;
    for (const [off, a, w] of [
      [-4, 0.35, 1],
      [0, 0.8, 2.4],
      [4, 0.35, 1],
    ])
      for (let k = 0; k < N; k++) {
        const h = top - step * k,
          p = S(off, 0, h),
          q = S(off, 0, h - step);
        below(h - step / 2);
        pen.line(p[0], p[1], q[0], q[1], w, white(off ? 0.35 : 0.75, a * risen * (1 - (k / N) * 0.75)), 3); // (beads where two meet)
      }
    for (let k = 0; k < 3; k++) {
      const f = (t * 0.32 + k / 3) % 1,
        h = bottom + f * (top - bottom),
        a = risen * Math.min(1, f * 3) * Math.max(0.3, 1 - (1 - f) * 0.6);
      below(h);
      pen.disc(...S(0, 0, h), 5, [230, 255, 255, a], [127, 243, 255, 0]);
    }
  }
  below(z);
  pen.disc(...S(0, 0, z), 140 * sc, white(0, 0.14 * (0.45 + 0.55 * risen) * pulse * glow), [170, 70, 255, 0]);
  // impulses running along the folds
  for (const q of B.pulses) {
    q.t += (dt * q.v) / B.chains[q.c].length;
    if (q.t >= 1) {
      q.c = Math.floor(B.rnd() * B.chains.length);
      q.t = 0;
    }
    const l = B.chains[q.c],
      f = Math.min(0.9999, q.t) * (l.length - 1),
      i = Math.floor(f),
      p = F(l[i].map((v, j) => v + (l[i + 1][j] - v) * (f - i)));
    if (cam.x * p[0] + cam.y * p[1] + cam.z * (p[2] - z) < -25) continue; // at the back
    below(p[2]);
    pen.disc(...S(...p), 5, [255, 255, 255, 0.95], [...tint, 0]);
  }
  pen.send();
  view.dirty = true;
}
