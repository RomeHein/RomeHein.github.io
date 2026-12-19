/* =====================================================================
   WEBGL · CAPTURE — the cube stays built and styled as DOM: it is the
   source of truth. This reads its CSS 3D scene and turns every surface
   the browser would composite into a "plane": a quad with its exact CSS
   matrix, a texture (drawn by raster.js from the very same CSS) or a flat
   colour, plus what follows the cube's orientation (box-side lighting,
   dimming, face shades, camera-facing parts), which render.js recomputes
   on the GPU each frame instead of going through the CSS cascade.
   ===================================================================== */
const GLX = {
  on: false, // WebGL draws the cube (the DOM cube stays laid out, hidden)
  root: null, // .cube-cam: the cube's 3D rendering context
  rig: null, // #cube: its orientation is applied on the GPU
  faceOf: new Map(), // face element or part group → face index (culling, dimming)
  shadeOf: new Map(), // face shade element → 2 × face index, + 1 for the lit one
  lights: [], // elements whose --lx / --ly applyQ drives, in the order glxOrient() feeds them
  bb: new Set(), // camera-facing parts (applyQ sets their --vx / --vy / --vz)
  k: 1, // raster scale: texture pixels per CSS pixel
  S: null, // the scene being drawn (see glxCapture)
};
const GLX_FACES = ["top", "bottom", "front", "back", "left", "right"];

/* ---------------- small CSS readers ---------------- */
/* where the appearance is read: the live DOM, or a laid-out copy of it while some nodes are redone (glxRestyle:
   no transition runs there, so every value is the one the live DOM goes to) */
let glxStyleOf = el => el;
const glxCS = (el, pseudo) => getComputedStyle(glxStyleOf(el), pseudo || null);
/* grouping properties make a preserve-3d box render flat (CSS Transforms 2) */
function glxGroups(cs) {
  return (
    parseFloat(cs.opacity) < 1 ||
    cs.filter !== "none" ||
    cs.clipPath !== "none" ||
    [cs.maskImage, cs.webkitMaskImage].some(v => v && v !== "none") ||
    glxClips(cs) ||
    cs.isolation === "isolate" ||
    cs.mixBlendMode !== "normal"
  );
}
/* paint order among siblings: in-flow boxes, then positioned / transformed ones by z-index */
function glxStack(cs) {
  const z = parseInt(cs.zIndex, 10);
  if (cs.position !== "static" || cs.transform !== "none") return isNaN(z) ? 0 : z;
  return -0.5;
}
const glxClips = cs => !/^(visible|clip)$/.test(cs.overflowX) || !/^(visible|clip)$/.test(cs.overflowY);
const glxHasText = el => [...el.childNodes].some(t => t.nodeType === 3 && t.data.trim());
const glxNone = v => !v || v === "none" || v === "normal";
const glxBorder = cs =>
  ["Top", "Right", "Bottom", "Left"].some(
    s => parseFloat(cs[`border${s}Width`]) > 0 && !glxNone(cs[`border${s}Style`]),
  );
