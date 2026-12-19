/* =====================================================================
   PARTS — what the scene is made of. A part is a light stand-in for an
   element: it has names (classes) that give it its look in css/parts/, a
   place in its parent, a CSS transform, and maybe text, a drawing or a
   canvas; box() and cyl() are solid ones. No browser element is involved:
   stage.js turns the parts into instances the GPU draws.
   The scene's code handles them as it would elements (classList, style,
   querySelector, addEventListener…); only what it uses is there.
   ===================================================================== */
import { declarations, matches, reaches, answers, put } from "./style.js";

export const FLAT = 0,
  BOX = 1,
  CYL = 2,
  TRACK = 3; // a path of a drawing that carries light (trails.js)
export const LIVE = new Set(["pulse", "fx-pulse", "flow", "live"]); // their names
/* what changed on a part since the last frame */
export const STYLE = 1, // its rules, its own style or what it inherits
  MOVED = 2, // where it is
  LOOK = 4, // what is painted on it
  SHOW = 8; // how it shows: a mix of two paints, a scrolled pattern
export const changed = { style: [], moved: [], look: [], show: [] }; // the parts concerned; stage.js empties the lists each frame
export const quick = { transform: () => false, opacity: () => false, scroll: () => false, dash: () => false, animate: () => null }; // the short ways, without the rules (layout.js, motion.js)

const FLOW_TAGS = new Set(["#text", "span", "b", "i", "em", "small", "strong", "br", "a", "svg", "p", "h3"]);
let serial = 0;

class Names {
  constructor(p) {
    this.p = p;
  }
  contains(c) {
    return this.p.names.has(c);
  }
  add(...l) {
    for (const c of l) this.toggle(c, true);
  }
  remove(...l) {
    for (const c of l) this.toggle(c, false);
  }
  toggle(c, on = !this.p.names.has(c)) {
    const p = this.p;
    if (on === p.names.has(c)) return on;
    p.names[on ? "add" : "delete"](c);
    p.nid = undefined; // style.js: a number for its names
    if (!p.stage) return on;
    p.restyle();
    // the parts below whose rules look at this name
    const keys = reaches(c);
    if (keys) below(p, keys);
    return on;
  }
}
function below(p, keys) {
  for (const k of p.all()) {
    if (answers(k, keys)) k.restyle();
    below(k, keys);
  }
}

/* el.style */
class Inline {
  constructor(p) {
    this.p = p;
  }
  setProperty(k, v) {
    this.p.set(k, v);
  }
  removeProperty(k) {
    this.p.set(k, "");
  }
  getPropertyValue(k) {
    return this.p.own[k] ?? "";
  }
}
for (const k of (
  "transform opacity left top right bottom width height inset margin marginTop marginLeft padding display visibility position " +
  "background backgroundColor backgroundImage backgroundPosition backgroundSize color border borderRadius boxShadow clipPath filter " +
  "transition transitionDuration animation animationDelay animationPlayState transformOrigin zIndex overflow whiteSpace " +
  "font fontFamily fontSize fontWeight letterSpacing lineHeight textAlign textShadow stroke strokeWidth strokeDasharray strokeDashoffset fill cursor " +
  "pointerEvents touchAction gridTemplateColumns gridTemplateRows gridArea"
).split(" "))
  Object.defineProperty(Inline.prototype, k, {
    get() {
      return this.p.own[k] ?? "";
    },
    set(v) {
      this.p.set(k, v);
    },
  });

export class Part {
  constructor(tag = "div", cls = "") {
    this.serial = ++serial;
    this.tag = tag;
    this.id = "";
    this.nid = undefined;
    this.names = new Set(cls ? cls.split(/\s+/).filter(Boolean) : []);
    this.kind = FLAT;
    this.parent = null;
    this.kids = [];
    this.own = {}; // its own style, over the rules
    this.text = null;
    this.stage = null;
    this.todo = 0;
    this.attrs = null;
    this.on = null;
    this.cs = null; // its style, worked out (layout.js)
    this.vars = null;
    this.x = this.y = this.w = this.h = 0;
    this.tf = null; // its transform
    this.world = null; // its frame, in the stage's
    this.a = 1; // opacity, its own; `alpha` with its ancestors'
    this.alpha = 1;
    this.gone = false; // display: none / visibility: hidden, its own or an ancestor's
    this.slot = -1; // its instance
  }
  /* ---------------- marks for the next frame ---------------- */
  mark(what) {
    if (this.todo & what) return;
    this.todo |= what;
    if (what & STYLE) changed.style.push(this);
    if (what & MOVED) changed.moved.push(this);
    if (what & LOOK) changed.look.push(this);
    if (what & SHOW) changed.show.push(this);
  }
  /* its rules may give something else now (what is drawn inside an <svg> has no style of its own here: svg.js) */
  restyle() {
    if (this.inside && this.kind !== TRACK) this.touch();
    if (!this.inside || this.kind === TRACK || this.tracks) this.mark(STYLE);
  }
  /* something inside a painted surface changed: whoever shows it paints again */
  touch() {
    let p = this;
    for (; p && (!p.layer || p.kind === TRACK) && p.parent; p = p.parent) if (p.tag === "svg") p.rev = (p.rev || 0) + 1;
    if (!p) return;
    if (p.tag === "svg") p.rev = (p.rev || 0) + 1;
    p.mark(LOOK);
  }
  /* its children, and the sides and pseudo-elements it grew */
  *all() {
    if (this.before) yield this.before;
    yield* this.kids;
    if (this.after) yield this.after;
    if (this.sides) for (const k in this.sides) yield this.sides[k];
  }

