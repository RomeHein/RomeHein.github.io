/* =====================================================================
   PEN — light drawn anew at each frame, over the cube: sparks, lasers,
   flames, smoke, holograms. It takes the strokes, soft discs and shaded
   shapes a canvas would, in the world's coordinates (1440×900, x right,
   y down), and hands them to the GPU as they are: no pixels are painted
   here. Colours are [r, g, b (0…255), opacity]; `add`: what is drawn
   adds up, like a canvas's "lighter" (first they all dim what is behind
   them, then they all shine: the two passes of `light`). With `sheet`, it
   draws on a sheet of its own, laid over the page in one piece.
   ===================================================================== */
import * as THREE from "three";
import { SHARED, OVER } from "./shaders.js";
import { view } from "./view.js";

const LINE = 0,
  DISC = 1,
  RING = 2,
  GLOW = 3, // a line out of focus
  ADD = 4,
  MASK = 8; // only seen through the hole (see `hole`)
const F = 12, // floats of an instance: iA (its two ends, or centre and radius), iB (width, what it is, ends or stop…), iC (focus)
  C = 12; // bytes: three colours

/* the edge of something blurred: how much of it is left at a distance from where the edge was (in deviations) */
const HAZE = [
  [-1.2, 0.88],
  [0, 0.5],
  [0.8, 0.21],
  [1.6, 0.05],
  [2.4, 0],
];
const QUAD = new THREE.BufferGeometry();
QUAD.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
QUAD.setIndex([0, 1, 2, 0, 2, 3]);

/* what is seen through a round hole in a plane: its centre on screen, and what turns a screen offset into the plane's
   own, one being its radius */
const HOLE = /* glsl */ `
uniform vec2 uHoleAt;
uniform vec4 uHole;
float hole(vec2 p) {
  vec2 d = p - uHoleAt;
  float r = length(vec2(dot(uHole.xy, d), dot(uHole.zw, d)));
  return clamp((1.0 - r) / max(fwidth(r), 1e-5) + 0.5, 0.0, 1.0);
}`;
/* what adds up takes two passes over the same geometry: the first only dims what is behind, the second shines
   (uVeil: 1, 0; -1: on a sheet, all of it adds up) */
const LIGHT = /* glsl */ `
uniform float uVeil;
vec4 light(vec3 c, float a, bool add) {
  if (uVeil > 0.5) {
    if (!add) discard;
    return vec4(0.0, 0.0, 0.0, a);
  }
  return vec4(c * a, add && uVeil > -0.5 ? 0.0 : a);
}`;
const strokes = u =>
  new THREE.ShaderMaterial({
    uniforms: { ...SHARED, ...u },
    vertexShader: /* glsl */ `
      attribute vec4 iA, iB, iC, iC0, iC1, iC2;
      uniform vec4 uView;
      uniform float uScale;
      varying vec2 vP, vL; // in the world; along and across
      flat varying vec4 vA, vB, vC, v0, v1, v2;
      flat varying float vPx;
      void main() {
        float px = 1.0 / (uView.x * uScale), kind = mod(iB.y, 4.0); // a device pixel, in the world's units
        vec2 p;
        if (kind < 0.5 || kind > 2.5) {
          vec2 d = iA.zw - iA.xy;
          float len = length(d), h = kind > 2.5 ? 2.4 * iB.z : 0.5 * iB.x + px;
          d = len > 1e-5 ? d / len : vec2(1.0, 0.0);
          vL = vec2(position.x < 0.0 ? -h : len + h, position.y * h);
          p = iA.xy + d * vL.x + vec2(-d.y, d.x) * vL.y;
          vA = vec4(len, 0.0, 0.0, 0.0);
        } else {
          vL = position.xy * (iA.z + (kind > 1.5 ? 0.5 * iB.x : 0.0) + px);
          p = iA.xy + vL;
          vA = iA;
        }
        vP = p;
        vB = iB;
        vC = iC;
        v0 = iC0;
        v1 = iC1;
        v2 = iC2;
        vPx = px;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${HOLE}
      ${LIGHT}
      varying vec2 vP, vL;
      flat varying vec4 vA, vB, vC, v0, v1, v2;
      flat varying float vPx;
      float erf(float x) { float a = abs(x), t = 1.0 + a * (0.278393 + a * (0.230389 + a * (0.000972 + a * 0.078108))); t *= t; return sign(x) * (1.0 - 1.0 / (t * t)); }
      void main() {
        float kind = mod(vB.y, 4.0), flags = floor(vB.y / 4.0), a;
        vec4 c = v0;
        if (kind < 0.5) {
          float hw = 0.5 * vB.x, over = max(-vL.x, vL.x - vA.x), end = vL.x < 0.5 * vA.x ? mod(vB.z, 2.0) : floor(vB.z / 2.0);
          float d = end > 0.5 ? length(vec2(max(over, 0.0), vL.y)) : abs(vL.y);
          a = clamp((hw - d) / vPx + 0.5, 0.0, 1.0) * min(1.0, vB.x / vPx);
          if (end < 0.5) a *= clamp(-over / vPx + 0.5, 0.0, 1.0);
        } else if (kind > 2.5) {
          // a thin line blurred: a bell across, and one line goes on into the next
          float k = 0.70711 / vB.z;
          a = vB.x * 0.39894 / vB.z * exp(-vL.y * vL.y * k * k) * 0.5 * (erf(vL.x * k) - erf((vL.x - vA.x) * k));
        } else if (kind > 1.5) {
          a = clamp((0.5 * vB.x - abs(length(vL) - vA.z)) / vPx + 0.5, 0.0, 1.0) * min(1.0, vB.x / vPx);
        } else {
          float r = vA.z, d = length(vL), t = d / r;
          if (vC.z != 0.0) {
            // a gradient between two circles: from a small one off the centre to the whole disc
            vec2 f = vC.xy, cd = -f, pd = vL - f;
            float dr = r - vC.z, A = dot(cd, cd) - dr * dr, B = dot(pd, cd) + vC.z * dr, D = dot(pd, pd) - vC.z * vC.z, q = sqrt(max(0.0, B * B - A * D));
            t = clamp(max((B + q) / A, (B - q) / A), 0.0, 1.0);
          }
          t = min(t, 1.0);
          c = t < vB.z ? mix(v0, v1, t / max(vB.z, 1e-4)) : mix(v1, v2, (t - vB.z) / max(1.0 - vB.z, 1e-4));
          a = clamp((r - d) / vPx + 0.5, 0.0, 1.0);
        }
        a *= c.a;
        if (flags > 1.5) a *= hole(vP);
        if (a < 0.002) discard;
        gl_FragColor = light(c.rgb, a, mod(flags, 2.0) > 0.5);
      }`,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...OVER,
  });
