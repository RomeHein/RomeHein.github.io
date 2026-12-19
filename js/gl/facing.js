/* =====================================================================
   WEBGL · CAMERA-FACING PARTS — cylinder bodies, LED domes, resistors,
   cards… turn to face the camera through CSS formulas of the view
   vector (--vx/--vy/--vz, set by applyQ). Writing those variables and
   reading the transforms back every frame costs the DOM a lot, so here
   the very same formulas, read from the style sheets, are evaluated in
   JS. Checked against the browser once: a part whose formula is not
   understood is still read from the DOM.
   ===================================================================== */
const GLF = { rules: null };
const D2R_ = Math.PI / 180;

/* ---------------- the cascade, for one property of one element ---------------- */
function glfRules() {
  if (GLF.rules) return GLF.rules;
  const out = [],
    add = list => {
      for (const r of list) {
        if (r instanceof CSSMediaRule) {
          if (matchMedia(r.media.mediaText).matches) add(r.cssRules);
        } else if (typeof CSSSupportsRule !== "undefined" && r instanceof CSSSupportsRule) add(r.cssRules);
        else if (r.selectorText) out.push({ sel: r.selectorText, style: r.style, i: out.length });
      }
    };
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === "glx-style") continue;
    try {
      add(sh.cssRules);
    } catch (e) {
      /* cross-origin */
    }
  }
  return (GLF.rules = out);
}
/* specificity of the selectors of a list that match the element (the highest) */
function glfSpecificity(el, list) {
  let best = -1;
  for (const s of glxSplit(list, /,/)) {
    try {
      if (!el.matches(s)) continue;
    } catch (e) {
      continue;
    }
    const ids = (s.match(/#[\w-]+/g) || []).length,
      cls = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)(?!not\(|is\(|where\(|has\()[\w-]+/g) || []).length,
      tags = (s.match(/(^|[\s>+~(])[a-zA-Z][\w-]*/g) || []).length;
    best = Math.max(best, ids * 1e6 + cls * 1e3 + tags);
  }
  return best;
}
/* the rules declaring a property (indexed once) */
function glfDeclaring(prop) {
  const by = GLF.byProp || (GLF.byProp = new Map());
  let list = by.get(prop);
  if (!list) by.set(prop, (list = glfRules().filter(r => r.style.getPropertyValue(prop))));
  return list;
}
/* the specified value of a property on an element (inline style, else the winning rule), as written */
function glfSpecified(el, prop) {
  let win = null;
  for (const r of glfDeclaring(prop)) {
    const v = r.style.getPropertyValue(prop);
    const sp = glfSpecificity(el, r.sel);
    if (sp < 0) continue;
    const imp = r.style.getPropertyPriority(prop) === "important" ? 1 : 0,
      key = [imp, sp, r.i];
    if (
      !win ||
      key[0] > win.key[0] ||
      (key[0] === win.key[0] && (key[1] > win.key[1] || (key[1] === win.key[1] && key[2] > win.key[2])))
    )
      win = { v, key };
  }
  const inl = el.style && el.style.getPropertyValue(prop);
  if (inl && (!win || !win.key[0] || el.style.getPropertyPriority(prop) === "important")) return inl;
  return win ? win.v : null;
}
/* var(--x) replaced by what it stands for: the view vector stays a variable ($vx…), formulas are expanded where
   they are declared, other custom properties are their (fixed) computed value */
function glfExpand(text, el, depth = 0) {
  if (depth > 12) throw new Error("var() too deep");
  return text.replace(/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*))?\)/g, (m, name, fb) => {
    if (/^--v[xyz]$/.test(name)) return "$" + name.slice(2);
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const d = glfSpecified(e, name);
      if (d == null) continue;
      if (/var\(/.test(d)) return "(" + glfExpand(d, e, depth + 1) + ")";
      return getComputedStyle(el).getPropertyValue(name).trim() || d;
    }
    if (fb != null) return glfExpand(fb, el, depth + 1);
    throw new Error("undefined " + name);
  });
}

/* ---------------- CSS math: calc(), trigonometry, units ---------------- */
function glfTokens(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    let m;
    if ((m = /^(\d*\.?\d+(?:e[+-]?\d+)?)(%|[a-z]+)?/i.exec(s.slice(i)))) {
      out.push({ t: "num", v: parseFloat(m[1]), u: (m[2] || "").toLowerCase() });
      i += m[0].length;
    } else if ((m = /^\$v[xyz]/.exec(s.slice(i)))) {
      out.push({ t: "dyn", n: m[0].slice(1) });
      i += m[0].length;
    } else if ((m = /^-?[a-z][\w-]*(?=\()/i.exec(s.slice(i)))) {
      out.push({ t: "fn", n: m[0].toLowerCase() });
      i += m[0].length;
    } else if ("()+-*/,".includes(ch)) {
      out.push({ t: ch });
      i++;
    } else throw new Error("unexpected " + s.slice(i, i + 12));
  }
  return out;
}
/* tokens → closures returning [value, unit]; units: "" number, px, deg, % */
function glfParser(tokens) {
  let i = 0;
  const peek = () => tokens[i],
    eat = t => {
      if (!tokens[i] || tokens[i].t !== t) throw new Error("expected " + t);
      return tokens[i++];
    };
  const unit = (v, u) =>
    u === "rad" ? [v / D2R_, "deg"] : u === "turn" ? [v * 360, "deg"] : u === "grad" ? [v * 0.9, "deg"] : [v, u];
  const ang = x => (x[1] === "deg" ? x[0] * D2R_ : x[0]);
  const FN = {
    calc: a => a[0],
    sin: a => [Math.sin(ang(a[0])), ""],
    cos: a => [Math.cos(ang(a[0])), ""],
    tan: a => [Math.tan(ang(a[0])), ""],
    asin: a => [Math.asin(a[0][0]) / D2R_, "deg"],
    acos: a => [Math.acos(a[0][0]) / D2R_, "deg"],
    atan: a => [Math.atan(a[0][0]) / D2R_, "deg"],
    atan2: a => [Math.atan2(a[0][0], a[1][0]) / D2R_, "deg"],
    sqrt: a => [Math.sqrt(a[0][0]), ""],
    pow: a => [Math.pow(a[0][0], a[1][0]), ""],
    abs: a => [Math.abs(a[0][0]), a[0][1]],
    min: a => a.reduce((m, x) => (x[0] < m[0] ? x : m)),
    max: a => a.reduce((m, x) => (x[0] > m[0] ? x : m)),
    clamp: a => [Math.min(Math.max(a[1][0], a[0][0]), a[2][0]), a[1][1]],
  };
  const sum = () => {
    let a = prod();
    while (peek() && (peek().t === "+" || peek().t === "-")) {
      const op = tokens[i++].t,
        b = prod(),
        x = a;
      a =
        op === "+"
          ? e => ((p, q) => [p[0] + q[0], p[1] || q[1]])(x(e), b(e))
          : e => ((p, q) => [p[0] - q[0], p[1] || q[1]])(x(e), b(e));
    }
    return a;
  };
  const prod = () => {
    let a = unary();
    while (peek() && (peek().t === "*" || peek().t === "/")) {
      const op = tokens[i++].t,
        b = unary(),
        x = a;
      a =
        op === "*"
          ? e => ((p, q) => [p[0] * q[0], p[1] || q[1]])(x(e), b(e))
          : e => ((p, q) => [p[0] / q[0], p[1]])(x(e), b(e));
    }
    return a;
  };
  const unary = () => {
    if (peek() && peek().t === "-") {
      i++;
      const a = unary();
      return e => (p => [-p[0], p[1]])(a(e));
    }
    if (peek() && peek().t === "+") i++;
    return atom();
  };
  const args = () => {
    eat("(");
    const out = [sum()];
    while (peek() && peek().t === ",") {
      i++;
      out.push(sum());
    }
    eat(")");
    return out;
  };
  const atom = () => {
    const t = peek();
    if (!t) throw new Error("unexpected end");
    if (t.t === "num") {
      i++;
      const c = unit(t.v, t.u);
      return () => c;
    }
    if (t.t === "dyn") {
      i++;
      return e => [e[t.n], ""];
    }
    if (t.t === "(") {
      i++;
      const a = sum();
      eat(")");
      return a;
    }
    if (t.t === "fn") {
      i++;
      const f = FN[t.n];
      if (!f) throw new Error("unknown function " + t.n);
      const a = args();
      return e => f(a.map(x => x(e)));
    }
    throw new Error("unexpected " + t.t);
  };
  return { sum, args, peek, eat, next: () => tokens[i++], done: () => i >= tokens.length };
}
/* a transform list → a function of the view vector giving its matrix (w, h: the box, for percentages) */
function glfTransform(text, w, h) {
  const P = glfParser(glfTokens(text)),
    steps = [];
  while (!P.done()) {
    const f = P.next();
    if (f.t !== "fn") throw new Error("transform function expected");
    steps.push([f.n, P.args()]);
  }
  const len = (x, ref) => (x[1] === "%" ? (x[0] * ref) / 100 : x[0]),
    rad = x => (x[1] === "deg" ? x[0] * D2R_ : x[0]);
  // each function as a matrix (column-major), multiplied in order
  const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
    S3 = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
    RX = a => ((c, s) => [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1])(Math.cos(a), Math.sin(a)),
    RY = a => ((c, s) => [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1])(Math.cos(a), Math.sin(a)),
    RZ = a => ((c, s) => [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])(Math.cos(a), Math.sin(a)),
    R3 = (x, y, z, a) => {
      const l = Math.hypot(x, y, z) || 1,
        u = x / l,
        v = y / l,
        w = z / l,
        sc = Math.sin(a / 2) * Math.cos(a / 2),
        sq = Math.sin(a / 2) ** 2;
      return [
        1 - 2 * (v * v + w * w) * sq,
        2 * (u * v * sq + w * sc),
        2 * (u * w * sq - v * sc),
        0,
        2 * (u * v * sq - w * sc),
        1 - 2 * (u * u + w * w) * sq,
        2 * (v * w * sq + u * sc),
        0,
        2 * (u * w * sq + v * sc),
        2 * (v * w * sq - u * sc),
        1 - 2 * (u * u + v * v) * sq,
        0,
        0,
        0,
        0,
        1,
      ];
    };
  const fn = {
    translate: v => T(len(v[0], w), v[1] ? len(v[1], h) : 0, 0),
    translatex: v => T(len(v[0], w), 0, 0),
    translatey: v => T(0, len(v[0], h), 0),
    translatez: v => T(0, 0, v[0][0]),
    translate3d: v => T(len(v[0], w), len(v[1], h), v[2][0]),
    rotate: v => RZ(rad(v[0])),
    rotatez: v => RZ(rad(v[0])),
    rotatex: v => RX(rad(v[0])),
    rotatey: v => RY(rad(v[0])),
    rotate3d: v => R3(v[0][0], v[1][0], v[2][0], rad(v[3])),
    scale: v => S3(v[0][0], (v[1] || v[0])[0], 1),
    scalex: v => S3(v[0][0], 1, 1),
    scaley: v => S3(1, v[0][0], 1),
    scalez: v => S3(1, 1, v[0][0]),
    scale3d: v => S3(v[0][0], v[1][0], v[2][0]),
    skewx: v => [1, 0, 0, 0, Math.tan(rad(v[0])), 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    skewy: v => [1, Math.tan(rad(v[0])), 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  };
  for (const [n] of steps) if (!fn[n]) throw new Error("transform " + n);
  const tmp = new Float64Array(16);
  return e => {
    let M = m4();
    for (const [n, a] of steps) {
      tmp.set(fn[n](a.map(x => x(e))));
      M = m4mul(M, tmp);
    }
    return M;
  };
}
/* the angle of a linear-gradient() written in a background, as a function of the view vector (degrees) */
function glfGradient(text) {
  const m = /linear-gradient\(/.exec(text);
  if (!m) throw new Error("no linear-gradient");
  // the first argument only: everything up to the first top-level comma
  let depth = 0,
    end = -1;
  const body = text.slice(m.index + m[0].length);
  for (let k = 0; k < body.length; k++) {
    if (body[k] === "(") depth++;
    else if (body[k] === ")") depth--;
    else if (body[k] === "," && !depth) {
      end = k;
      break;
    }
  }
  const first = glfParser(glfTokens(body.slice(0, end)));
  const f = first.sum();
  if (!first.done()) throw new Error("gradient angle");
  return e => {
    const a = f(e);
    return a[1] === "deg" ? a[0] : a[0] / D2R_;
  };
}

/* ---------------- per node ---------------- */
/* A camera-facing node gets its formula compiled (n.face(v) → its transform matrix), checked against the
   browser for the view vector the DOM holds now. Its group: the billboard group whose element sets its --vx… */
function glfPrepare(n) {
  n.face = n.faceGrad = null;
  let bb = null;
  for (let e = n.el; e && e !== GLX.rig; e = e.parentElement)
    if (GLX.bb.has(e)) {
      bb = e;
      break;
    }
  if (!bb) return void (n.bbEl = null);
  n.bbEl = bb;
  n.origin = n.cs.transformOrigin.split(" ").map(parseFloat);
  n.bbGroup = BB.findIndex(g => g.els.includes(bb));
  const cs = getComputedStyle(bb),
    v = {
      vx: parseFloat(cs.getPropertyValue("--vx")),
      vy: parseFloat(cs.getPropertyValue("--vy")),
      vz: parseFloat(cs.getPropertyValue("--vz")),
    };
  if ([v.vx, v.vy, v.vz].some(isNaN)) return;
  const close = (A, B) => A.every((x, i) => Math.abs(x - B[i]) < 2e-3);
  try {
    if (n.dyn) {
      const spec = glfSpecified(n.el, "transform");
      if (spec) {
        const f = glfTransform(glfExpand(spec, n.el), n.size[0], n.size[1]);
        if (close(f(v), new DOMMatrix(n.cs.transform).toFloat64Array())) n.face = f;
      }
    }
    if (n.dynGrad) {
      const spec = glfSpecified(n.el, "background-image") || glfSpecified(n.el, "background");
      if (spec) {
        const f = glfGradient(glfExpand(spec, n.el));
        if (Math.abs(f(v) - glxGradAngle(n.cs.backgroundImage) / D2R_) < 0.05) n.faceGrad = f;
      }
    }
  } catch (e) {
    if (glxDebug) console.info("[glx] camera-facing formula not understood, read from the DOM:", n.el, e.message);
  }
}
/* its local matrix for a view vector: the box's offset, origin, the formula's transform */
function glfLocal(n, v) {
  const o = n.origin,
    oz = o[2] || 0,
    M = n.face(v),
    L = n.L && n.L.length === 16 && n.L !== n.F ? n.L : new Float64Array(16);
  // translate(pos + origin) · M · translate(−origin)
  L.set(M);
  for (let r = 0; r < 4; r++) L[12 + r] = -(M[r] * o[0] + M[4 + r] * o[1] + M[8 + r] * oz) + M[12 + r];
  L[12] += n.pos[0] + o[0];
  L[13] += n.pos[1] + o[1];
  L[14] += oz;
  return L;
}
