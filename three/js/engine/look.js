/* =====================================================================
   LOOKS — what is painted on a part: its background, shadows and border,
   the text and drawings it holds. A look has a key: two parts that show
   the same thing share one piece of the texture (atlas.js), and a part
   that goes back to a look it had finds it already painted.
   A surface of one plain colour needs no texture at all.
   ===================================================================== */
import { cascade, sub } from "./style.js";
import { background, border, bleedOf, clipTo, css, len, outline, picture, PICTURE, radii, rgba, shadows, split, text as word, boxShadows, canvas } from "./css.js";
import { transform } from "./mat.js";
import { fontOf } from "./layout.js";
import { LOOK } from "./part.js";
import { dropShadows, inked, paintSvg, svgKey } from "./svg.js";

const PAINT = ["background", "boxShadow", "border", "borderTop", "borderBottom", "borderRadius", "clipPath", "maskImage"];
const cc = (v, color) => (typeof v === "string" && /currentcolor/i.test(v) ? v.replace(/currentcolor/gi, color) : v);
/* the background in one piece: its layers, with the sizes and positions set apart in the rules put back */
function backgroundOf(s) {
  let b = s.background || "";
  if (s.backgroundColor) b = b ? b.replace(/(^|,)\s*[^,()]+$/, "") + (b.includes("(") && !/^rgba?\(|^color-mix\(/.test(b) ? ", " : "") + s.backgroundColor : s.backgroundColor;
  if (s.backgroundImage && s.backgroundImage !== "none") {
    const l = split(b || "transparent"),
      last = l[l.length - 1],
      size = s.backgroundSize && split(s.backgroundSize),
      at = s.backgroundPosition && split(s.backgroundPosition);
    b =
      split(s.backgroundImage)
        .map((g, i) => (size ? `${g} ${(at && at[i % at.length]) || "0 0"} / ${size[i % size.length]}` : g))
        .join(", ") + (/gradient\(/.test(last) ? "" : ", " + last);
  } else if (s.backgroundSize && /gradient\(/.test(b)) {
    const l = split(b);
    b = l.map(g => (/gradient\(/.test(g) && !g.includes("/") ? `${g} ${s.backgroundPosition || "0 0"} / ${s.backgroundSize}` : g)).join(", ");
  }
  return cc(b === "none" ? "" : b, s.color);
}
/* a style's own paint, ready for css.js */
function paintOf(s) {
  const o = {};
  for (const k of PAINT) if (s[k] && s[k] !== "none") o[k] = cc(s[k], s.color);
  for (const k of ["border", "borderTop", "borderBottom"]) if (o[k] && /^[\d.]+px \w+$/.test(o[k])) o[k] += " " + s.color; // no colour: the text's
  if (s.borderColor && o.border) o.border = split(o.border, " ").slice(0, 2).join(" ") + " " + cc(s.borderColor, s.color);
  const b = backgroundOf(s);
  if (b && b !== "transparent") o.background = b;
  else delete o.background;
  return o;
}
const sig = o => PAINT.map(k => o[k] || "").join("~");
const plain = b => b && !/gradient\(|url\(/.test(b);
const paints = o => o.background || o.boxShadow || o.border || o.borderTop || o.borderBottom;

/* the text of a part, line by line, as a key and as ink */
const textSig = p =>
  (p.lines || [])
    .map(l => l.runs.map(r => (r.atom ? "◇" : `${r.str}¦${fontOf(r.s)}¦${r.s.color}¦${r.s.textShadow || ""}¦${r.s.letterSpacing || 0}¦${r.s.textStroke || ""}`)).join("") + `@${l.x.toFixed(1)},${l.y.toFixed(1)}`)
    .join("|");
function drawText(ctx, p, k, over) {
  for (const l of p.lines || []) {
    let x = l.x;
    for (const r of l.runs) {
      if (!r.atom) {
        const s = over && r.s === p.cs ? over : r.s;
        word(ctx, r.str, x, l.y + l.up, { font: fontOf(s), color: s.color, letterSpacing: s.letterSpacing || 0, shadow: cc(s.textShadow, s.color), stroke: s.textStroke }, k);
      }
      x += r.w;
    }
  }
}
/* what is painted with a part: the elements it holds that have no instance of their own */
const within = p => {
  const l = [];
  for (const k of p.all()) if (k.tag !== "#text" && !k.layer && k.cs && !k.gone) l.push(k);
  return l;
};
function contentSig(p) {
  if (p.tag === "svg") return svgKey(p);
  let s = textSig(p);
  for (const k of within(p)) {
    const o = paintOf(k.cs);
    s += `[${k.x.toFixed(1)},${k.y.toFixed(1)},${k.w.toFixed(1)},${k.h.toFixed(1)}~${sig(o)}~${k.cs.opacity ?? ""}~${k.cs.transform || ""}~${k.cs.filter || ""}~${k.cs.overflow || ""}~${contentSig(k)}]`;
  }
  return s;
}
function content(ctx, p, k, over) {
  if (p.tag === "svg") return paintSvg(ctx, over ? Object.create(p, { cs: { value: over } }) : p, p.w, p.h, k);
  const l = within(p);
  if (p.before && l[0] === p.before) inner(ctx, l.shift(), k);
  drawText(ctx, p, k, over);
  for (const q of l.sort((a, b) => (parseInt(a.cs.zIndex) || 0) - (parseInt(b.cs.zIndex) || 0))) inner(ctx, q, k);
}
function inner(ctx, p, k) {
  const s = p.cs,
    o = paintOf(s),
    m = s.transform && transform(s.transform, p.w, p.h);
  if (s.opacity !== undefined && +s.opacity === 0) return;
  ctx.save();
  ctx.translate(p.x, p.y);
  if (m) {
    const [ox, oy] = origin(p);
    ctx.translate(ox, oy);
    ctx.transform(m[0], m[1], m[3], m[4], m[9], m[10]);
    ctx.translate(-ox, -oy);
  }
  if (s.opacity !== undefined && s.opacity !== "") ctx.globalAlpha *= len(s.opacity, 1);
  const glow = p.tag === "svg" ? [] : dropShadows(s.filter, s.color),
    all = c => {
      surface(c, o, p.w, p.h, k);
      if (/hidden|clip/.test(s.overflow || "")) {
        const q = new Path2D();
        outline(q, 0, 0, p.w, p.h, radii(o.borderRadius, p.w, p.h));
        c.clip(q);
      }
      content(c, p, k);
    };
  if (glow.length || o.maskImage) apart(ctx, p.w, p.h, bleedOf(o.boxShadow, false) + 2, k, glow, o.maskImage, all);
  else all(ctx);
  ctx.restore();
}
/* something painted apart, for what can only be done to all of it at once: its glow, or what a mask leaves of it */
function apart(ctx, w, h, b, k, glow, mask, paint) {
  const c = canvas((w + 2 * b) * k, (h + 2 * b) * k),
    g = c.getContext("2d");
  g.scale(k, k);
  g.translate(b, b);
  g.save();
  paint(g);
  g.restore();
  if (mask) {
    g.globalCompositeOperation = "destination-in";
    background(g, mask, w, h, k, rect(w, h));
  }
  for (const q of glow) {
    ctx.save();
    ctx.shadowColor = css(rgba(q.color));
    ctx.shadowBlur = q.blur * 2 * k; // (a deviation: see svg.js)
    ctx.shadowOffsetX = q.x * k;
    ctx.shadowOffsetY = q.y * k;
    ctx.drawImage(c, -b, -b, c.width / k, c.height / k);
    ctx.restore();
  }
  if (!glow.length) ctx.drawImage(c, -b, -b, c.width / k, c.height / k);
}
/* where a part turns around */
export function origin(p) {
  const v = p.cs.transformOrigin;
  if (!v) return [p.w / 2, p.h / 2];
  const at = (x, l) => (x === undefined || x === "center" ? l / 2 : x === "left" || x === "top" ? 0 : x === "right" || x === "bottom" ? l : len(x, l)),
    w = split(v, " ");
  return [at(w[0], p.w), at(w[1], p.h)];
}
/* a box's own paint: outer shadows, background, inner shadows, border */
function surface(ctx, o, w, h, k) {
  if (o.clipPath) clipTo(ctx, o.clipPath, w, h);
  if (!paints(o)) return;
  const shape = new Path2D(),
    r = radii(o.borderRadius, w, h);
  outline(shape, 0, 0, w, h, r);
  boxShadows(ctx, o.boxShadow, w, h, o.borderRadius, k, false);
  if (o.background) {
    const b = o.border && o.background.includes("padding-box") ? parseFloat(o.border) || 0 : 0,
      inner = b ? new Path2D() : null;
    if (b) outline(inner, b, b, w - 2 * b, h - 2 * b, radii(o.borderRadius, w, h, -b));
    background(ctx, o.background, w, h, k, shape, b, inner);
  }
  // (inner shadows start inside the border)
  const e = (o.boxShadow && o.boxShadow.includes("inset") && parseFloat(o.border)) || 0;
  ctx.translate(e, e);
  boxShadows(ctx, o.boxShadow, w - 2 * e, h - 2 * e, e && r ? r.map(c => Math.max(0, c[0] - e) + "px").join(" ") : o.borderRadius, k, true);
  ctx.translate(-e, -e);
  border(ctx, o, w, h);
}

/* ---------------- the look of a layer ---------------- */
/* `over`: values set over its style for a moment (a keyframe's) */
export function lookOf(p, over = null) {
  const s = over ? Object.assign(Object.create(p.cs), over) : p.cs,
    o = paintOf(s),
    inside = p.tag === "svg" ? inked(p) : (p.lines && p.lines.length) || within(p).length > 0,
    glow = dropShadows(s.filter, s.color);
  if (!inside && !paints(o)) return null;
  // one plain colour, square corners
  if (!inside && plain(o.background) && !o.boxShadow && !o.border && !o.borderTop && !o.borderBottom && !o.borderRadius && !o.clipPath && !o.maskImage && !glow.length) {
    const c = rgba(o.background);
    return c[3] ? { key: "", solid: c, bleed: 0 } : null;
  }
  const w = p.w,
    h = p.h;
  if (w <= 0 || h <= 0) return null;
  let bleed = Math.max(bleedOf(o.boxShadow, false), o.borderRadius ? 1 : 0); // (a rounded shape: its edges smoothed in its own picture)
  if (!/hidden/.test(s.overflow || "")) {
    const deep = q => {
      for (const l of q.lines || []) for (const r of l.runs) if (r.s && r.s.textShadow) bleed = Math.max(bleed, bleedOf(r.s.textShadow, true));
      for (const k of within(q)) {
        bleed = Math.max(bleed, bleedOf(k.cs.boxShadow, false), ...dropShadows(k.cs.filter).map(g => Math.ceil(g.blur * 3)));
        const out = Math.max(-k.x, -k.y, k.x + k.w - q.w, k.y + k.h - q.h);
        if (q === p && out > 0) bleed = Math.max(bleed, Math.min(200, Math.ceil(out) + 1));
        deep(k);
      }
    };
    deep(p);
    if (p.lines && p.lines.length) {
      // letters may stand out of their box (tall or wide lines)
      const x0 = Math.min(...p.lines.map(l => l.x)),
        x1 = Math.max(...p.lines.map(l => l.x + l.runs.reduce((t, r) => t + r.w, 0))),
        y0 = Math.min(...p.lines.map(l => l.y)),
        y1 = Math.max(...p.lines.map(l => l.y + l.h));
      bleed = Math.max(bleed, Math.ceil(Math.max(-x0, -y0, x1 - w, y1 - h, 0)) + (p.lines.length ? 1 : 0));
    }
  }
  if (p.tag === "svg" && (s.overflow === "visible" || (p.names && p.names.has("board-svg")))) bleed = Math.max(bleed, 2);
  for (const g of glow) bleed = Math.max(bleed, Math.ceil(g.blur * 3) + 1);
  const extra = p.period || null; // a pattern that scrolls: one more period on each axis
  let key = `${w.toFixed(2)}x${h.toFixed(2)}~${sig(o)}~${p.tag === "svg" ? s.color + s.filter : glow.length ? s.filter : ""}~${over ? s.color + (s.textShadow || "") : ""}~${extra ? extra.join() : ""}~${contentSig(p)}`;
  // pictures still on their way: painted without them, and again when they are there
  if (key.includes("url("))
    for (const [, , url] of key.matchAll(new RegExp(PICTURE, "g"))) if (!picture(url, () => p.stage && p.mark(LOOK)).ready) key += "~" + url;
  return {
    key,
    solid: null,
    bleed,
    k: +(p.vars["--k"] || 1),
    w: w + (extra ? extra[0] : 0),
    h: h + (extra ? extra[1] : 0),
    paint(ctx, k) {
      if (extra) return background(ctx, o.background, w + extra[0], h + extra[1], k, rect(w + extra[0], h + extra[1]));
      const all = ctx => {
        surface(ctx, o, w, h, k);
        if (/hidden|clip/.test(s.overflow || "") && within(p).length) {
          const c = new Path2D();
          outline(c, 0, 0, w, h, radii(o.borderRadius, w, h));
          ctx.clip(c);
        }
        content(ctx, p, k, over ? s : null);
      };
      ctx.save();
      if (glow.length && p.tag !== "svg") apart(ctx, w, h, bleed, k, glow, null, all);
      else all(ctx);
      ctx.restore();
      if (o.maskImage) {
        // keep what the mask shows
        ctx.save();
        ctx.globalCompositeOperation = "destination-in";
        background(ctx, o.maskImage, w, h, k, rect(w, h));
        ctx.restore();
      }
    },
  };
}
const rect = (w, h) => {
  const p = new Path2D();
  p.rect(0, 0, w, h);
  return p;
};
/* brightness() in a filter: a factor on the colours */
export function brightOf(s) {
  const m = s.filter && /brightness\(((?:[^()]|\([^()]*\))*)\)/.exec(s.filter);
  return m ? len(m[1], 1) : 1;
}

/* ---------------- solids ---------------- */
/* a box's colours come from three of its custom properties; most have nothing else on their sides */
const special = new WeakMap();
const OWN = ["backgroundImage", "backgroundColor", "boxShadow", "border", "borderRadius", "clipPath", "maskImage", "opacity", "animation", "display", "filter"];
/* do the rules put more than its plain colour on this side? */
export function dressed(side) {
  const r = cascade(side);
  let v = special.get(r);
  if (v === undefined) {
    v = r.background !== "var(--sd)" || OWN.some(k => r[k] !== undefined && r[k] !== "none");
    special.set(r, v);
  }
  if (v) return true;
  if (cascade(side, "before").content !== undefined) return true;
  const a = cascade(side, "after");
  return a.background !== undefined && a.background !== "var(--sl)";
}
/* the colour a side takes in the light: its ::after layer */
export function litOf(p) {
  const a = cascade(p, "after");
  if (!a.background || a.display === "none") return null;
  const b = a.background.includes("var(") ? sub(a.background, p.vars) : a.background;
  return b && plain(b) ? rgba(b) : null;
}
/* the one colour of a surface, or null: something more is painted on it */
export function plainOf(p, round = false) {
  const o = paintOf(p.cs);
  if (o.boxShadow || o.border || o.borderTop || o.borderBottom || (o.borderRadius && !round) || o.clipPath || o.maskImage || p.tag === "svg" || (p.lines && p.lines.length) || within(p).length) return null;
  return o.background && plain(o.background) ? rgba(o.background) : o.background ? null : [0, 0, 0, 0];
}
/* a cylinder's body: its background across the outline; as a strip when nothing changes along the axis */
export function bodyOf(p) {
  const o = paintOf(p.cs),
    strip = !o.boxShadow && !o.border && !o.borderRadius && !o.clipPath && !within(p).length && !(p.lines && p.lines.length) && split(o.background || "").every(l => !l.includes("gradient(") || /^(repeating-)?linear-gradient\(\s*(90|270)deg/.test(l));
  if (!strip) {
    const l = lookOf(p);
    return l && { ...l, bleed: 0 };
  }
  if (!o.background) return null;
  const w = p.w;
  return {
    key: `strip~${/\dpx/.test(o.background) ? w : ""}~${o.background}`,
    solid: null,
    bleed: 0,
    w: Math.max(24, Math.min(w, 160)),
    h: 1,
    paint: (ctx, k) => {
      const W = Math.max(24, Math.min(w, 160));
      ctx.save();
      ctx.scale(W / w, 1);
      background(ctx, o.background, w, 1, k, rect(w, 1));
      ctx.restore();
    },
  };
}
export { shadows };