let glxProbeEl = null;
/* an angle, as a custom property holds it ("90deg", "-1.2rad", calc()…), in radians */
function glxAngle(v) {
  v = (v || "").trim();
  if (!v) return 0;
  const m = /^(-?[\d.]+(?:e-?\d+)?)(deg|rad|turn|grad)?$/.exec(v);
  if (m) {
    const x = parseFloat(m[1]);
    return m[2] === "rad" ? x : m[2] === "turn" ? x * 2 * Math.PI : m[2] === "grad" ? (x * Math.PI) / 200 : x * D2R;
  }
  if (!glxProbeEl) glxProbeEl = div("", document.body, { position: "absolute", visibility: "hidden" });
  glxProbeEl.style.transform = `rotate(${v})`;
  const t = new DOMMatrix(getComputedStyle(glxProbeEl).transform);
  return Math.atan2(t.b, t.a);
}
const glxColors = new Map();
let glxCc = null;
/* any CSS colour → premultiplied [r, g, b, a], 0…1 */
function glxColor(str) {
  let c = glxColors.get(str);
  if (c) return c;
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(str);
  let r, g, b, a;
  if (m) {
    [r, g, b] = [m[1], m[2], m[3]].map(v => parseFloat(v) / 255);
    a = m[4] == null ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  } else {
    // color(srgb …), named colours…: a canvas resolves it
    if (!glxCc) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = 1;
      glxCc = cv.getContext("2d", { willReadFrequently: true });
    }
    glxCc.clearRect(0, 0, 1, 1);
    glxCc.fillStyle = "rgba(0,0,0,0)";
    glxCc.fillStyle = str;
    glxCc.fillRect(0, 0, 1, 1);
    const d = glxCc.getImageData(0, 0, 1, 1).data;
    [r, g, b, a] = [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
  }
  c = [r * a, g * a, b * a, a];
  glxColors.set(str, c);
  return c;
}
/* box-shadow / text-shadow / drop-shadow lists → [{x, y, blur, spread, inset}] */
function glxShadows(v) {
  if (glxNone(v)) return [];
  const out = [];
  let depth = 0,
    cur = "";
  for (const ch of v + ",") {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && !depth) {
      const n = [...cur.matchAll(/(-?[\d.]+)px/g)].map(x => parseFloat(x[1]));
      if (n.length >= 2)
        out.push({ x: n[0], y: n[1], blur: n[2] || 0, spread: n[3] || 0, inset: /\binset\b/.test(cur) });
      cur = "";
    } else cur += ch;
  }
  return out;
}
/* grow [x0, y0, x1, y1] by what an element paints outside its box: shadows, outline, filter, glyphs, strokes */
function glxPad(box, el, cs) {
  let l = 0,
    t = 0,
    r = 0,
    b = 0;
  const grow = (s, k) => {
    const e = s.blur * k + (s.spread || 0);
    l = Math.max(l, e - s.x);
    r = Math.max(r, e + s.x);
    t = Math.max(t, e - s.y);
    b = Math.max(b, e + s.y);
  };
  for (const s of glxShadows(cs.boxShadow)) if (!s.inset) grow(s, 1.5);
  if (glxHasText(el)) {
    const fs = (parseFloat(cs.fontSize) || 16) * 0.35;
    grow({ x: 0, y: 0, blur: 0, spread: fs }, 1);
    for (const s of glxShadows(cs.textShadow)) grow({ ...s, spread: fs }, 1.5);
  }
  if (!glxNone(cs.outlineStyle))
    grow(
      {
        x: 0,
        y: 0,
        blur: 0,
        spread: (parseFloat(cs.outlineWidth) || 0) + Math.max(0, parseFloat(cs.outlineOffset) || 0),
      },
      1,
    );
  if (!glxNone(cs.filter)) {
    for (const f of cs.filter.matchAll(/drop-shadow\(((?:[^()]|\([^()]*\))*)\)/g))
      glxShadows(f[1]).forEach(s => grow(s, 3));
    for (const f of cs.filter.matchAll(/blur\(([\d.]+)px\)/g)) grow({ x: 0, y: 0, blur: parseFloat(f[1]) }, 3);
  }
  if (el instanceof SVGElement && !glxNone(cs.stroke))
    grow({ x: 0, y: 0, blur: 0, spread: (parseFloat(cs.strokeWidth) || 1) * 1.5 }, 1);
  box[0] -= l;
  box[1] -= t;
  box[2] += r;
  box[3] += b;
}
const glxUnion = (a, b) => {
  a[0] = Math.min(a[0], b[0]);
  a[1] = Math.min(a[1], b[1]);
  a[2] = Math.max(a[2], b[2]);
  a[3] = Math.max(a[3], b[3]);
};
const glxCut = (a, c) => [Math.max(a[0], c[0]), Math.max(a[1], c[1]), Math.min(a[2], c[2]), Math.min(a[3], c[3])];
/* 4×4 matrices as Float64Array(16), column-major like DOMMatrix (index = column × 4 + row): allocation-free
   products for what moves every frame */
const m4 = () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
function m4mul(a, b, o = new Float64Array(16)) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4],
      b1 = b[c * 4 + 1],
      b2 = b[c * 4 + 2],
      b3 = b[c * 4 + 3];
    for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3;
  }
  return o;
}

