/* =====================================================================
   CUBE — the rolling cube, drawn by the GPU:
   · boxes and cylinders: real geometry, one instanced draw each, coloured
     in the vertex shader with the CSS's own formulas (lit sides, dimmed
     faces);
   · decals: every other surface (faces, labels, screens…), a quad with
     its texture baked from the CSS by tools/extract.mjs. Opaque pixels
     first (depth buffer), then the anti-aliased / see-through ones, back
     to front;
   · the wave: a pulse running along the copper, computed per pixel from
     the clock alone.
   orient(q) hands the shaders what the CSS cascade recomputed on every
   element: the light in the cube's frame, each face's luminance, shades
   and culling.
   ===================================================================== */
import * as THREE from "three";
import { SHARED, PAGE, OVER } from "./glsl.js";
import { D2R, ISO, YAW, qMat, mv, mtv, rx, ry, rgb } from "./math.js";

const FACES = ["top", "bottom", "front", "back", "left", "right"]; // how the extractor numbers them
const FACE_N = {
  top: [0, -1, 0],
  bottom: [0, 1, 0],
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
};
const BIAS = "2e-6"; // depth offset per paint-order rank (clip space): coplanar surfaces keep the CSS's order

const U = {
  ...SHARED,
  uLight: { value: new THREE.Vector3(0.7071, 0, 0.7071) },
  uLum: { value: new Array(6).fill(1) },
  uShade: { value: new Array(12).fill(0) },
  uCull: { value: new Array(6).fill(0) },
  uHintColor: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
  uHintOn: { value: [1, 1, 1, 1] },
  uWaveT0: { value: -1e6 },
  uWaveColor: { value: new THREE.Vector3(1, 1, 1) },
  uWaveOn: { value: new Array(6).fill(0) },
};
const FACE = /* glsl */ `
uniform float uCull[6], uLum[6];
bool culled(float face) { int f = int(face); return f >= 0 && uCull[f] > 0.5; }
float lum(float face) { int f = int(face); return f >= 0 ? uLum[f] : 1.0; }
`;
const HIDE = "gl_Position = vec4(2.0, 2.0, 2.0, 1.0)";

