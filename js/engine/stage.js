/* =====================================================================
   STAGE — the parts of one face (or of the tower) as the GPU draws them:
   all its boxes in one call, all its cylinders in another, and all its
   painted surfaces in two (opaque pixels, then soft ones). flush() brings
   the instances up to date with what changed since the last frame, and
   nothing else.
   ===================================================================== */
import * as THREE from "three";
import { Atlas, load, send } from "./atlas.js";
import { boxMaterial, cylMaterial, flatMaterial } from "./shaders.js";
import { Part, FLAT, BOX, CYL, TRACK, SIDES, MOVED, LOOK, SHOW, changed } from "./part.js";
import { styleAll } from "./layout.js";
import { lookOf, bodyOf, plainOf, brightOf, litOf, dressed, origin } from "./look.js";
import { fade, transitionOf } from "./motion.js";
import { rgba } from "./css.js";
import { IDENT, apply, invert, mul } from "./mat.js";
import { Trails, trackLook } from "./trails.js";
import { viewBox } from "./svg.js";

/* ---------------- instances of one shape ---------------- */
class Batch {
  constructor(shape, floats, colours, materials, order) {
    this.shape = shape;
    this.floats = floats; // names of its vec4s
    this.colours = colours;
    this.F = floats.reduce((n, f) => n + (f[1] || 4), 0);
    this.C = colours.length * 4;
    this.n = 0;
    this.free = [];
    this.meshes = materials.map((m, i) => {
      const mesh = new THREE.Mesh(shape, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = order + i;
      return mesh;
    });
    this.grow(64);
  }
  grow(cap) {
    const f = new Float32Array(cap * this.F),
      c = new Uint8Array(cap * this.C),
      g = new THREE.InstancedBufferGeometry();
    if (this.f) {
      f.set(this.f);
      c.set(this.c);
      this.geo.dispose();
    }
    this.f = f;
    this.c = c;
    this.cap = cap;
    this.geo = g;
    g.setIndex(this.shape.index);
    for (const k of ["position", "normal"]) if (this.shape.attributes[k]) g.setAttribute(k, this.shape.attributes[k]);
    this.fb = new THREE.InstancedInterleavedBuffer(f, this.F).setUsage(THREE.DynamicDrawUsage);
    this.cb = new THREE.InstancedInterleavedBuffer(c, this.C).setUsage(THREE.DynamicDrawUsage);
    let at = 0;
    for (const [name, size = 4] of this.floats) {
      g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.fb, size, at));
      at += size;
    }
    this.colours.forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.cb, 4, 4 * i, true)));
    g.instanceCount = this.n;
    for (const m of this.meshes) m.geometry = g;
    this.lo = 0;
    this.hi = cap - 1;
  }
  take() {
    if (this.free.length) return this.free.pop();
    if (this.n === this.cap) this.grow(this.cap * 2);
    this.n++;
    this.geo.instanceCount = this.n;
    return this.n - 1;
  }
  give(i) {
    this.f.fill(0, i * this.F, (i + 1) * this.F);
    this.touch(i);
    this.free.push(i);
  }
  touch(i) {
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }
  /* a frame, as three rows, its axes scaled */
  frame(i, m, x, y, z) {
    const f = this.f,
      o = i * this.F;
    f[o] = m[0] * x;
    f[o + 1] = m[3] * y;
    f[o + 2] = m[6] * z;
    f[o + 3] = m[9];
    f[o + 4] = m[1] * x;
    f[o + 5] = m[4] * y;
    f[o + 6] = m[7] * z;
    f[o + 7] = m[10];
    f[o + 8] = m[2] * x;
    f[o + 9] = m[5] * y;
    f[o + 10] = m[8] * z;
    f[o + 11] = m[11];
    return o + 12;
  }
  colour(i, k, c) {
    const o = i * this.C + 4 * k;
    this.c[o] = 255 * c[0] + 0.5;
    this.c[o + 1] = 255 * c[1] + 0.5;
    this.c[o + 2] = 255 * c[2] + 0.5;
    this.c[o + 3] = 255 * (c[3] ?? 1) + 0.5;
  }
  /* only what changed goes to the GPU */
  send() {
    for (const m of this.meshes) m.visible = this.n > 0;
    if (this.hi < this.lo) return;
    const n = Math.min(this.hi, this.n - 1) - this.lo + 1;
    if (n > 0) {
      this.fb.addUpdateRange(this.lo * this.F, n * this.F);
      this.cb.addUpdateRange(this.lo * this.C, n * this.C);
      this.fb.needsUpdate = this.cb.needsUpdate = true;
    }
    this.lo = Infinity;
    this.hi = -1;
  }
}
const FRAME = [["iR0"], ["iR1"], ["iR2"]],
  BOXGEO = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5),
  CYLGEO = new THREE.CylinderGeometry(0.5, 0.5, 1, 72, 1).rotateX(Math.PI / 2).translate(0.5, 0.5, 0.5),
  QUAD = new THREE.BufferGeometry();
