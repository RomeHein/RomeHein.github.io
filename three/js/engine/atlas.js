/* =====================================================================
   ATLAS — the painted surfaces of a face, side by side in a few large
   textures. Each look has one slot, shared by the parts that show it; a
   slot nobody shows any more keeps its picture until its room is needed,
   so a part that goes back to an earlier look costs nothing.
   ===================================================================== */
import * as THREE from "three";
import { canvas } from "./css.js";

const GAP = 2, // clear pixels between slots
  KEEP = 6; // pictures kept per size once nobody shows them
/* a page's side: room for four surfaces the size of a face */
const sizeFor = k => Math.max(2048, Math.ceil((2 * (596 * k + GAP)) / 64) * 64);
export const MAX_PAGES = 8;

function texture(image) {
  const t = new THREE.CanvasTexture(image);
  t.flipY = false; // rows from the top, like the canvas
  t.premultiplyAlpha = true; // no dark fringes around see-through edges
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  return t;
}
const BLANK = texture(canvas(1, 1));

export class Atlas {
  constructor(k, size = sizeFor(k)) {
    this.k = k; // pixels per CSS pixel
    this.size = size;
    this.pages = [];
    this.uniforms = {};
    for (let i = 0; i < MAX_PAGES; i++) this.uniforms["uP" + i] = { value: BLANK };
    this.slots = new Map(); // look → slot
    this.idle = new Map(); // size → slots nobody shows, the oldest first
    this.writes = [];
  }
  page(w, h) {
    if (this.pages.length >= MAX_PAGES) return null;
    const c = canvas(Math.max(this.size, w), Math.max(this.size, h)),
      p = { index: this.pages.length, w: c.width, h: c.height, canvas: c, texture: texture(c), shelves: [], y: 0, fresh: true };
    this.pages.push(p);
    this.uniforms["uP" + p.index].value = p.texture;
    return p;
  }
  /* a canvas of its own as a page: a screen that keeps changing */
  live(source) {
    let p = this.pages.find(q => q.source === source);
    if (p) return p;
    if (this.pages.length >= MAX_PAGES) return null;
    p = { index: this.pages.length, w: source.width, h: source.height, source, texture: texture(source), shelves: [], y: Infinity };
    this.pages.push(p);
    this.uniforms["uP" + p.index].value = p.texture;
    return p;
  }
  /* room for w × h pixels */
  room(w, h) {
    const W = w + GAP,
      H = h + GAP;
    for (const p of this.pages) {
      if (p.source) continue;
      let best = null;
      for (const s of p.shelves) if (s.h >= H && s.h <= H * 1.35 + 8 && p.w - s.x >= W && (!best || s.h < best.h)) best = s;
      if (!best && p.h - p.y >= H && p.w >= W) {
        const tall = p.h - p.y >= H + 4 ? Math.min(p.h - p.y, Math.ceil(H / 4) * 4) : H;
        best = { x: 0, y: p.y, h: tall };
        p.shelves.push(best);
        p.y += tall;
      }
      if (best) {
        const r = { page: p, x: best.x, y: best.y, w, h };
        best.x += W;
        return r;
      }
    }
    return this.page(W, H) ? this.room(w, h) : null;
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
    if (l && (l.length > KEEP || (l.length && !(s = this.room(w, h))))) {
      // the oldest picture of that size makes way
      const old = l.shift();
      this.slots.delete(old.key);
      s = old;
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
    const p = s.page,
      bulk = p.canvas, // before its first upload a page is painted as a whole
      c = bulk || canvas(s.w, s.h),
      ctx = p.ctx || c.getContext("2d");
    if (bulk) p.ctx = ctx;
    const x = bulk ? s.x : 0,
      y = bulk ? s.y : 0;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(x, y, s.w, s.h);
    ctx.clip();
    ctx.setTransform(s.k, 0, 0, s.k, x + s.bleed * s.k, y + s.bleed * s.k);
    look.paint(ctx, s.k);
    ctx.restore();
    if (bulk) p.dirty = true;
    else this.writes.push({ s, c });
  }
  /* send what was painted to the GPU */
  upload(renderer) {
    for (const p of this.pages) {
      if (!p.canvas || !p.dirty) continue;
      p.texture.needsUpdate = true;
      renderer.initTexture(p.texture);
      // from now on only what changes is sent: the big canvas is not needed any more
      p.canvas.width = p.canvas.height = 1;
      p.canvas = p.ctx = null;
      p.dirty = false;
    }
    if (!this.writes.length) return;
    const at = new THREE.Vector2();
    for (const { s, c } of this.writes) {
      const t = texture(c);
      renderer.copyTextureToTexture(t, s.page.texture, null, at.set(s.x, s.y));
      t.dispose();
      c.width = c.height = 1;
    }
    this.writes = [];
  }
  dispose() {
    for (const p of this.pages) p.texture.dispose();
  }
}
