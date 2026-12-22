/* =====================================================================
   ATLAS — the painted surfaces of a face, side by side in a few large
   textures. Each look has one slot, shared by the parts that show it; a
   slot nobody shows any more keeps its picture until its room is needed,
   so a part that goes back to an earlier look costs nothing.
   New looks are painted on a few easels (canvases all the faces share).
   Sending pixels to the GPU is what takes time, above all in Safari: each
   easel is sent once a frame at most, whatever is on it, and the GPU
   copies its pictures to their slots.
   ===================================================================== */
import * as THREE from "three";
import { canvas } from "./css.js";

const GAP = 2; // clear pixels between slots
export const MAX_PAGES = 8;
/* a page's side: room for four surfaces the size of a face */
const sizeFor = k => Math.max(2048, Math.ceil((2 * (596 * k + GAP)) / 64) * 64);
/* pictures of a size kept once nobody shows them: a whole alphabet of small letters, hardly any wall */
const keep = (w, h) => Math.min(48, Math.floor(6e5 / (w * h)));

function smooth(t) {
  t.flipY = false; // rows from the top, like the canvas
  t.premultiplyAlpha = true; // no dark fringes around see-through edges
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  return t;
}
const picture = image => smooth(new THREE.CanvasTexture(image));
/* room on the GPU, with nothing to send */
function blank(w, h) {
  const t = smooth(new THREE.DataTexture(null, w, h));
  t.source.dataReady = false;
  t.needsUpdate = true;
  return t;
}
const BLANK = picture(canvas(1, 1));

/* pictures side by side on shelves; `waste`: how much taller than them a shelf may be */
class Shelves {
  constructor(w, h, waste) {
    this.w = w;
    this.h = h;
    this.waste = waste;
    this.clear();
  }
  clear() {
    this.list = [];
    this.y = 0;
  }
  take(w, h) {
    const W = w + GAP,
      H = h + GAP;
    let best = null;
    for (const s of this.list) if (s.h >= H && s.h <= H * this.waste + 8 && this.w - s.x >= W && (!best || s.h < best.h)) best = s;
    if (!best && this.h - this.y >= H && this.w >= W) {
      best = { x: 0, y: this.y, h: Math.min(this.h - this.y, Math.ceil(H / 4) * 4) };
      this.list.push(best);
      this.y += best.h;
    }
    if (!best) return null;
    best.x += W;
    return { x: best.x - W, y: best.y };
  }
}

/* ---------------- easels ---------------- */
const SIZES = [[1024, 128], [512, 288], [1024, 512], [2048, 1024]], // a small one first, larger ones when there is more to paint
  rested = SIZES.map(() => []), // the ones that can be used again
  busy = []; // painted on since the last send
class Easel {
  constructor(w, h, size) {
    this.size = size;
    this.canvas = canvas(w, h);
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true }); // in main memory: reading it back does not wait for the GPU
    this.texture = picture(this.canvas);
    this.room = new Shelves(w, h, 99);
    this.done = []; // { s: slot, x, y }
  }
}
function easel(w, h) {
  for (const e of busy) {
    const at = e.room.take(w, h);
    if (at) return { e, ...at };
  }
  // (a wall, or anything large, has one to itself)
  const last = SIZES.length - 1,
    i = w * h > 2e5 ? -1 : SIZES.findIndex(([W, H], i) => W >= w + GAP && H >= h + GAP && (i === last || !busy.some(e => e.size === i))),
    e = i < 0 ? new Easel(w + GAP, h + GAP, -1) : rested[i].pop() || new Easel(...SIZES[i], i);
  busy.push(e);
  return { e, ...e.room.take(w, h) };
}
/* how many pixels there are to send */
export const load = () => busy.reduce((n, e) => n + e.canvas.width * e.canvas.height, 0);
/* what was painted goes to the GPU */
const from = new THREE.Box2(),
  to = new THREE.Vector2();
