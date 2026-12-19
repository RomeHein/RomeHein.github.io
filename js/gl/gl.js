/* =====================================================================
   WEBGL · BOOT & SYNC — opt-in for now: add ?gl=1 to the address. Once
   the intro has powered the board up, the cube's DOM is captured,
   rasterised and drawn with WebGL2; the DOM cube stays in the page, laid
   out but hidden, and its changes are mirrored: classes, styles or text
   that change a plane's pixels get it redrawn, parts that move just move.
   No WebGL2, or anything failing, and the DOM renderer simply carries on.
   ===================================================================== */
const GLX_SYNC = {
  classes: new Map(), // class name → elements it came to or went from, in the current batch of DOM changes
  restyle: new Set(), // nodes whose planes are rebuilt and redrawn
  light: new Set(), // nodes whose sides' light angle (--b − --R) and matrix are read again
  walk: new Set(), // containers whose children may have come or gone
  geo: new Set(), // nodes that moved (with everything under them)
  prop: new Set(), // nodes whose opacity / visibility changed
  vars: new Set(), // custom properties of the root that changed (--accent…)
  all: false, // everything again: the cube's structure changed
  busy: false,
  raf: 0,
  last: 0, // when the last batch of pixels was done
  rest: 0, // not before this: pixels take a third of the time at most
};
/* what the orientation code and the animations change, that WebGL handles by itself or that shows nothing */
const GLX_IGNORE = {
  classes: new Set(["frozen", "rolling", "intro"]), // animations paused during rolls
  faceClasses: new Set(["off", "dim"]), // culling and dimming of the faces
  faceProps: new Set(["--lum", "--lx", "--ly"]),
  bbProps: new Set(["--vx", "--vy", "--vz"]),
  rootVars: new Set(["--wave"]), // the pulses' colour: they only show while animated
  strokes: ".pulse, .fx-pulse, .ai-flow, .bgc-pulse", // traces animated along their stroke
};
/* ?gl=debug: says why the scene is captured again, and what updates cost */
const glxDebug = new URLSearchParams(location.search).get("gl") === "debug";
const glxAll = why => {
  if (!GLX_SYNC.all && glxDebug) console.info("[glx] recapture:", why);
  GLX_SYNC.all = true;
};

