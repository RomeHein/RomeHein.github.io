/* =====================================================================
   SHADERS — how the instances are drawn: boxes and cylinders in their
   flat colours, lit from one side, and surfaces with what is painted on
   them. Colours stay the CSS's sRGB values and blend in sRGB, like the
   browser does (no colour management: view.js).
   ===================================================================== */
import * as THREE from "three";
import { MAX_PAGES } from "./atlas.js";

/* the page, the clock, the 1440×900 world in the window */
export const SHARED = {
  uView: { value: new THREE.Vector4(1, 900, 0, 0) }, // device pixels per CSS pixel, window height, the world's place in it
  uScale: { value: 1 }, // the world's scale
  uPage: { value: new THREE.Vector4(1440, 0, 1, 0) }, // page width, how far it is scrolled…
  uTime: { value: 0 }, // seconds
  uGlow: { value: new THREE.Vector3(0.39, 0.78, 0.86) }, // the city's light: the open face's colour (city.js)
  uCity: { value: null }, // the city as drawn for this frame, the size of the canvas: what shows under the mist
  uPower: { value: 1 }, // how far that light has spread from the cube (the intro switches it on)
};
export const PAGE = /* glsl */ `
uniform vec4 uView, uPage;
uniform vec4 uDeep;
uniform vec3 uGlow;
uniform float uScale, uTime, uPower;
uniform sampler2D uCity;
vec2 pagePx() { return vec2(gl_FragCoord.x / uView.x, uView.y - gl_FragCoord.y / uView.x); }
vec2 worldPx() { return (pagePx() - uView.zw) / uScale; }
// the page: radial-gradient(1400px 900px at 30% 0%, #0b0e55 0%, #070941 45%, #03042a 100%)
vec3 pageBg() {
  float t = length((pagePx() - vec2(0.3 * uPage.x, 0.0)) / vec2(1400.0, 900.0));
  vec3 a = vec3(11.0, 14.0, 85.0) / 255.0, b = vec3(7.0, 9.0, 65.0) / 255.0, c = vec3(3.0, 4.0, 42.0) / 255.0;
  return t < 0.45 ? mix(a, b, t / 0.45) : mix(b, c, clamp((t - 0.45) / 0.55, 0.0, 1.0));
}
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float cloud(vec2 p) { // soft noise, 0…1
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float drift(vec2 w) { // the mist's banks, sliding slowly
  return 0.62 * cloud(w * vec2(0.0065, 0.011) + vec2(0.05, 0.012) * uTime) + 0.38 * cloud(w * vec2(0.015, 0.026) - vec2(0.07, 0.02) * uTime);
}
// the mist's colour at a place of the world: lit from under the cube by the city
vec3 mist(vec2 w) {
  float near = exp(-dot((w - vec2(600.0, 930.0)) / vec2(620.0, 330.0), (w - vec2(600.0, 930.0)) / vec2(620.0, 330.0)));
  return mix(pageBg(), vec3(0.085, 0.07, 0.33) + uGlow * 0.13, 0.25 + 0.65 * near * uPower);
}
// What goes down into the mist. The cube and the tower: by how deep it is in the world, from uDeep.z to uDeep.w (px under
// the middle of what stands at uDeep.xy: its height on screen, its depth)
vec3 sunk(vec3 c, float a) {
  if (uDeep.w == 0.0) return c; // (what does not)
  vec2 w = worldPx();
  float k = (0.8165 * (w.y - uDeep.x) - 0.57735 * (2499.0 - 4999.0 * gl_FragCoord.z - uDeep.y) - uDeep.z) / (uDeep.w - uDeep.z);
  if (k < -0.6) return c;
  k += (drift(w) - 0.5) * 0.9 * smoothstep(-0.6, 0.3, k);
  c = mix(c, mist(w) * a, smoothstep(0.0, 0.75, k)); // into the mist…
  return mix(c, texelFetch(uCity, ivec2(gl_FragCoord.xy), 0).rgb * a, smoothstep(0.4, 1.15, k)); // …and under it, the city
}
`;
/* premultiplied "over", drawn in the order given (three.js would sort see-through objects by itself) */
export const OVER = {
  transparent: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};
const PLACE = /* glsl */ `
attribute vec4 iR0, iR1, iR2;
uniform vec3 uLight, uCam;
uniform vec4 uStand; // which way the face of the cube looks, how far what stands on it has come up (0…1)
uniform float uLum;
vec3 place(vec3 p) { vec4 v = vec4(p, 1.0); return vec3(dot(iR0, v), dot(iR1, v), dot(iR2, v)); }
vec3 stand(vec3 p) { return p - uStand.xyz * max(dot(p, uStand.xyz) - 280.0, 0.0) * (1.0 - uStand.w); }
vec3 turn(vec3 v) { return vec3(dot(iR0.xyz, v), dot(iR1.xyz, v), dot(iR2.xyz, v)); }
`;
const NOWHERE = "gl_Position = vec4(2.0, 2.0, 2.0, 1.0)";
export const BIAS = "0.0000016"; // depth between two surfaces on the same plane (clip space)