/* ---------------- boxes ---------------- */
function boxes(list) {
  const n = list.length,
    geo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5),
    cols = { aTop: new Float32Array(n * 3), aSide: new Float32Array(n * 3), aLit: new Float32Array(n * 3) },
    face = new Float32Array(n);
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */ `
      attribute vec3 aTop, aSide, aLit;
      attribute float aFace;
      uniform vec3 uLight;
      ${FACE}
      varying vec3 vColor;
      void main() {
        if (culled(aFace)) { ${HIDE}; return; }
        vec3 n = normalize(mat3(instanceMatrix) * normal);
        // a side shows its lit colour as it turns to the light (.bx-s::after), the top its own; the face dims both
        vec3 c = normal.z > 0.5 ? aTop : mix(aSide, aLit, clamp(-1.3 * dot(uLight, n), 0.0, 1.0));
        vColor = c * lum(aFace);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      varying vec3 vColor;
      void main() { gl_FragColor = vec4(mix(pageBg(), vColor, cubeFade()), 1.0); }`,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, n),
    m = new THREE.Matrix4(),
    s = new THREE.Matrix4();
  list.forEach((b, i) => {
    mesh.setMatrixAt(i, m.fromArray(b.m).multiply(s.makeScale(b.s[0], b.s[1], Math.max(0.5, b.s[2]))));
    cols.aTop.set(b.t, 3 * i);
    cols.aSide.set(b.sd, 3 * i);
    cols.aLit.set(b.sl, 3 * i);
    face[i] = b.f;
  });
  for (const k in cols) geo.setAttribute(k, new THREE.InstancedBufferAttribute(cols[k], 3));
  geo.setAttribute("aFace", new THREE.InstancedBufferAttribute(face, 1));
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------------- cylinders: body shaded across its silhouette with the CSS gradient, flat cap ---------------- */
function cylinders(list) {
  const n = list.length,
    geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 32, 1).rotateX(Math.PI / 2).translate(0.5, 0.5, 0.5),
    top = new Float32Array(n * 3),
    face = new Float32Array(n),
    row = new Float32Array(n),
    ramps = new Uint8Array(256 * 4 * n);
  list.forEach((c, i) => {
    const r = Uint8Array.from(atob(c.ramp), ch => ch.charCodeAt(0));
    ramps.set(r, i * 1024);
    top.set(c.t || [r[512] / 255, r[513] / 255, r[514] / 255], 3 * i); // no cap of its own: the body's middle colour
    face[i] = c.f;
    row[i] = i;
  });
  const rampTex = new THREE.DataTexture(ramps, 256, n, THREE.RGBAFormat);
  rampTex.minFilter = rampTex.magFilter = THREE.LinearFilter;
  rampTex.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uRamps: { value: rampTex }, uRows: { value: n } },
    vertexShader: /* glsl */ `
      attribute vec3 aTop;
      attribute float aFace, aRow;
      uniform float uRows;
      ${FACE}
      varying float vU;
      flat varying float vRow, vBody, vLum;
      flat varying vec3 vTop;
      void main() {
        if (culled(aFace)) { ${HIDE}; return; }
        mat3 R = mat3(modelViewMatrix) * mat3(instanceMatrix);
        // the CSS body is a camera-facing card with a left-to-right gradient: here, where each point of the round
        // body falls across the silhouette, left to right on screen
        vec3 axis = normalize(R * vec3(0.0, 0.0, 1.0)), w = cross(axis, vec3(0.0, 0.0, 1.0));
        w = length(w) < 1e-4 ? vec3(1.0, 0.0, 0.0) : normalize(w);
        if (w.x < 0.0) w = -w;
        vBody = abs(normal.z) < 0.5 ? 1.0 : 0.0;
        vU = vBody > 0.5 ? 0.5 + 0.5 * dot(normalize(R * vec3(normal.xy, 0.0)), w) : 0.5;
        vRow = (aRow + 0.5) / uRows;
        vLum = lum(aFace);
        vTop = aTop * vLum;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      uniform sampler2D uRamps;
      varying float vU;
      flat varying float vRow, vBody, vLum;
      flat varying vec3 vTop;
      void main() {
        vec3 c = vTop;
        if (vBody > 0.5) {
          vec4 r = texture2D(uRamps, vec2(vU, vRow));
          c = (r.a > 0.0 ? r.rgb / r.a : r.rgb) * vLum;
        }
        gl_FragColor = vec4(mix(pageBg(), c, cubeFade()), 1.0);
      }`,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, n),
    m = new THREE.Matrix4(),
    s = new THREE.Matrix4();
  list.forEach((c, i) =>
    mesh.setMatrixAt(i, m.fromArray(c.m).multiply(s.makeScale(c.s[0], c.s[0], Math.max(0.5, c.s[1])))),
  );
  geo.setAttribute("aTop", new THREE.InstancedBufferAttribute(top, 3));
  geo.setAttribute("aFace", new THREE.InstancedBufferAttribute(face, 1));
  geo.setAttribute("aRow", new THREE.InstancedBufferAttribute(row, 1));
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------------- decals ---------------- */
function decals(list, pages) {
  const V = list.length * 4,
    A = {
      position: [3, new Float32Array(V * 3)],
      aUv: [2, new Float32Array(V * 2)],
      aLocal: [2, new Float32Array(V * 2)],
      aRect: [4, new Float32Array(V * 4)],
      aColor: [4, new Float32Array(V * 4)],
      aAfter: [4, new Float32Array(V * 4)],
      aNorm: [3, new Float32Array(V * 3)],
      aMisc: [4, new Float32Array(V * 4)], // shade binding, dimming face, culling face, opacity
      aMisc2: [4, new Float32Array(V * 4)], // paint-order rank, backface hidden, fixed light, flags (1 knob, 2 cursor)
      aBox: [3, new Float32Array(V * 3)], // a knob cap's size and module
      aPage: [1, new Float32Array(V)],
    };
  const groups = new Map(),
    plane = [];
  list.forEach((d, i) => {
    const [x0, y0, x1, y1] = d.l;
    let r = [0, 0, 0, 0],
      half = [0, 0],
      page = -1;
    if (d.tex) {
      const [p, tx, ty, tw, th] = d.tex,
        W = pages[p].w,
        H = pages[p].h;
      page = p;
      r = [tx / W, ty / H, (tx + tw) / W, (ty + th) / H];
      half = [0.5 / W, 0.5 / H];
    }
    const uvs = [r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3]],
      loc = [x0, y0, x1, y0, x1, y1, x0, y1];
    for (let k = 0; k < 4; k++) {
      const v = 4 * i + k,
        put = (name, val) => A[name][1].set(val, v * A[name][0]);
      put("position", d.c[k]);
      put("aUv", uvs.slice(2 * k, 2 * k + 2));
      put("aLocal", loc.slice(2 * k, 2 * k + 2));
      put("aRect", [r[0] + half[0], r[1] + half[1], r[2] - half[0], r[3] - half[1]]);
      put("aColor", d.solid || [0, 0, 0, 0]);
      put("aAfter", d.after || [0, 0, 0, 0]);
      put("aNorm", d.n);
      put("aMisc", d.m);
      put("aMisc2", [d.r, d.b, d.ls ?? -1, (d.hint != null ? 1 : 0) + (d.blink ? 2 : 0)]);
      put("aBox", [...(d.box || [0, 0]), d.hint ?? -1]);
      put("aPage", [page]);
    }
    // coplanar surfaces sort as one (their paint order decides between them), like the CSS planes they were
    const c = [0, 1, 2].map(j => (d.c[0][j] + d.c[1][j] + d.c[2][j] + d.c[3][j]) / 4),
      nn =
        d.n[[0, 1, 2].reduce((a, j) => (Math.abs(d.n[j]) > Math.abs(d.n[a]) ? j : a), 0)] < 0 ? d.n.map(x => -x) : d.n,
      key =
        nn.map(x => Math.round(x * 500)).join() + "|" + Math.round((nn[0] * c[0] + nn[1] * c[1] + nn[2] * c[2]) * 10);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { c: [0, 0, 0], n: 0, z: 0 }));
    c.forEach((x, j) => (g.c[j] += x));
    g.n++;
    const see = !d.solid || d.solid[3] < 0.996 || d.m[3] < 1 || d.m[0] >= 0 || d.blink;
    plane.push({ i, g, r: d.r, o: d.o, see });
  });
  for (const g of groups.values()) g.c = g.c.map(x => x / g.n);
  const geoOf = index => {
    const g = new THREE.BufferGeometry();
    for (const k in A) g.setAttribute(k, A[k].attr || (A[k].attr = new THREE.BufferAttribute(A[k][1], A[k][0])));
    g.setIndex(index);
    return g;
  };
  const quads = ps => {
    const ix = new Uint32Array(ps.length * 6);
    ps.forEach((p, j) =>
      ix.set(
        [0, 1, 2, 0, 2, 3].map(x => 4 * p.i + x),
        6 * j,
      ),
    );
    return ix;
  };
  const blend = plane.filter(p => p.see),
    blendIx = new THREE.BufferAttribute(quads(blend), 1).setUsage(THREE.DynamicDrawUsage);
  const atlas = pages.map((p, k) => `uniform sampler2D uT${k};`).join("\n"),
    sample = pages.map((p, k) => `if (p < ${k}.5) return texture2D(uT${k}, uv);`).join("\n");
  const mat = pass =>
    new THREE.ShaderMaterial({
      uniforms: {
        ...U,
        uPass: { value: pass },
        ...Object.fromEntries(pages.map((p, k) => [`uT${k}`, { value: p.tex }])),
      },
      vertexShader: /* glsl */ `
        attribute vec2 aUv, aLocal;
        attribute vec4 aRect, aColor, aAfter, aMisc, aMisc2;
        attribute vec3 aNorm, aBox;
        attribute float aPage;
        uniform vec3 uLight;
        uniform float uShade[12];
        ${FACE}
        varying vec2 vUv, vLocal;
        flat varying vec4 vRect, vColor, vAfter;
        flat varying vec3 vBox;
        flat varying float vPage, vLit, vLum, vOp, vKnob, vCursor;
        void main() {
          int bind = int(aMisc.x);
          float op = aMisc.w * (bind >= 0 ? uShade[bind] : 1.0);
          vec3 nv = mat3(modelViewMatrix) * aNorm;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position.z -= (aMisc2.x + 1.0) * ${BIAS} * gl_Position.w;
          if (op <= 0.0 || culled(aMisc.z) || (aMisc2.y > 0.5 && nv.z <= 0.0)) ${HIDE};
          vUv = aUv; vLocal = aLocal; vRect = aRect; vColor = aColor; vAfter = aAfter; vBox = aBox; vPage = aPage;
          vLit = aMisc2.z >= 0.0 ? aMisc2.z : clamp(-1.3 * dot(uLight, normalize(aNorm)), 0.0, 1.0);
          vLum = lum(aMisc.y);
          vOp = op;
          vKnob = mod(aMisc2.w, 2.0);
          vCursor = floor(aMisc2.w / 2.0);
        }`,
      fragmentShader: /* glsl */ `
        ${PAGE}
        ${atlas}
        uniform float uPass;
        uniform vec3 uHintColor[4];
        uniform float uHintOn[4];
        varying vec2 vUv, vLocal;
        flat varying vec4 vRect, vColor, vAfter;
        flat varying vec3 vBox;
        flat varying float vPage, vLit, vLum, vOp, vKnob, vCursor;
        vec4 atlas(float p, vec2 uv) {
          ${sample}
          return vec4(0.0);
        }
        // knobHint: 2.8 s ease-in-out, each module 0.7 s after the previous one
        float hint(int k) {
          float ph = fract((uTime - 0.7 * float(k)) / 2.8), x = ph < 0.5 ? 2.0 * ph : 2.0 - 2.0 * ph;
          return x * x * (3.0 - 2.0 * x) * uHintOn[k];
        }
        void main() {
          vec4 c = vPage < 0.0 ? vColor : atlas(vPage, clamp(vUv, vRect.xy, vRect.zw));
          if (vAfter.a > 0.0) c.rgb = mix(c.rgb, vAfter.rgb * c.a, vLit); // a box side's lit layer
          c.rgb *= vLum;
          if (vKnob > 0.5) { // the module's knob: a ring and an inner glow in its colour come and go
            int k = int(vBox.z);
            float e = 0.5 * vBox.x - length(vLocal - 0.5 * vBox.xy);
            c.rgb += uHintColor[k] * hint(k) * step(0.0, e) * (0.45 * (1.0 - smoothstep(1.5, 2.5, e)) + 0.28 * exp(-e / 5.0)) * c.a;
          }
          if (vCursor > 0.5) c *= step(fract(uTime), 0.5); // the screen's cursor: blink 1s steps(1)
          c *= vOp;
          c.rgb = mix(pageBg() * c.a, c.rgb, cubeFade());
          if (uPass < 0.5) {
            if (c.a < 0.996) discard;
            c.a = 1.0;
          } else if (c.a >= 0.996 || c.a < 0.004) discard;
          gl_FragColor = c;
        }`,
      side: THREE.DoubleSide,
      ...(pass ? { ...OVER, depthWrite: false } : {}),
    });
  const solid = new THREE.Mesh(geoOf(new THREE.BufferAttribute(quads(plane), 1)), mat(0)),
    soft = new THREE.Mesh(geoOf(blendIx), mat(1));
  solid.frustumCulled = soft.frustumCulled = false;
  solid.renderOrder = 1;
  soft.renderOrder = 2;
  // back to front for the current orientation (rig: the cube's rotation, CSS axes, z towards the viewer)
  const sort = rig => {
    for (const g of groups.values()) g.z = rig.m13 * g.c[0] + rig.m23 * g.c[1] + rig.m33 * g.c[2];
    blend.sort((a, b) => a.g.z - b.g.z || a.r - b.r || a.o - b.o);
    blendIx.array.set(quads(blend));
    blendIx.needsUpdate = true;
  };
  return { solid, soft, sort };
}