export function send(renderer) {
  for (const e of busy) {
    e.texture.needsUpdate = true;
    renderer.initTexture(e.texture);
    for (const { s, x, y } of e.done) {
      if (s.page.gone) continue;
      from.min.set(x, y);
      from.max.set(x + s.w, y + s.h);
      renderer.copyTextureToTexture(e.texture, s.page.texture, from, to.set(s.x, s.y));
    }
    if (e.size >= 0 && e.size < SIZES.length - 1) {
      e.ctx.clearRect(0, 0, e.canvas.width, e.room.y);
      e.room.clear();
      e.done = [];
      rested[e.size].push(e);
    } else {
      // the large ones serve when a face is painted for the first time
      e.texture.dispose();
      e.canvas.width = e.canvas.height = 1;
    }
  }
  busy.length = 0;
}

/* ---------------- the pages of a face ---------------- */
export class Atlas {
  constructor(k, size = sizeFor(k)) {
    this.k = k; // pixels per CSS pixel
    this.size = size;
    this.pages = [];
    this.uniforms = {};
    for (let i = 0; i < MAX_PAGES; i++) this.uniforms["uP" + i] = { value: BLANK };
    this.slots = new Map(); // look → slot
    this.idle = new Map(); // size → slots nobody shows, the oldest first
  }
  add(p) {
    if (this.pages.length >= MAX_PAGES) return null;
    p.index = this.pages.length;
    this.pages.push(p);
    this.uniforms["uP" + p.index].value = p.texture;
    return p;
  }
  page(w, h) {
    const W = Math.max(this.size, w),
      H = Math.max(this.pages.length ? this.size / 2 : this.size, h); // (what the first has no room for rarely fills another)
    return this.add({ w: W, h: H, texture: blank(W, H), room: new Shelves(W, H, 1.35) });
  }
  /* a canvas of its own as a page: a screen that keeps changing */
  live(source) {
    return this.pages.find(p => p.source === source) || this.add({ w: source.width, h: source.height, source, texture: picture(source) });
  }
  /* room for w × h pixels */
  room(w, h) {
    for (const page of this.pages) {
      const at = page.room && page.room.take(w, h);
      if (at) return { page, ...at, w, h };
    }
    return this.page(w + GAP, h + GAP) ? this.room(w, h) : null;
  }
  /* the slot of a look, painted if it is new */
  take(look) {
    let s = this.slots.get(look.key);
    if (s) {
      if (!s.refs++) {
        const l = this.idle.get(s.size);
        l.splice(l.indexOf(s), 1);
      }
      return s;
    }
    const k = this.k * (look.k || 1),
      b = look.bleed,
      w = Math.max(1, Math.ceil((look.w + 2 * b) * k)),
      h = Math.max(1, Math.ceil((look.h + 2 * b) * k)),
      size = w + "x" + h,
      l = this.idle.get(size);
    if (l && (l.length > keep(w, h) || (l.length && !(s = this.room(w, h))))) {
      // the oldest picture of that size makes way
      s = l.shift();
      this.slots.delete(s.key);
    } else s = s || this.room(w, h);
    if (!s) {
      console.warn("atlas full", look.key.slice(0, 80));
      return null;
    }
    Object.assign(s, { key: look.key, refs: 1, size, bleed: b, k, lw: look.w, lh: look.h });
    this.slots.set(look.key, s);
    this.paint(s, look);
    return s;
  }
  drop(s) {
    if (!s || --s.refs) return;
    let l = this.idle.get(s.size);
    if (!l) this.idle.set(s.size, (l = []));
    l.push(s);
  }
  paint(s, look) {
    const { e, x, y } = easel(s.w, s.h),
      ctx = e.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, s.w, s.h);
    ctx.clip();
    ctx.setTransform(s.k, 0, 0, s.k, x + s.bleed * s.k, y + s.bleed * s.k);
    look.paint(ctx, s.k);
    ctx.restore();
    e.done.push({ s, x, y });
  }
  dispose() {
    for (const p of this.pages) {
      p.texture.dispose();
      p.gone = true;
    }
  }
}
