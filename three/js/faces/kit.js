/* =====================================================================
   KIT — what the web face's workstation and the maker face's factory are
   both built and moved with.
   ===================================================================== */
import { div, eio, onFrame, px, reduce } from "../core.js";
import { words } from "../scene.js";

/* a group: things that move together */
export const mkG = (parent, x = 0, y = 0, tr = "") => div("mk-g", parent, { left: px(x), top: px(y), transform: tr });
/* fn(0 → 1, eased) over `dur` ms, dropped as soon as its run is over (`on()`: is it still going?) */
export const during = (on, dur, fn, ease = eio) =>
  new Promise(res => {
    if (reduce) {
      fn(1);
      return res();
    }
    const t0 = performance.now();
    const step = now => {
      if (!on()) return res();
      const t = Math.max(0, Math.min(1, (now - t0) / dur));
      fn(ease(t));
      t < 1 ? onFrame(step) : res();
    };
    onFrame(step);
  });
export const mkWait = (gen, ms) => new Promise(r => setTimeout(r, reduce ? 0 : ms));
export const SW_MONO = "'Share Tech Mono', ui-monospace, monospace";
const SW_BODY = "'Chakra Petch', system-ui, sans-serif",
  ruler = document.createElement("canvas").getContext("2d"),
  fitted = new Map(); // label → what it was fitted with
/* Labels are sized by measurement: each one gets the largest size (up to `max`) that fits its width */
export function swFit(el, text, w, max, o = {}) {
  const f = { min: 6, wt: 600, fam: SW_BODY, ls: 0.06, ...o, text, w, max };
  el.textContent = text;
  if (fitted.size > 400) for (const l of fitted.keys()) if (!l.stage) fitted.delete(l); // (those that left the scene)
  fitted.set(el, f);
  fit(el, f);
  return el;
}
function fit(el, { text, w, min, max, wt, fam, ls }) {
  ruler.font = `${wt} 100px ${fam}`;
  const wide = ruler.measureText(text).width + ls * 100 * text.length, // at 100px
    size = Math.max(min, Math.min(max, (w / wide) * 100));
  if (el.inside) {
    // lettering of a drawing
    el.setAttribute("font-size", size.toFixed(2));
    el.setAttribute("letter-spacing", (ls * size).toFixed(2));
  } else {
    el.style.fontSize = size.toFixed(2) + "px";
    el.style.letterSpacing = ls + "em";
  }
}
/* all of them once more: their fonts have come */
export const fitLabels = () => fitted.forEach((f, el) => fit(el, f));
/* a line of lettering over the cube, in the world's coordinates: what a hologram says. It stands on the line at `y`,
   around `x` or from there on */
export class Caption {
  constructor(anchor = "middle", w = 320) {
    this.x = anchor === "middle" ? w / 2 : 2;
    this.el = div("word", words, { width: w, height: 20, opacity: 0 }, "svg");
    this.el.setAttribute("viewBox", `0 0 ${w} 20`);
    this.el.innerHTML = `<text x="${this.x}" y="14" text-anchor="${anchor}"/>`;
    this.text = this.el.firstChild;
  }
  show(str, x, y, { size = 8, color, alpha = 1 }) {
    if (!str) return this.hide();
    this.text.textContent = str;
    this.text.setAttribute("font-size", size);
    this.text.setAttribute("fill", color);
    this.el.style.transform = `translate(${(x - this.x).toFixed(1)}px,${(y - 14).toFixed(1)}px)`;
    this.el.style.opacity = alpha.toFixed(3);
  }
  hide() {
    this.el.style.opacity = 0;
  }
}
