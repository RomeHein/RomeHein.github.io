/* =====================================================================
   SHARED — what every material shares: the page and world mapping, the
   clock, the page background and the cube's fade, as uniforms and GLSL.
   Colours stay the CSS's sRGB values and blend in sRGB, like the browser
   does (no colour management: main.js).
   ===================================================================== */
import * as THREE from "three";

export const SHARED = {
  uView: { value: new THREE.Vector4(1, 900, 0, 0) }, // device pixel ratio, viewport height (CSS px), world offset x, y
  uScale: { value: 1 }, // world scale (the 1440×900 composition fitted to the window)
  uViewW: { value: 1440 }, // viewport width (CSS px)
  uTime: { value: 0 }, // seconds
};

export const PAGE = /* glsl */ `
uniform vec4 uView;
uniform float uScale, uViewW, uTime;
vec2 pagePx() { return vec2(gl_FragCoord.x / uView.x, uView.y - gl_FragCoord.y / uView.x); }
vec2 worldPx() { return (pagePx() - uView.zw) / uScale; }
// the page: radial-gradient(1400px 900px at 30% 0%, #0b0e55 0%, #070941 45%, #03042a 100%)
vec3 pageBg() {
  float t = length((pagePx() - vec2(0.3 * uViewW, 0.0)) / vec2(1400.0, 900.0));
  vec3 a = vec3(11.0, 14.0, 85.0) / 255.0, b = vec3(7.0, 9.0, 65.0) / 255.0, c = vec3(3.0, 4.0, 42.0) / 255.0;
  return t < 0.45 ? mix(a, b, t / 0.45) : mix(b, c, clamp((t - 0.45) / 0.55, 0.0, 1.0));
}
// the cube dissolves into the background from 62 % to 93 % of the world's height (.cube-fade)
float cubeFade() { return 1.0 - clamp((worldPx().y / 900.0 - 0.62) / 0.31, 0.0, 1.0); }
`;

/* premultiplied "over", kept in the opaque list: layers are ordered by renderOrder only */
export const OVER = {
  transparent: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};