QUAD.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
QUAD.setIndex([0, 1, 2, 0, 2, 3]);

const CLEAR = [0, 0, 0, 0],
  same = (a, b) => a === b || (!!a && !!b && a.slot === b.slot && (a.slot || a.solid.join() === b.solid.join()));
/* out of its parent's plane, or holding things that are */
const leaves = p => p.kind !== FLAT || p.newPlane || (!!p.tf && (p.tf[8] < 0.9999 || Math.abs(p.tf[11]) > 1e-3)),
  stands = p => leaves(p) || p.cs.transformStyle === "preserve-3d";
const probe = new Part(), // stands for a side a box has not grown
  PROBE = SIDES.map(k => new Set(["bx-s", "bx-" + k]));
export const stages = [];

export class Stage {
  /* `root`: the part everything hangs from; `light`: the uniforms it shares with others ({ uLight, uCam });
     `rig`: the group that moves it (view.js); `room`: the side of its textures, when it has little to show */
  constructor(name, root, light, rig, { k = 2, order = 0, room } = {}) {
    this.name = name;
    this.room = room;
    this.root = root;
    this.rig = rig;
    this.k = k;
    this.order0 = order;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    rig.add(this.group);
    this.visible = true;
    this.away = false; // drawn, but turned away from the viewer (orientation.js)
    this.relist = true;
    this.waiting = [];
    this.u = { ...light, uLum: { value: new THREE.Vector3(1, 1, 1) }, uCalm: { value: 0 }, uDim: { value: new THREE.Vector3(1, 1, 1) }, uUp: { value: new THREE.Vector3(0, 0, 0) }, uStand: { value: new THREE.Vector4(0, 0, 0, 1) } };
    this.build();
    root.ownStage = this;
    root.join(this);
    stages.push(this);
  }
  build() {
    this.atlas = new Atlas(this.k, this.room);
    const u = this.u,
      pages = this.atlas.uniforms;
    this.boxes = new Batch(BOXGEO, [...FRAME, ["iMisc", 2]], ["iTop", "iSide", "iLit"], [boxMaterial(u)], 0);
    this.cyls = new Batch(CYLGEO, [...FRAME, ["iUvA"], ["iMisc"]], ["iTop"], [cylMaterial(u, pages)], 1);
    this.flats = new Batch(
      QUAD,
      [...FRAME, ["iRect"], ["iUvA"], ["iUvB"], ["iMisc"], ["iMore"]],
      ["iColor", "iLit"],
      [flatMaterial(u, pages, false), flatMaterial(u, pages, true)],
      2,
    );
    // what is see-through comes after everything opaque, stage by stage
    this.flats.meshes[1].renderOrder = 100 + 10 * this.order0;
    this.trails = new Trails(u, 101 + 10 * this.order0);
    this.list = [];
    for (const b of [this.boxes, this.cyls, this.flats]) this.group.add(...b.meshes);
    this.group.add(this.trails.mesh);
  }
  /* paint everything again, at another resolution or after the GPU lost its memory */
  repaint(k = this.k) {
    this.k = k;
    for (const b of [this.boxes, this.cyls, this.flats]) {
      b.geo.dispose();
      b.meshes.forEach(m => (this.group.remove(m), m.material.dispose()));
    }
    this.atlas.dispose();
    this.group.remove(this.trails.mesh);
    this.trails.dispose();
    this.build();
    const again = p => {
      p.slot = -1;
      p.paint = p.old = p.frames = undefined;
      p.fading = null;
      p.flat = false;
      if (p.cs && (p.layer || p.isBody)) {
        p.mark(LOOK);
        p.mark(MOVED);
      }
      for (const c of p.all()) again(c);
    };
    again(this.root);
    this.relist = true;
  }
  /* does something still have to be painted before it can show? */
  unpainted() {
    return this.waiting.some(([list, p]) => list === "look" && p.stage === this);
  }
  show(on) {
    if (this.visible === on) return;
    this.visible = this.group.visible = on;
    if (on) for (const [list, p] of this.waiting.splice(0)) changed[list].push(p);
  }