  /* ---------------- style ---------------- */
  get style() {
    return this._style || (this._style = new Inline(this));
  }
  set(k, v) {
    if (v === "" || v == null) v = undefined;
    const o = this.own;
    if (o[k] === v) return;
    if (v === undefined) delete o[k];
    else if (k === "inset" || k === "margin" || k === "padding" || k === "font" || k === "background" || k === "border") put(o, k, String(v));
    else o[k] = v;
    if (!this.stage) return;
    // what the animations change every frame goes straight to the instance
    if (this.cs && v !== undefined) {
      if (k === "strokeDashoffset" && this.kind === TRACK) return quick.dash(this, parseFloat(v));
      if (k === "backgroundPosition" && quick.scroll(this, v)) return;
      if (!this.cs.transition) {
        if (k === "transform" && quick.transform(this, v)) return;
        if (k === "opacity" && quick.opacity(this, +v)) return;
      }
    }
    this.restyle();
  }
  get classList() {
    return this._names || (this._names = new Names(this));
  }
  get className() {
    return [...this.names].join(" ");
  }
  set className(v) {
    const next = new Set(v.split(/\s+/).filter(Boolean)),
      c = this.classList;
    for (const k of [...this.names]) if (!next.has(k)) c.remove(k);
    for (const k of next) c.add(k);
  }