/* ---------------- roles: what the orientation code drives ---------------- */
function glxRoles() {
  GLX.root = document.querySelector(".cube-cam");
  GLX.rig = cube;
  GLX.faceOf.clear();
  for (const k in faceEls) GLX.faceOf.set(faceEls[k], GLX_FACES.indexOf(k));
  [
    [AIGROUP, "front"],
    [MOBGROUP, "left"],
    [MAKGROUP, "back"],
    [SWGROUP, "right"],
  ].forEach(([g, k]) => g && GLX.faceOf.set(g, GLX_FACES.indexOf(k)));
  GLX.shadeOf.clear();
  for (const k in SHADE) {
    const f = GLX_FACES.indexOf(k);
    GLX.shadeOf.set(SHADE[k].d, 2 * f);
    GLX.shadeOf.set(SHADE[k].l, 2 * f + 1);
  }
  GLX.lights = [board_, AIGROUP, SWGROUP, MAKGROUP, MOBGROUP];
  if (!BB) BB = billboards();
  GLX.bb = new Set();
  BB.forEach(g => g.els.forEach(e => GLX.bb.add(e)));
}
/* The DOM in a canonical state: every face laid out, nothing dimmed (WebGL culls and dims by itself).
   Returns what puts the DOM renderer's state back. */
function glxCanonical() {
  const undo = [];
  for (const el of GLX.faceOf.keys()) {
    for (const c of ["off", "dim"])
      if (el.classList.contains(c)) {
        el.classList.remove(c);
        undo.push(() => el.classList.add(c));
      }
    const lum = el.style.getPropertyValue("--lum");
    if (lum) {
      el.style.removeProperty("--lum");
      undo.push(() => el.style.setProperty("--lum", lum));
    }
  }
  return () => undo.forEach(f => f());
}

/* ---------------- the capture ---------------- */
/* Reads the whole 3D context into a scene: nodes (every box taking part in it), their matrices, and the planes
   drawn for them. Synchronous; the textures come next (glaRasterAll). */
function glxCapture() {
  const S = {
    nodes: new Map(),
    top: [],
    order: [],
    planes: [],
    units: [],
    grads: [],
    k: GLX.k,
    cam: [0, 0],
    atlas: { pages: [] },
  };
  const html = document.documentElement;
  html.classList.add("glx-capture"); // no transition: every box at its end state
  const restore = glxCanonical();
  try {
    for (let e = GLX.rig; e; e = e.parentElement) {
      e.setAttribute("data-glx-c", "");
      if (e.id === "world") break;
    }
    const list = [];
    for (const c of GLX.rig.children) glxWalk(S, c, null, list);
    glxOrder(S);
    glxMeasure(S, list);
    list.forEach(glxLocal);
    list.forEach(glxFull);
    glxDetectDyn(list);
    S.order.forEach(n => S.planes.push(...(n.planes = glxPlanes(S, n))));
    glxDetectLight(S.planes);
    glxDetectDim(S.planes);
    S.planes.forEach(glxCorners);
    glxRank(S);
  } finally {
    restore();
    html.classList.remove("glx-capture");
  }
  return S;
}
/* every element of the 3D context: boxes with preserve-3d are containers (their children are planes of their
   own), any other box is flattened with its whole subtree into one plane */
function glxWalk(S, el, parent, list) {
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.display === "contents") return;
  const n = { el, parent, kids: [], cs, planes: [], bbEl: undefined };
  n.cont = cs.transformStyle === "preserve-3d" && !glxGroups(cs);
  n.stack = glxStack(cs);
  S.nodes.set(el, n);
  list.push(n);
  (parent ? parent.kids : S.top).push(n);
  if (!el.hasAttribute("data-glx-p")) el.setAttribute("data-glx-p", "");
  if (n.cont) for (const c of el.children) glxWalk(S, c, n, list);
}
/* paint order: a container's own box, then its children by stacking order (then document order) */
function glxOrder(S) {
  S.order = [];
  const visit = (ns, parentEl) => {
    const at = new Map([...parentEl.children].map((c, i) => [c, i]));
    [...ns]
      .sort((a, b) => a.stack - b.stack || at.get(a.el) - at.get(b.el))
      .forEach(n => {
        n.ord = S.order.length;
        S.order.push(n);
        visit(n.kids, n.el);
      });
  };
  visit(S.top, GLX.rig);
}
/* layout, untransformed: each box's position in its parent and what it paints around it */
function glxMeasure(S, list) {
  const html = document.documentElement;
  html.classList.add("glx-measure");
  try {
    const rigR = GLX.rig.getBoundingClientRect(),
      worldR = document.getElementById("world").getBoundingClientRect();
    S.cam = [rigR.left - worldR.left, rigR.top - worldR.top];
    for (const n of list) {
      const r = n.el.getBoundingClientRect(),
        p = n.parent ? n.parent.rect : rigR;
      n.rect = r;
      n.pos = [r.left - p.left, r.top - p.top];
      n.size = [r.width, r.height];
    }
    for (const n of list) n.ext = glxExtents(n.el, n.rect, n.cs, n.cont);
  } finally {
    html.classList.remove("glx-measure");
  }
}
/* the area a plane paints, in its own coordinates (its box, plus shadows, overflowing children…), from the
   untransformed layout (R: its own box) */