/* ---------------- the wave along the copper ---------------- */
function waves(list) {
  let V = 0;
  for (const w of list) V += (w.pts.length / 3) * 2;
  const pos = new Float32Array(V * 3),
    along = new Float32Array(V * 2), // distance along the path, signed distance across it
    info = new Float32Array(V * 4), // delay distance, length, opacity, face
    half = new Float32Array(V),
    ix = [];
  let v = 0;
  for (const w of list) {
    const P = [];
    for (let j = 0; j < w.pts.length; j += 3) P.push(w.pts.slice(j, j + 3));
    const n = w.n,
      d = [0];
    for (let j = 1; j < P.length; j++) d.push(d[j - 1] + Math.hypot(...[0, 1, 2].map(k => P[j][k] - P[j - 1][k])));
    const h = w.w / 2 + 12; // room for the glow around the stroke
    P.forEach((p, j) => {
      const a = P[Math.max(0, j - 1)],
        b = P[Math.min(P.length - 1, j + 1)],
        t = [0, 1, 2].map(k => b[k] - a[k]),
        s = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]],
        sl = Math.hypot(...s) || 1;
      for (const side of [1, -1]) {
        pos.set(
          [0, 1, 2].map(k => p[k] + (s[k] / sl) * h * side + n[k] * 0.3),
          3 * v,
        );
        along.set([d[j], h * side], 2 * v);
        info.set([w.d0, d[d.length - 1], w.op, w.f], 4 * v);
        half[v] = w.w / 2;
        v++;
      }
      if (j) ix.push(v - 4, v - 3, v - 1, v - 4, v - 1, v - 2);
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aAlong", new THREE.BufferAttribute(along, 2));
  geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
  geo.setAttribute("aHalf", new THREE.BufferAttribute(half, 1));
  geo.setIndex(ix);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: /* glsl */ `
        attribute vec2 aAlong;
        attribute vec4 aInfo;
        attribute float aHalf;
        uniform float uWaveOn[6];
        ${FACE}
        varying vec2 vAlong;
        flat varying vec4 vInfo;
        flat varying float vHalf;
        void main() {
          vAlong = aAlong; vInfo = aInfo; vHalf = aHalf;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position.z -= 40.0 * ${BIAS} * gl_Position.w;
          if (culled(aInfo.w) || uWaveOn[int(aInfo.w)] < 0.5) ${HIDE};
        }`,
      fragmentShader: /* glsl */ `
        ${PAGE}
        uniform float uWaveT0;
        uniform vec3 uWaveColor;
        varying vec2 vAlong;
        flat varying vec4 vInfo;
        flat varying float vHalf;
        // a drop-shadow of blur radius r, at distance d outside the stroke
        float shadow(float d, float r) { float s = 0.5 * r; return 0.5 * exp(-d * d / (2.0 * s * s)); }
        void main() {
          // a 64 px dash moving at 0.62 px/ms, leaving after its path's delay (board.js wave())
          float head = (uTime - uWaveT0) * 620.0 - vInfo.x, tail = head - 64.0;
          if (head <= 0.0 || tail - 20.0 >= vInfo.y) discard;
          // distance to the dash, round caps included: inside < 0
          float d = length(vec2(max(max(tail - vAlong.x, vAlong.x - head), 0.0), vAlong.y)) - vHalf;
          float core = clamp(0.5 - d, 0.0, 1.0), e = max(d, 0.0);
          // its glow: .pulses drop-shadow(3px) drop-shadow(7px) on the board, .fx-pulses drop-shadow(4px) on the sides
          float glow = vInfo.z > 0.9 ? 1.0 - (1.0 - shadow(e, 3.0)) * (1.0 - shadow(e, 7.0)) : shadow(e, 4.0);
          float a = (core + glow * (1.0 - core)) * vInfo.z;
          if (a <= 0.003) discard;
          gl_FragColor = vec4(mix(pageBg(), uWaveColor, cubeFade()) * a, a);
        }`,
      ...OVER,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

/* ---------------- the cube ---------------- */
export function buildCube(data, pages) {
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  const box = boxes(data.boxes),
    cyl = cylinders(data.cyls),
    dec = decals(data.decals, pages),
    wav = waves(data.waves);
  group.add(box, cyl, dec.solid, dec.soft, wav);
  data.topics.forEach((t, i) => U.uHintColor.value[i].set(...rgb(t.color)));
  const tmp = new THREE.Matrix4();
  function orient(q) {
    const M = qMat(q),
      rig = new DOMMatrix(
        `rotateX(${ISO / D2R}deg) rotateY(45deg) matrix3d(${[M[0][0], M[1][0], M[2][0], 0, M[0][1], M[1][1], M[2][1], 0, M[0][2], M[1][2], M[2][2], 0, 0, 0, 0, 1].join(",")})`,
      );
    group.matrix.makeTranslation(data.cam[0], data.cam[1], 0).multiply(tmp.fromArray(rig.toFloat64Array()));
    group.matrixWorldNeedsUpdate = true;
    U.uLight.value.set(...mtv(M, ry([1, 0, 0], -YAW)));
    FACES.forEach((k, i) => {
      const n = ry(mv(M, FACE_N[k]), YAW),
        up = Math.max(0, -n[1]),
        lit = Math.min(1, Math.max(0, -1.25 * n[0])) * (1 - up),
        l = Math.min(1, 0.42 + 0.58 * up + 0.38 * lit);
      U.uLum.value[i] = l < 0.985 ? l : 1; // the DOM only dims a face below that
      U.uShade.value[2 * i] = (1 - up) * (1 - lit);
      U.uShade.value[2 * i + 1] = lit;
      U.uCull.value[i] = rx(n, ISO)[2] <= -0.02 ? 1 : 0;
    });
    dec.sort(rig);
  }
  /* the core chip fires: a pulse runs along every track of these faces, in this colour */
  function wave(color, faces) {
    U.uWaveT0.value = performance.now() / 1000;
    U.uWaveColor.value.set(...rgb(color));
    FACES.forEach((k, i) => (U.uWaveOn.value[i] = faces.includes(k) ? 1 : 0));
  }
  // the wave is over once its farthest pulse (64 px dash and its glow) has left its path (sampled every ~3 px)
  const waveEnd = Math.max(...data.waves.map(w => w.d0 + w.pts.length + 100)) / 620;
  const waving = now => now / 1000 - U.uWaveT0.value < waveEnd;
  /* the topic on show: its knob stops hinting */
  const setActive = i => U.uHintOn.value.forEach((_, k) => (U.uHintOn.value[k] = k === i ? 0 : 1));
  /* what a click on a part does (null: a part on a face turned away) */
  const parts = [
    [box, data.boxes],
    [cyl, data.cyls],
  ];
  const actionOf = (mesh, id) => {
    const it = parts.find(p => p[0] === mesh)[1][id];
    return it.f >= 0 && U.uCull.value[it.f] > 0.5 ? null : it.a;
  };
  return { group, orient, wave, waving, setActive, actionOf, pickables: [box, cyl] };
}
