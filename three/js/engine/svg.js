/* =====================================================================
   DRAWINGS — the scene's SVG (copper traces, icons, labels) painted on a
   canvas: shapes, groups, gradients, clips and text, with their styles
   from the same rules as the rest of the scene.
   ===================================================================== */
import { cascade, reaches, sub } from "./style.js";
import { css, rgba, len, shadows, split, font, FONTS } from "./css.js";
import { transform } from "./mat.js";
import { TRACK } from "./part.js";
import { polyline, pointAt } from "./trails.js";

const DOWN = ["fill", "stroke", "strokeWidth", "strokeLinecap", "strokeLinejoin", "strokeDasharray", "color", "fontSize", "fontFamily", "fontWeight", "letterSpacing", "textAnchor", "visibility"], // what children inherit
  START = { fill: "#000", stroke: "none", strokeWidth: 1, strokeLinecap: "butt", strokeLinejoin: "miter", fontSize: 12, fontWeight: 400, textAnchor: "start" },
  ATTR = { "stroke-width": "strokeWidth", "stroke-linecap": "strokeLinecap", "stroke-linejoin": "strokeLinejoin", "stroke-dasharray": "strokeDasharray", "font-size": "fontSize", "font-family": "fontFamily", "font-weight": "fontWeight", "letter-spacing": "letterSpacing", "text-anchor": "textAnchor", "fill-opacity": "fillOpacity", "stroke-opacity": "strokeOpacity", "fill-rule": "fillRule", fill: "fill", stroke: "stroke", opacity: "opacity", color: "color", display: "display", "clip-path": "clipPath" };

