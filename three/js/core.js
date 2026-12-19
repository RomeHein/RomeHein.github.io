/* =====================================================================
   CORE — what every part of the scene is built with: the helpers of the
   engine under one roof, easing curves, reduced motion.
   ===================================================================== */
export { Part, div, box, cyl, px, textPart } from "./engine/part.js";
export { onFrame, offFrame, tween, clock } from "./engine/motion.js";
export { view, hurry } from "./engine/view.js";
export { capture, onPlane, outlineOf, pick, toClient, toWorld } from "./engine/input.js";
import { clock } from "./engine/motion.js";
import { html } from "./scene.js";

/* a part, by selector (the page's own elements: document.querySelector) */
export const $ = s => html.querySelector(s);
export const $$ = s => html.querySelectorAll(s);
export const el = s => document.querySelector(s);

/* visitors who ask for less motion: every move goes straight to its end, only the lights keep breathing (the rules' own
   animations) */
export const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
clock.still = reduce;
/* easing: in-out cubic, out cubic */
export const eio = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  eout = t => 1 - Math.pow(1 - t, 3);