function glxExtents(el, R, cs, cont) {
  const ext = [0, 0, R.width, R.height];
  glxPad(ext, el, cs);
  if (cont || glxClips(cs)) return ext;
  const stack = [[el, null]];
  while (stack.length) {
    const [e, clip] = stack.pop();
    for (const c of e.children) {
      const cs = getComputedStyle(c);
      if (cs.display === "none") continue;
      const r = c.getBoundingClientRect(),
        box = [r.left - R.left, r.top - R.top, r.right - R.left, r.bottom - R.top];
      const inner = glxClips(cs) ? (clip ? glxCut(box, clip) : box.slice()) : clip;
      if ((r.width || r.height) && cs.visibility !== "hidden") {
        glxPad(box, c, cs);
        glxUnion(ext, clip ? glxCut(box, clip) : box);
      }
      stack.push([c, inner]);
    }
  }
  return ext;
}
/* local matrix: CSS order, translate(origin) · translate · rotate · scale · transform · translate(-origin),
   after the box's own offset in its parent */
function glxLocal(n) {
  const cs = n.cs,
    t = cs.transform;
  if (!n.el.isConnected || !n.pos) return; // gone from the page, or not measured yet (it will be): as it was
  n.tr = t;
  const L = new DOMMatrix().translateSelf(n.pos[0], n.pos[1]);
  if (t !== "none" || [cs.translate, cs.rotate, cs.scale].some(v => !glxNone(v))) {
    const o = cs.transformOrigin.split(" ").map(parseFloat);
    L.translateSelf(o[0], o[1], o[2] || 0);
    if (!glxNone(cs.translate)) {
      const v = cs.translate.split(" ").map(parseFloat);
      L.translateSelf(v[0] || 0, v[1] || 0, v[2] || 0);
    }
    if (!glxNone(cs.rotate)) {
      const v = cs.rotate.split(" "),
        a = glxAngle(v.pop()) / D2R,
        ax = v.length ? v.map(parseFloat) : [0, 0, 1];
      L.rotateAxisAngleSelf(ax[0], ax[1], ax[2], a);
    }
    if (!glxNone(cs.scale)) {
      const v = cs.scale.split(" ").map(parseFloat);
      L.scaleSelf(v[0], v[1] ?? v[0], v[2] ?? 1);
    }
    if (t !== "none") L.multiplySelf(new DOMMatrix(t));
    L.translateSelf(-o[0], -o[1], -(o[2] || 0));
  }
  n.L = L.toFloat64Array();
}
/* matrix to the rig's coordinates */
const glxFull = n =>
  (n.F = n.parent ? m4mul(n.parent.F, n.L, n.F && n.F !== n.L && n.F !== n.parent.F ? n.F : undefined) : n.L);
/* a node whose matrix changed: its subtree's planes follow (nodes not measured yet are left for later) */
function glxMove(n, out) {
  if (!n.L || (n.parent && !n.parent.F)) return;
  glxFull(n);
  for (const p of n.planes) {
    glxCorners(p);
    out.push(p);
  }
  for (const k of n.kids) glxMove(k, out);
}

/* ---------------- planes ---------------- */
/* A node's planes: a container paints its own box (its children are planes of their own); a flat box is one
   plane, unless something in it follows the orientation at its own depth of the paint order: a face shade
   (its opacity), or a box side's lit layer (its ::after) when children are painted over it (z-index > 0).
   Then the box is cut into layers, drawn coplanar in paint order, each dynamic part between the others. */