const range = [...Array(MAX_PAGES).keys()];
const PAGES = /* glsl */ `
${range.map(i => `uniform sampler2D uP${i};`).join("\n")}
vec4 atlas(float p, vec2 uv) {
${range.map(i => `  if (p < ${i}.5) return texture2D(uP${i}, uv);`).join("\n")}
  return vec4(0.0);
}
`;

/* ---------------- boxes ---------------- */
export const boxMaterial = u =>
  new THREE.ShaderMaterial({
    uniforms: { ...SHARED, ...u },
    vertexShader: /* glsl */ `
      ${PLACE}
      attribute vec4 iTop, iSide, iLit;
      attribute vec2 iMisc; // opacity, brightness
      varying vec4 vColor;
      void main() {
        if (iMisc.x <= 0.002) { ${NOWHERE}; return; }
        vec3 n = normalize(turn(normal));
        // a side takes its lit colour as it turns to the light, the top keeps its own; the face dims them all
        vec4 c = abs(normal.z) > 0.5 ? iTop : mix(iSide, iLit, clamp(-1.3 * dot(uLight, n), 0.0, 1.0));
        vColor = vec4(c.rgb * uLum * iMisc.y, 1.0) * iMisc.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(stand(place(position)), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      varying vec4 vColor;
      void main() { gl_FragColor = vec4(sunk(vColor.rgb, vColor.a), vColor.a); }`,
    side: THREE.DoubleSide,
    ...OVER,
  });

/* ---------------- cylinders ---------------- */
export const cylMaterial = (u, pages) =>
  new THREE.ShaderMaterial({
    uniforms: { ...SHARED, ...u, ...pages },
    vertexShader: /* glsl */ `
      ${PLACE}
      attribute vec4 iTop, iUvA, iMisc; // opacity, brightness, page, squeeze of the top (a cone)
      varying vec2 vUv;
      varying float vAway;
      flat varying vec4 vTop, vRect;
      flat varying float vBody, vPage, vAlpha, vLum;
      void main() {
        if (iMisc.x <= 0.002) { ${NOWHERE}; return; }
        vBody = abs(normal.z) < 0.5 ? 1.0 : 0.0;
        // the body is painted across its outline, left to right on screen, whichever way it is seen
        vec3 axis = normalize(mat3(modelViewMatrix) * turn(vec3(0.0, 0.0, 1.0))), w = cross(axis, vec3(0.0, 0.0, 1.0));
        w = length(w) < 1e-4 ? vec3(1.0, 0.0, 0.0) : normalize(w);
        if (w.x < 0.0) w = -w;
        vec3 n = normalize(mat3(modelViewMatrix) * turn(vec3(normal.xy, 0.0)));
        bool flat_ = iMisc.w > 1.5; // glass: only its outline, a card across its axis
        if (flat_ && normal.z < -0.5) { ${NOWHERE}; return; } // …with no bottom
        vAway = vBody > 0.5 && !flat_ ? -n.z : 0.0;
        float across = 0.5 + 0.5 * dot(n, w);
        vRect = iUvA;
        vPage = iMisc.z;
        vTop = iTop;
        vAlpha = iMisc.x;
        vLum = uLum * iMisc.y;
        vec3 p = position;
        if (flat_ && vBody > 0.5) {
          vec2 s = normalize(vec2(-dot(turn(vec3(0.0, 1.0, 0.0)), uCam), dot(turn(vec3(1.0, 0.0, 0.0)), uCam)));
          if (dot(mat3(modelViewMatrix) * turn(vec3(s, 0.0)), w) < 0.0) s = -s;
          p.xy = 0.5 + s * (across - 0.5);
          vAway = dot(normal.xy, vec2(-s.y, s.x)); // one of its two sheets
        }
        p.xy = 0.5 + (p.xy - 0.5) * mix(1.0, flat_ ? iMisc.w - 2.0 : iMisc.w, p.z);
        // …and along its axis as a card standing in the middle of it would be: what is near its top goes under the lid
        vec2 up = (mat3(modelViewMatrix) * turn(vec3(0.0, 0.0, 1.0))).xy, off = (mat3(modelViewMatrix) * turn(vec3(p.xy - 0.5, 0.0))).xy;
        vUv = mix(iUvA.xy, iUvA.zw, vec2(across, 1.0 - p.z - dot(off, up) / max(dot(up, up), 1e-4)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(stand(place(p)), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      ${PAGES}
      varying vec2 vUv;
      varying float vAway;
      flat varying vec4 vTop, vRect;
      flat varying float vBody, vPage, vAlpha, vLum;
      void main() {
        if (vAway > 0.0) discard; // the far half of the body: glass would show it through the near one
        vec4 c = vBody > 0.5 && vPage > -0.5 ? atlas(vPage, clamp(vUv, vRect.xy, vRect.zw)) : vec4(vTop.rgb * vTop.a, vTop.a);
        c.rgb *= vLum;
        c *= vAlpha;
        if (c.a < 0.004) discard;
        gl_FragColor = vec4(sunk(c.rgb, c.a), c.a);
      }`,
    side: THREE.DoubleSide,
    ...OVER,
  });

