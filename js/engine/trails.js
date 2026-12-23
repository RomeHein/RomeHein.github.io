/* =====================================================================
   TRAILS — light running along the copper: every path of a drawing that
   carries it (class pulse, fx-pulse, flow or live) is a ribbon laid once
   on its plane; its dash, colour and glow are worked out per pixel from
   a few numbers, the only thing sent to the GPU while it runs.
   ===================================================================== */
import * as THREE from "three";
import { SHARED, PAGE, OVER, BIAS, CALM } from "./shaders.js";
import { rgba, len } from "./css.js";
import { apply } from "./mat.js";
import { dropShadows } from "./svg.js";

/* ---------------- outlines ---------------- */
const known = new Map(); // d → its points and its length
const NUM = /-?[\d.]+(?:e-?\d+)?/g;
let pen = null;
/* a path as a polyline: { pts: [[x, y], …], at: [distance of each point], len } */
export function polyline(d) {
  let l = known.get(d);
  if (l) return l;
  const pts = [];
  if (/^[MLHV\s\d.,e-]+$/.test(d)) {
    let x = 0,
      y = 0;
    for (const [, c, a] of d.matchAll(/([MLHV])([^MLHV]*)/g)) {
      const v = (a.match(NUM) || []).map(Number);
      if (c === "H" || c === "V")
        for (const n of v) {
          if (c === "H") x = n;
          else y = n;
          pts.push([x, y]);
        }
      else for (let i = 0; i + 1 < v.length; i += 2) pts.push([(x = v[i]), (y = v[i + 1])]);
    }
  } else {
    // curves: the browser measures them
    pen = pen || document.createElementNS("http://www.w3.org/2000/svg", "path");
    pen.setAttribute("d", d);
    const L = pen.getTotalLength(),
      n = Math.max(2, Math.ceil(L / 3));
    for (let i = 0; i <= n; i++) {
      const p = pen.getPointAtLength((L * i) / n);
      pts.push([p.x, p.y]);
    }
  }
  const out = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-4),
    at = [0];
  for (let i = 1; i < out.length; i++) at.push(at[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
  l = { pts: out, at, len: at[at.length - 1] || 0 };
  known.set(d, l);
  return l;
}
/* the point at a distance along it */
export function pointAt(d, s) {
  const { pts, at } = polyline(d);
  let i = 1;
  while (i < pts.length - 1 && at[i] < s) i++;
  const a = pts[i - 1],
    b = pts[i] || a,
    t = Math.min(1, Math.max(0, (s - at[i - 1]) / (at[i] - at[i - 1] || 1)));
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t };
}