  /* ---------------- paint ---------------- */
  look(p) {
    p.todo &= ~LOOK;
    if (!p.cs) return;
    if (p.kind === TRACK) {
      if (trackLook(p)) this.relist = this.laid = true; // wider than its ribbon
      return p.mark(SHOW);
    }
    if (p.kind === BOX) return this.boxLook(p);
    if (p.kind === CYL) return this.cylLook(p);
    if (p.isBody || !p.layer) return;
    const P = p.parent;
    if (P && P.kind === BOX && !P.glass) {
      // plain tops and sides are the box's own
      if (plainOf(p) && (p === P.top || (p.names.has("bx-s") && !dressed(p)))) return this.put(p, null);
    }
    if (P && P.kind === CYL && p === P.top && plainOf(p, true)) return this.put(p, null);
    if (p.canvas) {
      const page = this.atlas.live(p.canvas);
      if (page) page.texture.needsUpdate = true;
      return this.put(p, page && { slot: { page, x: 0, y: 0, w: page.w, h: page.h, bleed: 0, k: page.w / p.w, lw: p.w, lh: p.h, refs: 1e9 }, look: { bleed: 0 }, live: true });
    }
    if (p.names.has("bx-s")) p.lit = litOf(p);
    if (p.mixing) return this.frames(p);
    if (p.frames) {
      for (const f of p.frames) if (f) this.atlas.drop(f.slot);
      p.frames = null;
    }
    this.put(p, this.paint(lookOf(p)));
  }
  paint(look, bleed = look ? look.bleed : 0, solid = true) {
    if (!look) return null;
    if (look.solid) {
      if (solid) return { solid: look.solid, look, slot: null };
      const [r, g, b, a] = look.solid.map(v => Math.round(v * 255));
      look = { key: `solid~${r},${g},${b},${a}`, w: 4, h: 4, bleed: 0, paint: c => ((c.fillStyle = `rgba(${r},${g},${b},${a / 255})`), c.fillRect(0, 0, 4, 4)), flat: true };
      return { slot: this.atlas.take(look), look };
    }
    if (bleed !== look.bleed) look = { ...look, bleed, key: look.key + "~b" + bleed };
    const slot = this.atlas.take(look);
    return slot && { slot, look };
  }
  /* the paints of its keyframes, all with the same room around for their glows */
  frames(p) {
    const { stops, i, j } = p.mixing;
    if (!p.frames || p.frames.of !== stops) {
      const looks = stops.map(s => lookOf(p, s.v)),
        b = Math.max(0, ...looks.map(l => (l ? l.bleed : 0))),
        solid = looks.every(l => l && l.solid),
        old = p.frames;
      p.frames = looks.map(l => this.paint(l && !l.solid ? l : l, l && l.solid ? 0 : b, solid));
      p.frames.of = stops;
      if (old) for (const f of old) if (f) this.atlas.drop(f.slot);
    }
    if (p.paint) this.atlas.drop(p.paint.slot);
    p.paint = null;
    p.mixA = p.frames[i];
    p.mixB = p.frames[j];
    this.flat(p, true);
    p.mark(SHOW);
  }
  put(p, next) {
    const prev = p.paint;
    if (prev && same(prev, next)) {
      if (next.slot && !next.live) this.atlas.drop(next.slot);
      p.mark(SHOW);
      return;
    }
    if (p.old) this.atlas.drop(p.old.slot);
    p.old = null;
    p.fading = null;
    // a change the rules want soft: the two paints mixed for a while
    const tr = prev !== undefined && p.seen && transitionOf(p.cs, "background", "backgroundColor", "boxShadow", "color", "textShadow", "filter", "borderColor", "fill");
    if (tr && (prev || next)) {
      const both = [prev, next],
        b = Math.max(...both.map(x => (x ? x.look.bleed : 0))),
        solid = both.every(x => !x || x.solid);
      [p.old, next] = both.map(x => {
        if (!x || solid || (x.slot && x.look.bleed === b)) return x;
        const y = this.paint(x.look, b, false);
        this.atlas.drop(x.slot);
        return y;
      });
      p.fading = 0;
      fade(p, tr);
    } else if (prev && prev.slot && !prev.live) this.atlas.drop(prev.slot);
    p.paint = next;
    p.seen = true;
    this.flat(p, !!(next || p.old));
    p.mark(SHOW);
  }
  flat(p, on) {
    if (!!p.flat === on) return;
    p.flat = on;
    this.relist = true;
  }
  boxLook(p) {
    // sides with more than their plain colour get a surface of their own
    probe.parent = p;
    for (let i = 0; i < 4; i++) {
      if (p.sides && p.sides[SIDES[i]]) continue;
      probe.names = PROBE[i];
      probe.nid = undefined;
      if (dressed(probe)) p.side(SIDES[i]);
    }
    const c = ["--t", "--sd", "--sl"].map(k => (p.vars[k] ? rgba(p.vars[k]) : CLEAR)),
      top = p.top && p.top.cs ? plainOf(p.top) : null,
      glass = c.some(x => x[3] > 0 && x[3] < 0.996) || (!!top && top[3] < 0.996 && top[3] > 0) || c.every(x => !x[3]);
    if (top && top[3]) c[0] = top;
    else if (top) c[0] = c[0][3] ? c[0] : c[1];
    if (glass !== !!p.glass) {
      p.glass = glass;
      if (glass) for (const s of SIDES) p.side(s).mark(LOOK);
      p.top.mark(LOOK);
    }
    if (glass || p.hollow) {
      if (p.slot >= 0) this.boxes.give(p.slot);
      p.slot = -1;
      return;
    }
    if (p.slot < 0) p.slot = this.boxes.take();
    c.forEach((x, i) => this.boxes.colour(p.slot, i, x));
    p.bright = p.cs.filter ? brightOf(p.cs) : 1;
    p.mark(SHOW);
  }
  cylLook(p) {
    if (p.slot < 0) p.slot = this.cyls.take();
    const body = p.body && p.body.cs ? this.paint(bodyOf(p.body)) : null,
      top = p.top && p.top.cs ? plainOf(p.top, true) : null,
      mid = p.vars["--cs1"] ? rgba(p.vars["--cs1"]) : CLEAR;
    if (p.paint) this.atlas.drop(p.paint.slot);
    p.paint = body && body.slot ? body : null;
    p.bright = p.body && p.body.cs.filter ? brightOf(p.body.cs) : 1;
    let c = top && top[3] ? top : p.vars["--ct"] ? rgba(p.vars["--ct"]) : mid;
    if (!p.top) c = p.open ? CLEAR : mid;
    if (p.top && p.top.cs.filter) {
      const b = brightOf(p.top.cs);
      c = [Math.min(1, c[0] * b), Math.min(1, c[1] * b), Math.min(1, c[2] * b), c[3]];
    }
    this.cyls.colour(p.slot, 0, c);
    p.mark(SHOW);
  }