function glxPlanes(S, n) {
  const el = n.el,
    cs = n.cs,
    out = [];
  n.vis = cs.visibility !== "hidden";
  n.op = parseFloat(cs.opacity);
  n.back = cs.backfaceVisibility === "hidden";
  if (n.ext[2] - n.ext[0] <= 0 || n.ext[3] - n.ext[1] <= 0) return out;
  if (n.cont) {
    if (glxPaints(el, glxCS(el))) out.push(glxPlane(S, n, { own: true, show: [], layer: 0, lit: true }));
    return out;
  }
  const lit = !!glxLitAfter(n);
  if (!lit && ![...el.children].some(c => GLX.shadeOf.has(c))) {
    out.push(glxPlane(S, n, null));
    return out;
  }
  const kids = [...el.children].map((c, i) => ({ c, s: glxStack(glxCS(c)), i })).sort((a, b) => a.s - b.s || a.i - b.i);
  if (!kids.some(k => k.s > 0) && !kids.some(k => GLX.shadeOf.has(k.c))) {
    out.push(glxPlane(S, n, null));
    return out;
  }
  let cur = { own: true, show: [], lit: false },
    after = !lit; // the ::after is painted after every child with z-index ≤ 0
  const layers = [cur];
  for (const { c, s } of kids) {
    if (!after && s > 0) {
      cur.lit = after = true;
      layers.push((cur = { own: false, show: [], lit: false }));
    }
    if (GLX.shadeOf.has(c)) {
      layers.push({ own: false, show: [c], bind: GLX.shadeOf.get(c), lit: false });
      layers.push((cur = { own: false, show: [], lit: false }));
    } else cur.show.push(c);
  }
  if (!after) cur.lit = true;
  layers.filter(L => L.own || L.show.length).forEach((L, i) => out.push(glxPlane(S, n, { ...L, layer: i })));
  return out;
}
/* does a container paint anything of its own? */
function glxPaints(el, cs) {
  if (glxColor(cs.backgroundColor)[3] > 0 || !glxNone(cs.backgroundImage) || !glxNone(cs.boxShadow) || glxBorder(cs))
    return true;
  if (!glxNone(cs.outlineStyle) && parseFloat(cs.outlineWidth) > 0) return true;
  if (["::before", "::after"].some(p => !glxNone(glxCS(el, p).content))) return true;
  return glxHasText(el);
}
/* the lit layer of a box side: its ::after, opaque, over its whole box, opacity from the light (base.css) */
function glxLitAfter(n) {
  if (!n.el.classList.contains("bx-s")) return null;
  const a = glxCS(n.el, "::after");
  if (glxNone(a.content) || a.position !== "absolute" || !glxNone(a.backgroundImage)) return null;
  if ([a.top, a.right, a.bottom, a.left].some(v => v !== "0px")) return null;
  return {
    color: glxColor(a.backgroundColor),
    d: glxAngle(n.cs.getPropertyValue("--b")) - glxAngle(n.cs.getPropertyValue("--R")),
  };
}
/* a plane that is just one flat colour needs no texture (own: the container's own box, children aside) */
function glxSolid(n, lit, own) {
  const el = n.el,
    cs = glxCS(el);
  if (el instanceof SVGElement || (!own && el.children.length) || glxHasText(el)) return null;
  if (!glxNone(cs.backgroundImage) || !glxNone(cs.boxShadow) || !glxNone(cs.clipPath) || !glxNone(cs.filter))
    return null;
  if ([cs.maskImage, cs.webkitMaskImage].some(v => v && v !== "none") || glxBorder(cs)) return null;
  if (["TopLeft", "TopRight", "BottomRight", "BottomLeft"].some(c => parseFloat(cs[`border${c}Radius`]) > 0))
    return null;
  if (!glxNone(cs.outlineStyle) && parseFloat(cs.outlineWidth) > 0) return null;
  if (!glxNone(glxCS(el, "::before").content)) return null;
  if (!lit && !glxNone(glxCS(el, "::after").content)) return null;
  return glxColor(cs.backgroundColor);
}
/* a background made of one smooth gradient only (the face shades) */
function glxSmooth(el) {
  if (el.children.length || glxHasText(el)) return false;
  const cs = glxCS(el);
  return /^linear-gradient\(/.test(cs.backgroundImage) && glxNone(cs.boxShadow) && glxNone(cs.filter);
}
function glxPlane(S, n, spec) {
  const own = !spec || spec.own,
    alone = !spec || !spec.show.length;
  const p = {
    node: n,
    spec,
    layer: spec ? spec.layer : 0,
    order: n.ord + (spec ? spec.layer : 0) * 0.001,
    bind: spec && spec.bind != null ? spec.bind : !spec && GLX.shadeOf.has(n.el) ? GLX.shadeOf.get(n.el) : -1,
    ext: n.ext.slice(),
    solid: null,
    after: null,
    grad: -1,
    f: 1,
  };
  // a box side's lit layer is drawn on the GPU (over the layer it is painted over)
  const lit = glxLitAfter(n);
  if (lit && !n.el.hasAttribute("data-glx-lit")) n.el.setAttribute("data-glx-lit", "");
  if (lit && (!spec || spec.lit)) {
    p.after = lit.color;
    p.d = lit.d;
  }
  if (own && alone) p.solid = glxSolid(n, !!lit, !!spec);
  if (p.solid) p.ext = [0, 0, n.size[0], n.size[1]];
  // a gradient that turns with the camera: its ramp goes to the GPU, the rest (a shadow ring…) is rasterised
  if (n.dynGrad && own) {
    const ramp = glxRamp(n.cs.backgroundImage);
    if (ramp) {
      p.grad = S.grads.length;
      p.angle = glxGradAngle(n.cs.backgroundImage);
      S.grads.push(ramp);
      if (!n.el.hasAttribute("data-glx-dg")) n.el.setAttribute("data-glx-dg", "");
      if (glxNone(n.cs.boxShadow) && !n.el.children.length && !glxBorder(n.cs)) {
        p.solid = [0, 0, 0, 0];
        p.ext = [0, 0, n.size[0], n.size[1]];
      }
    }
  }
  // face shades: smooth gradients, a few texture pixels are plenty
  const sh = !spec ? n.el : !spec.own && spec.show.length === 1 ? spec.show[0] : null;
  if (!p.solid && sh && GLX.shadeOf.has(sh) && glxSmooth(sh)) p.f = 0.125;
  p.tex = !p.solid;
  return p;
}
/* the angle of a computed linear-gradient(), in radians (CSS: 0 points up, clockwise) */
function glxGradAngle(bg) {
  const m = /linear-gradient\(\s*(-?[\d.]+)(deg|rad|turn|grad)/.exec(bg || "");
  return m ? glxAngle(m[1] + m[2]) : Math.PI;
}
/* "linear-gradient(135deg, rgb() 0%, …)" → 256 premultiplied samples along the gradient line */
function glxRamp(bg) {
  const m = /^linear-gradient\((.*)\)$/.exec((bg || "").trim());
  if (!m) return null;
  const parts = [];
  let depth = 0,
    cur = "";
  for (const ch of m[1] + ",") {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && !depth) {
      parts.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (/^(-?[\d.]+(deg|rad|turn|grad)|to\s)/.test(parts[0])) parts.shift();
  const stops = parts.map(s => {
    const pm = /\s(-?[\d.]+)%$/.exec(s);
    return { c: glxColor(pm ? s.slice(0, pm.index).trim() : s), t: pm ? parseFloat(pm[1]) / 100 : null };
  });
  if (stops.length < 2) return null;
  if (stops[0].t == null) stops[0].t = 0;
  if (stops[stops.length - 1].t == null) stops[stops.length - 1].t = 1;
  for (let i = 1; i < stops.length - 1; i++)
    if (stops[i].t == null) {
      let j = i;
      while (stops[j].t == null) j++;
      for (let k = i; k < j; k++)
        stops[k].t = stops[i - 1].t + ((stops[j].t - stops[i - 1].t) * (k - i + 1)) / (j - i + 1);
    }
  for (let i = 1; i < stops.length; i++) stops[i].t = Math.max(stops[i].t, stops[i - 1].t);
  const out = new Uint8Array(256 * 4);
  for (let x = 0; x < 256; x++) {
    const t = x / 255;
    let c = stops[stops.length - 1].c;
    if (t <= stops[0].t) c = stops[0].c;
    else
      for (let i = 1; i < stops.length; i++)
        if (t <= stops[i].t) {
          const a = stops[i - 1],
            b = stops[i],
            u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
          c = a.c.map((v, k) => v + (b.c[k] - v) * u);
          break;
        }
    c.forEach((v, k) => (out[x * 4 + k] = Math.round(v * 255)));
  }
  return out;
}

/* ---------------- what follows the orientation ---------------- */
/* Camera-facing parts: their transforms (and the cylinder bottoms' gradient) are CSS functions of --vx/--vy/--vz,
   which applyQ sets on them. Change those and see which boxes move: those are re-read each frame. */
function glxDetectDyn(list) {
  const inBB = n => {
    for (let e = n.el; e && e !== GLX.rig; e = e.parentElement) if (GLX.bb.has(e)) return true;
    return false;
  };
  const cand = list.filter(inBB);
  if (!cand.length) return;
  const before = cand.map(n => [n.cs.transform, n.cs.backgroundImage]);
  const vars = ["--vx", "--vy", "--vz"],
    saved = [...GLX.bb].map(e => [e, vars.map(v => e.style.getPropertyValue(v))]);
  GLX.bb.forEach(e => vars.forEach((v, i) => e.style.setProperty(v, ["0.3123", "-0.2711", "0.9101"][i])));
  cand.forEach((n, i) => {
    n.dyn = n.cs.transform !== before[i][0];
    n.dynGrad = n.cs.backgroundImage !== before[i][1];
  });
  saved.forEach(([e, v]) => vars.forEach((p, i) => (v[i] ? e.style.setProperty(p, v[i]) : e.style.removeProperty(p))));
}
/* which light drives each box side: set marker values on the lit groups and see which one the side inherits */
const glxLitMemo = new WeakMap(); // box side → [lgroup, lstatic]: which light drives it does not change
function glxDetectLight(planes) {
  const roots = GLX.lights,
    lit = planes.filter(p => {
      if (!p.after) return false;
      const m = glxLitMemo.get(p.node.el);
      if (m) [p.lgroup, p.lstatic] = m;
      return !m;
    });
  if (!lit.length) return;
  const els = roots.map(r => r && glxStyleOf(r)),
    saved = els.map(r => r && [r.style.getPropertyValue("--lx"), r.style.getPropertyValue("--ly")]);
  els.forEach((r, i) => {
    if (!r) return;
    r.style.setProperty("--lx", String(9001 + i));
    r.style.setProperty("--ly", String(9101 + i));
  });
  for (const p of lit) {
    const cs = glxCS(p.node.el),
      x = cs.getPropertyValue("--lx").trim(),
      y = cs.getPropertyValue("--ly").trim();
    p.lgroup = els.findIndex((r, i) => r && x === String(9001 + i) && y === String(9101 + i));
    if (p.lgroup < 0) {
      // a fixed light: its opacity, once
      const lx = parseFloat(x) || 0,
        ly = parseFloat(y) || 0;
      p.lstatic = Math.min(1, Math.max(0, -1.3 * (lx * Math.sin(p.d) + ly * Math.cos(p.d))));
    }
    glxLitMemo.set(p.node.el, [p.lgroup, p.lstatic]);
  }
  els.forEach((r, i) => {
    if (!r) return;
    const [x, y] = saved[i];
    x ? r.style.setProperty("--lx", x) : r.style.removeProperty("--lx");
    y ? r.style.setProperty("--ly", y) : r.style.removeProperty("--ly");
  });
}
/* which planes a turned-away face dims (brightness filter, or colours mixed with black: base.css): dim the faces
   to black and see what goes black. Each plane is dimmed with the face its root belongs to. Remembered per
   element and class list. */
const glxDimMemo = new WeakMap();
function glxDetectDim(planes) {
  const faceRoot = el => {
    for (let e = el; e && e !== GLX.rig; e = e.parentElement) if (GLX.faceOf.has(e)) return e;
    return null;
  };
  const key = p => p.layer + "|" + p.node.el.className + "|" + p.node.el.childElementCount,
    todo = [],
    roots = new Set();
  for (const p of planes) {
    const root = faceRoot(p.node.el);
    p.cull = root ? GLX.faceOf.get(root) : -1;
    p.dimFace = -1;
    if (!root) continue;
    const m = glxDimMemo.get(p.node.el);
    if (m && m.k === key(p)) {
      if (m.dim) p.dimFace = p.cull;
      continue;
    }
    todo.push([p, root]);
    roots.add(root);
  }
  if (!todo.length) return;
  const dimmed = [...roots].map(glxStyleOf);
  dimmed.forEach(r => {
    r.classList.add("dim");
    r.style.setProperty("--lum", "0");
  });
  const memo = new Map(),
    black = e => {
      let v = memo.get(e);
      if (v == null) memo.set(e, (v = /brightness\(0\)/.test(glxCS(e).filter)));
      return v;
    };
  let partial = 0;
  try {
    for (const [p, root] of todo) {
      const n = p.node;
      let dim = false;
      for (let e = n.el; e; e = e.parentElement) {
        if (black(e)) {
          dim = true;
          break;
        }
        if (e === root) break;
      }
      if (!dim && p.solid && p.solid[3] > 0) {
        const c = glxColor(glxCS(n.el).backgroundColor);
        dim = c[0] + c[1] + c[2] === 0 && p.solid[0] + p.solid[1] + p.solid[2] > 0;
      }
      if (!dim && p.tex && !n.cont && [...n.el.querySelectorAll("*")].some(black)) partial++;
      if (dim) p.dimFace = p.cull;
      glxDimMemo.set(n.el, { k: key(p), dim });
    }
  } finally {
    dimmed.forEach(r => {
      r.classList.remove("dim");
      r.style.removeProperty("--lum");
    });
  }
  if (partial && glxDebug) console.info(`[glx] ${partial} plane(s) only partly dimmed by their face: drawn undimmed`);
}

/* ---------------- geometry: corners, normals, coplanar layering ---------------- */
function glxCorners(p) {
  const F = p.node.F,
    [x0, y0, x1, y1] = p.ext,
    c = p.c || (p.c = [[], [], [], []]),
    put = (q, x, y) => {
      q[0] = F[0] * x + F[4] * y + F[12];
      q[1] = F[1] * x + F[5] * y + F[13];
      q[2] = F[2] * x + F[6] * y + F[14];
    };
  put(c[0], x0, y0);
  put(c[1], x1, y0);
  put(c[2], x1, y1);
  put(c[3], x0, y1);
  // the normal: the plane's x axis × its y axis (the columns of F)
  const nx = F[1] * F[6] - F[2] * F[5],
    ny = F[2] * F[4] - F[0] * F[6],
    nz = F[0] * F[5] - F[1] * F[4],
    len = Math.hypot(nx, ny, nz) || 1;
  p.n = [nx / len, ny / len, nz / len];
  p.o = [F[12], F[13], F[14]];
}
/* Coplanar planes keep their CSS paint order: each gets a layer index (a tiny depth offset on the GPU), the
   smallest above every earlier plane it overlaps. Overlapping coplanar planes form a unit, drawn together, in
   that order, in the transparent pass. Planes are grouped by the plane they lie in; when some come and go, only
   their groups are ranked again (glxRankUpdate). */
function glxRank(S) {
  S.groups = new Map();
  glxRankUpdate(S, S.planes, []);
}
function glxRankUpdate(S, added, removed) {
  const touched = new Set();
  for (const p of removed) {
    const g = S.groups.get(p.gkey);
    if (!g) continue;
    const i = g.planes.indexOf(p);
    if (i >= 0) g.planes.splice(i, 1);
    touched.add(p.gkey);
  }
  for (const p of added) {
    let n = p.n;
    const m = [0, 1, 2].reduce((a, i) => (Math.abs(n[i]) > Math.abs(n[a]) ? i : a), 0);
    if (n[m] < 0) n = n.map(x => -x);
    const d = n[0] * p.o[0] + n[1] * p.o[1] + n[2] * p.o[2];
    p.gkey = n.map(x => Math.round(x * 2000)).join(",") + "|" + Math.round(d * 20);
    p.box = [
      [0, 1, 2].map(i => Math.min(p.c[0][i], p.c[1][i], p.c[2][i], p.c[3][i]) - 0.01),
      [0, 1, 2].map(i => Math.max(p.c[0][i], p.c[1][i], p.c[2][i], p.c[3][i]) + 0.01),
    ];
    (S.groups.get(p.gkey) || S.groups.set(p.gkey, { planes: [], units: [] }).get(p.gkey)).planes.push(p);
    touched.add(p.gkey);
  }
  const hit = (a, b) =>
    a.box[0][0] <= b.box[1][0] &&
    b.box[0][0] <= a.box[1][0] &&
    a.box[0][1] <= b.box[1][1] &&
    b.box[0][1] <= a.box[1][1] &&
    a.box[0][2] <= b.box[1][2] &&
    b.box[0][2] <= a.box[1][2];
  for (const key of touched) {
    const G = S.groups.get(key),
      g = G.planes;
    if (!g.length) {
      S.groups.delete(key);
      continue;
    }
    g.forEach(p => (p.order = p.node.ord + p.layer * 0.001)); // paint order (nodes may have been walked again since)
    g.sort((a, b) => a.order - b.order);
    const up = g.map((_, i) => i),
      find = i => (up[i] === i ? i : (up[i] = find(up[i])));
    for (let i = 0; i < g.length; i++) {
      let r = 0;
      for (let j = 0; j < i; j++)
        if (hit(g[i], g[j])) {
          r = Math.max(r, g[j].rank + 1);
          up[find(i)] = find(j);
        }
      g[i].rank = r;
    }
    const units = new Map();
    g.forEach((p, i) => {
      const u = find(i);
      (units.get(u) || units.set(u, []).get(u)).push(p);
    });
    G.units = [...units.values()].map(planes => {
      const unit = { planes, z: 0 };
      planes.forEach(p => (p.unit = unit));
      return unit;
    });
  }
  S.units = [...S.groups.values()].flatMap(G => G.units);
  return touched;
}