const ROWS = 4; // texels per path
const material = (u, tex) =>
  new THREE.ShaderMaterial({
    uniforms: { ...SHARED, ...u, uState: tex },
    vertexShader: /* glsl */ `
      attribute vec2 aAlong; // distance along the path, across it
      attribute float aId;
      uniform sampler2D uState;
      uniform vec4 uStand;
      uniform vec3 uDim;
      ${CALM}
      varying vec2 vAt;
      flat varying vec4 vColor, vDash, vGlow, vHalo;
      void main() {
        int i = int(aId);
        vColor = texelFetch(uState, ivec2(0, i), 0); // colour, opacity
        vDash = texelFetch(uState, ivec2(1, i), 0); // on, period, offset, half the width
        vGlow = texelFetch(uState, ivec2(2, i), 0); // glows, length, rank
        vHalo = texelFetch(uState, ivec2(3, i), 0); // the glow's colour, opacity
        vColor.rgb = calm(vColor.rgb) * uDim;
        vHalo.rgb = calm(vHalo.rgb) * uDim;
        vAt = aAlong;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z -= (vGlow.w + 1.5) * ${BIAS} * gl_Position.w;
        if (vColor.a <= 0.003 || (mat3(modelViewMatrix) * uStand.xyz).z < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // (the face is turned away)
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      varying vec2 vAt;
      flat varying vec4 vColor, vDash, vGlow, vHalo;
      float erf(float x) { float a = abs(x), t = 1.0 + a * (0.278393 + a * (0.230389 + a * (0.000972 + a * 0.078108))); t *= t; return sign(x) * (1.0 - 1.0 / (t * t)); }
      // a bar from a to b, blurred: how much of it reaches x
      float bar(float x, float a, float b, float s) { float k = 0.70711 / s; return 0.5 * (erf((x - a) * k) - erf((x - b) * k)); }
      void main() {
        float on = vDash.x, period = vDash.y, hw = vDash.w, len = vGlow.z, y = abs(vAt.y);
        float k0 = floor((vAt.x + vDash.z) / period), d = 1e5, g1 = 0.0, g2 = 0.0;
        for (float k = k0 - 1.0; k < k0 + 1.5; k += 1.0) {
          float a = max(0.0, k * period - vDash.z), b = min(len, k * period - vDash.z + on);
          if (b <= a) continue;
          d = min(d, length(vec2(max(max(a - vAt.x, vAt.x - b), 0.0), y))); // round ends
          if (vGlow.x > 0.0) g1 += bar(vAt.x, a - 0.6 * hw, b + 0.6 * hw, vGlow.x);
          if (vGlow.y > 0.0) g2 += bar(vAt.x, a - 0.6 * hw, b + 0.6 * hw, vGlow.y);
        }
        if (g1 > 0.0) g1 *= bar(y, -hw, hw, vGlow.x);
        if (g2 > 0.0) g2 *= bar(y, -hw, hw, vGlow.y);
        float e = fwidth(vAt.y) * 0.7 + 1e-4, core = 1.0 - smoothstep(hw - e, hw + e, d), glow = 1.0 - (1.0 - g1) * (1.0 - g2);
        glow *= vHalo.a * (1.0 - core);
        float a = (core + glow) * vColor.a * above();
        if (a <= 0.003) discard;
        gl_FragColor = vec4((vColor.rgb * core + vHalo.rgb * glow) / (core + glow) * a, a);
      }`,
    side: THREE.DoubleSide,
    ...OVER,
    depthWrite: false,
  });

