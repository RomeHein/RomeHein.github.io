/* =====================================================================
   INPUT — what is under the pointer. A ray goes through the scene and is
   tested against the parts that listen to something (and what they are
   made of); the nearest one gets the event, then its ancestors, as
   elements would.
   ===================================================================== */
import { FLAT, BOX, CYL, hot } from "./part.js";
import { apply, invert, mul } from "./mat.js";
import { view } from "./view.js";
import { radii } from "./css.js";

/* a point of the window → the world's coordinates */
export function toWorld(clientX, clientY) {
  const r = view.canvas.getBoundingClientRect();
  return [(clientX - r.left - view.tx) / view.s, (clientY - r.top - view.ty) / view.s];
}
/* …and back */
export function toClient(X, Y) {
  const r = view.canvas.getBoundingClientRect();
  return [r.left + view.tx + X * view.s, r.top + view.ty + Y * view.s];
}
/* where a part shows, in the window: the box around it (what faces the viewer keeps its size) */
export function outlineOf(p) {
  const m = mul(p.stage.rig.at, p.world),
    turns = p.vars["--faces"] === "3",
    k = Math.hypot(m[0], m[1], m[2]),
    [cx, cy] = apply(m, p.w / 2, p.h / 2, 0),
    at = turns
      ? [-1, 1].map(s => [cx + (s * k * p.w) / 2, cy + (s * k * p.h) / 2])
      : [[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]].map(q => apply(m, ...q, 0)),
    X = at.map(q => q[0]),
    Y = at.map(q => q[1]),
    [left, top] = toClient(Math.min(...X), Math.min(...Y)),
    [right, bottom] = toClient(Math.max(...X), Math.max(...Y));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}
/* the ray through a point of the world, in a frame: where it starts and where it goes */
function rayIn(m, X, Y) {
  const i = invert(m),
    o = apply(i, X, Y, 4000),
    e = apply(i, X, Y, -4000);
  return [o, [e[0] - o[0], e[1] - o[1], e[2] - o[2]]];
}
/* where it enters a part, 0…1 along it, or null: a surface, a box or a cylinder, in the part's own frame */
function hit(p, [o, d]) {
  if (p.kind === FLAT) {
    if (Math.abs(d[2]) < 1e-9) return null;
    const t = -o[2] / d[2],
      x = o[0] + t * d[0],
      y = o[1] + t * d[1];
    if (x < 0 || y < 0 || x > p.w || y > p.h || (p.cs.backfaceVisibility === "hidden" && d[2] > 0)) return null;
    const r = p.cs.borderRadius && radii(p.cs.borderRadius, p.w, p.h);
    if (r && r[0][0] >= p.w / 2 - 0.01 && Math.hypot((x / p.w) * 2 - 1, (y / p.h) * 2 - 1) > 1) return null;
    return { t, x, y };
  }
  const h = p.kind === BOX ? p.tall : p.body.h;
  let a = 0,
    b = 1;
  const slab = (O, D, lo, hi) => {
    if (Math.abs(D) < 1e-9) return O >= lo && O <= hi;
    const u = (lo - O) / D,
      v = (hi - O) / D;
    a = Math.max(a, Math.min(u, v));
    b = Math.min(b, Math.max(u, v));
    return a <= b;
  };
  if (!slab(o[2], d[2], 0, h)) return null;
  if (p.kind === BOX) {
    if (!slab(o[0], d[0], 0, p.w) || !slab(o[1], d[1], 0, p.h)) return null;
  } else {
    // the round of a cylinder
    const r = p.w / 2,
      x = o[0] - r,
      y = o[1] - r,
      A = d[0] * d[0] + d[1] * d[1],
      B = x * d[0] + y * d[1],
      C = x * x + y * y - r * r;
    if (A < 1e-9) {
      if (C > 0) return null;
    } else {
      const q = B * B - A * C;
      if (q < 0) return null;
      a = Math.max(a, (-B - Math.sqrt(q)) / A);
      b = Math.min(b, (-B + Math.sqrt(q)) / A);
      if (a > b) return null;
    }
  }
  return { t: a, x: o[0] + a * d[0], y: o[1] + a * d[1] };
}
const heeds = p => p.cs && (p.cs.pointerEvents || "auto") !== "none";
/* the part of a painted surface at (x, y): what it holds that is not a layer */
function within(p, x, y) {
  const k = [...p.all()].reverse();
  for (const c of k) {
    if (c.layer || c.tag === "#text" || !c.cs || c.gone || c.inside) continue;
    const u = x - c.x,
      v = y - c.y,
      out = u < 0 || v < 0 || u > c.w || v > c.h;
    if (out && c.clips) continue;
    const deep = within(c, u, v); // (what it holds may stick out of it)
    if (deep) return deep;
    if (!out && heeds(c)) return { part: c, x: u, y: v };
  }
  return null;
}
/* what is at a point of the window: { part, x, y (in it) }, or null */
export function pick(clientX, clientY) {
  const [X, Y] = toWorld(clientX, clientY),
    done = new Set();
  let best = null;
  for (const top of hot) {
    const s = top.stage;
    if (!s || !s.visible || !s.group || top.gone || !top.cs) continue;
    let up = top;
    while (up.parent && up.parent.stage === s && hot.has(up.parent)) up = up.parent;
    if (done.has(up)) continue;
    done.add(up);
    const base = s.rig.at,
      walk = p => {
        if (!p.cs || p.gone || p.alpha < 0.02) return;
        if (p.world && p.layer && heeds(p) && (p.kind !== FLAT || p.w)) {
          const r = rayIn(mul(base, p.world), X, Y),
            h = hit(p, r);
          // (on the same plane: the one painted last)
          if (h && (!best || h.t < best.t - 1e-7 || (Math.abs(h.t - best.t) <= 1e-7 && (best.layer.contains(p) || (p.flat && best.layer.flat && p.rank > best.layer.rank))))) {
            best = { ...h, part: p, layer: p };
            const in_ = p.kind === FLAT && within(p, h.x, h.y);
            if (in_) Object.assign(best, in_, { t: h.t });
          }
        }
        for (const k of p.kids) if (k.layer) walk(k);
      };
    // a painted part that listens: its layer finds it
    let l = up;
    while (l && !l.layer) l = l.parent;
    if (l) walk(l);
  }
  // only what somebody listens to
  if (best) {
    let p = best.part;
    while (p && !hot.has(p)) p = p.parent;
    if (!p) return null;
  }
  return best;
}
/* where a point of the window falls on a part's plane, in its own pixels */
export function onPlane(p, clientX, clientY) {
  const [X, Y] = toWorld(clientX, clientY),
    [o, d] = rayIn(mul(p.stage.rig.at, p.world), X, Y),
    t = -o[2] / d[2];
  return [o[0] + t * d[0], o[1] + t * d[1]];
}

