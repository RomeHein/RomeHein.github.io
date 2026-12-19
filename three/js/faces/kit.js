/* =====================================================================
   KIT — what the web face's workstation and the maker face's factory are
   both built and moved with.
   ===================================================================== */
import { div, eio, onFrame, px, reduce } from "../core.js";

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
/* the size a label can have to fit in `w`, measured at 100px */
const ruler = document.createElement("canvas").getContext("2d");
export function fits(text, w, { min = 6, max, wt = 600, fam, ls = 0.06 }) {
  ruler.font = `${wt} 100px ${fam}`;
  const wide = ruler.measureText(text).width + ls * 100 * text.length;
  return Math.max(min, Math.min(max, (w / wide) * 100));
}