export class Trails {
  constructor(u, order) {
    this.tex = { value: null };
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material(u, this.tex));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    this.list = [];
    this.dirty = false;
  }
  /* the ribbons of these paths, each on the plane of its drawing */
  build(list) {
    this.list = list;
    this.mesh.visible = list.length > 0;
    if (!list.length) return;
    const pos = [],
      along = [],
      id = [],
      ix = [];
    list.forEach((p, i) => {
      p.slot = i;
      const { pts, at } = polyline(p.attrs.d),
        svg = p.drawing,
        v = svg.box,
        m = svg.world,
        h = p.hw + 2.4 * Math.max(...p.glows, 0) + 1,
        n = pts.length;
      if (n < 2) return;
      p.room = h;
      // two points longer than the path, for its round ends and their glow
      const dir = (a, b) => {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      };
      const first = dir(pts[0], pts[1]),
        last = dir(pts[n - 2], pts[n - 1]),
        P = [[pts[0][0] - first[0] * h, pts[0][1] - first[1] * h], ...pts.slice(), [pts[n - 1][0] + last[0] * h, pts[n - 1][1] + last[1] * h]],
        A = [-h, ...at, at[n - 1] + h];
      const base = pos.length / 3;
      P.forEach((q, j) => {
        const a = dir(P[Math.max(0, j - 1)], P[Math.max(1, j)]),
          b = dir(P[Math.min(P.length - 2, j)], P[Math.min(P.length - 1, j + 1)]),
          t = [a[0] + b[0], a[1] + b[1]],
          l = Math.hypot(...t) || 1,
          nx = -t[1] / l,
          ny = t[0] / l,
          k = 1 / Math.max(0.4, nx * -a[1] + ny * a[0]); // mitre: the ribbon keeps its width around a bend
        for (const s of [1, -1]) {
          const X = (q[0] + nx * h * s * k - v.vx) * v.s + v.x,
            Y = (q[1] + ny * h * s * k - v.vy) * v.s + v.y;
          pos.push(...apply(m, X, Y));
          along.push(A[j], h * s);
          id.push(i);
        }
        if (j) {
          const o = base + 2 * j;
          ix.push(o - 2, o - 1, o + 1, o - 2, o + 1, o);
        }
      });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("aAlong", new THREE.BufferAttribute(new Float32Array(along), 2));
    g.setAttribute("aId", new THREE.BufferAttribute(new Float32Array(id), 1));
    g.setIndex(ix);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    if (!this.tex.value || this.tex.value.image.height < list.length) {
      if (this.tex.value) this.tex.value.dispose();
      const n = Math.ceil(list.length / 16) * 16,
        t = new THREE.DataTexture(new Float32Array(n * ROWS * 4), ROWS, n, THREE.RGBAFormat, THREE.FloatType);
      this.tex.value = t;
    }
    for (const p of list) this.write(p);
  }
  /* where a path's light is now */
  write(p) {
    if (!this.tex.value || p.slot < 0) return;
    const f = this.tex.value.image.data,
      o = p.slot * ROWS * 4,
      L = p.length,
      [r, g, b, a] = p.ink,
      on = p.dash ? p.dash[0] : L,
      period = p.dash ? on + p.dash[1] : 2 * L + 100,
      at = p.dash ? p.dashAt || 0 : 0;
    // nothing of a lone dash outside the path
    const out = p.dash && period > L && (((at % period) + period) % period >= on && ((at % period) + period) % period <= period - L);
    f[o] = r;
    f[o + 1] = g;
    f[o + 2] = b;
    f[o + 3] = out || p.gone ? 0 : a * p.alpha;
    f[o + 4] = on;
    f[o + 5] = period;
    f[o + 6] = at;
    f[o + 7] = p.hw;
    f[o + 8] = p.glows[0] || 0;
    f[o + 9] = p.glows[1] || 0;
    f[o + 10] = L;
    f[o + 11] = p.drawing.rank || 0;
    f.set(p.halo, o + 12);
    this.dirty = true;
  }
  send() {
    if (!this.dirty) return false;
    this.dirty = false;
    if (this.tex.value) this.tex.value.needsUpdate = true;
    return true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    if (this.tex.value) this.tex.value.dispose();
  }
}
/* a path's stroke, from its style */
export function trackLook(p) {
  const s = p.cs,
    at = p.attrs || {},
    glows = [];
  for (let q = p; q; q = q.tag === "svg" ? null : q.parent) if (q.cs && q.cs.filter) glows.push(...dropShadows(q.cs.filter));
  const was = p.hw,
    ink = s.stroke || at.stroke || "none";
  p.ink = ink === "none" ? [0, 0, 0, 0] : rgba(/currentcolor/i.test(ink) ? s.color : ink);
  p.hw = len(s.strokeWidth ?? at["stroke-width"] ?? 1) / 2;
  p.glows = glows.slice(0, 2).map(g => g.blur);
  p.halo = glows.length && !/currentcolor/i.test(glows[0].color) ? rgba(glows[0].color) : [...p.ink.slice(0, 3), 1]; // currentColor: the ink's
  const d = s.strokeDasharray ?? at["stroke-dasharray"],
    v = d && d !== "none" ? String(d).match(NUM).map(Number) : null;
  p.dash = v && [v[0], v[1] ?? v[0]];
  if (s.strokeDashoffset !== undefined && !p.runs) p.dashAt = parseFloat(s.strokeDashoffset) || 0;
  p.length = polyline(at.d || "").len;
  const moved = p.laidD !== undefined && p.laidD !== at.d;
  p.laidD = at.d;
  return moved || p.room === undefined || p.hw + 2.4 * Math.max(...p.glows, 0) > p.room || (was !== undefined && was < p.hw);
}