  /* ---------------- instances ---------------- */
  /* where a slot falls on its page, for the part of the surface that shows */
  uv(o, p, paint, r) {
    const f = this.flats.f,
      s = paint && paint.slot;
    if (!s) {
      f[o] = f[o + 1] = f[o + 2] = f[o + 3] = 0;
      return -1;
    }
    const W = s.page.w,
      H = s.page.h;
    if (paint.look.flat) {
      f[o] = f[o + 2] = (s.x + s.w / 2) / W;
      f[o + 1] = f[o + 3] = (s.y + s.h / 2) / H;
      return s.page.index;
    }
    const per = p.period,
      lw = s.lw - (per ? per[0] : 0),
      lh = s.lh - (per ? per[1] : 0),
      kx = (lw / p.w) * s.k,
      ky = (lh / p.h) * s.k;
    let dx = 0,
      dy = 0;
    if (per && p.scroll) {
      if (per[0]) dx = -(p.scroll[0] - Math.ceil(p.scroll[0] / per[0]) * per[0]);
      if (per[1]) dy = -(p.scroll[1] - Math.ceil(p.scroll[1] / per[1]) * per[1]);
    }
    const x = s.x + s.bleed * s.k + dx * s.k,
      y = s.y + s.bleed * s.k + dy * s.k,
      e = 0.5; // sample inside the picture: its neighbours never bleed in
    f[o] = (Math.max(s.x + e, x + r[0] * kx)) / W;
    f[o + 1] = (Math.max(s.y + e, y + r[1] * ky)) / H;
    f[o + 2] = (Math.min(s.x + s.w - e, x + r[2] * kx)) / W;
    f[o + 3] = (Math.min(s.y + s.h - e, y + r[3] * ky)) / H;
    return s.page.index;
  }
  write(p) {
    if (p.kind === TRACK) return p.ink && this.trails.write(p);
    const a = p.gone ? 0 : p.alpha;
    if (p.kind === BOX) {
      if (p.slot < 0) return;
      const b = this.boxes,
        o = b.frame(p.slot, p.world, p.w, p.h, Math.max(0.5, p.tall));
      b.f[o] = a;
      b.f[o + 1] = p.bright;
      return b.touch(p.slot);
    }
    if (p.kind === CYL) {
      if (p.slot < 0) return;
      const b = this.cyls,
        o = b.frame(p.slot, p.world, p.w, p.h, Math.max(0.5, p.body.h)),
        s = p.paint && p.paint.slot;
      if (s) {
        b.f[o] = (s.x + 0.5) / s.page.w;
        b.f[o + 1] = (s.y + 0.5) / s.page.h;
        // (whole pixels only: the last ones go on under the can's foot)
        b.f[o + 2] = (s.x + Math.max(1, Math.floor(s.lw * s.k)) - 0.5) / s.page.w;
        b.f[o + 3] = (s.y + Math.max(1, Math.floor(s.lh * s.k)) - 0.5) / s.page.h;
      }
      b.f[o + 4] = a;
      b.f[o + 5] = p.bright;
      b.f[o + 6] = s ? s.page.index : -1;
      b.f[o + 7] = (p.squeeze ?? 1) + (p.vars["--flat"] === "1" ? 2 : 0);
      return b.touch(p.slot);
    }
    if (!p.flat || p.slot < 0) return;
    const b = this.flats,
      f = b.f,
      o = b.frame(p.slot, p.world, 1, 1, 1);
    let A = p.paint,
      B = null,
      k = 0,
      solid = null;
    if (p.mixing && p.frames) {
      A = p.mixA;
      B = p.mixB;
      k = p.mixing.k;
    } else if (p.old || p.fading != null) {
      A = p.old;
      B = p.paint;
      k = p.fading ?? 1;
      if (p.fading == null) {
        if (p.old) this.atlas.drop(p.old.slot);
        p.old = null;
        A = p.paint;
        B = null;
        k = 0;
        if (!A) this.flat(p, false);
      }
    }
    if ((!A || A.solid) && (!B || B.solid)) {
      // plain colours mix here
      const c = A ? A.solid : B ? [...B.solid.slice(0, 3), 0] : CLEAR,
        d = B ? B.solid : k ? [...c.slice(0, 3), 0] : c;
      solid = k ? c.map((v, i) => v + (d[i] - v) * k) : c;
      A = B = null;
      k = 0;
    }
    const bl = Math.max(A && A.slot ? A.slot.bleed : 0, B && B.slot ? B.slot.bleed : 0),
      r = [-bl, -bl, p.w + bl, p.h + bl];
    let shown = true;
    if (p.cut) {
      const c = p.cut;
      r[0] = Math.max(r[0], c[0]);
      r[1] = Math.max(r[1], c[1]);
      r[2] = Math.min(r[2], c[2]);
      r[3] = Math.min(r[3], c[3]);
      shown = r[2] > r[0] && r[3] > r[1];
    }
    f[o] = r[0];
    f[o + 1] = r[1];
    f[o + 2] = r[2];
    f[o + 3] = r[3];
    const pa = this.uv(o + 4, p, A, r),
      pb = this.uv(o + 8, p, B, r);
    f[o + 12] = shown ? a : 0;
    f[o + 13] = k;
    f[o + 14] = p.rank || 0;
    const v = p.vars;
    f[o + 15] = (p.cs.backfaceVisibility === "hidden" ? 1 : 0) + (v["--dims"] === "1" ? 2 : 0) + (v["--adds"] === "1" ? 4 : 0) + (v["--rim"] === "1" ? 8 : 0);
    f[o + 16] = pa;
    f[o + 17] = pb;
    f[o + 18] = +(v["--faces"] || 0);
    f[o + 19] = p.lum ?? (p.cs.filter ? brightOf(p.cs) : 1);
    b.colour(p.slot, 0, solid || CLEAR);
    b.colour(p.slot, 1, p.lit || CLEAR);
    b.touch(p.slot);
  }
  /* a part's frame and opacity, and those of everything on it */
  place(p) {
    const P = p.parent,
      base = (P && P.world) || IDENT,
      t = p.tf;
    p.todo &= ~(MOVED | SHOW);
    if (p.kind === TRACK) {
      p.alpha = p.drawing.alpha * p.a;
      return this.write(p);
    }
    let m;
    if (t) {
      const [ox, oy] = origin(p),
        x = p.x + ox,
        y = p.y + oy;
      // translate(x, y) · transform · translate(−origin)
      m = [t[0], t[1], t[2], t[3], t[4], t[5], t[6], t[7], t[8], x + t[9] - t[0] * ox - t[3] * oy, y + t[10] - t[1] * ox - t[4] * oy, t[11] - t[2] * ox - t[5] * oy];
      p.world = mul(base, m, p.world && p.world !== IDENT ? p.world : undefined);
    } else {
      const w = p.world && p.world !== IDENT ? p.world : (p.world = new Array(12));
      for (let i = 0; i < 9; i++) w[i] = base[i];
      w[9] = base[0] * p.x + base[3] * p.y + base[9];
      w[10] = base[1] * p.x + base[4] * p.y + base[10];
      w[11] = base[2] * p.x + base[5] * p.y + base[11];
    }
    p.alpha = (P ? P.alpha : 1) * p.a;
    // what an ancestor's edges leave of it (overflow: hidden), in its own pixels
    let c = null;
    if (P && P.stage === this && (P.cut || P.clips) && (!t || (Math.abs(t[8]) > 0.999 && Math.abs(t[11]) < 2))) {
      c = P.clips ? [0, 0, P.w, P.h] : [...P.cut];
      if (P.clips && P.cut) c = [Math.max(c[0], P.cut[0]), Math.max(c[1], P.cut[1]), Math.min(c[2], P.cut[2]), Math.min(c[3], P.cut[3])];
      if (!t) c = [c[0] - p.x, c[1] - p.y, c[2] - p.x, c[3] - p.y];
      else {
        const i = invert(m),
          a = apply(i, c[0], c[1]),
          b = apply(i, c[2], c[3]),
          d = apply(i, c[0], c[3]),
          e = apply(i, c[2], c[1]);
        c = [Math.min(a[0], b[0], d[0], e[0]), Math.min(a[1], b[1], d[1], e[1]), Math.max(a[0], b[0], d[0], e[0]), Math.max(a[1], b[1], d[1], e[1])];
      }
    }
    p.cut = c;
    if (p.slot >= 0) this.write(p);
    if (p.tag !== "svg") for (const k of p.all()) if ((k.layer || k.carries) && k.cs) this.place(k);
    if (p.tag === "svg" && p.tracks) {
      const v = viewBox(p) || [0, 0, p.w, p.h],
        k = Math.min(p.w / v[2], p.h / v[3]);
      p.box = { vx: v[0], vy: v[1], s: k, x: (p.w - v[2] * k) / 2, y: (p.h - v[3] * k) / 2 };
      const at = p.world.join();
      if (p.laidAt !== at) this.relist = this.laid = true; // its ribbons are laid again
      p.laidAt = at;
      for (const t of p.tracks) if (t.cs) this.place(t);
    }
  }
  /* the surfaces in the order they are painted, each with its rank on its plane.
     Custom properties the rules may set, handed down like any other: --dims: 1 (takes the face's luminance), --adds: 1
     (its light adds up), --faces: 1, 2 or 3 (turns to the viewer: around its x axis, around the axis out of its plane, fully),
     --pass: n (drawn after the lower ones, whatever its place), --flat: 1 (a cylinder of glass: its outline only),
     --k: n (painted at n times the screen's resolution), --tile: "x y" (a pattern that scrolls: layout.js) */
  sort() {
    this.relist = false;
    const list = [],
      tracks = [],
      // `only`: "on" the plane, or what is "off" it
      walk = (p, plane, only) => {
        if (leaves(p)) {
          if (only === "on") return;
          plane = { n: 0 };
          only = null;
        }
        if (only !== "off") {
          if (p.flat) {
            p.rank = plane.n++;
            list.push(p);
          } else if (p.kind === FLAT) p.slot = -1;
        }
        if (p.tag === "svg") {
          if (p.tracks && p.world && only !== "off") for (const t of p.tracks) if (t.ink) tracks.push(t);
          return;
        }
        const k = [...p.all()].filter(c => (c.layer || c.carries) && c.cs);
        // z-index: among what lies on the plane, under what stands on it
        if (k.some(c => c.cs.zIndex)) {
          const l = [];
          k.forEach((c, i) => {
            const z = parseInt(c.cs.zIndex) || 0,
              up = stands(c);
            if (!up || !leaves(c)) l.push([z, i, c, up ? "on" : null]);
            if (up) l.push([1e6, i, c, leaves(c) ? null : "off"]);
          });
          for (const [, , c, o] of l.sort((a, b) => a[0] - b[0] || a[1] - b[1])) if (!only || !o || o === only) walk(c, plane, o || only);
        } else for (const c of k) walk(c, plane, only);
      };
    walk(this.root, { n: 0 });
    const pass = p => +(p.vars["--pass"] || 0);
    if (list.some(pass)) list.forEach((p, i) => (p.nth = i)), list.sort((a, b) => pass(a) - pass(b) || a.nth - b.nth);
    this.list = list;
    const b = this.flats;
    let cap = b.cap;
    while (cap < list.length) cap *= 2;
    b.n = list.length;
    if (cap !== b.cap) b.grow(cap);
    b.geo.instanceCount = list.length;
    list.forEach((p, i) => {
      p.slot = i;
      if (p.world) this.write(p);
    });
    if (list.length) {
      b.lo = 0;
      b.hi = list.length - 1;
    }
    const T = this.trails;
    if (this.laid || tracks.length !== T.list.length || tracks.some((t, i) => t !== T.list[i])) T.build(tracks);
    this.laid = false;
  }
  /* a part and all it holds leave the scene */
  drop(p) {
    if (p.kind === TRACK) {
      p.slot = -1;
      p.ink = null;
      this.relist = true;
      return;
    }
    if (p.kind === BOX && p.slot >= 0) this.boxes.give(p.slot);
    if (p.kind === CYL && p.slot >= 0) this.cyls.give(p.slot);
    for (const x of [p.paint, p.old, ...(p.frames || [])]) if (x && x.slot && !x.live) this.atlas.drop(x.slot);
    p.slot = -1;
    p.paint = p.old = undefined;
    p.frames = null;
    p.fading = null;
    p.flat = false;
    p.seen = false;
    this.relist = true;
  }
}
/* the parts between the page and the stages: styled, never drawn */
export const ground = { ground: true, visible: true, relist: false, drop() {} };

