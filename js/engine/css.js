/* =====================================================================
   CSS ON A CANVAS — the parts' surfaces are described with CSS values
   (gradients, box shadows, rounded corners, lettering: css/parts/) and
   painted once into textures. This is the painter: colours, gradients,
   backgrounds, shadows and text, with the browser's own rules.
   Lengths are CSS pixels; the canvas is scaled by k (pixels per CSS pixel).
   ===================================================================== */

/* ---------------- small readers ---------------- */
/* "a, f(b, c), d" → ["a", "f(b, c)", "d"] */
export function split(str, sep = ",") {
  const out = [];
  let depth = 0,
    cur = "";
  for (const ch of str) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (!depth && (sep === " " ? /\s/.test(ch) : ch === sep)) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/* a length in px; percentages of `ref`; calc() and the maths functions worked out (angles come out in degrees) */
export function len(v, ref = 0) {
  if (typeof v === "number") return v;
  const n = /^\s*(-?[\d.]+)(px|%|deg)?\s*$/.exec(v);
  if (n) return n[2] === "%" ? (n[1] / 100) * ref : +n[1];
  return maths(v, ref);
}
const RAD = Math.PI / 180,
  FN = {
    calc: a => a,
    clamp: (a, b, c) => Math.max(a, Math.min(b, c)),
    min: Math.min,
    max: Math.max,
    sqrt: Math.sqrt,
    abs: Math.abs,
    sin: a => Math.sin(a * RAD),
    cos: a => Math.cos(a * RAD),
    atan2: (a, b) => Math.atan2(a, b) / RAD,
  },
  UNIT = { "": 1, px: 1, deg: 1, turn: 360, rad: 1 / RAD, s: 1, ms: 0.001 };
function maths(str, ref) {
  const tok = str.match(/[\d.]+(?:e-?\d+)?(?:px|%|deg|turn|rad|ms|s)?|[a-z][\w]*(?=\()|[-+*/(),]/g) || [];
  let i = 0;
  const atom = () => {
    const t = tok[i++];
    if (t === "-") return -atom();
    if (t === "+") return atom();
    if (t === "(") {
      const x = sum();
      i++;
      return x;
    }
    if (/^[a-z]/.test(t || "")) {
      const a = [];
      i++;
      do a.push(sum());
      while (tok[i++] === ",");
      return FN[t] ? FN[t](...a) : 0;
    }
    const m = /^([\d.]+(?:e-?\d+)?)(.*)$/.exec(t || "0");
    return m ? (m[2] === "%" ? (m[1] / 100) * ref : m[1] * (UNIT[m[2]] ?? 1)) : 0;
  };
  const product = () => {
    let x = atom();
    while (tok[i] === "*" || tok[i] === "/") x = tok[i++] === "*" ? x * atom() : x / atom();
    return x;
  };
  const sum = () => {
    let x = product();
    while (tok[i] === "+" || tok[i] === "-") x = tok[i++] === "+" ? x + product() : x - product();
    return x;
  };
  return sum() || 0;
}
/* an angle in degrees */
const deg = v => len(/turn$|rad$/.test(v) ? `calc(${v})` : v);

/* ---------------- colours ---------------- */
const NAMED = { transparent: [0, 0, 0, 0], white: [1, 1, 1, 1], black: [0, 0, 0, 1] },
  seen = new Map();
/* any CSS colour the looks use → [r, g, b, a], 0…1 */
export function rgba(str) {
  let c = seen.get(str);
  if (c) return c;
  const v = str.trim().toLowerCase();
  if (NAMED[v]) c = NAMED[v];
  else if (v[0] === "#") {
    const h = v.length < 7 ? v.slice(1).replace(/./g, "$&$&") : v.slice(1);
    c = [0, 2, 4, 6].map(i => (i < h.length ? parseInt(h.slice(i, i + 2), 16) / 255 : 1));
  } else if (v.startsWith("color-mix(")) {
    const [, a, b] = split(v.slice(10, -1)).map(x => split(x, " ")),
      share = w => (w.length > 1 && /%$|^calc|^var/.test(w[w.length - 1]) ? len(w.pop(), 100) / 100 : null),
      p = share(a),
      q = share(b);
    c = rgba(mix(a.join(" "), b.join(" "), Math.min(1, p ?? (q != null ? 1 - q : 0.5))));
  } else {
    const n = /^rgba?\(/.test(v) ? split(v.slice(v.indexOf("(") + 1, -1)).map(x => len(x, 1)) : [255, 0, 255]; // (magenta: a colour it does not know)
    c = [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? 1];
  }
  seen.set(str, c);
  return c;
}
export const css = ([r, g, b, a = 1]) =>
  `rgba(${+(r * 255).toFixed(2)},${+(g * 255).toFixed(2)},${+(b * 255).toFixed(2)},${+a.toFixed(4)})`;
/* color-mix(in srgb, a p, b) */
function mix(a, b, p) {
  const A = rgba(a),
    B = rgba(b),
    al = A[3] * p + B[3] * (1 - p);
  return css([...[0, 1, 2].map(i => (al ? (A[i] * A[3] * p + B[i] * B[3] * (1 - p)) / al : 0)), al]);
}

/* ---------------- gradients ---------------- */
/* colour stops: "red 0 40%" is two; positions in units of `unit(v)`; missing ones spread evenly */
function stops(parts, unit, first, last) {
  const out = [];
  for (const p of parts) {
    const w = split(p, " "),
      at = [];
    while (w.length > 1 && /^-?[\d.]+(px|%|deg|turn)?$|^calc\(/.test(w[w.length - 1])) at.unshift(unit(w.pop()));
    const c = rgba(w.join(" "));
    if (!at.length) out.push({ c, t: null });
    else for (const t of at) out.push({ c, t });
  }
  if (out[0].t == null) out[0].t = first;
  if (out[out.length - 1].t == null) out[out.length - 1].t = last;
  for (let i = 1; i < out.length; i++) {
    if (out[i].t == null) {
      let j = i;
      while (out[j].t == null) j++;
      for (let k = i; k < j; k++) out[k].t = out[i - 1].t + ((out[j].t - out[i - 1].t) * (k - i + 1)) / (j - i + 1);
    }
    out[i].t = Math.max(out[i].t, out[i - 1].t);
  }
  return out;
}
/* repeating-*: the same stops again and again, over [from, to] */
function repeat(st, from, to) {
  const p = st[st.length - 1].t - st[0].t,
    out = [];
  if (p <= 0) return st;
  for (let n = Math.floor((from - st[0].t) / p); n * p + st[0].t < to; n++)
    for (const s of st) out.push({ c: s.c, t: s.t + n * p });
  return out;
}
/* CSS mixes stops premultiplied, a canvas does not: where opacity changes, the mix is written out in small steps */
function pour(g, st, a, b) {
  const at = t => Math.min(1, Math.max(0, (t - a) / (b - a || 1)));
  st.forEach((s, i) => {
    g.addColorStop(at(s.t), css(s.c));
    const n = st[i + 1];
    if (!n || n.t <= s.t || s.c[3] === n.c[3]) return;
    const N = s.c[3] && n.c[3] ? 8 : 1; // one end fully clear: its colour does not matter, one step will do
    if (N === 1) {
      g.addColorStop(at(s.t), css(s.c[3] ? s.c : [...n.c.slice(0, 3), 0]));
      g.addColorStop(at(n.t), css(n.c[3] ? n.c : [...s.c.slice(0, 3), 0]));
      return;
    }
    for (let k = 1; k < N; k++) {
      const u = k / N,
        al = s.c[3] * (1 - u) + n.c[3] * u;
      g.addColorStop(
        at(s.t + (n.t - s.t) * u),
        css([...[0, 1, 2].map(j => (s.c[j] * s.c[3] * (1 - u) + n.c[j] * n.c[3] * u) / al), al]),
      );
    }
  });
  return g;
}
const TO = { top: 0, right: 90, bottom: 180, left: 270 };
/* a CSS gradient over a w × h box at the origin → what fills it on this canvas */
function gradient(ctx, str, w, h, k = 1) {
  const m = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/s.exec(str.trim()),
    args = split(m[3]),
    again = !!m[1];
  if (m[2] === "linear") {
    let a = 180;
    if (/^-?[\d.]+(deg|turn|rad)$/.test(args[0])) a = deg(args.shift());
    else if (args[0].startsWith("to ")) a = TO[args.shift().slice(3)];
    const r = (a * Math.PI) / 180,
      s = Math.sin(r),
      c = -Math.cos(r),
      L = Math.abs(w * s) + Math.abs(h * c),
      st = stops(args, v => len(v, L), 0, L),
      x0 = w / 2 - (s * L) / 2,
      y0 = h / 2 - (c * L) / 2,
      t0 = st[0].t,
      t1 = st[st.length - 1].t;
    if (!again) return pour(ctx.createLinearGradient(x0 + s * t0, y0 + c * t0, x0 + s * t1, y0 + c * t1), st, t0, t1);
    // stripes: one period as a tile, repeated along the gradient's line (hard edges stay sharp however many there are)
    const p = t1 - t0,
      n = Math.max(1, Math.round(p * k)),
      tile = canvas(n, 1),
      tc = tile.getContext("2d");
    tc.fillStyle = pour(tc.createLinearGradient(0, 0, n, 0), st, t0, t1);
    tc.fillRect(0, 0, n, 1);
    const pat = ctx.createPattern(tile, "repeat");
    pat.setTransform(
      new DOMMatrix()
        .translate(x0 + s * t0, y0 + c * t0)
        .rotate(a - 90)
        .scale(p / n, 1),
    );
    return pat;
  }
  if (m[2] === "conic") {
    let from = 0,
      cx = w / 2,
      cy = h / 2;
    if (/^(from|at)\s/.test(args[0])) {
      const q = /from\s+(\S+)/.exec(args[0]),
        at = /at\s+(\S+)\s+(\S+)/.exec(args.shift());
      if (q) from = deg(q[1]);
      if (at) [cx, cy] = [len(at[1], w), len(at[2], h)];
    }
    let st = stops(args, v => (v.endsWith("%") ? parseFloat(v) * 3.6 : deg(v)), 0, 360);
    if (again) st = repeat(st, 0, 360).filter(s => s.t <= 360.01);
    return pour(ctx.createConicGradient(((from - 90) * Math.PI) / 180, cx, cy), st, 0, 360);
  }
  // radial: circle or ellipse, to the farthest corner unless told otherwise
  let cx = w / 2,
    cy = h / 2,
    size = "farthest-corner",
    circle = false,
    rx = 0,
    ry = 0;
  if (!isStop(args[0])) {
    const [shape, at] = args.shift().split(/\bat\b/);
    if (at) {
      const p = split(at, " ");
      [cx, cy] = [place(p[0], w), place(p[1] ?? "50%", h)];
    }
    for (const v of split(shape, " ")) {
      if (v === "circle") circle = true;
      else if (/side|corner/.test(v)) size = v;
      else if (v !== "ellipse") rx ? (ry = len(v, h)) : (rx = len(v, w));
    }
    if (rx && !ry) {
      ry = rx;
      circle = true;
    }
  }
  if (!rx) {
    const X = [cx, w - cx].map(Math.abs),
      Y = [cy, h - cy].map(Math.abs),
      f = size.startsWith("closest") ? Math.min : Math.max;
    rx = f(...X);
    ry = f(...Y);
    if (circle) rx = ry = size.endsWith("side") ? f(rx, ry) : Math.hypot(rx, ry);
    else if (size.endsWith("corner")) {
      rx *= Math.SQRT2;
      ry *= Math.SQRT2;
    }
  }
  let st = stops(args, v => len(v, rx), 0, rx);
  if (again) st = repeat(st, 0, rx);
  const R = Math.max(rx, st[st.length - 1].t) || 1,
    g = pour(ctx.createRadialGradient(cx, cy, 0, cx, cy, R), st, 0, R);
  if (circle || Math.abs(rx - ry) < 1e-3) return g;
  g.squash = { cx, cy, sy: ry / rx }; // an ellipse: drawn as a circle, squashed
  return g;
}
const isStop = s => {
  const v = split(s, " ")[0];
  return /^(#|rgb|color-mix|transparent|white|black)/.test(v);
};
const place = (v, ref) => ({ left: 0, top: 0, center: ref / 2, right: ref, bottom: ref })[v] ?? len(v, ref);
export function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

/* ---------------- shapes ---------------- */
/* "8px", "50%", "104px 0 0 104px" → [[rx, ry] × 4 corners] */
export function radii(v, w, h, grow = 0) {
  if (!v) return null;
  const n = split(String(v), " "),
    r = [n[0], n[1] ?? n[0], n[2] ?? n[0], n[3] ?? n[1] ?? n[0]].map(x => {
      const t = typeof x === "number" ? x + "px" : x;
      return [len(t, w), len(t, h)];
    }),
    f = Math.min(1, w / (r[0][0] + r[1][0] || 1), w / (r[2][0] + r[3][0] || 1), h / (r[0][1] + r[3][1] || 1), h / (r[1][1] + r[2][1] || 1));
  return r.map(([a, b]) => [a, b].map(x => (x > 0 ? Math.max(0, x * f + grow) : 0)));
}
/* a box's outline, added to a path */
export function outline(p, x, y, w, h, r) {
  if (!r) return p.rect(x, y, w, h);
  const H = Math.PI / 2,
    [a, b, c, d] = r;
  p.moveTo(x + a[0], y);
  p.lineTo(x + w - b[0], y);
  if (b[0]) p.ellipse(x + w - b[0], y + b[1], b[0], b[1], 0, -H, 0);
  p.lineTo(x + w, y + h - c[1]);
  if (c[0]) p.ellipse(x + w - c[0], y + h - c[1], c[0], c[1], 0, 0, H);
  p.lineTo(x + d[0], y + h);
  if (d[0]) p.ellipse(x + d[0], y + h - d[1], d[0], d[1], 0, H, 2 * H);
  p.lineTo(x, y + a[1]);
  if (a[0]) p.ellipse(x + a[0], y + a[1], a[0], a[1], 0, 2 * H, 3 * H);
  p.closePath();
}

/* ---------------- pictures ---------------- */
const pictures = new Map();
/* an image named by a background; `then` is called once it is there, if it is not yet */
export function picture(url, then) {
  let p = pictures.get(url);
  if (!p) {
    pictures.set(url, (p = { img: new Image(), ready: false, wait: [] }));
    p.img.onload = () => {
      p.ready = true;
      for (const fn of p.wait.splice(0)) fn();
    };
    p.img.src = url;
  }
  if (!p.ready && then) p.wait.push(then);
  return p;
}
export const PICTURE = /url\((["']?)([^#"')][^"')]*)\1\)/;

/* ---------------- backgrounds ---------------- */
/* "gradient 50% 50% / 7px 7px no-repeat, …, #123": layers, the last one at the bottom */
function layers(str) {
  return split(str).map(l => {
    const m = /^((?:repeating-)?(?:linear|radial|conic)-gradient|url)\(/.exec(l);
    if (!m) return { color: l };
    let i = m[1].length,
      depth = 0;
    do {
      if (l[i] === "(") depth++;
      if (l[i] === ")") depth--;
      i++;
    } while (depth);
    const rest = l
      .slice(i)
      .replace(/\b(padding|border)-box\b/g, "")
      .trim();
    const [pos, size] = rest
      .replace(/(no-repeat|repeat-x|repeat-y|repeat)/, "")
      .split("/")
      .map(s => split(s, " "));
    return { image: l.slice(0, i), pos, size, once: /no-repeat/.test(rest), inside: /padding-box/.test(l.slice(i)) };
  });
}
/* `b`, `inner`: the border's width and the outline inside it, for the layers that stop there (padding-box) */
export function background(ctx, str, w, h, k, shape, b = 0, inner = null) {
  for (const L of layers(str).reverse()) {
    if (L.inside && b) {
      ctx.save();
      ctx.clip(inner);
      ctx.translate(b, b);
      flood(ctx, gradient(ctx, L.image, w - 2 * b, h - 2 * b, k), 0, 0, w - 2 * b, h - 2 * b);
      ctx.restore();
      continue;
    }
    if (L.color) {
      ctx.fillStyle = css(rgba(L.color));
      ctx.fill(shape);
      continue;
    }
    ctx.save();
    ctx.clip(shape);
    if (L.image.startsWith("url(")) {
      photo(ctx, L, w, h);
      ctx.restore();
      continue;
    }
    if (L.size && L.size.length) {
      const sw = L.size[0] === "auto" ? w : len(L.size[0], w),
        sh = !L.size[1] || L.size[1] === "auto" ? h : len(L.size[1], h),
        [x, y] = where(L.pos, w - sw, h - sh);
      if (L.once) {
        ctx.translate(x, y);
        flood(ctx, gradient(ctx, L.image, sw, sh, k), 0, 0, sw, sh);
      } else {
        const tw = Math.max(1, Math.round(sw * k)),
          th = Math.max(1, Math.round(sh * k)),
          tile = canvas(tw, th),
          tc = tile.getContext("2d");
        tc.scale(tw / sw, th / sh);
        flood(tc, gradient(tc, L.image, sw, sh, k), 0, 0, sw, sh);
        const pat = ctx.createPattern(tile, "repeat");
        pat.setTransform(new DOMMatrix().translate(x, y).scale(sw / tw, sh / th));
        flood(ctx, pat, 0, 0, w, h);
      }
    } else flood(ctx, gradient(ctx, L.image, w, h, k), 0, 0, w, h);
    ctx.restore();
  }
}
/* a layer's place in the room it leaves; one word alone: the middle on the other axis */
const where = (pos, w, h) => {
  const at = (v, free) => (v.endsWith("%") ? (parseFloat(v) / 100) * free : place(v, free));
  return [at(pos[0] ?? "0%", w), at(pos[1] ?? (pos.length ? "50%" : "0%"), h)];
};
/* a picture: at its own size, stretched, or filling the box (cover) */
function photo(ctx, L, w, h) {
  const { img, ready } = picture(PICTURE.exec(L.image)[2]);
  if (!ready) return;
  const [a, b] = L.size || [],
    fit = a === "cover" ? Math.max : a === "contain" ? Math.min : null;
  let iw = img.naturalWidth || w,
    ih = img.naturalHeight || h;
  if (fit) {
    const k = fit(w / iw, h / ih);
    iw *= k;
    ih *= k;
  } else if (a) [iw, ih] = [a === "auto" ? (iw * len(b, h)) / ih : len(a, w), !b || b === "auto" ? (ih * len(a, w)) / iw : len(b, h)];
  const [x, y] = where(L.pos, w - iw, h - ih);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, x, y, iw, ih);
}
/* fill a rectangle with a gradient (an ellipse's is squashed: see gradient()) */
function flood(ctx, g, x, y, w, h) {
  ctx.fillStyle = g;
  if (!g.squash) return ctx.fillRect(x, y, w, h);
  const { cy, sy } = g.squash;
  ctx.save();
  ctx.translate(0, cy);
  ctx.scale(1, sy);
  ctx.translate(0, -cy);
  ctx.fillRect(x, cy + (y - cy) / sy, w, h / sy);
  ctx.restore();
}

/* ---------------- shadows ---------------- */
/* box-shadow / text-shadow lists */
export function shadows(str) {
  return !str || str === "none"
    ? []
    : split(str).map(s => {
        const w = split(s, " "),
          inset = w.includes("inset"),
          n = [],
          color = [];
        for (const v of w) if (v !== "inset") (/^-?[\d.]+(px)?$/.test(v) ? n : color).push(v);
        const [x, y, blur = 0, spread = 0] = n.map(parseFloat);
        return { x, y, blur, spread, inset, color: color.join(" ") };
      });
}
const FAR = 20000; // a shadow is drawn alone by casting it from a shape far off the canvas
function cast(ctx, k, s, path, clip) {
  ctx.save();
  ctx.clip(clip, "evenodd");
  ctx.shadowColor = css(rgba(s.color));
  ctx.shadowBlur = s.blur * k;
  ctx.shadowOffsetX = FAR;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = "#000";
  ctx.setTransform(new DOMMatrix([1, 0, 0, 1, -FAR, 0]).multiply(ctx.getTransform()));
  ctx.fill(path, "evenodd");
  ctx.restore();
}
function boxShadow(ctx, s, w, h, radius, k) {
  const shape = new Path2D(),
    m = s.blur * 2 + Math.abs(s.spread) + Math.abs(s.x) + Math.abs(s.y) + 4;
  if (s.inset) {
    // the box minus its own hole
    const hole = new Path2D();
    hole.rect(-m, -m, w + 2 * m, h + 2 * m);
    if (w > 2 * s.spread && h > 2 * s.spread)
      outline(hole, s.x + s.spread, s.y + s.spread, w - 2 * s.spread, h - 2 * s.spread, radii(radius, w, h, -s.spread));
    outline(shape, 0, 0, w, h, radii(radius, w, h));
    if (s.blur) return cast(ctx, k, s, hole, shape);
    ctx.save();
    ctx.clip(shape);
    ctx.fillStyle = css(rgba(s.color));
    ctx.fill(hole, "evenodd");
    ctx.restore();
    return;
  }
  outline(shape, s.x - s.spread, s.y - s.spread, w + 2 * s.spread, h + 2 * s.spread, radii(radius, w, h, s.spread));
  const around = new Path2D();
  around.rect(-m, -m, w + 2 * m, h + 2 * m);
  outline(around, 0, 0, w, h, radii(radius, w, h));
  if (s.blur) return cast(ctx, k, s, shape, around);
  ctx.save();
  ctx.clip(around, "evenodd");
  ctx.fillStyle = css(rgba(s.color));
  ctx.fill(shape);
  ctx.restore();
}

/* all of a box's shadows of one kind (inner or outer), the first one on top */
export function boxShadows(ctx, str, w, h, radius, k, inset) {
  for (const s of shadows(str).reverse()) if (s.inset === inset) boxShadow(ctx, s, w, h, radius, k);
}
/* how far shadows reach outside: outer box shadows, or the glow of letters */
export function bleedOf(str, letters) {
  let m = 0;
  for (const s of shadows(str)) if (!s.inset) m = Math.max(m, s.blur * (letters ? 1.4 : 1.2) + s.spread + Math.max(Math.abs(s.x), Math.abs(s.y)));
  return m ? Math.ceil(m) + 1 : 0;
}
/* clip-path: polygon(), inset() or circle() */
export function clipTo(ctx, str, w, h) {
  const p = new Path2D(),
    m = /^(\w+)\((.*)\)$/s.exec(str.trim());
  if (!m) return;
  if (m[1] === "polygon") {
    split(m[2]).forEach((pt, i) => {
      const [x, y] = split(pt, " ");
      p[i ? "lineTo" : "moveTo"](len(x, w), len(y, h));
    });
    p.closePath();
  } else if (m[1] === "inset") {
    const n = split(m[2].split(" round ")[0], " ");
    const [t, r, b, l] = [n[0], n[1] ?? n[0], n[2] ?? n[0], n[3] ?? n[1] ?? n[0]];
    const x = len(l, w),
      y = len(t, h),
      ww = w - x - len(r, w),
      hh = h - y - len(b, h),
      rd = m[2].split(" round ")[1];
    outline(p, x, y, ww, hh, rd ? radii(rd, ww, hh) : null);
  } else if (m[1] === "circle") {
    const [r, at] = m[2].split(" at "),
      c = split(at || "50% 50%", " ");
    p.arc(len(c[0], w), len(c[1], h), len(r, Math.hypot(w, h) / Math.SQRT2), 0, 7);
  }
  ctx.clip(p);
}
/* borders: all around, the bottom one, the top one */
export function border(ctx, o, w, h) {
  const read = v => {
    const p = split(v, " ");
    return [parseFloat(p[0]) || 0, p[1], p.slice(2).join(" ") || p[1]];
  };
  if (o.border) {
    const [b, style, c] = read(o.border);
    if (!b || o.border === "none" || o.border === "0") return;
    if (/dashed|dotted/.test(style)) {
      const p = new Path2D();
      outline(p, b / 2, b / 2, w - b, h - b, radii(o.borderRadius, w, h, -b / 2));
      ctx.save();
      ctx.setLineDash(style === "dashed" ? [3 * b, 2 * b] : [b, b]);
      ctx.lineWidth = b;
      ctx.strokeStyle = css(rgba(c));
      ctx.stroke(p);
      ctx.restore();
    } else {
      const ring = new Path2D();
      outline(ring, 0, 0, w, h, radii(o.borderRadius, w, h));
      outline(ring, b, b, w - 2 * b, h - 2 * b, radii(o.borderRadius, w, h, -b));
      ctx.fillStyle = css(rgba(c));
      ctx.fill(ring, "evenodd");
    }
  }
  if (o.borderTop) {
    const [b, , c] = read(o.borderTop);
    ctx.fillStyle = css(rgba(c));
    ctx.fillRect(0, 0, w, b);
  }
  if (o.borderBottom && parseFloat(o.borderBottom)) {
    const [b, , c] = read(o.borderBottom),
      r = radii(o.borderRadius, w, h);
    ctx.fillStyle = css(rgba(c));
    if (!r) return ctx.fillRect(0, h - b, w, b);
    // round corners: a crescent, between the outline and the same one stopped at the border
    const moon = new Path2D();
    outline(moon, 0, 0, w, h, r);
    outline(moon, 0, 0, w, h - b, [r[0], r[1], [r[2][0], Math.max(0, r[2][1] - b)], [r[3][0], Math.max(0, r[3][1] - b)]]);
    ctx.fill(moon, "evenodd");
  }
}

/* ---------------- text ---------------- */
export const FONTS = {
  label: '"Michroma", "Chakra Petch", system-ui, sans-serif',
  body: '"Chakra Petch", system-ui, sans-serif',
  mono: '"Share Tech Mono", ui-monospace, monospace',
};
/* "600 8px body" → what a canvas takes */
export function font(str) {
  const m = /^(?:(\w+)\s+)?([\d.]+)px\s+(.+)$/.exec(str);
  return { css: `${m[1] || 400} ${m[2]}px ${FONTS[m[3]] || m[3]}`, size: +m[2] };
}
/* a run of letters from (x, y), y being the line they stand on */
export function text(ctx, str, x, y, o, k = 1) {
  ctx.save();
  ctx.font = o.font;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = css(rgba(o.color || "#fff"));
  const ls = o.letterSpacing || 0;
  for (const s of shadows(o.shadow).reverse()) {
    ctx.save();
    ctx.shadowColor = css(rgba(s.color));
    ctx.shadowBlur = s.blur * k;
    ctx.shadowOffsetX = FAR + s.x * k;
    ctx.shadowOffsetY = s.y * k;
    ctx.setTransform(new DOMMatrix([1, 0, 0, 1, -FAR, 0]).multiply(ctx.getTransform()));
    write(ctx, str, x, y, ls);
    ctx.restore();
  }
  write(ctx, str, x, y, ls);
  if (o.stroke && o.stroke !== "0") {
    const p = split(o.stroke, " ");
    ctx.lineWidth = parseFloat(p[0]);
    ctx.strokeStyle = css(rgba(p.slice(1).join(" ")));
    write(ctx, str, x, y, ls, "strokeText");
  }
  ctx.restore();
}
/* letter spacing: a canvas has it since Safari 18.4, letter by letter before */
export function write(ctx, str, x, y, ls, how = "fillText") {
  if (!ls) return ctx[how](str, x, y);
  if ("letterSpacing" in ctx) {
    ctx.letterSpacing = ls + "px";
    ctx[how](str, x, y);
    ctx.letterSpacing = "0px";
    return;
  }
  let to = 0,
    n = 0;
  for (const ch of str) {
    to += ch.length; // (measured with what comes before: letters lean on each other)
    ctx[how](ch, x + ctx.measureText(str.slice(0, to)).width - ctx.measureText(ch).width + ls * n++, y);
  }
}