/* ---------------- events ---------------- */
const event = (type, e, at) => ({
  type,
  clientX: e.clientX,
  clientY: e.clientY,
  x: at ? at.x : 0,
  y: at ? at.y : 0,
  button: e.button,
  buttons: e.buttons,
  pointerId: e.pointerId,
  pointerType: e.pointerType,
  key: e.key,
  deltaY: e.deltaY,
  native: e,
  stopped: false,
  defaultPrevented: false,
  preventDefault() {
    this.defaultPrevented = true;
    if (e.cancelable) e.preventDefault();
  },
  stopPropagation() {
    this.stopped = true;
  },
});
const holders = new Map(); // pointer → the part that took it (setPointerCapture)
export const capture = (p, id) => holders.set(id, p);
export const release = id => holders.delete(id);
let over = [], // the parts under the pointer, from the inside out
  moved = null;
function hover(at) {
  const next = [];
  for (let p = at && at.part; p; p = p.parent) next.push(p);
  for (const p of over) if (!next.includes(p)) p.classList.remove(":hover");
  for (const p of next) if (!over.includes(p)) p.classList.add(":hover");
  over = next;
  view.canvas.title = tip(next);
  let c = "";
  for (const p of next)
    if (p.cs && p.cs.cursor) {
      c = p.cs.cursor;
      break;
    }
  view.canvas.style.cursor = c;
}
/* the text a part (or what it is in) shows when the pointer rests on it */
const tip = l => {
  for (const p of l) if (p.attrs && p.attrs.title) return p.attrs.title;
  return "";
};
/* what is held down has the name :active */
let pressed = [];
function hold(p) {
  for (const q of pressed) q.classList.remove(":active");
  pressed = [];
  for (; p; p = p.parent) {
    p.classList.add(":active");
    pressed.push(p);
  }
}
export function listen(canvas) {
  let down = null;
  const send = (type, e, at = pick(e.clientX, e.clientY)) => {
    const held = holders.get(e.pointerId),
      to = held || (at && at.part);
    if (!to) return null;
    const x = event(type, e, at);
    to.dispatchEvent(x);
    return x;
  };
  canvas.addEventListener("pointerdown", e => {
    const at = pick(e.clientX, e.clientY);
    down = at && at.part;
    hold(down);
    if (e.pointerType === "touch") hover(null);
    const x = send("pointerdown", e, at);
    // the drag goes on when the pointer leaves the canvas
    if (at && x) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    // once per frame is enough
    if (moved) return void (moved = e);
    moved = e;
    requestAnimationFrame(() => {
      const m = moved;
      moved = null;
      const at = pick(m.clientX, m.clientY);
      if (m.pointerType !== "touch" && !m.buttons) hover(at);
      send("pointermove", m, at);
    });
  });
  canvas.addEventListener("pointerup", e => {
    const at = pick(e.clientX, e.clientY);
    send("pointerup", e, at);
    holders.delete(e.pointerId);
    // a click: pressed and released on the same part
    let p = at && at.part;
    while (p && down && !p.contains(down)) p = p.parent;
    hold(null);
    if (e.pointerType !== "touch") hover(at); // (it may have been dragged somewhere else)
    if (p && down && e.button === 0) p.dispatchEvent(event("click", e, at));
    down = null;
  });
  canvas.addEventListener("pointercancel", e => {
    send("pointercancel", e);
    holders.delete(e.pointerId);
    hold(null);
    down = null;
  });
  canvas.addEventListener("pointerleave", () => hover(null));
  // a finger scrolls the page, except on what follows it (touch-action: none)
  canvas.addEventListener(
    "touchstart",
    e => {
      const at = pick(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
      for (let p = at && at.part; p; p = p.parent) if (p.cs && p.cs.touchAction === "none") return e.preventDefault();
    },
    { passive: false },
  );
  canvas.addEventListener(
    "wheel",
    e => {
      const x = send("wheel", e);
      if (x && x.defaultPrevented) e.preventDefault();
    },
    { passive: false },
  );
}
export { CYL };