/* ---------------- boot ---------------- */
function glxWanted() {
  const v = new URLSearchParams(location.search).get("gl");
  return v !== null && v !== "0" && v !== "off";
}
function glxBoot() {
  if (!glxWanted()) return;
  const probe = document.createElement("canvas").getContext("webgl2");
  if (!probe) return console.info("[glx] no WebGL2: the DOM renderer draws the cube");
  const lose = probe.getExtension("WEBGL_lose_context");
  if (lose) lose.loseContext();
  const go = () =>
    glxStart().catch(e => {
      console.warn("[glx] WebGL renderer off, the DOM renderer draws the cube:", e);
      glxStop();
    });
  // after the intro: the board is powered up, its state settled
  if (!document.body.classList.contains("intro")) return setTimeout(go, 0);
  const mo = new MutationObserver(() => {
    if (document.body.classList.contains("intro")) return;
    mo.disconnect();
    setTimeout(go, 0);
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
}
function glxStyle() {
  if (document.getElementById("glx-style")) return;
  const st = document.createElement("style");
  st.id = "glx-style";
  st.textContent = `
html.glx-measure [data-glx-p], html.glx-measure [data-glx-c] { transform: none !important; translate: none !important; rotate: none !important; scale: none !important; }
html.glx-capture .cube-cam, html.glx-capture .cube-cam *, html.glx-capture .cube-cam *::before, html.glx-capture .cube-cam *::after { transition: none !important; }
html.glx-on .cube-fade { opacity: 0; }
.glx-canvas { position: absolute; z-index: 3; pointer-events: none; }
${GLA_SANDBOX}`;
  document.head.appendChild(st);
}
/* raster scale: texture pixels per CSS pixel of the world (its scale × the device's pixel ratio) */
function glxScale() {
  const s = document.getElementById("world").getBoundingClientRect().width / 1440 || 1;
  return Math.min(3, Math.max(1, s * (window.devicePixelRatio || 1)));
}
async function glxStart() {
  const t0 = performance.now();
  glxStyle();
  if (document.fonts) await document.fonts.ready;
  glxRoles();
  // the faces' titles are fitted when a face shows (cull): with WebGL every face stays laid out, fit them all now
  const undo = glxCanonical();
  GLX.root.querySelectorAll(".fc-title").forEach(el => fitText(el, 26, 14));
  undo();
  await glaLoadCSS();
  glxIndexRules();
  GLX.k = glxScale();
  const S = (GLX.S = glxCapture()), // its nodes map the DOM changes noted while the textures are drawn
    t1 = performance.now();
  const cv = document.createElement("canvas");
  cv.className = "glx-canvas";
  cv.setAttribute("aria-hidden", "true");
  glrInit(cv);
  cv.addEventListener("webglcontextlost", e => {
    e.preventDefault();
    console.warn("[glx] WebGL context lost: back to the DOM renderer");
    glxStop();
  });
  glxObserve(); // DOM changes from now on are replayed once the textures are ready
  await glaRasterAll(S);
  const t2 = performance.now();
  glrBuild(S);
  // switch over: the canvas takes the DOM cube's place (same stacking, same fade at the bottom)
  document.querySelector(".cube-fade").after(cv);
  GLX.canvas = cv;
  GLX.undo = glxCanonical(); // from now on WebGL culls and dims: the DOM cube stays laid out, undimmed
  GLX.u = {
    rot: new Float32Array(16),
    light: new Float32Array(10),
    lum: new Float32Array(6),
    shade: new Float32Array(12),
    cull: new Float32Array(6),
    cam: [0, 0],
  };
  glxSwap(S);
  GLX.on = true;
  document.documentElement.classList.add("glx-on");
  glxResize();
  applyQ(Q);
  addEventListener("resize", glxOnResize);
  glxWatchDpr();
  requestAnimationFrame(glxTick);
  console.info(
    `[glx] WebGL renderer on: ${S.planes.length} planes (${S.planes.filter(p => p.tex).length} textured, ${S.atlas.pages.length} atlas page(s) at ×${S.k.toFixed(2)}),` +
      ` capture ${(t1 - t0).toFixed(0)} ms, raster ${(t2 - t1).toFixed(0)} ms`,
  );
  glxSyncSoon();
}
/* back to the DOM renderer */
function glxStop() {
  const was = GLX.on;
  GLX.on = false;
  document.documentElement.classList.remove("glx-on");
  removeEventListener("resize", glxOnResize);
  if (GLX.mo) GLX.mo.disconnect();
  if (GLX.canvas) GLX.canvas.remove();
  GLX.canvas = null;
  if (GLX.undo) GLX.undo();
  GLX.undo = null;
  document.querySelectorAll("[data-glx-p],[data-glx-c],[data-glx-lit],[data-glx-dg]").forEach(e => {
    for (const a of ["data-glx-p", "data-glx-c", "data-glx-lit", "data-glx-dg"]) e.removeAttribute(a);
  });
  if (was && typeof applyQ === "function") {
    for (const k in cullState) delete cullState[k];
    applyQ(Q);
  }
}
function glxSwap(S) {
  const old = GLX.S;
  S.dyn = S.order.filter(n => n.dyn || n.dynGrad);
  S.dyn.forEach(n => n.bbEl === undefined && glfPrepare(n));
  S.gradPlanes = S.planes.filter(p => p.grad >= 0);
  GLX.S = S;
  if (old && old !== S) glrFree(old);
  if (GLX.on && S.radius > (GLX.reach || 0)) glxResize(); // parts reaching further: a larger canvas
}

/* ---------------- each frame ---------------- */
/* applyQ hands over what it computed (the CSS cascade it would have fed is skipped): the rig's rotation, the
   light, each face's luminance and shades; culling comes from cullState */
function glxOrient(rig, cam, lig, lums, shades) {
  const S = GLX.S,
    u = GLX.u;
  if (!S || !u) return;
  u.rot.set(new DOMMatrix(rig).toFloat32Array());
  [
    [lig[0], lig[2]],
    [lig[0], lig[1]],
    [-lig[2], lig[1]],
    [-lig[0], lig[1]],
    [lig[2], lig[1]],
  ].forEach(([x, y], i) => {
    u.light[2 * i] = x;
    u.light[2 * i + 1] = y;
  });
  GLX_FACES.forEach((k, i) => {
    u.lum[i] = lums[k] < 0.985 ? lums[k] : 1; // the DOM only dims a face below that
    u.shade[2 * i] = shades[k][0];
    u.shade[2 * i + 1] = shades[k][1];
    u.cull[i] = cullState[k] ? 1 : 0;
  });
  glxDyn(
    S,
    BB.map(g => g.map(cam).map(x => +x.toFixed(3))),
  ); // the view vector as the DOM rounds it
  glxDraw();
}
/* camera-facing parts, for each billboard group's view vector: their formulas evaluated in JS (facing.js); the
   few not understood are read from the DOM, their variables written first */
function glxDyn(S, vs) {
  const moved = [],
    viaDom = [];
  for (const n of S.dyn) {
    if (!n.dyn || !n.el.isConnected || !n.pos) continue; // (a turning gradient alone: below)
    if (!n.face) {
      viaDom.push(n);
      continue;
    }
    const v = vs[n.bbGroup],
      key = v.join();
    if (n.faceKey === key) continue;
    n.faceKey = key;
    n.L = glfLocal(n, { vx: v[0], vy: v[1], vz: v[2] });
    glxMove(n, moved);
  }
  if (viaDom.length || S.gradPlanes.some(p => !p.node.faceGrad)) {
    const done = new Set();
    for (const n of [...viaDom, ...S.gradPlanes.map(p => p.node)]) {
      if (!n.bbEl || done.has(n.bbEl)) continue;
      done.add(n.bbEl);
      const v = vs[n.bbGroup];
      ["--vx", "--vy", "--vz"].forEach((p, i) => n.bbEl.style.setProperty(p, v[i]));
    }
    for (const n of viaDom) {
      if (n.cs.transform === n.tr) continue;
      glxLocal(n);
      glxMove(n, moved);
    }
  }
  for (const p of S.gradPlanes) {
    const n = p.node,
      v = vs[n.bbGroup],
      a = n.faceGrad && v ? n.faceGrad({ vx: v[0], vy: v[1], vz: v[2] }) * D2R : glxGradAngle(n.cs.backgroundImage);
    if (a !== p.angle) {
      p.angle = a;
      moved.push(p);
    }
  }
  glrUpdate(S, moved);
}
function glxDraw() {
  if (!GLX.on || !GLX.S || !GLX.S.gpu) return;
  const t = GLX.root.style.transform;
  if (t) {
    const m = new DOMMatrix(t);
    GLX.u.cam = [m.e, m.f];
  } else GLX.u.cam = [0, 0];
  glrDraw(GLX.S, GLX.u);
}
let glxDrawRaf = 0;
function glxRequest() {
  if (!glxDrawRaf)
    glxDrawRaf = requestAnimationFrame(() => {
      glxDrawRaf = 0;
      glxDraw();
    });
}
/* whether a node's face is turned away (culled) right now */
function glxCulled(n) {
  if (n.cf === undefined) {
    n.cf = -1;
    for (let e = n.el; e && e !== GLX.rig; e = e.parentElement)
      if (GLX.faceOf.has(e)) {
        n.cf = GLX.faceOf.get(e);
        break;
      }
  }
  return n.cf >= 0 && GLX.u.cull[n.cf] > 0.5;
}
/* CSS transitions and animations that move parts (or fade them) run in the hidden DOM: follow them */
function glxTick() {
  if (!GLX.on) return;
  requestAnimationFrame(glxTick);
  const S = GLX.S;
  if (!S || !document.getAnimations) return;
  const moved = [],
    faded = [];
  for (const a of document.getAnimations()) {
    if (a.playState !== "running" || !a.effect || a.effect.pseudoElement) continue;
    const n = S.nodes.get(a.effect.target);
    if (!n || glxCulled(n)) continue; // on a face turned away: nothing to see
    if (!a._glx) {
      const props = a.transitionProperty
        ? [a.transitionProperty]
        : a.effect.getKeyframes().flatMap(f => Object.keys(f));
      a._glx = {
        geo: props.some(p => /^(transform|translate|rotate|scale|all)$/.test(p)),
        op: props.some(p => /^(opacity|all)$/.test(p)),
      };
    }
    if (a._glx.geo && n.cs.transform !== n.tr) {
      glxLocal(n);
      glxMove(n, moved);
    }
    if (a._glx.op) faded.push(n);
  }
  if (faded.length) glxProps(S, faded);
  if (moved.length) {
    glrUpdate(S, moved);
    glxRequest();
  }
}

/* ---------------- size ---------------- */
let glxResizeT = 0;
function glxOnResize() {
  requestAnimationFrame(glxResize); // after main.js has refitted the world
}
/* the window moved to a screen of another pixel density */
function glxWatchDpr() {
  const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
  mq.addEventListener("change", function again() {
    mq.removeEventListener("change", again);
    if (!GLX.on) return;
    glxOnResize();
    glxWatchDpr();
  });
}
function glxResize() {
  const S = GLX.S;
  if (!GLX.on || !S) return;
  const s = document.getElementById("world").getBoundingClientRect().width / 1440 || 1,
    dpr = window.devicePixelRatio || 1;
  // the canvas covers what the cube can reach, inside the world (the DOM cube is masked to it too)
  const R = S.radius * 1.1 + 20,
    [cx, cy] = S.cam;
  const x0 = Math.max(0, Math.floor(cx - R)),
    y0 = Math.max(0, Math.floor(cy - R)),
    x1 = Math.min(1440, Math.ceil(cx + R)),
    y1 = Math.min(900, Math.ceil(cy + R));
  GLR.view = new Float32Array([x0, y0, x1 - x0, y1 - y0]);
  GLX.reach = S.radius;
  const cv = GLX.canvas,
    fade = getComputedStyle(document.querySelector(".cube-fade")),
    mask = [fade.maskImage, fade.webkitMaskImage].find(v => v && v !== "none") || "none";
  Object.assign(cv.style, { left: x0 + "px", top: y0 + "px", width: x1 - x0 + "px", height: y1 - y0 + "px" });
  for (const pre of ["mask", "webkitMask"]) {
    cv.style[pre + "Image"] = mask;
    cv.style[pre + "Size"] = "1440px 900px";
    cv.style[pre + "Repeat"] = "no-repeat";
    cv.style[pre + "Position"] = `${-x0}px ${-y0}px`;
  }
  // drawing buffer: the screen's pixels, up to ~8 million (multisampled, they add up)
  const px = s * dpr,
    cap = Math.min(1, Math.sqrt(8e6 / ((x1 - x0) * (y1 - y0) * px * px)));
  glrResize(Math.round((x1 - x0) * px * cap), Math.round((y1 - y0) * px * cap));
  glxDraw();
  // textures: drawn again when magnified (they would blur), or when much smaller than needed (memory)
  clearTimeout(glxResizeT);
  const r = glxScale() / S.k;
  if (r > 1.1 || r < 0.6)
    glxResizeT = setTimeout(() => {
      glxAll("raster scale");
      glxSyncSoon();
    }, 400);
}

/* ---------------- mirroring the DOM's changes ---------------- */
/* The DOM cube keeps living (the app writes to it as before); its changes are mirrored, each at its cost: a
   part that moves only gets its matrix read again, a fading one its opacity; a plane whose look changed is
   drawn again; a container whose children came or went is walked again. What a class changes is found in the
   style sheets: the rules that name it, the elements they select, and what they declare. */
function glxObserve() {
  GLX.mo = new MutationObserver(recs => {
    for (const r of recs) glxNote(r);
    glxClassFlush();
    glxSyncSoon();
  });
  GLX.mo.observe(GLX.root, {
    subtree: true,
    attributes: true,
    attributeOldValue: true,
    characterData: true,
    childList: true,
  });
  const around = [
    document.documentElement,
    document.body,
    document.getElementById("world"),
    document.querySelector(".cube-fade"),
  ];
  around.forEach(e =>
    GLX.mo.observe(e, { attributes: true, attributeOldValue: true, attributeFilter: ["class", "style"] }),
  );
}
const glxDecl = s => {
  const m = new Map();
  (s || "").split(";").forEach(d => {
    const i = d.indexOf(":");
    if (i > 0) m.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
  });
  return m;
};
/* properties whose inline value differs between two style attributes */
function glxStyleDiff(a, b) {
  const A = glxDecl(a),
    B = glxDecl(b),
    out = [];
  for (const [k, v] of A) if (B.get(k) !== v) out.push(k);
  for (const k of B.keys()) if (!A.has(k)) out.push(k);
  return out;
}
const glxClassDiff = (a, b) => {
  const A = new Set((a || "").split(/\s+/).filter(Boolean)),
    B = new Set((b || "").split(/\s+/).filter(Boolean));
  return [...A].filter(c => !B.has(c)).concat([...B].filter(c => !A.has(c)));
};
/* the node whose plane draws an element: the nearest one up the tree */
function glxOwner(el) {
  const S = GLX.S;
  for (let e = el; e && e !== GLX.rig; e = e.parentNode) {
    const n = S && S.nodes.get(e);
    if (n) return n;
  }
  return null;
}
const glxSubtree = (n, out = []) => (out.push(n), n.kids.forEach(k => glxSubtree(k, out)), out);
/* what a set of properties changes: inherited ones reach the whole subtree, custom ones whoever uses them */
const GLX_INHERITED =
  /^(color|font|font-.*|letter-spacing|line-height|text-(?!decoration|overflow|box).*|white-space.*|word-.*|overflow-wrap|direction|writing-mode|quotes|list-style.*|cursor|fill.*|stroke.*|paint-order|-webkit-text-.*|tab-size|hyphens|image-rendering|caret-color)$/;
function glxKinds(props) {
  const k = { vars: [], deep: false, geo: false, op: false, vis: false, walk: false, paint: false, light: false };
  for (const p of props) {
    if (p === "--R" || p === "--b")
      k.light = true; // a part's rotation in its face: its sides' light, its camera-facing parts
    else if (p.startsWith("--")) k.vars.push(p);
    else if (/^(transform|translate|rotate|scale|transform-origin|perspective(-origin)?)$/.test(p)) k.geo = true;
    else if (p === "opacity") k.op = true;
    else if (p === "visibility") k.vis = true;
    else if (/^(display|transform-style|content-visibility)$/.test(p)) k.walk = true;
    else if (/^transition/.test(p)) continue;
    else if (GLX_INHERITED.test(p)) k.deep = true;
    else k.paint = true;
  }
  return k;
}
/* an element whose style changes as `k` says: what is done for it */
function glxAffect(el, k) {
  const S = GLX.S,
    n = S.nodes.get(el),
    o = n || glxOwner(el);
  if (!o) return;
  if (!n) {
    // inside a flat plane (or not drawn yet: a container walks its children again)
    if (k.walk && o.cont && el.parentNode === o.el) GLX_SYNC.walk.add(o);
    else GLX_SYNC.restyle.add(o);
    return;
  }
  if (k.paint || k.walk) GLX_SYNC.restyle.add(n);
  if (k.geo) GLX_SYNC.geo.add(n);
  if (k.op || k.vis) GLX_SYNC.prop.add(n);
  if (k.walk) {
    if (n.parent) GLX_SYNC.walk.add(n.parent);
    else glxAll("a top box's display");
    if (n.cont) GLX_SYNC.walk.add(n);
  }
  if (k.deep) glxSubtree(n).forEach(m => GLX_SYNC.restyle.add(m));
  if (k.vars.length) glxVarUsers(k.vars, el).forEach(m => GLX_SYNC.restyle.add(m));
  if (k.light) glxSubtree(n).forEach(m => GLX_SYNC.light.add(m));
}
/* style rules by the class names their selectors use, with what they declare */
function glxIndexRules() {
  const by = new Map(),
    add = list => {
      for (const r of list) {
        if (r instanceof CSSMediaRule) {
          if (matchMedia(r.media.mediaText).matches) add(r.cssRules);
        } else if (typeof CSSSupportsRule !== "undefined" && r instanceof CSSSupportsRule) add(r.cssRules);
        else if (r.selectorText) {
          const props = [];
          for (let i = 0; i < r.style.length; i++) props.push(r.style[i]);
          const rule = { sel: r.selectorText, kinds: glxKinds(props), stripped: new Map() };
          for (const m of new Set([...r.selectorText.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(x => x[1])))
            (by.get(m) || by.set(m, []).get(m)).push(rule);
        }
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
  GLX.rules = by;
}
/* A rule's selectors, as far as a class change on an element may concern them: for each selector naming the
   class, the compound naming it must match the element once the class is taken out (".side.on .fcontent" does
   not concern a LED getting "on"); the selector loosened the same way gives the elements it may select. */
const glxSplit = (s, seps) => {
  const out = [];
  let depth = 0,
    cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (!depth && seps.test(ch)) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
function glxLoosen(sel, cls) {
  const esc = cls.replace(/[-]/g, "\\-");
  return sel
    .replace(new RegExp(`:not\\([^()]*\\.${esc}(?![\\w-])[^()]*\\)`, "g"), "")
    .replace(new RegExp(`\\.${esc}(?![\\w-])`, "g"), ":is(*)")
    .replace(/::?(before|after|marker|placeholder|selection|first-line|first-letter)\b/g, "");
}
function glxStrip(rule, cls) {
  let s = rule.stripped.get(cls);
  if (s === undefined) {
    const has = new RegExp(`\\.${cls.replace(/[-]/g, "\\-")}(?![\\w-])`);
    s = glxSplit(rule.sel, /,/)
      .filter(cx => has.test(cx))
      .map(cx => ({
        at: glxSplit(cx, /[\s>+~]/)
          .filter(c => has.test(c))
          .map(c => glxLoosen(c, cls) || "*"),
        all: glxLoosen(cx, cls),
      }));
    for (const x of s)
      try {
        GLX.root.querySelector(x.all);
        x.at.forEach(c => document.documentElement.matches(c));
      } catch (e) {
        x.all = null;
      }
    rule.stripped.set(cls, s);
  }
  return s;
}
/* a class came or went on an element: noted, then handled for a whole batch of DOM changes at once (glxClassFlush) */
function glxClassChange(el, classes) {
  for (const c of classes) (GLX_SYNC.classes.get(c) || GLX_SYNC.classes.set(c, new Set()).get(c)).add(el);
  // the element's own pixels, if it lies inside a plane (attribute selectors, :has()…)
  if (!GLX.S.nodes.has(el) && GLX.root.contains(el)) {
    const o = glxOwner(el);
    if (o) GLX_SYNC.restyle.add(o);
  }
}
/* for each class that changed: every rule naming it, if one of the elements matches the compound naming it, affects
   every element it may select, by what it declares (one query per rule, however many elements changed) */
function glxClassFlush() {
  for (const [c, els] of GLX_SYNC.classes)
    for (const rule of GLX.rules.get(c) || [])
      for (const x of glxStrip(rule, c)) {
        if (!x.all) {
          // a selector that cannot be loosened: everything under the elements
          els.forEach(el => glxAffect(el, { ...rule.kinds, deep: true }));
          continue;
        }
        let any = false;
        for (const el of els) if (x.at.some(cmp => el.matches(cmp))) any = true;
        if (!any) continue;
        GLX.root.querySelectorAll(x.all).forEach(h => glxAffect(h, rule.kinds));
        els.forEach(el => GLX.root.contains(el) && el.matches(x.all) && glxAffect(el, rule.kinds));
      }
  GLX_SYNC.classes.clear();
}
function glxNote(r) {
  const S = GLX.S,
    t = r.target,
    name = r.attributeName;
  if (!S || (name && name.startsWith("data-glx"))) return;
  // the boxes around the cube
  if (
    t === document.documentElement ||
    t === document.body ||
    t.id === "world" ||
    (t.classList && t.classList.contains("cube-fade"))
  ) {
    if (name === "class") {
      const ch = glxClassDiff(r.oldValue, t.getAttribute("class")).filter(
        c => !GLX_IGNORE.classes.has(c) && !c.startsWith("glx-"),
      );
      if (ch.length) glxClassChange(t, ch);
    } else if (name === "style" && t === document.documentElement)
      glxStyleDiff(r.oldValue, t.getAttribute("style")).forEach(
        p => p.startsWith("--") && !GLX_IGNORE.rootVars.has(p) && GLX_SYNC.vars.add(p),
      );
    return; // the world's own style: its fit to the window (glxResize)
  }
  if (t === GLX.rig) {
    if (r.type === "childList") glxAll("rig children");
    return; // its transform: the orientation
  }
  if (t === GLX.root) {
    if (r.type === "childList") glxAll("cube-cam children");
    else if (name === "style") glxRequest(); // a translation (the intro)
    return;
  }
  const n = S.nodes.get(t);
  if (r.type === "childList") {
    if (n && n.cont) GLX_SYNC.walk.add(n);
    else {
      const o = n || glxOwner(t);
      if (o) GLX_SYNC.restyle.add(o);
    }
    return;
  }
  if (r.type === "characterData") {
    const o = glxOwner(t.parentNode);
    if (o) GLX_SYNC.restyle.add(o);
    return;
  }
  if (name === "class") {
    let ch = glxClassDiff(r.oldValue, t.getAttribute("class")).filter(c => !GLX_IGNORE.classes.has(c));
    if (GLX.faceOf.has(t)) ch = ch.filter(c => !GLX_IGNORE.faceClasses.has(c));
    if (ch.length) glxClassChange(t, ch);
    return;
  }
  if (name === "style") {
    let ch = glxStyleDiff(r.oldValue, t.getAttribute("style"));
    if (GLX.faceOf.has(t)) ch = ch.filter(p => !GLX_IGNORE.faceProps.has(p));
    if (GLX.bb.has(t)) ch = ch.filter(p => !GLX_IGNORE.bbProps.has(p));
    if (GLX.shadeOf.has(t)) ch = ch.filter(p => p !== "opacity");
    if (t.matches && t.matches(GLX_IGNORE.strokes)) ch = ch.filter(p => !/^(stroke|stroke-dash|opacity)/.test(p));
    if (!ch.length) return;
    const k = glxKinds(ch);
    // positions and sizes are layout: the plane is measured (and redrawn) again
    if (ch.some(p => /^(left|top|right|bottom|inset|width|height|margin.*|padding.*)$/.test(p))) k.paint = true;
    return glxAffect(t, k);
  }
  // any other attribute (path data, a link, data-…): the plane that draws it
  const o = n || glxOwner(t);
  if (o) GLX_SYNC.restyle.add(o);
}
/* an element's plane, drawn again (an animation it showed is over) */
function glxRedraw(el) {
  const o = GLX.on && glxOwner(el);
  if (!o) return;
  GLX_SYNC.restyle.add(o);
  glxSyncSoon();
}
function glxSyncSoon() {
  if (!GLX_SYNC.raf) GLX_SYNC.raf = requestAnimationFrame(glxSync);
}
const glxLive = (S, n) => S.nodes.get(n.el) === n && n.el.isConnected;
const GLX_RESTYLE_SLICE = 120, // nodes redrawn per batch at most…
  GLX_RESTYLE_PIXELS = 1.2e6; // …and texture pixels
async function glxSync() {
  GLX_SYNC.raf = 0;
  const S = GLX.S;
  if (!S || !GLX.on || GLX_SYNC.busy) return;
  if (GLX_SYNC.all) return glxBusy(glxRecapture);
  if (GLX_SYNC.vars.size) {
    glxVarUsers([...GLX_SYNC.vars]).forEach(n => GLX_SYNC.restyle.add(n));
    GLX_SYNC.vars.clear();
  }
  // children that came or went: now (the old planes go, the new ones are drawn below)
  if (GLX_SYNC.walk.size) {
    const walk = [...GLX_SYNC.walk].filter(n => glxLive(S, n));
    GLX_SYNC.walk.clear();
    glxRewalk(S, walk);
  }
  if (GLX_SYNC.geo.size) {
    const moved = [],
      geo = [...GLX_SYNC.geo].filter(n => glxLive(S, n));
    GLX_SYNC.geo.clear();
    for (const n of geo) {
      glxLocal(n);
      glxMove(n, moved);
    }
    glrUpdate(S, moved);
  }
  if (GLX_SYNC.light.size) {
    const lit = [],
      nodes = [...GLX_SYNC.light].filter(n => glxLive(S, n));
    GLX_SYNC.light.clear();
    for (const n of nodes) {
      glxLocal(n);
      if (n.parent && n.parent.F) glxFull(n);
      for (const p of n.planes)
        if (p.after) {
          p.d = glxAngle(n.cs.getPropertyValue("--b")) - glxAngle(n.cs.getPropertyValue("--R"));
          glxCorners(p);
          lit.push(p);
        }
    }
    const moved = [];
    nodes.forEach(n => glxMove(n, moved));
    glrUpdate(S, lit.concat(moved));
  }
  if (GLX_SYNC.prop.size) {
    const prop = [...GLX_SYNC.prop].filter(n => glxLive(S, n));
    GLX_SYNC.prop.clear();
    glxProps(S, prop);
  }
  glxDraw();
  // pixels: not while the cube rolls (that would cost frames), one batch at a time, 100 ms apart at least
  if (GLX_SYNC.restyle.size) {
    if (typeof ROLL !== "undefined" && ROLL.active) return setTimeout(glxSyncSoon, 120);
    // at most a third of the time redrawing pixels: after a batch, twice its length of rest (100 ms at least,
    // to let quick successions of changes add up)
    const now = performance.now(),
      wait = Math.max(GLX_SYNC.last + (GLX_SYNC.sliced ? 0 : 100), GLX_SYNC.rest) - now;
    if (wait > 0) return setTimeout(glxSyncSoon, wait);
    // a plane redrawn less than 400 ms ago waits (a JS-driven animation would redraw it every frame): one-off
    // changes show at once, running ones a few times a second, and their end state always
    const nodes = [],
      later = [];
    for (const n of GLX_SYNC.restyle) if (glxLive(S, n)) (now - (n.drawn || 0) < 400 ? later : nodes).push(n);
    nodes.sort((a, b) => a.ord - b.ord); // parents before their children, so a slice never waits on a later one
    // a big change (a face's machinery coming up, every face lit again) goes in slices a frame apart, by the
    // pixels they draw, so that no frame waits long
    let px = 0,
      cut = nodes.length;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      px += n.cont ? 0 : (n.size ? n.size[0] * n.size[1] : 0) * S.k * S.k;
      if (i >= GLX_RESTYLE_SLICE || (i > 0 && px > GLX_RESTYLE_PIXELS)) {
        cut = i;
        break;
      }
    }
    later.push(...nodes.splice(cut));
    GLX_SYNC.restyle = new Set(later);
    if (later.length) setTimeout(glxSyncSoon, nodes.length ? 0 : 400);
    if (!nodes.length) return;
    nodes.forEach(n => (n.drawn = now));
    GLX_SYNC.sliced = GLX_SYNC.restyle.size > 0;
    const t0 = performance.now();
    await glxBusy(() => glxRestyle(S, nodes));
    GLX_SYNC.last = performance.now();
    GLX_SYNC.rest = GLX_SYNC.last + 2 * (GLX_SYNC.last - t0);
  }
}
async function glxBusy(fn) {
  GLX_SYNC.busy = true;
  try {
    await fn();
  } catch (e) {
    if (fn === glxRecapture) {
      console.warn("[glx] WebGL renderer off, the DOM renderer draws the cube:", e);
      return glxStop();
    }
    console.warn("[glx] update failed, everything is redrawn:", e);
    glxAll("failed update");
  } finally {
    GLX_SYNC.busy = false;
  }
  if (
    GLX_SYNC.all ||
    GLX_SYNC.restyle.size ||
    GLX_SYNC.light.size ||
    GLX_SYNC.walk.size ||
    GLX_SYNC.geo.size ||
    GLX_SYNC.prop.size ||
    GLX_SYNC.vars.size
  )
    glxSyncSoon();
}
/* opacity / visibility, read again (visibility is inherited: the subtree too) */
function glxProps(S, nodes) {
  const touched = [],
    seen = new Set();
  let regroup = false;
  const visit = n => {
    if (seen.has(n)) return;
    seen.add(n);
    const op = parseFloat(n.cs.opacity),
      vis = n.cs.visibility !== "hidden";
    // opacity under 1 flattens a preserve-3d box (and back): its parent walks it again, as the other kind
    if (n.cs.transformStyle === "preserve-3d" && n.cont !== !glxGroups(n.cs)) {
      if (n.parent) GLX_SYNC.walk.add(n.parent);
      else glxAll("a top box flattened");
      glxSyncSoon();
    }
    if (op !== n.op || vis !== n.vis) {
      if (op < 1 !== n.op < 1) regroup = true;
      n.op = op;
      n.vis = vis;
      touched.push(...n.planes);
    }
    n.kids.forEach(visit);
  };
  nodes.forEach(visit);
  glrUpdate(S, touched);
  if (regroup) S.gpu.trans = S.units.filter(u => u.planes.some(glrMaybeClear));
  if (touched.length) glxRequest();
}
/* the nodes whose styles use some custom properties (directly, or through other custom properties), inside an
   element (the whole cube by default) */
function glxVarUsers(vars, within = GLX.root) {
  const names = new Set(vars),
    rules = [];
  const collect = list => {
    for (const r of list) {
      if (r.cssRules && !(r instanceof CSSStyleRule)) collect(r.cssRules);
      else if (r.selectorText) rules.push(r);
    }
  };
  for (const sh of document.styleSheets) {
    try {
      collect(sh.cssRules);
    } catch (e) {
      /* cross-origin */
    }
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const r of rules)
      for (let i = 0; i < r.style.length; i++) {
        const p = r.style[i];
        if (
          p.startsWith("--") &&
          !names.has(p) &&
          [...names].some(v => r.style.getPropertyValue(p).includes(`var(${v}`))
        ) {
          names.add(p);
          grew = true;
        }
      }
  }
  const users = new Set(),
    uses = text => [...names].some(v => text.includes(`var(${v}`)),
    inside = e => within === GLX.root || within === e || within.contains(e) || !GLX.root.contains(within);
  for (const r of rules) {
    if (!uses(r.style.cssText)) continue;
    const sel = r.selectorText.replace(/::?(before|after|marker|placeholder|selection)\b/g, "");
    try {
      GLX.root.querySelectorAll(sel).forEach(e => inside(e) && users.add(e));
    } catch (e) {
      /* a selector querySelectorAll does not take */
    }
  }
  GLX.root
    .querySelectorAll("[style*='var(--']")
    .forEach(e => inside(e) && uses(e.getAttribute("style")) && users.add(e));
  const out = new Set();
  users.forEach(e => {
    const o = glxOwner(e);
    if (o) out.add(o);
  });
  return out;
}
/* containers' children again: the ones that went (or display: none, or changed their kind) are dropped, the new
   ones walked (and drawn by the next restyle); the others stay as they are */
function glxRewalk(S, conts) {
  const gone = new Set();
  let changed = false;
  const drop = n => {
    n.planes.forEach(p => gone.add(p));
    S.nodes.delete(n.el);
    n.kids.forEach(drop);
  };
  for (const n of conts) {
    if (!n.cont) continue;
    const prev = new Map(n.kids.map(k => [k.el, k]));
    n.kids = [];
    for (const c of n.el.children) {
      const cs = getComputedStyle(c);
      if (cs.display === "none" || cs.display === "contents") continue;
      const k = prev.get(c);
      if (k && k.cont === (cs.transformStyle === "preserve-3d" && !glxGroups(cs))) {
        n.kids.push(k);
        prev.delete(c);
        continue;
      }
      const list = [];
      glxWalk(S, c, n, list);
      list.forEach(m => GLX_SYNC.restyle.add(m));
      changed = true;
    }
    for (const k of prev.values()) {
      drop(k);
      changed = true;
    }
  }
  if (!changed) return;
  glxOrder(S);
  if (gone.size) {
    S.planes = S.planes.filter(p => !gone.has(p));
    gone.forEach(p => glaFree(S, p));
    glxRankUpdate(S, [], [...gone]);
    glrPatch(S, [], [...gone]);
    glxSwap(S);
  }
}
/* Some nodes again (alone, not their subtrees): layout and look from a copy laid out off screen, matrices from
   the live cube, then their planes and pixels. The old planes are drawn until the new ones are ready. */
async function glxRestyle(S, nodes) {
  const T = [performance.now()],
    mark = () => T.push(performance.now());
  const fresh = new Map();
  // a box that changed kind (flattened by a filter, an opacity… or back): its parent walks it again instead
  nodes = nodes.filter(n => {
    if (n.cont === (n.cs.transformStyle === "preserve-3d" && !glxGroups(n.cs))) return true;
    if (n.parent) GLX_SYNC.walk.add(n.parent);
    else glxAll("a top box changed kind");
    return false;
  });
  if (!nodes.length) return;
  let copy = null;
  try {
    // the copy gives the layout and the appearance (no transition runs there): the live cube is only read for
    // its transforms and opacities, never touched (styling it costs much in WebKit)
    copy = glaCopy(S, new Set(nodes), true);
    glaAttach(copy);
    glaMeasure(S, copy, nodes);
    glxStyleOf = el => copy.map.get(el) || el;
    mark();
    nodes.forEach(glxLocal);
    glxDetectDyn(nodes);
    for (const n of nodes) fresh.set(n, glxPlanes(S, n));
    const planes = [...fresh.values()].flat();
    glxDetectLight(planes);
    glxDetectDim(planes);
    // a plane drawn again at the same size over the same area takes over its predecessor's texture slot
    for (const [n, ps] of fresh)
      for (const p of ps) {
        if (!p.tex) continue;
        const was = n.planes.find(
          q =>
            q.layer === p.layer &&
            q.tex &&
            q.slot &&
            !q.handed &&
            q.f === p.f &&
            q.ext.every((v, i) => Math.abs(v - p.ext[i]) < 1e-3),
        );
        if (was) {
          p.slot = was.slot;
          was.handed = true;
        }
      }
    mark();
  } finally {
    glxStyleOf = el => el;
    if (copy) copy.top.remove();
  }
  const planes = [...fresh.values()].flat();
  if (!(await glaRasterSome(S, planes))) {
    if (glxDebug)
      console.info(
        "[glx] recapture: texture atlas full",
        JSON.stringify({
          pages: S.atlas.pages.map(pg => [pg.top, pg.h, pg.shelves.length]),
          free: (S.atlas.free || []).length,
          want: planes
            .filter(p => p.tex && !p.slot)
            .map(p => [p.tw, p.th])
            .slice(0, 5),
        }),
      );
    return glxRecapture();
  }
  mark();
  if (GLX.S !== S) return; // replaced meanwhile
  // swap in, where the parts stand now (they may have moved meanwhile); nodes gone meanwhile are left out
  const old = new Set(),
    kept = [];
  for (const [n, ps] of fresh) {
    if (S.nodes.get(n.el) !== n) continue;
    // a box inside one not measured yet (still to come in a later batch) waits for it
    let ready = true;
    for (let a = n.parent; a; a = a.parent) if (!a.L) ready = false;
    if (!ready) {
      ps.forEach(p => glaFree(S, p));
      GLX_SYNC.restyle.add(n);
      continue;
    }
    n.planes.forEach(p => old.add(p));
    n.planes = ps;
    kept.push(...ps);
  }
  for (const n of fresh.keys())
    if (S.nodes.get(n.el) === n && n.planes.every(p => kept.includes(p))) {
      n.bbEl = undefined; // its camera-facing formula, checked again (glxSwap)
      glxMove(n, []);
    }
  S.planes = S.planes.filter(p => !old.has(p)).concat(kept);
  old.forEach(p => glaFree(S, p)); // their texture slots, for the next ones
  glxRankUpdate(S, kept, [...old]);
  glrPatch(S, kept, [...old]);
  glxSwap(S);
  glxDraw();
  mark();
  if (glxDebug)
    console.info(
      `[glx] restyle ${nodes.length} nodes, ${planes.length} planes: ` +
        ["layout", "planes", "raster", "swap"].map((k, i) => `${k} ${(T[i + 1] - T[i]).toFixed(1)}`).join(", "),
    );
}
/* everything again, in a new scene; the current one is drawn until then */
async function glxRecapture() {
  GLX_SYNC.all = false;
  [GLX_SYNC.restyle, GLX_SYNC.light, GLX_SYNC.walk, GLX_SYNC.geo, GLX_SYNC.prop, GLX_SYNC.vars].forEach(s => s.clear());
  await glaLoadCSS();
  glxIndexRules();
  GLX.k = glxScale();
  const S = glxCapture();
  await glaRasterAll(S);
  glrBuild(S);
  // what changed meanwhile was noted on the old scene's nodes: carried over to the new one's
  for (const set of [GLX_SYNC.restyle, GLX_SYNC.light, GLX_SYNC.walk, GLX_SYNC.geo, GLX_SYNC.prop]) {
    const els = [...set].map(n => n.el);
    set.clear();
    els.forEach(e => S.nodes.has(e) && set.add(S.nodes.get(e)));
  }
  glxSwap(S);
  glxResize();
  applyQ(Q);
}

glxBoot();
