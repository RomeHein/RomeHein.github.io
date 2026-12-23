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
  uPower: { value: 1 }, // how far that light has spread from the cube (the intro switches it on)
};
export const PAGE = /* glsl */ `
uniform vec4 uView, uPage;
uniform vec3 uGlow;
uniform vec4 uSill[3];
uniform float uScale, uTime, uPower;
vec2 pagePx() { return vec2(gl_FragCoord.x / uView.x, uView.y - gl_FragCoord.y / uView.x); }
vec2 worldPx() { return (pagePx() - uView.zw) / uScale; }
// the page: radial-gradient(1400px 900px at 30% 0%, #0b0e55 0%, #070941 45%, #03042a 100%)
vec3 pageBg() {
  float t = length((pagePx() - vec2(0.3 * uPage.x, 0.0)) / vec2(1400.0, 900.0));
  vec3 a = vec3(11.0, 14.0, 85.0) / 255.0, b = vec3(7.0, 9.0, 65.0) / 255.0, c = vec3(3.0, 4.0, 42.0) / 255.0;
  return t < 0.45 ? mix(a, b, t / 0.45) : mix(b, c, clamp((t - 0.45) / 0.55, 0.0, 1.0));
}
// What stands on the board shows only above it: it comes up through it (intro.js). uSill, for each: its middle and half its
// width on screen, how low its front corner touches the board, 1. How much of the pixel is above: 0…1
float above() {
  if (uSill[0].w < 0.5) return 1.0;
  vec2 w = worldPx();
  for (int i = 0; i < 3; i++) {
    float x = abs(w.x - uSill[i].x);
    if (uSill[i].w > 0.5 && x < uSill[i].y + 3.0) return clamp((uSill[i].z - x * 0.57735 - w.y) * uScale * uView.x + 0.5, 0.0, 1.0);
  }
  return 1.0;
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
const SKY = "const vec3 SKY = vec3(0.74, 0.76, 0.92); // the light on what looks up";
/* a face whose yellows turn to the cube's violet as it leaves the top (uCalm, 0…1: orientation.js) */
export const CALM = /* glsl */ `
uniform float uCalm;
vec3 calm(vec3 c) {
  float top = max(c.r, max(c.g, c.b)), yellow = clamp(6.0 * (min(c.r, c.g) - c.b) / max(top, 0.001), 0.0, 1.0);
  return mix(c, top * vec3(0.44, 0.37, 0.84), yellow * uCalm);
}
`;
const PLACE = /* glsl */ `
${CALM}attribute vec4 iR0, iR1, iR2;
uniform vec3 uLight, uCam;
uniform vec4 uStand; // which way the face of the cube looks, how far what stands on it has come up (0…1)
uniform vec3 uLum; // the light the face gets
uniform vec3 uUp; // straight up, as the face sees it: 1 long when the face is upright, 0 when it lies on top
uniform vec3 uDim; // what is painted on the face (traces, labels, the wall itself): 1 on top, less when it is upright
${SKY}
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
        // on an upright face, the side that looks up is the one in the light: without it, what sticks out looks sunk in
        float sky = abs(normal.z) > 0.5 ? 0.0 : clamp(dot(uUp, n), 0.0, 1.0);
        c.rgb = mix(c.rgb, max(iTop.rgb, iLit.rgb), sky);
        vColor = vec4(calm(c.rgb) * mix(uLum, SKY, sky) * iMisc.y, 1.0) * iMisc.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(stand(place(position)), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      varying vec4 vColor;
      void main() {
        float a = above();
        if (a <= 0.0) discard;
        gl_FragColor = vColor * a;
      }`,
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
      varying float vAway, vSky;
      flat varying vec4 vTop, vRect;
      flat varying float vBody, vPage, vAlpha;
      flat varying vec3 vLum;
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
        // on an upright face, it is lit from above instead: its bright band goes to the side that looks up
        vSky = 0.0;
        if (vBody > 0.5 && !flat_) {
          vSky = dot(uUp, normalize(turn(vec3(normal.xy, 0.0))));
          across = mix(across, 0.4 + 0.38 * vSky / max(length(uUp), 0.01), min(1.0, length(uUp)));
        }
        vUv = mix(iUvA.xy, iUvA.zw, vec2(across, 1.0 - p.z - dot(off, up) / max(dot(up, up), 1e-4)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(stand(place(p)), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      ${PAGES}
      ${CALM}
      ${SKY}
      varying vec2 vUv;
      varying float vAway, vSky;
      flat varying vec4 vTop, vRect;
      flat varying float vBody, vPage, vAlpha;
      flat varying vec3 vLum;
      void main() {
        if (vAway > 0.0) discard; // the far half of the body: glass would show it through the near one
        vec4 c = vBody > 0.5 && vPage > -0.5 ? atlas(vPage, clamp(vUv, vRect.xy, vRect.zw)) : vec4(vTop.rgb * vTop.a, vTop.a);
        c.rgb = calm(c.rgb) * mix(vLum, SKY, 0.8 * clamp(vSky, 0.0, 1.0));
        c *= vAlpha * above();
        if (c.a < 0.004) discard;
        gl_FragColor = c;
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
      varying vec3 vRim; // from its middle; how much that is upwards
      flat varying vec4 vRect, vRectB, vColor, vLit;
      flat varying vec4 vMisc; // opacity, mix, page, page of the second
      flat varying float vGlow;
      flat varying vec3 vLum;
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
        // the side of a box that looks up; the edge of a round thing, where it does (the fragments')
        float sky = vLit.a >= 0.0 && iLit.a > 0.0 ? clamp(dot(uUp, normalize(Z)), 0.0, 1.0) : 0.0;
        vLit = mix(vLit, vec4(iLit.rgb, 1.0), sky);
        vLum = (dims > 0.5 ? mix(uLum, SKY, sky) : uDim) * iMore.w;
        vRim = mod(floor(flags / 8.0), 2.0) > 0.5 ? vec3(l - c, dot(uUp, turn(vec3(l - c, 0.0)))) : vec3(1.0, 0.0, 0.0);
      }`,
    fragmentShader: /* glsl */ `
      ${PAGE}
      ${PAGES}
      ${CALM}
      uniform float uSoft;
      varying vec2 vUv, vUvB;
      varying vec3 vRim;
      flat varying vec4 vRect, vRectB, vColor, vLit, vMisc;
      flat varying float vGlow;
      flat varying vec3 vLum;
      void main() {
        vec4 c = vMisc.z < -0.5 ? vec4(vColor.rgb * vColor.a, vColor.a) : atlas(vMisc.z, clamp(vUv, vRect.xy, vRect.zw));
        if (vMisc.y > 0.0) c = mix(c, vMisc.w < -0.5 ? vec4(0.0) : atlas(vMisc.w, clamp(vUvB, vRectB.xy, vRectB.zw)), vMisc.y);
        c.rgb = mix(c.rgb, vLit.rgb * c.a, vLit.a);
        float rim = max(0.0, vRim.z / max(length(vRim.xy), 0.01));
        c.rgb = mix(calm(c.rgb) * vLum, vec3(0.5, 0.52, 0.76) * c.a, 0.85 * rim * rim);
        c *= vMisc.x * above();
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