/* ---------------- surfaces ---------------- */
/* Drawn twice: first their opaque pixels, which hide what is behind; then, in the order of the page, the soft ones
   (edges, glows, glass) over what is already there. Surfaces on the same plane are kept apart by their rank. */
export const flatMaterial = (u, pages, soft) =>
  new THREE.ShaderMaterial({
    uniforms: { ...SHARED, ...u, ...pages, uSoft: { value: soft ? 1 : 0 } },
    vertexShader: /* glsl */ `
      ${PLACE}
      attribute vec4 iRect, iUvA, iUvB, iColor, iLit;
      attribute vec4 iMisc; // opacity, mix of the two paints, rank, flags
      attribute vec4 iMore; // page of each paint, how it turns to the viewer, brightness
      varying vec2 vUv, vUvB;
      flat varying vec4 vRect, vRectB, vColor, vLit;
      flat varying vec4 vMisc; // opacity, mix, page, page of the second
      flat varying float vLum, vGlow;
      void main() {
        vec2 l = mix(iRect.xy, iRect.zw, position.xy);
        vec3 X = turn(vec3(1.0, 0.0, 0.0)), Y = turn(vec3(0.0, 1.0, 0.0)), Z = turn(vec3(0.0, 0.0, 1.0)), p;
        vec2 c = 0.5 * (iRect.xy + iRect.zw);
        if (iMore.z < 0.5) p = place(vec3(l, 0.0));
        else {
          vec3 A, B;
          float sx = length(X), sy = length(Y);
          if (iMore.z < 1.5) { // turns around its x axis
            A = X; B = normalize(cross(uCam, X)); if (dot(B, Y) < 0.0) B = -B; B *= sy;
          } else if (iMore.z < 2.5) { // stands on its plane and turns around the axis out of it
            A = normalize(cross(Z, uCam)) * sx; B = -normalize(Z) * sy;
          } else { // faces the viewer
            vec3 up = normalize(Z - uCam * dot(Z, uCam)); B = -up * sy; A = normalize(cross(-up, uCam)) * sx;
          }
          p = place(vec3(c, 0.0)) + A * (l.x - c.x) + B * (l.y - c.y);
          Z = uCam;
        }
        float flags = iMisc.w, back = mod(flags, 2.0), dims = mod(floor(flags / 2.0), 2.0);
        vGlow = mod(floor(flags / 4.0), 2.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(stand(p), 1.0);
        gl_Position.z -= (iMisc.z + 1.0) * ${BIAS} * gl_Position.w;
        // (what lies flat on a face, or on what stands on it, is not seen from behind: its glow would show past the cube's edge)
        if (iMisc.x <= 0.002 || ((back > 0.5 || dot(normalize(Z), uStand.xyz) > 0.99) && (mat3(modelViewMatrix) * Z).z <= 0.0)) ${NOWHERE};
        vUv = mix(iUvA.xy, iUvA.zw, position.xy);
        vUvB = mix(iUvB.xy, iUvB.zw, position.xy);
        vRect = iUvA;
        vRectB = iUvB;
        vColor = iColor;
        vLit = vec4(iLit.rgb, iLit.a * clamp(-1.3 * dot(uLight, normalize(Z)), 0.0, 1.0));
        vMisc = vec4(iMisc.xy, iMore.xy);
        vLum = (dims > 0.5 ? uLum : 1.0) * iMore.w;
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      ${PAGES}
      uniform float uSoft;
      varying vec2 vUv, vUvB;
      flat varying vec4 vRect, vRectB, vColor, vLit, vMisc;
      flat varying float vLum, vGlow;
      void main() {
        vec4 c = vMisc.z < -0.5 ? vec4(vColor.rgb * vColor.a, vColor.a) : atlas(vMisc.z, clamp(vUv, vRect.xy, vRect.zw));
        if (vMisc.y > 0.0) c = mix(c, vMisc.w < -0.5 ? vec4(0.0) : atlas(vMisc.w, clamp(vUvB, vRectB.xy, vRectB.zw)), vMisc.y);
        c.rgb = mix(c.rgb, vLit.rgb * c.a, vLit.a);
        c.rgb *= vLum;
        c *= vMisc.x;
        c.rgb = sunk(c.rgb, c.a);
        if (uSoft < 0.5) {
          if (c.a < 0.996 || vGlow > 0.5) discard;
          c.a = 1.0;
        } else {
          if (c.a < 0.003 || (c.a >= 0.996 && vGlow < 0.5)) discard;
          if (vGlow > 0.5) c.a = 0.0; // light adds up
        }
        gl_FragColor = c;
      }`,
    side: THREE.DoubleSide,
    ...OVER,
    depthWrite: !soft,
  });