/* The next faces to show. What waits on them is painted before they do, a little in each frame: a whole face at once
   takes longer than a frame */
let next = [];
export const soon = (...l) => (next = l);
function ahead(ms) {
  const end = performance.now() + ms;
  while (next.length && (next[0].visible || !next[0].unpainted())) next.shift();
  const s = next[0];
  if (!s) return;
  s.waiting = s.waiting.filter(([list, p]) => {
    if (list !== "look" || p.stage !== s || performance.now() > end || load() > 1e6) return true;
    s.look(p);
    return false;
  });
}

/* everything that changed, on the faces that show; the others wait until they do. `spare`: the time (ms) left for what comes next */
export function flush(renderer, spare = 0) {
  for (let turn = 0; turn < 6; turn++) {
    styleAll();
    if (!changed.look.length) break;
    const list = changed.look;
    changed.look = [];
    for (const p of list) {
      const s = p.stage;
      if (!s || s === ground) p.todo &= ~LOOK;
      else if (!s.visible) s.waiting.push(["look", p]);
      else s.look(p);
    }
  }
  if (spare) ahead(spare);
  send(renderer);
  const moved = changed.moved;
  changed.moved = [];
  for (const p of moved) {
    if (!(p.todo & MOVED)) continue;
    const s = p.stage;
    if (!s) p.todo &= ~MOVED;
    else if (s === ground) {
      p.todo &= ~MOVED;
      p.world = IDENT;
      p.alpha = 1;
    } else if (!s.visible) s.waiting.push(["moved", p]);
    else {
      // from the highest ancestor that moved too
      let top = p;
      for (let q = p.parent; q && q.stage === s; q = q.parent) if (q.todo & MOVED || !q.world) top = q;
      s.place(top);
    }
  }
  for (const s of stages) if (s.visible && s.relist) s.sort();
  const show = changed.show;
  changed.show = [];
  for (const p of show) {
    if (!(p.todo & SHOW)) continue;
    const s = p.stage;
    if (!s || s === ground) p.todo &= ~SHOW;
    else if (!s.visible) s.waiting.push(["show", p]);
    else {
      p.todo &= ~SHOW;
      if (p.world) s.write(p);
    }
  }
  let drew = false;
  for (const s of stages) {
    if (!s.visible) continue;
    if (s.relist) s.sort();
    for (const b of [s.boxes, s.cyls, s.flats]) {
      if (b.hi >= b.lo) drew = true;
      b.send();
    }
    if (s.trails.send()) drew = true;
  }
  return drew;
}