  /* ---------------- the tree ---------------- */
  get parentNode() {
    return this.parent;
  }
  get parentElement() {
    return this.parent;
  }
  get children() {
    return this.kids.filter(k => k.tag !== "#text");
  }
  get firstChild() {
    return this.kids[0] || null;
  }
  get firstElementChild() {
    return this.children[0] || null;
  }
  get lastElementChild() {
    return this.children.pop() || null;
  }
  get isConnected() {
    return !!this.stage;
  }
  insertBefore(p, ref) {
    p.remove();
    if (this.text != null) {
      // text already here becomes a child of its own
      const t = new Part("#text");
      t.text = this.text;
      t.parent = this;
      this.text = null;
      this.kids.unshift(t);
    }
    const i = ref ? this.kids.indexOf(ref) : -1;
    if (i < 0) this.kids.push(p);
    else this.kids.splice(i, 0, p);
    p.parent = this;
    p.nest();
    if (this.stage) p.join(this.stage);
    this.relist();
    return p;
  }
  appendChild(p) {
    return this.insertBefore(p, null);
  }
  append(...l) {
    for (const p of l) this.appendChild(typeof p === "string" ? textPart(p) : p);
  }
  prepend(...l) {
    const first = this.kids[0] || null;
    for (const p of l) this.insertBefore(p, first);
  }
  remove() {
    const P = this.parent;
    if (!P) return;
    P.kids.splice(P.kids.indexOf(this), 1);
    P.relist();
    this.parent = null;
    if (this.stage) this.leave();
  }
  /* inside a drawing, all the way down; `tracks`: the paths in it that carry light */
  nest() {
    const P = this.parent;
    this.inside = !!P && (P.tag === "svg" || !!P.inside);
    if (!this.inside && this.tag !== "svg") return;
    this.drawing = this.tag === "svg" ? this : P.drawing;
    this.tracks = null;
    if (this.inside && this.tag === "path") for (const c of this.names) if (LIVE.has(c)) this.kind = TRACK;
    for (const k of this.kids) {
      k.nest();
      if (k.kind === TRACK || k.tracks) (this.tracks || (this.tracks = [])).push(...(k.kind === TRACK ? [k] : k.tracks));
    }
  }
  /* its list of children changed */
  relist() {
    if (!this.stage) return;
    this.stage.relist = true;
    if (this.inside || this.tag === "svg") {
      if (this.drawing) this.drawing.nest();
      this.touch();
    }
    if (!this.inside || this.tracks) this.mark(STYLE);
  }
  join(stage) {
    this.stage = stage;
    if (!this.inside || this.kind === TRACK || this.tracks) this.mark(STYLE);
    for (const k of this.all()) k.join(stage);
  }
  leave() {
    if (this.stage.drop) this.stage.drop(this);
    this.stage = null;
    this.cs = null;
    this.todo = 0;
    for (const k of this.all()) k.leave();
  }
  replaceChildren(...l) {
    for (const k of [...this.kids]) k.remove();
    this.append(...l);
  }
  get textContent() {
    return this.text != null ? this.text : this.kids.map(k => k.textContent).join("");
  }
  set textContent(v) {
    v = String(v);
    if (!this.kids.length && this.text === v) return;
    for (const k of [...this.kids]) k.remove();
    this.text = v;
    if (this.stage) this.inside ? this.touch() : this.mark(STYLE);
  }
  get innerHTML() {
    return this.textContent;
  }
  set innerHTML(html) {
    for (const k of [...this.kids]) k.remove();
    this.text = null;
    this.insertAdjacentHTML("beforeend", html);
  }
  insertAdjacentHTML(where, html) {
    const t = document.createElement("template"),
      drawn = this.tag === "svg" || this.inside; // markup of a drawing: read as such
    t.innerHTML = drawn ? `<svg>${html}</svg>` : html;
    const l = [...(drawn ? t.content.firstChild : t.content).childNodes].map(fromNode).filter(Boolean);
    if (where === "afterbegin") this.prepend(...l);
    else if (l.length === 1 && l[0].tag === "#text" && !this.kids.length && this.text == null) this.textContent = l[0].text;
    else this.append(...l);
  }
  matches(sel) {
    return matches(this, sel);
  }
  closest(sel) {
    for (let p = this; p; p = p.parent) if (matches(p, sel)) return p;
    return null;
  }
  contains(p) {
    for (; p; p = p.parent) if (p === this) return true;
    return false;
  }
  querySelectorAll(sel, first = false) {
    const out = [],
      sides = /\.bx-(s|front|back|left|right)\b/.test(sel);
    const walk = p => {
      if (sides && p.kind === BOX) for (const k of SIDES) p.side(k);
      for (const k of p.all()) {
        if (k.tag !== "#text" && matches(k, sel)) {
          out.push(k);
          if (first) return true;
        }
        if (walk(k)) return true;
      }
      return false;
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel, true)[0] || null;
  }

  /* ---------------- attributes ---------------- */
  setAttribute(k, v) {
    v = String(v);
    if (k === "class") return void (this.className = v);
    if (k === "id") {
      this.id = v;
      this.nid = undefined;
      return;
    }
    if (k === "style") {
      for (const [p, x] of declarations(v)) this.set(p, x);
      return;
    }
    const a = this.attrs || (this.attrs = {});
    if (a[k] === v) return;
    a[k] = v;
    if (this.stage) this.touch();
  }
  getAttribute(k) {
    return k === "class" ? this.className : k === "id" ? this.id || null : (this.attrs && this.attrs[k]) ?? null;
  }
  removeAttribute(k) {
    if (!this.attrs || !(k in this.attrs)) return;
    delete this.attrs[k];
    if (this.stage) this.touch();
  }
  get dataset() {
    return (
      this._data ||
      (this._data = new Proxy(this, {
        get: (p, k) => p.getAttribute("data-" + k) ?? undefined,
        set: (p, k, v) => (p.setAttribute("data-" + k, v), true),
      }))
    );
  }

  /* ---------------- sizes, read back ---------------- */
  get offsetWidth() {
    quick.settle(this);
    return this.w;
  }
  get offsetHeight() {
    quick.settle(this);
    return this.h;
  }
  get clientWidth() {
    return this.offsetWidth;
  }
  get clientHeight() {
    return this.offsetHeight;
  }

  /* ---------------- light along a path (trails.js) ---------------- */
  getTotalLength() {
    return quick.length(this);
  }
  getPointAtLength(s) {
    return quick.pointAt(this, s);
  }
  animate(frames, o) {
    return quick.animate(this, frames, o);
  }
  getAnimations() {
    return this.runs ? [this.runs] : [];
  }