/* a shape's style: its attributes, then the rules, then its own; `vars` are the part's custom properties */
function styleOf(n, up, vars) {
  const s = {};
  for (const k of DOWN) if (up[k] !== undefined) s[k] = up[k];
  for (const k in n.attrs) if (ATTR[k]) s[ATTR[k]] = n.attrs[k];
  const rules = cascade(n);
  let v = vars;
  for (const src of [rules, n.own])
    for (const k in src)
      if (k[0] === "-") {
        if (v === vars) v = Object.create(vars);
        v[k] = src[k];
      }
  for (const src of [rules, n.own])
    for (const k in src) if (k[0] !== "-") s[k] = typeof src[k] === "string" && src[k].includes("var(") ? (sub(src[k], v) ?? s[k]) : src[k];
  s.vars = v;
  return s;
}
const num = (n, k, d = 0) => (n.attrs && n.attrs[k] != null ? parseFloat(n.attrs[k]) : d);
const NAN = /-?[\d.]+(?:e-?\d+)?/g;
/* a shape's outline */
export function pathOf(n) {
  const p = new Path2D();
  switch (n.tag) {
    case "path":
      return new Path2D(n.attrs.d);
    case "rect": {
      const x = num(n, "x"),
        y = num(n, "y"),
        w = num(n, "width"),
        h = num(n, "height"),
        rx = Math.min(num(n, "rx", num(n, "ry")), w / 2),
        ry = Math.min(num(n, "ry", num(n, "rx")), h / 2);
      if (!rx) p.rect(x, y, w, h);
      else {
        const H = Math.PI / 2;
        p.moveTo(x + rx, y);
        p.lineTo(x + w - rx, y);
        p.ellipse(x + w - rx, y + ry, rx, ry, 0, -H, 0);
        p.lineTo(x + w, y + h - ry);
        p.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, H);
        p.lineTo(x + rx, y + h);
        p.ellipse(x + rx, y + h - ry, rx, ry, 0, H, 2 * H);
        p.lineTo(x, y + ry);
        p.ellipse(x + rx, y + ry, rx, ry, 0, 2 * H, 3 * H);
        p.closePath();
      }
      return p;
    }
    case "circle":
      p.arc(num(n, "cx"), num(n, "cy"), num(n, "r"), 0, 7);
      return p;
    case "ellipse":
      p.ellipse(num(n, "cx"), num(n, "cy"), num(n, "rx"), num(n, "ry"), 0, 0, 7);
      return p;
    case "line":
      p.moveTo(num(n, "x1"), num(n, "y1"));
      p.lineTo(num(n, "x2"), num(n, "y2"));
      return p;
    case "polyline":
    case "polygon": {
      const v = (n.attrs.points.match(NAN) || []).map(Number);
      for (let i = 0; i < v.length; i += 2) p[i ? "lineTo" : "moveTo"](v[i], v[i + 1]);
      if (n.tag === "polygon") p.closePath();
      return p;
    }
  }
  return null;
}
/* the box around a shape, for the gradients that follow it */
function boundsOf(n) {
  if (n.tag === "rect") return [num(n, "x"), num(n, "y"), num(n, "width"), num(n, "height")];
  if (n.tag === "circle" || n.tag === "ellipse") {
    const rx = num(n, "rx", num(n, "r")),
      ry = num(n, "ry", num(n, "r"));
    return [num(n, "cx") - rx, num(n, "cy") - ry, 2 * rx, 2 * ry];
  }
  const v = ((n.attrs.points || n.attrs.d || "").match(NAN) || []).map(Number),
    X = v.filter((_, i) => !(i % 2)),
    Y = v.filter((_, i) => i % 2),
    x = Math.min(...X),
    y = Math.min(...Y);
  return [x, y, Math.max(...X) - x, Math.max(...Y) - y];
}
/* SVG's own transform syntax: translate(x y) rotate(a cx cy) scale(s) skewX(a) matrix(…) */
export function svgTransform(str) {
  let m = new DOMMatrix();
  for (const [, f, a] of str.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = (a.match(NAN) || []).map(Number);
    if (f === "translate") m = m.translate(v[0], v[1] || 0);
    else if (f === "rotate") m = v.length > 1 ? m.translate(v[1], v[2]).rotate(v[0]).translate(-v[1], -v[2]) : m.rotate(v[0]);
    else if (f === "scale") m = m.scale(v[0], v[1] ?? v[0]);
    else if (f === "skewX") m = m.skewX(v[0]);
    else if (f === "matrix") m = m.multiply(new DOMMatrix(v));
  }
  return m;
}
const byId = (root, id) => {
  if (root.id === id) return root;
  for (const k of root.kids) {
    const r = byId(k, id);
    if (r) return r;
  }
  return null;
};
/* a colour, or a gradient from the drawing's <defs> (or another drawing's: the background cubes share theirs) */
export const DEFS = { roots: [] };
function paintOf(ctx, v, n, s, root) {
  if (!v || v === "none" || v === "transparent") return null;
  if (v === "currentColor" || v === "currentcolor") v = s.color || "#fff";
  const url = /^url\(["']?#([^"')]+)/.exec(v);
  if (!url) return css(rgba((v.includes("var(") ? sub(v, s.vars) : v) ?? "#000"));
  let g = byId(root, url[1]);
  for (const r of DEFS.roots) g = g || byId(r, url[1]);
  if (!g) return null;
  const a = g.attrs || {},
    round = !/^linear/i.test(g.tag),
    box = a.gradientUnits === "userSpaceOnUse" ? null : boundsOf(n),
    [bx, by, bw, bh] = box && !round ? box : [0, 0, 1, 1],
    at = (k, d) => {
      const t = a[k] ?? d;
      return String(t).endsWith("%") ? parseFloat(t) / 100 : +t;
    };
  const f = round
    ? ctx.createRadialGradient(at("cx", 0.5), at("cy", 0.5), 0, at("cx", 0.5), at("cy", 0.5), at("r", 0.5))
    : ctx.createLinearGradient(bx + at("x1", 0) * bw, by + at("y1", 0) * bh, bx + at("x2", 1) * bw, by + at("y2", 0) * bh);
  if (round && box) f.box = box; // a round one follows its shape's box: an ellipse (see flood)
  for (const k of g.kids) {
    if (k.tag !== "stop") continue;
    const c = rgba(sub(k.attrs["stop-color"] || "#000", s.vars) ?? "#000"),
      o = k.attrs["stop-opacity"];
    const t = String(k.attrs.offset ?? 0),
      u = parseFloat(t) / (t.endsWith("%") ? 100 : 1) || 0;
    f.addColorStop(Math.min(1, Math.max(0, u)), css([c[0], c[1], c[2], c[3] * (o == null ? 1 : +o)]));
  }
  return f;
}
/* a shape filled with a paint; a round gradient is stretched to the shape's box */
function flood(ctx, p, paint, rule = "nonzero") {
  ctx.fillStyle = paint;
  if (!paint.box) return ctx.fill(p, rule);
  const [x, y, w, h] = paint.box,
    q = new Path2D();
  if (!w || !h) return;
  q.addPath(p, new DOMMatrix([1 / w, 0, 0, 1 / h, -x / w, -y / h]));
  ctx.transform(w, 0, 0, h, x, y);
  ctx.fill(q, rule);
}
/* drop-shadow() filters as canvas shadows: [{ x, y, blur, color }]; `ink` is what currentColor stands for */
export function dropShadows(filter, ink) {
  if (!filter || filter === "none") return [];
  return split(filter, " ")
    .filter(f => f.startsWith("drop-shadow("))
    .map(f => shadows(f.slice(12, -1))[0])
    .map(s => (ink && /^currentcolor$/i.test(s.color) ? { ...s, color: ink } : s))
    .filter(s => rgba(s.color)[3] > 0 && (s.blur || s.x || s.y));
}
/* is there anything to paint in it? (paths that carry light are not painted: trails.js) */
export const inked = p => p.kids.some(k => k.kind !== TRACK && !/^(#text|defs|title|clippath)$/i.test(k.tag) && (k.tag !== "g" || inked(k)));

function draw(ctx, n, up, root, k, glow) {
  if (n.kind === TRACK || n.tag === "defs" || n.tag === "clippath" || n.tag === "clipPath" || n.tag === "#text" || n.tag === "title") return;
  const s = styleOf(n, up, up.vars);
  if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0) return;
  const tf = n.attrs && n.attrs.transform,
    own = s.transform && s.transform !== "none" ? transform(s.transform, 0, 0) : null,
    shade = dropShadows(s.filter, s.color || "#fff");
  if (shade.length) glow = [...(glow || []), ...shade];
  ctx.save();
  if (tf) {
    const m = svgTransform(tf);
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  }
  if (own) {
    const [ox, oy] = originOf(s, n);
    ctx.translate(ox, oy);
    ctx.transform(own[0], own[1], own[3], own[4], own[9], own[10]);
    ctx.translate(-ox, -oy);
  }
  if (s.opacity != null && s.opacity !== "") ctx.globalAlpha *= +s.opacity;
  const clip = /^url\(["']?#([^"')]+)/.exec(s.clipPath || "");
  if (clip) {
    const c = byId(root, clip[1]),
      p = new Path2D();
    if (c) for (const q of c.kids) p.addPath(pathOf(q));
    ctx.clip(p);
  }
  if (n.tag === "text") word(ctx, n, s, root, k, glow);
  else {
    const p = pathOf(n);
    if (p) {
      const fill = n.tag === "line" || n.tag === "polyline" && s.fill === "#000" ? null : paintOf(ctx, s.fill, n, s, root),
        line = paintOf(ctx, s.stroke, n, s, root),
        ink = () => {
          if (fill) {
            ctx.save();
            if (s.fillOpacity != null) ctx.globalAlpha *= +s.fillOpacity;
            flood(ctx, p, fill, s.fillRule);
            ctx.restore();
          }
          if (line && len(s.strokeWidth)) {
            ctx.save();
            if (s.strokeOpacity != null) ctx.globalAlpha *= +s.strokeOpacity;
            ctx.strokeStyle = line;
            ctx.lineWidth = len(s.strokeWidth);
            ctx.lineCap = s.strokeLinecap;
            ctx.lineJoin = s.strokeLinejoin;
            if (s.strokeDasharray && s.strokeDasharray !== "none") {
              // pathLength: dashes count in shares of the path
              const u = n.attrs.pathLength ? polyline(n.attrs.d).len / n.attrs.pathLength : 1;
              ctx.setLineDash((String(s.strokeDasharray).match(NAN) || []).map(v => v * u));
              ctx.lineDashOffset = (parseFloat(s.strokeDashoffset) || 0) * u;
            }
            ctx.stroke(p);
            ctx.restore();
          }
        };
      shine(ctx, glow, k, ink);
      ink();
    }
    for (const c of n.kids) draw(ctx, c, s, root, k, glow);
  }
  ctx.restore();
}
const originOf = (s, n) => {
  if (!s.transformOrigin) return [0, 0];
  const [x, y] = split(s.transformOrigin, " "),
    b = /%|center/.test(s.transformOrigin) ? boundsOf(n) : [0, 0, 0, 0],
    at = (v, a, l) => (v === "center" || v == null ? a + l / 2 : v.endsWith("%") ? a + (parseFloat(v) / 100) * l : parseFloat(v));
  return [at(x, b[0], b[2]), at(y, b[1], b[3])];
};
/* the glow around something: its shadows, drawn first and alone */
export function shine(ctx, glow, k, ink) {
  if (!glow || !glow.length) return;
  const m = ctx.getTransform(),
    far = 30000;
  for (const g of glow) {
    ctx.save();
    ctx.shadowColor = css(rgba(g.color));
    ctx.shadowBlur = g.blur * 2 * k; // drop-shadow's radius is a standard deviation: a canvas counts half of it
    ctx.shadowOffsetX = far + g.x * k;
    ctx.shadowOffsetY = g.y * k;
    ctx.setTransform(new DOMMatrix([1, 0, 0, 1, -far, 0]).multiply(m));
    ink();
    ctx.restore();
  }
}
function word(ctx, n, s, root, k, glow) {
  const size = len(s.fontSize),
    fam = (s.fontFamily || "body").replace(/^var\(--f-(\w+)\)$/, (_, f) => FONTS[f]),
    f = font(`${s.fontWeight} ${size}px ${fam}`),
    ls = s.letterSpacing ? (String(s.letterSpacing).endsWith("em") ? parseFloat(s.letterSpacing) * size : parseFloat(s.letterSpacing)) : 0,
    str = n.textContent,
    along = n.kids.find(q => q.tag === "textpath");
  ctx.font = f.css;
  if (along) return onPath(ctx, byId(root, along.attrs.href.slice(1)), str, ls, paintOf(ctx, s.fill, n, s, root));
  if ("letterSpacing" in ctx) ctx.letterSpacing = ls + "px";
  const w = ctx.measureText(str).width,
    x = num(n, "x") - (s.textAnchor === "middle" ? w / 2 : s.textAnchor === "end" ? w : 0),
    y = num(n, "y") + (s.dominantBaseline === "central" || s.dominantBaseline === "middle" ? size * 0.35 : 0),
    fill = paintOf(ctx, s.fill, n, s, root),
    line = paintOf(ctx, s.stroke, n, s, root),
    ink = () => {
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fillText(str, x, y);
      }
      if (line) {
        ctx.strokeStyle = line;
        ctx.lineWidth = len(s.strokeWidth);
        ctx.strokeText(str, x, y);
      }
    };
  shine(ctx, glow, k, ink);
  ink();
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
}
/* letters along a path (<textPath>), each one turned the way the path goes */
function onPath(ctx, path, str, ls, fill) {
  const { len: L } = polyline(path.attrs.d);
  let s = 0;
  ctx.fillStyle = fill;
  for (const ch of str) {
    const w = ctx.measureText(ch).width,
      m = s + w / 2;
    if (m > L) return;
    const a = pointAt(path.attrs.d, Math.max(0, m - 0.5)),
      b = pointAt(path.attrs.d, Math.min(L, m + 0.5)),
      p = pointAt(path.attrs.d, m);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    ctx.fillText(ch, -w / 2, 0);
    ctx.restore();
    s += w + ls;
  }
}
/* the numbers of a viewBox */
export const viewBox = p => {
  const v = p.getAttribute("viewBox") || p.getAttribute("viewbox");
  return v ? v.match(NAN).map(Number) : null;
};
/* an <svg> part painted in a w × h box at the origin */
export function paintSvg(ctx, p, w, h, k) {
  const v = viewBox(p),
    cs = p.cs || {};
  ctx.save();
  if (v) {
    const s = Math.min(w / v[2], h / v[3]);
    ctx.translate((w - v[2] * s) / 2, (h - v[3] * s) / 2);
    ctx.scale(s, s);
    ctx.translate(-v[0], -v[1]);
    k *= s;
  }
  const up = { ...START, vars: p.vars || {} };
  for (const a in p.attrs) if (ATTR[a]) up[ATTR[a]] = p.attrs[a];
  for (const a of DOWN) if (cs[a] !== undefined && (a !== "fontSize" || !p.attrs || !p.attrs["font-size"])) up[a] = cs[a];
  up.opacity = undefined;
  const glow = dropShadows(cs.filter, cs.color);
  for (const c of p.kids) draw(ctx, c, up, p, k, glow.length ? glow : null);
  ctx.restore();
}
/* what a drawing depends on, for the painter's memory of what it has painted (small ones only: big ones are unique) */
const PLACED = new Set(["transform", "opacity", "transition", "animation", "left", "top", "width", "height", "zIndex"]); // where it is, not what it shows
export function svgKey(p) {
  let n = 0;
  const w = q => {
    if (++n > 60) return "";
    const a = [];
    for (const k in q.attrs) a.push(k + "=" + q.attrs[k]);
    for (const k in q.own) if (q !== p || !PLACED.has(k)) a.push(k + ":" + q.own[k]);
    return `<${q.tag}.${[...q.names].join(".")} ${a.join(" ")}>${q.text || ""}${q.kids.map(w).join("")}`;
  };
  const key = w(p);
  if (n > 60) return `#${p.serial}.${p.rev || 0}`;
  const s = p.cs || {};
  return key + "|" + [s.color, s.fill, s.stroke, s.strokeWidth, s.filter].join() + "|" + names(p);
}
/* the names around it that rules for what it holds look at, and the colours handed down */
const names = p => {
  if (!p.keys || p.keysAt !== p.rev) {
    p.keysAt = p.rev;
    p.keys = new Set(["*"]);
    const add = q => {
      p.keys.add(q.tag);
      if (q.id) p.keys.add("#" + q.id);
      for (const c of q.names) p.keys.add("." + c);
      q.kids.forEach(add);
    };
    p.kids.forEach(add);
  }
  let s = "";
  for (let q = p.parent; q; q = q.parent)
    for (const c of q.names) {
      const r = reaches(c);
      if (r && [...r].some(k => p.keys.has(k))) s += "." + c;
    }
  return s + "|" + ["--c", "--accent", "--lc", "--wave"].map(k => (p.vars && p.vars[k]) || "").join();
};
