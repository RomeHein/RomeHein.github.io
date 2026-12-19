/* =====================================================================
   LAYOUT — from the rules to numbers: each part's style worked out (what
   it inherits, its custom properties), its place and size, and how the
   text and small elements inside a surface fall (lines, rows, columns,
   grids: what the labels, keyboards and screens of the scene use).
   A part with its own instance is a "layer"; everything else is painted
   on the layer it sits in.
   ===================================================================== */
import { cascade, sub } from "./style.js";
import { len, split, FONTS, canvas } from "./css.js";
import { transform } from "./mat.js";
import { Part, FLAT, TRACK, STYLE, MOVED, LOOK, SHOW, changed, quick, isFlowTag } from "./part.js";
import { restyled } from "./motion.js";
import { polyline, pointAt } from "./trails.js";

const INHERIT = new Set(
  (
    "color fontFamily fontSize fontWeight fontStyle letterSpacing lineHeight textAlign whiteSpace textShadow textTransform " +
    "visibility cursor pointerEvents fill stroke strokeWidth strokeLinecap strokeLinejoin textStroke"
  ).split(" "),
);
const ROOT = { vars: {}, inh: { color: "#e2e5ff", fontFamily: "body", fontSize: 16, fontWeight: "400" }, w: 0, h: 0, alpha: 1, gone: false, layer: true };
const same = (a, b) => {
  for (const k in a) if (a[k] !== b[k]) return false;
  for (const k in b) if (!(k in a)) return false;
  return true;
};

/* ---------------- one part's style ---------------- */
function compute(p) {
  const P = p.parent || ROOT,
    rules = p.pseudo ? cascade(p.parent, p.pseudo) : cascade(p),
    own = p.own,
    cs = {};
  let vars = P.vars,
    mine = null,
    inh = null;
  for (const src of [rules, own])
    for (const k in src) if (k[0] === "-") (mine || (mine = {}))[k] = String(src[k]);
  if (mine) {
    vars = Object.create(P.vars);
    Object.assign(vars, mine);
    for (const k in mine) if (mine[k].includes("var(")) vars[k] = (mine[k].includes(`var(${k}`) ? sub(mine[k], P.vars) : sub(mine[k], vars)) ?? undefined;
    // nothing new: the same object, so that the parts below know it
    if (p.vars && Object.getPrototypeOf(p.vars) === P.vars && Object.keys(p.vars).length === Object.keys(vars).length && Object.keys(vars).every(k => p.vars[k] === vars[k])) vars = p.vars;
  }
  if (own.background !== undefined) {
    for (const k in rules) if (k[0] !== "-" && !/^background./.test(k)) cs[k] = rules[k];
  } else for (const k in rules) if (k[0] !== "-") cs[k] = rules[k];
  for (const k in own) if (k[0] !== "-") cs[k] = own[k];
  for (const k in cs) {
    const v = cs[k];
    if (typeof v === "string" && v.includes("var(") && (cs[k] = sub(v, vars)) === null) {
      delete cs[k];
      continue;
    }
    if (INHERIT.has(k)) {
      if (cs[k] === "inherit") delete cs[k];
      else (inh || (inh = { ...P.inh }))[k] = cs[k];
    }
  }
  if (inh) {
    const f = inh.fontSize;
    if (typeof f === "string") inh.fontSize = f.endsWith("em") ? parseFloat(f) * P.inh.fontSize : f.endsWith("%") ? (parseFloat(f) / 100) * P.inh.fontSize : len(f);
    if (typeof inh.letterSpacing === "string") inh.letterSpacing = inh.letterSpacing.endsWith("em") ? parseFloat(inh.letterSpacing) * inh.fontSize : parseFloat(inh.letterSpacing) || 0;
    if (typeof inh.lineHeight === "string") inh.lineHeight = /px$|em$/.test(inh.lineHeight) ? (inh.lineHeight.endsWith("em") ? parseFloat(inh.lineHeight) * inh.fontSize : parseFloat(inh.lineHeight)) + "px" : inh.lineHeight === "normal" ? undefined : +inh.lineHeight;
    if (/currentcolor/i.test(inh.color)) inh.color = P.inh.color;
    if (p.inh && same(p.inh, inh)) inh = p.inh;
  } else inh = P.inh;
  p.vars = vars;
  p.inh = inh;
  Object.setPrototypeOf(cs, inh);
  if (inh !== P.inh) for (const k of ["fontSize", "letterSpacing", "lineHeight", "color"]) if (k in cs && Object.prototype.hasOwnProperty.call(cs, k)) cs[k] = inh[k];
  return cs;
}

const solid3 = cs => cs.transformStyle === "preserve-3d",
  moves = cs => (!!cs.animation && cs.animation !== "none") || !!cs.willChange || (!!cs.transition && /opacity|transform|\ball\b/.test(cs.transition));