  /* ---------------- events (input.js finds the part under the pointer, then tells it and its ancestors) ---------------- */
  addEventListener(type, fn, o = {}) {
    const on = this.on || (this.on = {});
    (on[type] || (on[type] = [])).push({ fn, once: !!o.once });
    hot.add(this);
  }
  removeEventListener(type, fn) {
    if (this.on && this.on[type]) this.on[type] = this.on[type].filter(l => l.fn !== fn);
  }
  dispatchEvent(e) {
    e.target = this;
    for (let p = this; p && !e.stopped; p = p.parent) {
      const l = p.on && p.on[e.type];
      if (!l) continue;
      e.currentTarget = p;
      for (const x of [...l]) {
        if (x.once) p.removeEventListener(e.type, x.fn);
        x.fn(e);
      }
    }
    return !e.defaultPrevented;
  }

  /* ---------------- solids ---------------- */
  /* a box's side, as a surface of its own (most are not: the box's instance draws them in one colour) */
  side(name) {
    const S = this.sides || (this.sides = {});
    if (S[name]) return S[name];
    const s = new Part("div", "bx-s bx-" + name),
      { width: w, height: d } = this.own,
      h = this.tall;
    s.own =
      name === "back"
        ? { left: 0, top: 0, width: w, height: h }
        : name === "left"
          ? { left: 0, top: 0, width: h, height: d }
          : name === "right"
            ? { left: w - h, top: 0, width: h, height: d }
            : { left: 0, top: d - h, width: w, height: h };
    s.parent = this;
    S[name] = s;
    if (this.stage) {
      s.join(this.stage);
      this.stage.relist = true;
      this.mark(LOOK);
    }
    return s;
  }
}
export const SIDES = ["front", "back", "left", "right"];
export const hot = new Set(); // the parts that listen to something

/* ---------------- making parts ---------------- */
export function textPart(str) {
  const p = new Part("#text");
  p.text = str;
  return p;
}
/* an element parsed from markup → a part */
function fromNode(n) {
  if (n.nodeType === 3) return n.data.trim() || n.data === " " ? textPart(n.data) : null;
  if (n.nodeType !== 1) return null;
  const tag = n.tagName.toLowerCase(),
    p = tag === "canvas" ? canvasPart() : new Part(tag);
  for (const a of n.attributes) p.setAttribute(a.name, a.value);
  const kids = [...n.childNodes].map(fromNode).filter(Boolean);
  if (kids.length === 1 && kids[0].tag === "#text") p.text = kids[0].text;
  else
    for (const k of kids) {
      k.parent = p;
      p.kids.push(k);
    }
  if (tag === "svg") p.nest();
  return p;
}
/* a surface with a canvas on it: draw on it as usual, then touch() */
export function canvasPart(cls = "") {
  const p = new Part("canvas", cls);
  p.canvas = document.createElement("canvas");
  p.getContext = (t, o) => p.canvas.getContext(t, o);
  for (const k of ["width", "height"])
    Object.defineProperty(p, k, {
      get: () => p.canvas[k],
      set: v => (p.canvas[k] = v),
    });
  return p;
}
export const isFlowTag = t => FLOW_TAGS.has(t);
export const px = v => v; // lengths stay numbers here
export function div(cls, parent, css, tag = "div") {
  const p = tag === "canvas" ? canvasPart(cls || "") : new Part(tag, cls || "");
  if (css) for (const k in css) if (css[k] !== "" && css[k] != null) p.set(k, css[k]);
  parent.appendChild(p);
  return p;
}
export function box(parent, x, y, w, d, h, cls = "", z = 0) {
  const r = new Part("div", "box " + cls),
    t = new Part("div", "bx-top");
  r.kind = BOX;
  r.tall = h;
  r.own = { left: x, top: y, width: w, height: d, "--z": z };
  t.own = { width: w, height: d, transform: `translateZ(${h})` };
  t.parent = r;
  r.kids.push(t);
  r.top = t;
  parent.appendChild(r);
  return { r, t };
}
/* smooth cylinder: its body is painted across its outline, whichever way it is seen */
export function cyl(parent, cx, cy, dia, h, cls = "", z = 0, opts = {}) {
  const r = new Part("div", "cyl " + cls),
    body = new Part("div", "cyl-body");
  let t = null;
  r.kind = CYL;
  r.own = { left: cx - dia / 2, top: cy - dia / 2, width: dia, height: dia, "--z": z };
  body.own = { width: dia, height: h };
  body.parent = r;
  r.kids.push(body);
  r.body = body;
  if (!opts.noTop) {
    t = new Part(opts.topTag || "div", "cyl-top");
    t.own = { transform: `translateZ(${h})` };
    t.parent = r;
    r.kids.push(t);
    r.top = t;
  }
  parent.appendChild(r);
  return { r, t, body, h, d: dia };
}
