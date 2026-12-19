/* =====================================================================
   BACKDROP — what never moves: the page background, the background cubes
   and the tower, drawn from the extractor's images. On them, what lives:
   pulses along the background cubes' traces, the nixie tubes' flicker and
   hum, the 14-segment display's scrolling message.
   ===================================================================== */
import * as THREE from "three";
import { SHARED, PAGE, OVER } from "./glsl.js";
import { rgb } from "./math.js";

const HIDE = "gl_Position = vec4(2.0, 2.0, 2.0, 1.0)";
/* a rectangle of the world, [x, y, w, h] in its pixels, with uv (0, 0) at its top left */
function rectGeo([x, y, w, h]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([x, y, 0, x + w, y, 0, x + w, y + h, 0, x, y + h, 0], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
const layer = (mesh, order) => {
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  return mesh;
};
/* an image of the DOM site, where it was taken */
function image(tex, rect, order) {
  return layer(
    new THREE.Mesh(
      rectGeo(rect),
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: tex } },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform sampler2D uMap; varying vec2 vUv; void main() { gl_FragColor = texture2D(uMap, vUv); }`,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide, // under the y flip, winding says nothing
        ...OVER,
      }),
    ),
    order,
  );
}

/* ---------------- the page background: one triangle over the whole view ---------------- */
function pageBackground() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return layer(
    new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: SHARED,
        vertexShader: `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `${PAGE} void main() { gl_FragColor = vec4(pageBg(), 1.0); }`,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide, // under the y flip, winding says nothing
      }),
    ),
    0,
  );
}