/* ---------------- the pass over what changed ---------------- */
export function styleAll() {
  for (let guard = 0; changed.style.length && guard < 8; guard++) {
    const list = changed.style;
    changed.style = [];
    for (const p of list) p.deep = depth(p);
    list.sort((a, b) => a.deep - b.deep);
    for (const p of list) if (p.todo & STYLE) restyle(p);
    flowAll();
  }
}
const depth = p => {
  let d = 0;
  for (; p.parent; p = p.parent) d++;
  return d;
};
/* a part's style, right now (for the code that reads a size back) */
export function settle(p) {
  let top = null;
  for (let q = p; q; q = q.parent) if (q.todo & STYLE) top = q;
  if (top) restyle(top);
  flowAll();
}
function restyle(p) {
  p.todo &= ~STYLE;
  if (!p.stage) return;
  const P = p.parent || ROOT;
  if (p.tag === "#text") {
    p.layer = false;
    return host(p);
  }
  const was = p.cs,
    cs = (p.cs = compute(p));
  p.from = P.inh;
  p.varsFrom = P.vars;
  if (p.inside) {
    // in a drawing: only the paths that carry light, and the groups around them
    p.gone = P.gone || cs.display === "none" || cs.visibility === "hidden";
    if (p.kind === TRACK) {
      p.layer = true;
      restyled(p, was, cs);
      p.mark(LOOK);
      p.mark(MOVED);
    } else {
      p.layer = false;
      for (const k of p.kids) if ((k.kind === TRACK || k.tracks) && (!k.cs || k.todo & STYLE || stale(k, p) || k.gone !== p.gone)) restyle(k);
    }
    return;
  }
  // its own instance, or painted on its parent's? On its own when it stands out of its parent's plane, moves, or is
  // above the light of the side it is on
  const abs = cs.position === "absolute" || cs.position === "fixed",
    was3 = p.layer;
  p.isBody = !!p.parent && p.parent.body === p;
  p.layer =
    !p.parent ||
    !!p.ownStage ||
    p.solo ||
    p.kind !== FLAT ||
    !!p.canvas ||
    !!p.tracks ||
    (!P.isBody && (solid3(cs) || moves(cs) || (abs && (P.kind !== FLAT || !P.cs || !!P.ownStage || solid3(P.cs) || (cs.zIndex > 0 && P.names.has("bx-s"))))));
  p.flow = !abs && p.kind === FLAT && !!p.parent && !p.ownStage && !solid3(cs) && !p.solo;
  if (p.layer) for (let q = p.parent; q && !q.layer && !q.carries; q = q.parent) q.carries = true;
  p.clips = /hidden|clip/.test(cs.overflow || "") && !solid3(cs);
  // --tile: "14px 0": a pattern the code scrolls (background-position), and what it repeats by
  const tile = p.vars !== P.vars && Object.prototype.hasOwnProperty.call(p.vars, "--tile") ? p.vars["--tile"] : null;
  if (tile !== (p.tiled || null)) {
    p.tiled = tile;
    p.period = p.tile = tile && split(tile, " ").map(v => len(v));
  }
  if (was && was3 !== p.layer) {
    p.stage.relist = true;
    if (p.parent) host(p.parent);
  }
  // hidden, see-through
  const gone = P.gone || cs.display === "none" || cs.visibility === "hidden",
    showed = p.gone !== gone;
  p.gone = gone;
  // ::before and ::after
  if (p.tag !== "svg" && !p.pseudo && p.kind === FLAT) grow(p);
  if (p.tag !== "svg") for (const k of p.all()) if (k.flow !== false && (!k.cs || k.todo & STYLE || stale(k, p) || showed)) restyle(k);
  measure(p);
  restyled(p, was, cs);
  if (p.tag !== "svg") {
    if (inside(p)) flowIn(p);
    for (const k of p.all()) if (!k.flow && (!k.cs || k.todo & STYLE || stale(k, p) || showed)) restyle(k);
  } else if (p.tracks) for (const k of p.kids) if ((k.kind === TRACK || k.tracks) && (!k.cs || k.todo & STYLE || stale(k, p) || showed)) restyle(k);
  if (p.resized) {
    p.resized = false;
    for (const k of p.all()) if (k.cs && !k.flow) relay(k);
  }
  if (p.layer) {
    p.mark(LOOK);
    p.mark(MOVED);
  } else host(p);
  if (p.isBody || p.names.has("bx-top")) p.parent.mark(LOOK);
}
/* a part laid out again after its parent's size changed */
function relay(p) {
  const w = p.w,
    h = p.h;
  measure(p);
  p.mark(MOVED);
  if (p.w !== w || p.h !== h) {
    if (inside(p)) flowIn(p);
    p.mark(LOOK);
    for (const k of p.all()) if (k.cs && !k.flow) relay(k);
  }
}
const stale = (k, p) => k.from !== p.inh || k.varsFrom !== p.vars;
/* something painted changed: the layer that shows it places its content and paints again, once all is styled */
const flows = new Set();
function host(p) {
  let q = p;
  while (q && !q.layer) q = q.parent;
  if (q && q.cs) flows.add(q);
}
function flowAll() {
  for (const q of flows) {
    if (!q.stage || !q.cs) continue;
    if (inside(q)) flowIn(q);
    q.mark(LOOK);
  }
  flows.clear();
}
/* the ::before and ::after its rules give it */
function grow(p) {
  for (const el of p.names.has("bx-s") ? ["before"] : ["before", "after"]) { // (a side's ::after is its light)
    const r = cascade(p, el),
      on = r.content !== undefined && r.content !== "none";
    if (!on) {
      if (p[el]) {
        const q = p[el];
        p[el] = null;
        q.leave();
        p.stage.relist = true;
      }
      continue;
    }
    if (p[el]) continue;
    const q = (p[el] = new Part("::" + el));
    q.pseudo = el;
    q.parent = p;
    const at = /^attr\(([\w-]+)\)$/.exec(r.content),
      m = at ? ["", p.getAttribute(at[1]) || ""] : /^["'](.*)["']$/.exec(r.content);
    if (m && m[1]) q.text = m[1].replace(/\\([0-9a-f]{2,5})\s?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
    q.stage = p.stage;
    p.stage.relist = true;
  }
}

/* ---------------- place and size ---------------- */
const auto = v => (v === undefined || v === "auto" || v === "" ? undefined : v);
function measure(p) {
  const s = p.cs,
    P = p.parent || ROOT,
    W = P.w,
    H = P.h,
    ow = p.w,
    oh = p.h;
  if (p.flow) return; // its parent places it
  const l = auto(s.left),
    r = auto(s.right),
    t = auto(s.top),
    b = auto(s.bottom),
    w = auto(s.width),
    h = auto(s.height),
    ml = len(s.marginLeft || 0, W),
    mt = len(s.marginTop || 0, W);
  let ww, hh;
  if (w !== undefined && w !== "max-content") ww = len(w, W);
  else if (l !== undefined && r !== undefined) ww = W - len(l, W) - len(r, W) - ml - len(s.marginRight || 0, W);
  if (h !== undefined) hh = len(h, H);
  else if (t !== undefined && b !== undefined) hh = H - len(t, H) - len(b, H) - mt - len(s.marginBottom || 0, H);
  if ((ww === undefined || hh === undefined) && (inside(p) || p.tag === "svg" || p.canvas)) {
    const n = natural(p, ww ?? (W || 1e4));
    ww ??= n[0];
    hh ??= n[1];
  }
  p.w = Math.max(0, ww || 0);
  p.h = Math.max(0, hh || 0);
  // no offsets: where its parent's alignment would put it
  const mid = l === undefined && r === undefined && (centred(P.cs, "x") || 0),
    midY = t === undefined && b === undefined && (centred(P.cs, "y") || 0);
  p.x = (l !== undefined ? len(l, W) : r !== undefined ? W - len(r, W) - p.w : mid ? (W - p.w) / 2 : 0) + (l === undefined && r !== undefined ? -len(s.marginRight || 0, W) : ml);
  p.y = (t !== undefined ? len(t, H) : b !== undefined ? H - len(b, H) - p.h : midY ? (H - p.h) / 2 : 0) + (t === undefined && b !== undefined ? -len(s.marginBottom || 0, H) : mt);
  if (p.w !== ow || p.h !== oh) p.resized = true;
}
const centred = (s, axis) =>
  s && ((s.display === "grid" && /center/.test(s.placeItems || "")) || (s.display === "flex" && (axis === "x") === (s.flexDirection === "column") ? s && s.alignItems === "center" : s && s.display === "flex" && s.justifyContent === "center"));
/* does it hold text or elements placed one after the other? */
const inside = p => p.text != null || p.kids.some(k => k.tag === "#text" || k.flow) || (p.before && p.before.flow) || (p.after && p.after.flow);

/* ---------------- text ---------------- */
let pen = null;
const metrics = new Map(),
  widths = new Map();
export const fontOf = s => {
  const fam = String(s.fontFamily || "body");
  return `${s.fontStyle === "italic" ? "italic " : ""}${s.fontWeight || 400} ${s.fontSize}px ${FONTS[fam] || fam}`;
};
/* ascent and descent of a font */
export function metric(f) {
  let m = metrics.get(f);
  if (m) return m;
  pen = pen || canvas(1, 1).getContext("2d");
  pen.font = f;
  const t = pen.measureText("Mg");
  m = [t.fontBoundingBoxAscent, t.fontBoundingBoxDescent];
  metrics.set(f, m);
  return m;
}
export function widthOf(str, s) {
  const f = fontOf(s),
    k = f + "|" + str;
  let w = widths.get(k);
  if (w === undefined) {
    pen = pen || canvas(1, 1).getContext("2d");
    pen.font = f;
    w = pen.measureText(str).width;
    if (widths.size > 3000) widths.clear();
    widths.set(k, w);
  }
  return w + (s.letterSpacing || 0) * [...str].length;
}
/* fonts arrived: measure again */
export function forgetText() {
  metrics.clear();
  widths.clear();
}
const lineOf = s => {
  const [a, d] = metric(fontOf(s)),
    lh = s.lineHeight == null ? a + d : typeof s.lineHeight === "number" ? s.lineHeight * s.fontSize : parseFloat(s.lineHeight);
  return { a, d, lh, base: (lh - a - d) / 2 + a };
};
const inline = p => {
  if (p.tag === "#text") return true;
  const d = p.cs && p.cs.display;
  return d ? /^inline/.test(d) : isFlowTag(p.tag) && p.tag !== "p" && p.tag !== "h3";
};
const atom = p => p.tag === "svg" || p.canvas || (p.cs && p.cs.display === "inline-block");
const kidsOf = p => {
  const l = [];
  for (const k of [p.before, ...p.kids, p.after]) {
    if (!k) continue;
    if (k.tag !== "#text" && !k.cs) restyle(k); // (new, and not come to yet)
    if (k.tag === "#text" || (k.flow && k.cs.display !== "none")) l.push(k);
  }
  return l;
};
/* a paragraph's pieces: words with the style they are set in, and small blocks */
function pieces(p, by, out) {
  const pre = /^pre/.test(by.whiteSpace || ""),
    say = (str, part) => {
      if (by.textTransform === "uppercase") str = str.toUpperCase();
      if (!pre) str = str.replace(/\s+/g, " ");
      str.split("\n").forEach((t, i) => {
        if (i) out.push({ nl: true });
        if (t) out.push({ str: t, s: by, part });
      });
    };
  if (p.text != null) say(p.text, p);
  for (const k of kidsOf(p)) {
    if (k.tag === "#text") say(k.text, p);
    else if (k.tag === "br") out.push({ nl: true });
    else if (atom(k)) out.push({ atom: k, s: by });
    else pieces(k, k.cs, out);
  }
  return out;
}
/* those pieces in lines no wider than `max`; with `one`, only that loose piece of its text */
function lines(p, max, one) {
  const wrap = !/nowrap|^pre$/.test(p.cs.whiteSpace || ""),
    all = [];
  let line = { w: 0, runs: [] };
  const end = () => {
    // the space that ends a line does not count
    const r = line.runs[line.runs.length - 1];
    if (r && r.str && r.str.endsWith(" ") && !/^pre/.test(p.cs.whiteSpace || "")) {
      line.w -= r.w;
      r.str = r.str.trimEnd();
      r.w = widthOf(r.str, r.s);
      line.w += r.w;
    }
    all.push(line);
    line = { w: 0, runs: [] };
  };
  const put = r => {
    line.runs.push(r);
    line.w += r.w;
  };
  for (const c of pieces(one ? { text: one.text, kids: [] } : p, p.cs, [])) {
    if (c.nl) {
      end();
      continue;
    }
    if (c.atom) {
      const [w, h] = natural(c.atom, max),
        m = ["marginLeft", "marginRight"].map(k => len(c.atom.cs[k] || 0, max));
      if (wrap && line.w + w > max + 0.01 && line.runs.length) end();
      put({ atom: c.atom, w: w + m[0] + m[1], aw: w, h, ml: m[0], s: c.s });
      continue;
    }
    if (!wrap) {
      const str = line.runs.length || /^pre/.test(p.cs.whiteSpace || "") ? c.str : c.str.trimStart();
      put({ str, s: c.s, w: widthOf(str, c.s) });
      continue;
    }
    let cur = "";
    for (const word of c.str.match(/\S+\s*|\s+/g) || []) {
      const next = cur + (line.runs.length || cur ? word : word.trimStart());
      if ((cur || line.runs.length) && line.w + widthOf(next.trimEnd(), c.s) > max + 0.01) {
        if (cur) put({ str: cur, s: c.s, w: widthOf(cur, c.s) });
        end();
        cur = word.trimStart();
      } else cur = next;
    }
    if (cur) put({ str: cur, s: c.s, w: widthOf(cur, c.s) });
  }
  if (line.runs.length || !all.length) end();
  // each line's height and where its letters stand
  const base = lineOf(p.cs);
  for (const l of all) {
    let up = base.base,
      down = base.lh - base.base;
    for (const r of l.runs) {
      if (r.atom) {
        const va = parseFloat(r.atom.cs.verticalAlign) || 0;
        up = Math.max(up, r.h + va);
        down = Math.max(down, -va);
      } else if (r.s !== p.cs) {
        const m = lineOf(r.s);
        up = Math.max(up, m.base);
        down = Math.max(down, m.lh - m.base);
      }
    }
    l.up = up;
    l.h = up + down;
  }
  return all;
}

/* ---------------- boxes inside a surface ---------------- */
const pads = (s, w) => ["Top", "Right", "Bottom", "Left"].map(k => len(s["padding" + k] || 0, w) + (parseFloat(s["border" + k] ?? s.border) || 0));
const margins = (s, w) => ["Top", "Right", "Bottom", "Left"].map(k => (s["margin" + k] === "auto" ? 0 : len(s["margin" + k] || 0, w)));
const kind = p => {
  const s = p.cs,
    d = s.display;
  if (p.tag === "svg" || p.canvas) return "atom";
  if (d === "flex" || d === "inline-flex") return "flex";
  if (d === "grid" || d === "inline-grid") return kidsOf(p).length || p.text != null ? "grid" : "block";
  const k = kidsOf(p);
  return p.text != null || (k.length && k.every(inline)) ? "text" : "block";
};
/* a part's size when nothing stretches it, in a space `max` wide */
export function natural(p, max) {
  const s = p.cs,
    w = auto(s.width),
    h = auto(s.height),
    pd = pads(s, max);
  let ww = w !== undefined && w !== "max-content" && w !== "fit-content" ? len(w, max) : undefined,
    hh = h !== undefined && !(typeof h === "string" && h.endsWith("%")) ? len(h) : undefined;
  if (ww === undefined || hh === undefined) {
    const c = content(p, (ww ?? max) - pd[1] - pd[3]);
    ww ??= c[0] + pd[1] + pd[3];
    hh ??= c[1] + pd[0] + pd[2];
  }
  if (s.maxWidth && s.maxWidth !== "none") ww = Math.min(ww, len(s.maxWidth, max));
  if (s.minWidth) ww = Math.max(ww, len(s.minWidth, max));
  if (s.minHeight) hh = Math.max(hh, len(s.minHeight));
  return [ww, hh];
}
function content(p, max) {
  switch (kind(p)) {
    case "atom": {
      const a = p.attrs || {},
        v = (a.viewBox || a.viewbox || "0 0 300 150").split(/[\s,]+/).map(Number);
      if (p.canvas) return [p.canvas.width, p.canvas.height];
      const w = a.width ? parseFloat(a.width) : p.cs.width !== undefined ? len(p.cs.width, max) : p.cs.height !== undefined ? (len(p.cs.height) * v[2]) / v[3] : max;
      return [w, a.height ? parseFloat(a.height) : (w * v[3]) / v[2]];
    }
    case "text": {
      const l = lines(p, max);
      return [Math.max(0, ...l.map(x => x.w)), l.reduce((t, x) => t + x.h, 0)];
    }
    case "flex": {
      const k = items(p),
        gap = len(split(String(p.cs.gap || 0), " ")[0]),
        col = /column/.test(p.cs.flexDirection || ""),
        z = k.map(x => outer(x, max)),
        sum = i => z.reduce((t, x) => t + x[i], 0) + gap * Math.max(0, k.length - 1),
        big = i => Math.max(0, ...z.map(x => x[i]));
      return col ? [big(0), sum(1)] : [sum(0), big(1)];
    }
    case "grid": {
      const g = grid(p, max, undefined);
      return [g.w, g.h];
    }
  }
  let w = 0,
    h = 0;
  for (const k of kidsOf(p)) {
    const [a, b] = outer(k, max);
    w = Math.max(w, a);
    h += b;
  }
  return [w, h];
}
/* its natural size with its margins; a loose piece of text counts as a box */
function outer(k, max) {
  if (k.tag === "#text") return loose(k);
  const m = margins(k.cs, max),
    n = natural(k, max - m[1] - m[3]);
  return [n[0] + m[1] + m[3], n[1] + m[0] + m[2]];
}
const loose = k => {
  const s = k.parent.cs,
    str = k.text.replace(/\s+/g, " ").trim();
  return [widthOf(str, s), lineOf(s).lh];
};
/* what a row or a grid lays out: its children, or its bare text as one */
const items = p => {
  if (p.text != null && !p.kids.length) {
    if (!p.line) {
      p.line = new Part("#text");
      p.line.parent = p;
    }
    p.line.text = p.text;
    return [p.line];
  }
  return kidsOf(p);
};
/* a grid's columns and rows */
function grid(p, W, H) {
  const s = p.cs,
    all = items(p),
    g = split(String(s.gap || 0), " ").map(v => len(v)),
    gy = s.rowGap != null ? len(s.rowGap) : g[0],
    gx = s.columnGap != null ? len(s.columnGap) : g[1] ?? g[0];
  const tracks = v =>
    v
      ? split(v.replace(/repeat\(\s*(\d+)\s*,\s*((?:[^()]|\([^()]*\))+)\)/g, (_, n, t) => Array(+n).fill(t).join(" ")), " ")
      : null;
  const byCol = /column/.test(s.gridAutoFlow || "");
  let cols = tracks(s.gridTemplateColumns),
    rows = tracks(s.gridTemplateRows);
  // which cell each child takes
  const cells = [],
    nc = cols ? cols.length : byCol ? Math.ceil(all.length / (rows ? rows.length : 1)) : 1;
  let n = 0;
  for (const k of all) {
    const a = k.cs && k.cs.gridArea && /^(\d+)\s*\/\s*(\d+)/.exec(k.cs.gridArea),
      c = k.cs && k.cs.gridColumn,
      span = c && /span\s+(\d+)/.exec(c),
      full = c && /1\s*\/\s*-1/.test(c);
    if (a) {
      cells.push([a[2] - 1, a[1] - 1, 1]);
      continue;
    }
    const sp = full ? nc : span ? +span[1] : 1;
    if (byCol) {
      const nr = rows ? rows.length : 1;
      cells.push([Math.floor(n / nr), n % nr, 1]);
      n++;
    } else {
      if ((n % nc) + sp > nc) n += nc - (n % nc);
      cells.push([n % nc, Math.floor(n / nc), sp]);
      n += sp;
    }
  }
  const nr = Math.max(rows ? rows.length : 0, ...cells.map(c => c[1] + 1), 1);
  cols = cols || (s.gridAutoColumns ? Array(nc).fill(s.gridAutoColumns) : Array(nc).fill("auto"));
  rows = Array.from({ length: nr }, (_, i) => (rows && rows[i]) || s.gridAutoRows || "auto");
  // sizes: given, the content's, then what is left shared out
  const size = (tr, total, gap, need) => {
    const out = tr.map((t, i) => {
      if (/fr$/.test(t)) return total === undefined ? need(i) : 0;
      if (t === "auto" || t === "max-content" || t === "min-content" || /^minmax/.test(t)) return need(i);
      return len(t, total || 0);
    });
    if (total === undefined) return out;
    const left = total - gap * (tr.length - 1) - out.reduce((a, b) => a + b, 0),
      fr = tr.map(t => (/fr/.test(t) ? parseFloat(/([\d.]+)fr/.exec(t)[1]) : 0)),
      F = fr.reduce((a, b) => a + b, 0);
    if (F) tr.forEach((t, i) => fr[i] && (out[i] = Math.max(0, ((left + (/^minmax/.test(t) ? out[i] : 0)) * fr[i]) / F)));
    else if (left > 0) {
      const a = tr.map((t, i) => (t === "auto" ? i : -1)).filter(i => i >= 0);
      a.forEach(i => (out[i] += left / a.length));
    }
    return out;
  };
  const cw = size(cols, W === undefined ? undefined : W, gx, i => Math.max(0, ...all.map((k, j) => (cells[j][0] === i && cells[j][2] === 1 ? outer(k, W ?? 1e4)[0] : 0)))),
    natW = cols.some(c => /fr|%/.test(c)) ? W : cols.map((c, i) => (c === "auto" ? Math.max(0, ...all.map((k, j) => (cells[j][0] === i ? outer(k, W ?? 1e4)[0] : 0))) : cw[i])).reduce((a, b) => a + b, 0) + gx * (cols.length - 1),
    wide = j => cw.slice(cells[j][0], cells[j][0] + cells[j][2]).reduce((a, b) => a + b, 0) + gx * (cells[j][2] - 1),
    rowNeed = i => Math.max(0, ...all.map((k, j) => (cells[j][1] === i ? outer(k, wide(j))[1] : 0))),
    rh = size(rows, H, gy, rowNeed);
  const at = (t, g) => t.reduce((o, v) => (o.push(o[o.length - 1] + v + g), o), [0]);
  return { all, cells, cw, rh, X: at(cw, gx), Y: at(rh, gy), wide, w: natW, h: rh.reduce((a, b) => a + b, 0) + gy * (nr - 1) };
}
/* everything a surface holds, placed: `x, y` of each part in its parent, `lines` of each paragraph */
function flowIn(p) {
  const pd = pads(p.cs, p.w);
  arrange(p, pd[3], pd[0], Math.max(0, p.w - pd[1] - pd[3]), Math.max(0, p.h - pd[0] - pd[2]));
}
function set(k, x, y, w, h) {
  k.x = x;
  k.y = y;
  k.w = w;
  k.h = h;
  if (k.tag === "#text") return;
  if (k.tag !== "svg" && !k.canvas) {
    if (inside(k)) flowIn(k);
    for (const c of k.all()) if (c.cs && !c.flow) relay(c);
  }
  if (k.layer) {
    k.mark(MOVED);
    k.mark(LOOK);
  }
}
/* a loose piece of text as a line of its own */
const single = (k, x, y, h) => {
  const s = k.parent.cs,
    str = k.text.replace(/\s+/g, " ").trim(),
    m = lineOf(s);
  return { x, y: y + (h - m.lh) / 2, w: widthOf(str, s), h: m.lh, up: m.base, runs: [{ str, s, w: widthOf(str, s) }] };
};
/* the words of the small elements in a paragraph are in its lines: not painted again with them */
const told = p => {
  for (const k of p.kids)
    if (k.tag !== "#text" && !k.layer && k.flow && !atom(k)) {
      k.lines = null;
      told(k);
    }
};
const place = (v, free) => (/center/.test(v || "") ? free / 2 : /end|right|bottom/.test(v || "") ? free : 0);
function arrange(p, x, y, w, h) {
  const s = p.cs;
  p.lines = null;
  switch (kind(p)) {
    case "text": {
      const l = lines(p, w);
      let top = y;
      for (const q of l) {
        q.x = x + place(s.textAlign, w - q.w);
        q.y = top;
        top += q.h;
        let at = q.x;
        for (const r of q.runs) {
          if (r.atom) set(r.atom, at + r.ml, q.y + q.up - r.h - (parseFloat(r.atom.cs.verticalAlign) || 0), r.aw, r.h);
          at += r.w;
        }
      }
      p.lines = l;
      told(p);
      return;
    }
    case "flex": {
      const all = items(p),
        gap = len(split(String(s.gap || 0), " ")[0]),
        col = /column/.test(s.flexDirection || ""),
        size = all.map(k => outer(k, w)),
        i = col ? 1 : 0,
        grow = all.map(k => (k.cs ? parseFloat(k.cs.flexGrow ?? (/^\d/.test(k.cs.flex || "") ? k.cs.flex : 0)) || 0 : 0)),
        G = grow.reduce((a, b) => a + b, 0),
        zero = all.map((k, j) => grow[j] && k.cs.flex && !/auto/.test(k.cs.flex));
      size.forEach((z, j) => zero[j] && (z[i] = 0));
      let free = (col ? h : w) - size.reduce((t, z) => t + z[i], 0) - gap * (all.length - 1),
        push = 0; // what each auto margin of a row takes
      if (G && free > 0) {
        size.forEach((z, j) => (z[i] += (free * grow[j]) / G));
        free = 0;
      }
      const autos = all.map(k => (k.cs && !col ? [k.cs.marginLeft === "auto" ? 1 : 0, k.cs.marginRight === "auto" ? 1 : 0] : [0, 0])),
        A = autos.reduce((t, a) => t + a[0] + a[1], 0);
      if (A && free > 0) {
        push = free / A;
        free = 0;
      }
      const j = s.justifyContent || "",
        n = all.length,
        step = /between/.test(j) && n > 1 ? free / (n - 1) : /around/.test(j) ? free / n : /evenly/.test(j) ? free / (n + 1) : 0;
      let at = /between/.test(j) ? 0 : /around/.test(j) ? step / 2 : /evenly/.test(j) ? step : place(j, free);
      all.forEach((k, q) => {
        const a = (k.cs && k.cs.alignSelf) || s.alignItems || "stretch",
          cross = (col ? w : h) - size[q][1 - i];
        at += push * autos[q][0];
        const m = k.cs ? margins(k.cs, w) : [0, 0, 0, 0];
        let kw = size[q][0] - m[1] - m[3],
          kh = size[q][1] - m[0] - m[2],
          c = place(a, cross);
        if (/stretch|normal/.test(a) && k.cs && auto(k.cs[col ? "width" : "height"]) === undefined && k.tag !== "svg") col ? (kw += cross) : (kh += cross);
        const X = x + (col ? c : at),
          Y = y + (col ? at : c);
        if (k.tag === "#text") (p.lines || (p.lines = [])).push(single(k, X, Y, kh));
        else set(k, X + m[3], Y + m[0], kw, kh);
        at += size[q][i] + gap + step + push * autos[q][1];
      });
      return;
    }
    case "grid": {
      const g = grid(p, w, h),
        [ay, ax] = split(s.placeItems || "", " ").length ? [split(s.placeItems, " ")[0], split(s.placeItems, " ")[1] ?? split(s.placeItems, " ")[0]] : [s.alignItems || "stretch", s.justifyItems || "stretch"],
        off = g.rh.reduce((a, b) => a + b, 0) + (g.rh.length - 1) * (g.Y.length > 1 ? g.Y[1] - g.Y[0] - g.rh[0] : 0),
        lift = /center/.test(s.placeContent || s.alignContent || "") ? (h - off) / 2 : 0;
      g.all.forEach((k, j) => {
        const cw = g.wide(j),
          ch = g.rh[g.cells[j][1]],
          m = k.cs ? margins(k.cs, cw) : [0, 0, 0, 0],
          n = outer(k, cw),
          sx = /stretch/.test(ax) && k.cs && auto(k.cs.width) === undefined && k.tag !== "svg",
          sy = /stretch/.test(ay) && k.cs && auto(k.cs.height) === undefined && k.tag !== "svg",
          pct = v => typeof v === "string" && v.endsWith("%"),
          kw = sx ? cw - m[1] - m[3] : k.cs && pct(k.cs.width) ? len(k.cs.width, cw) : n[0] - m[1] - m[3],
          kh = sy ? ch - m[0] - m[2] : k.cs && pct(k.cs.height) ? len(k.cs.height, ch) : n[1] - m[0] - m[2],
          X = x + g.X[g.cells[j][0]] + (sx ? 0 : place(ax, cw - kw - m[1] - m[3])),
          Y = y + lift + g.Y[g.cells[j][1]] + (sy ? 0 : place(ay, ch - kh - m[0] - m[2]));
        if (k.tag === "#text") {
          // text in a grid cell: a paragraph, aligned as one
          const l = lines(p, cw, k),
            H = l.reduce((t, q) => t + q.h, 0);
          let top = y + lift + g.Y[g.cells[j][1]] + place(ay, ch - H);
          for (const q of l) {
            q.x = x + g.X[g.cells[j][0]] + (/center/.test(ax) ? (cw - Math.max(...l.map(z => z.w))) / 2 + place(s.textAlign, Math.max(...l.map(z => z.w)) - q.w) : place(s.textAlign, cw - q.w));
            q.y = top;
            top += q.h;
          }
          p.lines = [...(p.lines || []), ...l];
        } else set(k, X + m[3], Y + m[0], kw, kh);
      });
      return;
    }
  }
  let top = y,
    gap = 0;
  for (const k of kidsOf(p)) {
    if (k.tag === "#text") {
      const q = single(k, x, top, lineOf(s).lh);
      q.x = x + place(s.textAlign, w - q.w);
      (p.lines || (p.lines = [])).push(q);
      top += q.h;
      continue;
    }
    const m = margins(k.cs, w),
      n = natural(k, w - m[1] - m[3]),
      wide = auto(k.cs.width) === undefined && k.tag !== "svg" && !/^inline-/.test(k.cs.display || ""),
      kw = wide ? Math.min(w - m[1] - m[3], k.cs.maxWidth && k.cs.maxWidth !== "none" ? len(k.cs.maxWidth, w) : 1e9) : n[0],
      mid = k.cs.marginLeft === "auto" ? (w - kw - m[1]) / (k.cs.marginRight === "auto" ? 2 : 1) : 0;
    top += Math.max(m[0], gap) - gap; // margins that touch count once
    set(k, x + m[3] + mid, top, kw, typeof k.cs.height === "string" && k.cs.height.endsWith("%") ? len(k.cs.height, h) : natural(k, kw)[1]);
    gap = m[2];
    top += k.h + m[2];
  }
}

/* ---------------- the short ways: what moves every frame skips the rules ---------------- */
quick.transform = (p, v) => {
  if (p.todo & STYLE) return false;
  if (!p.layer) return alone(p);
  p.cs.transform = v;
  p.tf = p.tf0 = transform(v, p.w, p.h); // (tf0: where it goes back to after an animation)
  p.mark(MOVED);
  return true;
};
/* painted on its parent so far, but it moves: it gets its own instance */
const alone = p => {
  if (p.kind === FLAT && !(p.parent && p.parent.isBody)) p.solo = true;
  return false;
};
quick.opacity = (p, v) => {
  if (p.todo & STYLE) return false;
  if (!p.layer) return alone(p);
  p.cs.opacity = v;
  p.a = p.a0 = v;
  p.mark(MOVED);
  return true;
};
quick.dash = (p, v) => {
  p.dashAt = v;
  if (p.cs) p.mark(SHOW);
};
/* a belt runs: the picture of its pattern slides, it is not painted again */
quick.scroll = (p, v) => {
  if (!p.tile) return false;
  p.scroll = split(v, " ").map(x => len(x));
  p.mark(SHOW);
  return true;
};
quick.settle = settle;
quick.length = p => polyline(p.attrs.d).len;
quick.pointAt = (p, s) => pointAt(p.attrs.d, s);
export { ROOT };