const shapes = u =>
  new THREE.ShaderMaterial({
    uniforms: { ...SHARED, ...u },
    vertexShader: /* glsl */ `
      attribute vec4 aColor;
      attribute float aAdd;
      varying vec4 vColor;
      varying float vAdd;
      void main() {
        vColor = aColor;
        vAdd = aAdd;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${LIGHT}
      varying vec4 vColor;
      varying float vAdd;
      void main() { gl_FragColor = light(vColor.rgb, vColor.a, vAdd > 0.5); }`,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...OVER,
  });

/* a sheet: light adds up on it until it is white, then it goes over the page; lines may run down it, dimmer */
const sheetMaterial = u =>
  new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      uniform vec4 uBox; // where it is in the world: its corner, its size
      varying vec2 vAt;
      varying float vY;
      void main() {
        vec2 p = uBox.xy + position.xy * uBox.zw;
        vAt = vec2(position.x, 1.0 - position.y);
        vY = p.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSheet;
      uniform vec2 uScan; // where the lines are, by how much they dim
      varying vec2 vAt;
      varying float vY;
      void main() {
        vec4 c = texture2D(uSheet, vAt);
        if (c.a < 0.003) discard;
        gl_FragColor = c * (1.0 - uScan.y * step(fract((vY - uScan.x) / 3.2), 0.375));
      }`,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...OVER,
  });
const CARD = new THREE.BufferGeometry();
CARD.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
CARD.setIndex([0, 1, 2, 0, 2, 3]);

export class Pen {
  /* `order`: where it is drawn among the stages (over the cube: 250); `sheet`: everything on it adds up, apart from
     the page, in the part of the world area() gives */
  constructor(order = 250, { sheet = false } = {}) {
    this.u = { uHoleAt: { value: new THREE.Vector2() }, uHole: { value: new THREE.Vector4() } };
    if (sheet) this.setApart(order);
    const mesh = (kind, i, veil) => {
      const m = kind({ ...this.u, uVeil: { value: sheet ? -1 : veil } });
      if (sheet) m.blendDst = m.blendDstAlpha = THREE.OneFactor;
      const o = new THREE.Mesh(new THREE.BufferGeometry(), m);
      o.frustumCulled = false;
      o.renderOrder = order + i;
      o.visible = false;
      (sheet ? this.sheet.root : view.root).add(o);
      return o;
    };
    this.veils = sheet ? [] : [mesh(shapes, 0, 1), mesh(strokes, 0.1, 1)];
    this.tris = mesh(shapes, 0.5, 0);
    this.mesh = mesh(strokes, 0.6, 0);
    this.alpha = 1; // of everything drawn next, like a canvas's globalAlpha
    this.add = false;
    this.mask = false;
    this.was = 0;
    this.clear();
    this.grow(256);
    this.growTris(192);
  }
  grow(cap) {
    const f = new Float32Array(cap * F),
      c = new Uint8Array(cap * C),
      g = new THREE.InstancedBufferGeometry();
    if (this.f) {
      f.set(this.f);
      c.set(this.c);
    }
    this.f = f;
    this.c = c;
    this.cap = cap;
    g.setIndex(QUAD.index);
    g.setAttribute("position", QUAD.attributes.position);
    this.fb = new THREE.InstancedInterleavedBuffer(f, F).setUsage(THREE.DynamicDrawUsage);
    this.cb = new THREE.InstancedInterleavedBuffer(c, C).setUsage(THREE.DynamicDrawUsage);
    ["iA", "iB", "iC"].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.fb, 4, 4 * i)));
    ["iC0", "iC1", "iC2"].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.cb, 4, 4 * i, true)));
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    if (this.veils[1]) this.veils[1].geometry = g;
  }
  growTris(cap) {
    const g = new THREE.BufferGeometry();
    const keep = (k, n, T) => {
      const a = new T(cap * n);
      if (this[k]) a.set(this[k]);
      return (this[k] = a);
    };
    this.tcap = cap;
    g.setAttribute("position", new THREE.BufferAttribute(keep("tp", 3, Float32Array), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(keep("tc", 4, Float32Array), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAdd", new THREE.BufferAttribute(keep("ta", 1, Float32Array), 1).setUsage(THREE.DynamicDrawUsage));
    this.tris.geometry.dispose();
    this.tris.geometry = g;
    if (this.veils[0]) this.veils[0].geometry = g;
  }
  setApart(order) {
    const s = (this.sheet = {
      scene: new THREE.Scene(),
      root: new THREE.Group(),
      camera: new THREE.OrthographicCamera(0, 1, 0, -1, 1, 5000),
      target: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }),
      box: [0, 0, 1, 1],
      u: { uSheet: { value: null }, uBox: { value: new THREE.Vector4() }, uScan: { value: new THREE.Vector2() } },
    });
    s.root.matrixAutoUpdate = false;
    s.root.matrix.makeScale(1, -1, 1);
    s.scene.add(s.root);
    s.camera.position.z = 2500;
    s.u.uSheet.value = s.target.texture;
    s.card = new THREE.Mesh(CARD, sheetMaterial(s.u));
    s.card.frustumCulled = false;
    s.card.renderOrder = order;
    s.card.visible = false;
    view.root.add(s.card);
    view.sheets.push(this);
  }
  /* the part of the world its sheet covers */
  area(x0, y0, x1, y1) {
    this.sheet.box = [x0, y0, x1, y1];
  }
  /* lines that run down its sheet: where they are, by how much they dim it */
  scan(at, dim) {
    this.sheet.u.uScan.value.set(at, dim);
  }
  /* the sheet is drawn (view.js, before the scene) */
  paint(renderer) {
    const s = this.sheet;
    if (!this.fresh || !s.card.visible) return;
    this.fresh = false;
    // whole pixels of the screen
    const k = view.s * view.dpr,
      px = (v, t, f) => f((v * view.s + t) * view.dpr),
      [x0, y0, x1, y1] = [px(s.box[0], view.tx, Math.floor), px(s.box[1], view.ty, Math.floor), px(s.box[2], view.tx, Math.ceil), px(s.box[3], view.ty, Math.ceil)],
      w = Math.max(1, x1 - x0),
      h = Math.max(1, y1 - y0),
      x = x0 / k - view.tx / view.s,
      y = y0 / k - view.ty / view.s;
    if (s.target.width !== w || s.target.height !== h) s.target.setSize(w, h);
    s.u.uBox.value.set(x, y, w / k, h / k);
    Object.assign(s.camera, { left: x, right: x + w / k, top: -y, bottom: -(y + h / k) });
    s.camera.updateProjectionMatrix();
    const a = renderer.getClearAlpha();
    renderer.setRenderTarget(s.target);
    renderer.setClearAlpha(0);
    renderer.clear();
    renderer.render(s.scene, s.camera);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(a);
  }
  /* start again with nothing on it */
  clear() {
    this.n = this.t = 0;
    this.alpha = 1;
    this.add = this.mask = false;
    this.adds = [false, false]; // is there something that adds up among the shapes, among the strokes?
  }
  one(kind, a, b, c, d, w, s) {
    if (this.n === this.cap) this.grow(this.cap * 2);
    const f = this.f,
      o = this.n++ * F;
    f[o] = a;
    f[o + 1] = b;
    f[o + 2] = c;
    f[o + 3] = d;
    f[o + 4] = w;
    f[o + 5] = kind + (this.add ? ADD : 0) + (this.mask ? MASK : 0);
    if (this.add) this.adds[1] = true;
    f[o + 6] = s;
    f[o + 8] = f[o + 9] = f[o + 10] = 0;
    return o;
  }
  ink(i, k, c) {
    const o = i * C + 4 * k,
      b = this.c;
    b[o] = c[0];
    b[o + 1] = c[1];
    b[o + 2] = c[2];
    b[o + 3] = Math.min(255, 255 * c[3] * this.alpha + 0.5);
  }
  /* `ends`: 0 cut square, 1 the first round, 2 the last round, 3 both */
  line(x0, y0, x1, y1, w, color, ends = 0) {
    this.one(LINE, x0, y0, x1, y1, w, ends);
    this.ink(this.n - 1, 0, color);
  }
  path(pts, w, color, ends = 0) {
    for (let i = 1, n = pts.length; i < n; i++)
      this.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], w, color, (i === 1 ? ends & 1 : 0) | (i === n - 1 ? ends & 2 : 0));
  }
  /* a line through many close points, in one piece (path()'s segments would overlap where it turns), its edges soft */
  ribbon(pts, w, color) {
    const n = pts.length,
      none = [...color.slice(0, 3), 0],
      rows = [
        [-w / 2 - 0.5, none],
        [-w / 2 + 0.5, color],
        [w / 2 - 0.5, color],
        [w / 2 + 0.5, none],
      ],
      edge = pts.map(([x, y], i) => {
        const a = pts[Math.max(0, i - 1)],
          b = pts[Math.min(n - 1, i + 1)],
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          l = Math.hypot(dx, dy) || 1;
        return rows.map(([d, c]) => [x - (dy / l) * d, y + (dx / l) * d, c]);
      });
    for (let i = 1; i < n; i++)
      for (let j = 1; j < 4; j++) {
        this.tri(edge[i - 1][j - 1], edge[i - 1][j], edge[i][j]);
        this.tri(edge[i - 1][j - 1], edge[i][j], edge[i][j - 1]);
      }
  }
  /* a thin line out of focus: `w` wide, blurred by `s` (a deviation) */
  glow(x0, y0, x1, y1, w, s, color) {
    this.one(GLOW, x0, y0, x1, y1, w, s);
    this.ink(this.n - 1, 0, color);
  }
  /* a disc shaded from its centre: c0 → c1 (at `s`, 0…1) → c2 at its edge */
  disc(x, y, r, c0, c2 = c0, c1 = null, s = 0) {
    const o = this.one(DISC, x, y, r, 0, 0, c1 ? s : 0),
      i = this.n - 1;
    this.ink(i, 0, c0);
    this.ink(i, 1, c1 || c0);
    this.ink(i, 2, c2);
    return o;
  }
  /* the outline of a disc */
  circle(x, y, r, w, color) {
    this.one(RING, x, y, r, 0, w, 0);
    this.ink(this.n - 1, 0, color);
  }
  /* a disc, its light coming from a small circle at (fx, fy) from the centre */
  ball(x, y, r, c0, c2, fx, fy, fr) {
    const o = this.disc(x, y, r, c0, c2);
    this.f[o + 8] = fx;
    this.f[o + 9] = fy;
    this.f[o + 10] = fr;
  }
  rect(x, y, w, h, color) {
    this.line(x, y + h / 2, x + w, y + h / 2, h, color);
  }
  /* a triangle with a colour at each corner: [x, y, colour] */
  tri(...p) {
    if (this.t + 3 > this.tcap) this.growTris(this.tcap * 2);
    if (this.add) this.adds[0] = true;
    for (const [x, y, c] of p) {
      const i = this.t++;
      this.tp[3 * i] = x;
      this.tp[3 * i + 1] = y;
      this.tc[4 * i] = c[0] / 255;
      this.tc[4 * i + 1] = c[1] / 255;
      this.tc[4 * i + 2] = c[2] / 255;
      this.tc[4 * i + 3] = c[3] * this.alpha;
      this.ta[i] = this.add ? 1 : 0;
    }
  }
  /* a shape with no dent, its outline given clockwise or not */
  poly(p, color) {
    for (let i = 2; i < p.length; i++) this.tri([...p[0], color], [...p[i - 1], color], [...p[i], color]);
  }
  /* the same out of focus: blurred by `s` (a deviation) */
  haze(p, s, color) {
    const at = [];
    let area = 0,
      cx = 0,
      cy = 0;
    // (no need for every corner)
    const k = Math.max(1, Math.floor(p.length / 8)),
      l = p.filter((_, i) => !(i % k)),
      n = l.length;
    for (let i = 0; i < n; i++) {
      const a = l[i],
        b = l[(i + 1) % n];
      area += (a[0] * b[1] - b[0] * a[1]) / 2;
      cx += a[0] / n;
      cy += a[1] / n;
    }
    const w = Math.sign(area) || 1,
      r = Math.sqrt(Math.abs(area) / Math.PI),
      top = 1 - Math.exp((-r * r) / (2 * s * s)), // a small one never gets as bright as its own colour
      ink = v => [color[0], color[1], color[2], color[3] * v * top];
    for (let i = 0; i < n; i++) {
      const a = l[(i + n - 1) % n],
        b = l[i],
        c = l[(i + 1) % n],
        u = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        v = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1,
        x1 = (w * (b[1] - a[1])) / u,
        y1 = (-w * (b[0] - a[0])) / u,
        x2 = (w * (c[1] - b[1])) / v,
        y2 = (-w * (c[0] - b[0])) / v,
        m = 1 / Math.max(0.4, 1 + x1 * x2 + y1 * y2); // outwards, from where its two sides meet
      at.push([b, (x1 + x2) * m, (y1 + y2) * m]);
    }
    const rows = HAZE.map(([d, v]) => [d < 0 ? Math.max(d * s, -0.6 * r) : d * s, ink(v)]),
      P = (i, [d, c]) => [at[i][0][0] + at[i][1] * d, at[i][0][1] + at[i][2] * d, c];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.tri([cx, cy, ink(1)], P(i, rows[0]), P(j, rows[0]));
      for (let q = 1; q < rows.length; q++) {
        this.tri(P(i, rows[q - 1]), P(j, rows[q - 1]), P(j, rows[q]));
        this.tri(P(i, rows[q - 1]), P(j, rows[q]), P(i, rows[q]));
      }
    }
  }
  /* a strip between two edges, shaded from row to row: [[x0, x1, y, colour], …] */
  strip(rows) {
    for (let i = 1; i < rows.length; i++) {
      const [a, b, y, c] = rows[i - 1],
        [p, q, z, d] = rows[i];
      this.tri([a, y, c], [b, y, c], [q, z, d]);
      this.tri([a, y, c], [q, z, d], [p, z, d]);
    }
  }
  /* the hole of what is masked: its centre on screen, its two radii (vectors on screen) */
  hole(x, y, [ax, ay], [bx, by]) {
    const k = 1 / (ax * by - bx * ay || 1e-9);
    this.u.uHoleAt.value.set(x, y);
    this.u.uHole.value.set(by * k, -bx * k, -ay * k, ax * k);
  }
  /* what was drawn since clear() shows from the next frame on */
  send() {
    const n = this.n,
      t = this.t;
    this.mesh.visible = n > 0;
    this.tris.visible = t > 0;
    if (this.sheet) {
      this.sheet.card.visible = n + t > 0;
      this.fresh = true;
    } else {
      this.veils[0].visible = t > 0 && this.adds[0];
      this.veils[1].visible = n > 0 && this.adds[1];
    }
    this.mesh.geometry.instanceCount = n;
    this.tris.geometry.setDrawRange(0, t);
    if (n) {
      this.fb.clearUpdateRanges();
      this.cb.clearUpdateRanges();
      this.fb.addUpdateRange(0, n * F);
      this.cb.addUpdateRange(0, n * C);
      this.fb.needsUpdate = this.cb.needsUpdate = true;
    }
    if (t)
      for (const k of ["position", "aColor", "aAdd"]) {
        const a = this.tris.geometry.attributes[k];
        a.clearUpdateRanges();
        a.addUpdateRange(0, t * a.itemSize);
        a.needsUpdate = true;
      }
    if (n || t || this.was) view.dirty = true;
    this.was = n + t;
  }
}
export { HOLE, LIGHT };