/* ---------------- pulses along the background cubes' traces (background.js bgPulse) ---------------- */
const BG_COLORS = ["#63c6dc", "#b64fd8", "#ffb547", "#58a9ff"];
function bgPulses(traces) {
  const n = traces.length,
    state = new Float32Array(n * 2 * 4); // row 0: start (s), duration (s), dash length, path length; row 1: colour
  for (let i = 0; i < n; i++) state[4 * i] = -1e6;
  const stateTex = new THREE.DataTexture(state, n, 2, THREE.RGBAFormat, THREE.FloatType);
  stateTex.needsUpdate = true;
  const byLayer = [0, 1].map(front => {
    let V = 0;
    const mine = traces.map((t, i) => ({ t, i })).filter(({ t }) => t.front === front);
    for (const { t } of mine) V += t.pts.length; // 2 vertices per point
    const pos = new Float32Array(V * 3),
      along = new Float32Array(V * 2),
      info = new Float32Array(V * 2), // trace, opacity
      ix = [];
    const blur = front ? 1.6 : 0.6,
      h = 1.2 + 2 * blur;
    let v = 0;
    for (const { t, i } of mine) {
      const P = [];
      for (let j = 0; j < t.pts.length; j += 2) P.push([t.pts[j], t.pts[j + 1]]);
      let d = 0;
      P.forEach((p, j) => {
        if (j) d += Math.hypot(p[0] - P[j - 1][0], p[1] - P[j - 1][1]);
        const a = P[Math.max(0, j - 1)],
          b = P[Math.min(P.length - 1, j + 1)],
          tx = b[0] - a[0],
          ty = b[1] - a[1],
          l = Math.hypot(tx, ty) || 1;
        for (const side of [1, -1]) {
          pos.set([p[0] - (ty / l) * h * side, p[1] + (tx / l) * h * side, 0], 3 * v);
          along.set([d, h * side], 2 * v);
          info.set([i, t.op], 2 * v);
          v++;
        }
        if (j) ix.push(v - 4, v - 3, v - 1, v - 4, v - 1, v - 2);
      });
      t.len = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aAlong", new THREE.BufferAttribute(along, 2));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 2));
    geo.setIndex(ix);
    return layer(
      new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          uniforms: { ...SHARED, uState: { value: stateTex }, uBlur: { value: blur }, uBack: { value: front ? 0 : 1 } },
          vertexShader: /* glsl */ `
            attribute vec2 aAlong, aInfo;
            varying vec2 vAlong;
            flat varying vec2 vInfo;
            void main() { vAlong = aAlong; vInfo = aInfo; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: /* glsl */ `
            ${PAGE}
            uniform sampler2D uState;
            uniform float uBlur, uBack;
            varying vec2 vAlong;
            flat varying vec2 vInfo;
            void main() {
              vec4 s = texelFetch(uState, ivec2(int(vInfo.x), 0), 0), col = texelFetch(uState, ivec2(int(vInfo.x), 1), 0);
              float p = (uTime - s.x) / s.y;
              if (p <= 0.0 || p >= 1.0) discard;
              p = p * p * (3.0 - 2.0 * p); // ease-in-out, which the opacity keyframes follow too
              float head = p * (s.z + s.w), tail = head - s.z;
              float a = smoothstep(tail - uBlur, tail + uBlur, vAlong.x) * (1.0 - smoothstep(head - uBlur, head + uBlur, vAlong.x));
              a *= 1.0 - smoothstep(1.2 - uBlur, 1.2 + uBlur, abs(vAlong.y));
              a *= (p < 0.15 ? 0.9 * p / 0.15 : 0.9) * vInfo.y;
              // the back cubes fade out towards the bottom (their mask: 55 % → 92 %)
              if (uBack > 0.5) a *= 1.0 - clamp((worldPx().y / 900.0 - 0.55) / 0.37, 0.0, 1.0);
              if (a <= 0.003) discard;
              gl_FragColor = vec4(col.rgb * a, a);
            }`,
          depthTest: false,
          depthWrite: false,
          side: THREE.DoubleSide,
          ...OVER,
        }),
      ),
      front ? 1 : 2,
    );
  });
  // now and then a random trace carries a pulse (not while the cube rolls)
  let next = 0;
  const tick = (now, rolling) => {
    if (now < next) return;
    next = now + 500 + Math.random() * 1300;
    if (rolling) return;
    const i = Math.floor(Math.random() * n),
      t = traces[i],
      c = rgb(BG_COLORS[Math.floor(Math.random() * 4)]);
    state.set([now / 1000, (900 + t.len * 4) / 1000, Math.max(18, t.len * 0.18), t.len], 4 * i);
    state.set([...c, 1], 4 * (n + i));
    stateTex.needsUpdate = true;
  };
  return { back: byLayer[0], front: byLayer[1], tick };
}

/* ---------------- the tower: its image, the tubes blended with their cold image as they flicker ---------------- */
const FLICK = [
  [0, 1],
  [0.08, 0.25],
  [0.14, 1],
  [0.22, 0.5],
  [0.3, 0.08],
  [0.38, 0.9],
  [0.46, 0.35],
  [0.54, 1],
];
function tower(data, on, off) {
  const T = data.tubes.length,
    level = new Array(T).fill(1),
    flicks = new Array(T).fill(-1e6);
  const mesh = layer(
    new THREE.Mesh(
      rectGeo(data.on.rect),
      new THREE.ShaderMaterial({
        uniforms: {
          uOn: { value: on },
          uOff: { value: off },
          uOnRect: { value: new THREE.Vector4(...data.on.rect) },
          uOffRect: { value: new THREE.Vector4(...data.off.rect) },
          uTubes: { value: data.tubes.map(([x, y]) => new THREE.Vector2(x, y)) },
          uLevel: { value: level },
          uHum: { value: 0 },
        },
        vertexShader: `varying vec2 vWorld; void main() { vWorld = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uOn, uOff;
          uniform vec4 uOnRect, uOffRect;
          uniform vec2 uTubes[${T}];
          uniform float uLevel[${T}], uHum;
          varying vec2 vWorld;
          void main() {
            vec4 c = texture2D(uOn, (vWorld - uOnRect.xy) / uOnRect.zw);
            vec2 q = (vWorld - uOffRect.xy) / uOffRect.zw;
            if (q.x >= 0.0 && q.y >= 0.0 && q.x <= 1.0 && q.y <= 1.0) {
              float cold = 0.0, lit = 0.0;
              for (int i = 0; i < ${T}; i++) {
                float k = 1.0 - smoothstep(24.0, 40.0, length(vWorld - uTubes[i]));
                cold = max(cold, k * (1.0 - uLevel[i]));
                lit = max(lit, k * uLevel[i]);
              }
              c = mix(c, texture2D(uOff, q), cold);
              c.rgb *= 1.0 + 0.12 * uHum * lit; // hum: the lit glyphs breathe (brightness 1 → 1.12)
            }
            gl_FragColor = c;
          }`,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide, // under the y flip, winding says nothing
        ...OVER,
      }),
    ),
    3,
  );
  const u = mesh.material.uniforms;
  let next = 3500;
  const flick = (i, now) => (flicks[i] = now);
  const tick = (now, rolling) => {
    // tower.js randomFlicker: one tube, sometimes a second one right after
    if (now >= next) {
      next = now + (rolling ? 800 : 1600 + Math.random() * 3800);
      if (!rolling) {
        flick(Math.floor(Math.random() * T), now);
        if (Math.random() < 0.25) flick(Math.floor(Math.random() * T), now + 220);
      }
    }
    for (let i = 0; i < T; i++) {
      const ph = (now - flicks[i]) / 700;
      level[i] = ph < 0 || ph >= 1 ? 1 : FLICK.filter(f => f[0] <= ph).pop()[1];
    }
    const ph = (now / 3200) % 1,
      x = ph < 0.5 ? 2 * ph : 2 - 2 * ph;
    u.uHum.value = x * x * (3 - 2 * x);
  };
  return { mesh, tick };
}

/* ---------------- the 14-segment display: the message scrolls one digit every 120 ms ---------------- */
function display(data) {
  const keys = [...new Set(data.segs.map(s => s.k))],
    pos = [],
    col = [],
    seg = [],
    L = rgb("#9ccdff"),
    D = rgb("#3f8ae8");
  for (const s of data.segs) {
    const p = s.pts,
      tri = [0, 1, 2, 0, 2, 3];
    for (const k of tri) {
      pos.push(p[2 * k], p[2 * k + 1], 0);
      col.push(...(s.l ? L : D));
      seg.push(s.d * keys.length + keys.indexOf(s.k));
    }
  }
  const N = data.ndig * keys.length,
    lit = new Uint8Array(N),
    litTex = new THREE.DataTexture(lit, N, 1, THREE.RedFormat, THREE.UnsignedByteType);
  litTex.needsUpdate = true;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aColor", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aSeg", new THREE.Float32BufferAttribute(seg, 1));
  const mesh = layer(
    new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { uLit: { value: litTex } },
        vertexShader: /* glsl */ `
          attribute vec3 aColor;
          attribute float aSeg;
          uniform sampler2D uLit;
          flat varying vec3 vColor;
          void main() {
            vColor = aColor;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            if (texelFetch(uLit, ivec2(int(aSeg), 0), 0).r < 0.5) ${HIDE};
          }`,
        fragmentShader: `flat varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.0); }`,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide, // under the y flip, winding says nothing
      }),
    ),
    4,
  );
  const tape = " ".repeat(data.ndig) + data.marquee + "   ";
  let at = 0,
    next = 0;
  const show = text => {
    lit.fill(0);
    [...text].forEach((ch, d) =>
      (data.glyph[ch] || "").split(" ").forEach(k => {
        const j = keys.indexOf(k);
        if (j >= 0) lit[d * keys.length + j] = 255;
      }),
    );
    litTex.needsUpdate = true;
  };
  const tick = (now, rolling) => {
    if (now < next) return;
    next = now + 120;
    if (rolling) return;
    show((tape + tape).slice(at, at + data.ndig));
    at = (at + 1) % tape.length;
  };
  return { mesh, tick };
}

export function buildBackdrop(data, tex) {
  const pulses = bgPulses(data.bg.traces),
    tw = tower(data.tower, tex.tower, tex.tubesOff),
    dsp = display(data.tower);
  const back = new THREE.Group(),
    front = new THREE.Group();
  back.add(pageBackground(), layer(image(tex.bgBack, data.bg.back.rect), 1), pulses.back, tw.mesh, dsp.mesh);
  front.add(layer(image(tex.bgFront, data.bg.front.rect), 0), pulses.front);
  const tick = (now, rolling) => {
    pulses.tick(now, rolling);
    tw.tick(now, rolling);
    dsp.tick(now, rolling);
  };
  return { back, front, tick };
}
