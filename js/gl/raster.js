/* =====================================================================
   WEBGL · RASTER — each plane's pixels are drawn by the browser's own CSS
   engine: a copy of the cube's DOM, with every plane laid out flat at its
   place in a texture atlas, goes into an SVG <foreignObject> (same style
   sheets, fonts and images inlined), which is drawn into a canvas and
   uploaded to the GPU. The textures hold what the DOM renderer shows.
   ===================================================================== */
const GLA = {
  W: 4096, // atlas page width (and maximum height), in texture pixels
  PAD: 2, // empty border around each slot, so filtering never reads a neighbour
  css: "", // the page's own style rules, media queries resolved, for the SVG documents
  fonts: [], // web font faces, files inlined: [{ family, css }]
  images: new Map(), // url → data: url
  sandbox: null,
};
/* rules the SVG documents add: planes flat at their slot, nothing animated (see glaFreeze), what the GPU draws
   left out */
const GLA_RULES = `
[data-glx-h], [data-glx-h] * { visibility: hidden !important; }
[data-glx-p] { transform: none !important; transform-style: flat !important; backface-visibility: visible !important;
  transform-origin: 0 0 !important; perspective: none !important; opacity: 1 !important; }
[data-glx-c] { position: absolute !important; left: 0 !important; top: 0 !important; right: auto !important; bottom: auto !important;
  margin: 0 !important; padding: 0 !important; border: 0 !important; transform: none !important; transform-style: flat !important;
  overflow: visible !important; mask: none !important; -webkit-mask: none !important; filter: none !important; opacity: 1 !important;
  clip-path: none !important; background: none !important; box-shadow: none !important; }
*, *::before, *::after { animation: none !important; transition: none !important; }
[data-glx-lit]::after { display: none !important; }
[data-glx-dg] { background-image: none !important; }
`;
/* the same rules for a copy laid out in the page itself, to be measured (glaMeasure) */
const GLA_SANDBOX =
  `.glx-sandbox { position: absolute; left: 0; top: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; contain: layout; }\n` +
  GLA_RULES.replace(
    /([^{}]+)\{/g,
    (m, sel) =>
      sel
        .split(",")
        .map(s => (s.trim() ? `.glx-sandbox ${s.trim()}` : s))
        .join(", ") + " {",
  );

/* ---------------- resources: style sheets, fonts, images ---------------- */
const glaDataURL = blob =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });
function glaFetchData(url) {
  if (url.startsWith("data:")) return Promise.resolve(url);
  let d = GLA.images.get(url);
  if (typeof d === "string") return Promise.resolve(d);
  if (!d) {
    d = fetch(url)
      .then(r => r.blob())
      .then(glaDataURL);
    GLA.images.set(url, d);
  }
  return d;
}
/* every rule of the page's own style sheets, media and support queries resolved here (inside an SVG image
   they would be evaluated against the image), and the web fonts inlined (an SVG image loads nothing) */
async function glaLoadCSS() {
  let css = "";
  const add = rules => {
    for (const r of rules) {
      if (r instanceof CSSMediaRule) {
        if (matchMedia(r.media.mediaText).matches) add(r.cssRules);
      } else if (typeof CSSSupportsRule !== "undefined" && r instanceof CSSSupportsRule) {
        if (CSS.supports(r.conditionText)) add(r.cssRules);
      } else if (r instanceof CSSImportRule) {
        try {
          add(r.styleSheet.cssRules);
        } catch (e) {
          /* cross-origin import */
        }
      } else css += r.cssText + "\n";
    }
  };
  const fonts = [];
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === "glx-style") continue;
    let rules = null;
    try {
      rules = sh.cssRules;
    } catch (e) {
      /* a cross-origin sheet (the web fonts): fetched below */
    }
    if (rules) add(rules);
    else if (sh.href) fonts.push(glaFonts(sh.href));
  }
  GLA.fonts = (await Promise.all(fonts)).flat();
  GLA.css = css + GLA_RULES;
}
/* a web font sheet, latin faces only, the font files as data: urls */
async function glaFonts(href) {
  const text = await (await fetch(href)).text();
  const keep = (text.match(/@font-face\s*{[^}]*}/g) || []).filter(b => {
    const r = /unicode-range:\s*([^;]+)/.exec(b);
    return !r || /U\+0000-00FF/i.test(r[1]);
  });
  return Promise.all(
    keep.map(async b => {
      for (const m of [...b.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)])
        b = b.split(m[1]).join(await glaFetchData(new URL(m[1], href).href));
      const f = /font-family:\s*["']?([^;"']+)/.exec(b);
      return { family: f ? f[1].trim().toLowerCase() : "", css: b };
    }),
  );
}
/* the font families the text of some elements asks for (each face file is decoded again by every SVG
   document: only those go in) */
function glaFamilies(els) {
  const out = new Set(),
    add = cs =>
      cs.fontFamily.split(",").forEach(f =>
        out.add(
          f
            .trim()
            .replace(/^["']|["']$/g, "")
            .toLowerCase(),
        ),
      );
  for (const e of els) {
    if (glxHasText(e) || e instanceof SVGTextContentElement) add(getComputedStyle(e));
    for (const ps of ["::before", "::after"]) {
      const p = getComputedStyle(e, ps);
      if (/^["']/.test(p.content) || /attr\(|counter\(/.test(p.content)) add(p);
    }
  }
  return out;
}
const glaUrls = s =>
  [...(s || "").matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)]
    .map(m => m[1])
    .filter(u => !u.startsWith("data:") && !u.startsWith("#"));
/* images the planes show become data: urls (an SVG image loads nothing) */
async function glaPreloadImages(root) {
  const urls = new Set();
  root.querySelectorAll("img").forEach(i => i.src && !i.src.startsWith("data:") && urls.add(i.src));
  root.querySelectorAll("image").forEach(i => {
    const h = i.getAttribute("href") || i.getAttribute("xlink:href");
    if (h && !h.startsWith("data:") && !h.startsWith("#")) urls.add(new URL(h, location.href).href);
  });
  root
    .querySelectorAll("[style*='url(']")
    .forEach(e => glaUrls(e.getAttribute("style")).forEach(u => urls.add(new URL(u, location.href).href)));
  await Promise.all([...urls].map(u => glaFetchData(u).catch(() => GLA.images.set(u, Promise.resolve("data:,")))));
  for (const u of urls) GLA.images.set(u, await GLA.images.get(u)); // settled: read synchronously from now on
}
const glaImage = u => {
  const d = GLA.images.get(new URL(u, location.href).href);
  return typeof d === "string" ? d : "data:,";
};

/* ---------------- the atlas ---------------- */
/* shelf packing in pages GLA.W wide; a page's height is fixed once its texture exists. Slots of planes that were
   replaced are given back (glaFree) and taken again first, by the smallest that fits. */
function glaAlloc(S, w, h) {
  const P = GLA.PAD,
    pages = S.atlas.pages,
    free = S.atlas.free || (S.atlas.free = []);
  w += 2 * P;
  h += 2 * P;
  if (w > GLA.W || h > GLA.W) return null;
  let best = -1;
  for (let i = 0; i < free.length; i++)
    if (free[i].w >= w && free[i].h >= h && (best < 0 || free[i].w * free[i].h < free[best].w * free[best].h)) best = i;
  if (best >= 0) return free.splice(best, 1)[0];
  for (let pi = 0; pi < pages.length; pi++) {
    const pg = pages[pi],
      lim = pg.h || GLA.W;
    for (const s of pg.shelves)
      if (h <= s.h && s.x + w <= GLA.W) {
        s.x += w;
        return { page: pi, x: s.x - w, y: s.y, w, h };
      }
    if (pg.top + h <= lim) {
      pg.shelves.push({ y: pg.top, h, x: w });
      pg.top += h;
      return { page: pi, x: 0, y: pg.top - h, w, h };
    }
  }
  if (pages.length >= 4) return null;
  pages.push({ shelves: [], top: 0, h: 0, tex: null });
  return glaAlloc(S, w - 2 * P, h - 2 * P);
}
const glaFree = (S, p) => p.slot && !p.solid && !p.handed && (S.atlas.free || (S.atlas.free = [])).push(p.slot);
/* a plane's texture size, in pixels */
function glaSize(S, p) {
  const s = S.k * p.f;
  p.tw = Math.max(1, Math.ceil((p.ext[2] - p.ext[0]) * s));
  p.th = Math.max(1, Math.ceil((p.ext[3] - p.ext[1]) * s));
}

/* ---------------- the copies ---------------- */
/* A copy of the cube's DOM, wrapped in the boxes around it (same classes: the selectors need them). Only the
   nodes of `keep` have their content; pruned, only the boxes on the way to them are copied, with their
   siblings as empty shells (for the sibling selectors). Faces neither culled nor dimmed (WebGL does that),
   animations frozen where they are, images inlined. */
function glaCopy(S, keep, prune) {
  const path = new Set();
  if (prune) for (const n of keep) for (let e = n.el; e && !path.has(e); e = e.parentElement) path.add(e);
  const map = new Map();
  const clone = el => {
    if (el.nodeType === 1 && el.tagName === "CANVAS") return glaCanvas(el, map);
    const c = el.cloneNode(false);
    if (el.nodeType !== 1) return c;
    map.set(el, c);
    const n = S.nodes.get(el);
    if (n && ((!n.cont && !keep.has(n)) || (prune && !path.has(el)))) return c;
    for (const ch of el.childNodes) c.appendChild(clone(ch));
    return c;
  };
  const root = clone(GLX.root);
  for (const el of GLX.faceOf.keys()) {
    const c = map.get(el);
    if (!c) continue;
    c.classList.remove("off", "dim");
    c.style.removeProperty("--lum");
  }
  const css = glaFreeze(S, map);
  glaInline(root);
  glaDefs(root);
  let top = root;
  for (let e = GLX.root.parentElement; e && e !== document.documentElement; e = e.parentElement) {
    const w = document.createElement("div");
    if (e === document.body) glaBody(w);
    else {
      for (const a of e.attributes) if (a.name !== "style") w.setAttribute(a.name, a.value);
      glaCustomProps(e, w);
    }
    w.setAttribute("data-glx-c", "");
    w.appendChild(top);
    top = w;
  }
  const html = document.createElement("div");
  html.className = [...document.documentElement.classList].filter(c => !c.startsWith("glx-")).join(" ");
  glaCustomProps(document.documentElement, html);
  html.setAttribute("data-glx-c", "");
  html.appendChild(top);
  return { top: html, map, css };
}
/* Layout of some nodes, read on a copy laid out in the page (off screen): their offset in their parent, size,
   and the area they paint. The cube itself is not touched (switching its transforms off to measure it would
   make the browser rebuild its whole 3D layer tree). */
function glaMeasure(S, copy, nodes) {
  {
    const rigR = copy.map.get(GLX.rig).getBoundingClientRect();
    for (const n of nodes) {
      const c = copy.map.get(n.el),
        pc = n.parent ? copy.map.get(n.parent.el) : null;
      if (!c) continue;
      const r = c.getBoundingClientRect(),
        p = pc ? pc.getBoundingClientRect() : rigR;
      n.pos = [r.left - p.left, r.top - p.top];
      n.size = [r.width, r.height];
      n.ext = glxExtents(c, r, getComputedStyle(c), n.cont);
    }
  }
}
/* a copy laid out in the page, off screen (in a box of its own, kept in the page: attaching it costs less) */
function glaAttach(copy) {
  if (!GLA.sandbox) {
    GLA.sandbox = document.createElement("div");
    GLA.sandbox.className = "glx-sandbox";
    GLA.sandbox.setAttribute("aria-hidden", "true");
    document.body.appendChild(GLA.sandbox);
  }
  GLA.sandbox.appendChild(copy.top);
}
/* Each plane of `jobs` ({plane, x, y}: where its area starts, in the document's pixels) at its slot: a
   translation from where the layout puts it, nothing else; every other plane hidden. */
function glaPlace(S, copy, jobs) {
  const k = S.k,
    map = copy.map,
    inDoc = new Map(jobs.map(j => [j.plane.node, j])),
    D = new Map();
  for (const n of S.order) {
    const c = map.get(n.el);
    if (!c) continue;
    const pd = (n.parent ? D.get(n.parent) : [0, 0]) || [0, 0];
    if (!n.pos) {
      // just walked, not measured yet (it will be, in a batch of its own): not drawn here
      D.set(n, pd);
      c.setAttribute("data-glx-h", "");
      continue;
    }
    const base = [pd[0] + n.pos[0], pd[1] + n.pos[1]],
      job = inDoc.get(n);
    const d = job ? [job.x / k - job.plane.f * job.plane.ext[0], job.y / k - job.plane.f * job.plane.ext[1]] : base;
    D.set(n, d);
    const s = c.style;
    if (d[0] !== base[0] || d[1] !== base[1])
      s.setProperty("translate", `${d[0] - base[0]}px ${d[1] - base[1]}px`, "important");
    if (!job) {
      if (n.cont) s.setProperty("visibility", "hidden", "important");
      else c.setAttribute("data-glx-h", "");
      continue;
    }
    if (job.plane.f !== 1) s.setProperty("scale", String(job.plane.f), "important");
    const sp = job.plane.spec;
    s.setProperty("visibility", !sp || sp.own ? "visible" : "hidden", "important");
    if (sp && !n.cont)
      for (const ch of n.el.children) {
        const cc = map.get(ch);
        if (!cc) continue;
        if (!sp.show.includes(ch)) cc.setAttribute("data-glx-h", "");
        else if (!sp.own && getComputedStyle(ch).visibility !== "hidden")
          cc.style.setProperty("visibility", "visible", "important");
        if (GLX.shadeOf.has(ch)) cc.style.setProperty("opacity", "1", "important"); // the GPU gives a shade its opacity
      }
  }
}
/* The SVG document: W × H pixels. Its CSS pixels are scaled by the raster scale with a CSS transform inside the
   foreignObject (WebKit does not scale a foreignObject's content by the SVG viewBox). Only the fonts its text uses. */
function glaSerialize(S, copy, jobs, W, H) {
  const els = [];
  for (const j of jobs) {
    const e = j.plane.node.el;
    els.push(e);
    if (!j.plane.node.cont) els.push(...e.querySelectorAll("*"));
  }
  const fam = glaFamilies(els),
    fonts = GLA.fonts
      .filter(f => fam.has(f.family))
      .map(f => f.css)
      .join("\n");
  const xhtml = new XMLSerializer().serializeToString(copy.top);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<style><![CDATA[${fonts}\n${GLA.css}${copy.css}]]></style>` +
    `<foreignObject x="0" y="0" width="${W}" height="${H}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${W / S.k}px;height:${H / S.k}px;transform:scale(${S.k});transform-origin:0 0">` +
    `${xhtml}</div></foreignObject></svg>`
  );
}
/* one document drawing `jobs` */
function glaDocument(S, jobs, W, H, prune = false) {
  const copy = glaCopy(S, new Set(jobs.map(j => j.plane.node)), prune);
  glaPlace(S, copy, jobs);
  return glaSerialize(S, copy, jobs, W, H);
}
/* Animations, frozen where they are: a snapshot shows the DOM as it is now. Each animated property gets its
   current value (transitions excepted: the document shows where they go). Moves and fades of the planes
   themselves are left to the GPU. A one-off animation still running gets its plane drawn again once over. */
const GLA_GPU_PROPS = new Set(["transform", "translate", "rotate", "scale", "opacity", "visibility"]);
function glaFreeze(S, map) {
  let css = "",
    id = 0;
  for (const a of document.getAnimations()) {
    const fx = a.effect;
    if (!fx || !fx.target || typeof fx.getKeyframes !== "function" || a.playState === "idle") continue;
    if (typeof CSSTransition !== "undefined" && a instanceof CSSTransition) continue;
    const c = map.get(fx.target);
    if (!c) continue;
    if (a.playState === "running" && isFinite(fx.getComputedTiming().endTime) && !a._glxWait) {
      a._glxWait = true;
      a.finished.then(() => glxRedraw(fx.target)).catch(() => {});
    }
    const props = new Set();
    for (const f of fx.getKeyframes())
      for (const k in f)
        if (!/^(offset|computedOffset|easing|composite)$/.test(k))
          props.add(k.startsWith("--") ? k : k.replace(/[A-Z]/g, m => "-" + m.toLowerCase()));
    const cs = getComputedStyle(fx.target, fx.pseudoElement || null),
      gpu = !fx.pseudoElement && S.nodes.has(fx.target);
    const decl = [...props]
      .filter(p => !(gpu && GLA_GPU_PROPS.has(p)))
      .map(p => `${p}: ${cs.getPropertyValue(p)} !important;`);
    if (!decl.length) continue;
    if (fx.pseudoElement) {
      c.setAttribute("data-glx-a", ++id);
      css += `[data-glx-a="${id}"]${fx.pseudoElement} { ${decl.join(" ")} }\n`;
    } else c.setAttribute("style", (c.getAttribute("style") || "") + ";" + decl.join(" "));
  }
  return css;
}
/* the custom properties an element sets inline (--accent on the root…) */
function glaCustomProps(from, to) {
  const s = from.style;
  for (let i = 0; i < s.length; i++) if (s[i].startsWith("--")) to.style.setProperty(s[i], s.getPropertyValue(s[i]));
}
/* <body> as a <div>: its classes and what it hands down (its own rules select "body") */
function glaBody(w) {
  w.className = document.body.className;
  const cs = getComputedStyle(document.body);
  for (const p of [
    "color",
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "line-height",
    "letter-spacing",
    "word-spacing",
    "text-transform",
    "text-align",
    "font-feature-settings",
    "font-variation-settings",
    "-webkit-font-smoothing",
    "text-rendering",
  ])
    w.style.setProperty(p, cs.getPropertyValue(p));
  glaCustomProps(document.body, w);
}
/* a canvas is drawn as an image of its current pixels */
function glaCanvas(live, map) {
  const img = document.createElement("img");
  for (const a of live.attributes) img.setAttribute(a.name, a.value);
  img.setAttribute("width", live.width);
  img.setAttribute("height", live.height);
  try {
    img.setAttribute("src", live.toDataURL());
  } catch (e) {
    img.setAttribute("src", "data:,");
  }
  map.set(live, img);
  return img;
}
/* images inlined (see glaPreloadImages) */
function glaInline(root) {
  root.querySelectorAll("img").forEach(i => {
    const s = i.getAttribute("src");
    if (s && !s.startsWith("data:")) i.setAttribute("src", glaImage(s));
  });
  root.querySelectorAll("image").forEach(i => {
    for (const a of ["href", "xlink:href"]) {
      const h = i.getAttribute(a);
      if (h && !h.startsWith("data:") && !h.startsWith("#")) i.setAttribute(a, glaImage(h));
    }
  });
  root.querySelectorAll("[style*='url(']").forEach(e => {
    let s = e.getAttribute("style");
    for (const u of glaUrls(s)) s = s.split(u).join(glaImage(u));
    e.setAttribute("style", s);
  });
}
/* SVG paint servers, paths… referenced by id but defined outside the copy: copied in */
function glaDefs(root) {
  const have = new Set([...root.querySelectorAll("[id]")].map(e => e.id)),
    need = new Set();
  root.querySelectorAll("*").forEach(e => {
    for (const a of e.attributes) {
      if (a.name === "href" || a.name === "xlink:href") {
        if (a.value.startsWith("#")) need.add(a.value.slice(1));
      } else for (const m of a.value.matchAll(/url\(\s*["']?#([^"')]+)["']?\s*\)/g)) need.add(m[1]);
    }
  });
  const missing = [...need].filter(id => !have.has(id) && document.getElementById(id));
  if (!missing.length) return;
  const NS = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(NS, "svg"),
    defs = document.createElementNS(NS, "defs");
  svg.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
  missing.forEach(id => defs.appendChild(document.getElementById(id).cloneNode(true)));
  svg.appendChild(defs);
  root.appendChild(svg);
}
/* an SVG document → pixels, drawn at (0, 0) of ctx */
async function glaDraw(svg, ctx) {
  const img = new Image(),
    loaded = new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error(`SVG document not drawable (${svg.length} characters)`));
    });
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  try {
    await img.decode();
  } catch (e) {
    await loaded; // decode() may give up where the plain load goes through
  }
  ctx.drawImage(img, 0, 0);
}

/* ---------------- rasterising ---------------- */
/* every textured plane of a scene: pack, draw each page (one document per layer), upload */
async function glaRasterAll(S) {
  S.atlas.pages = [];
  const tex = S.planes.filter(p => p.tex);
  tex.forEach(p => glaSize(S, p));
  tex.sort((a, b) => b.th - a.th || b.tw - a.tw);
  for (const p of tex) if (!(p.slot = glaAlloc(S, p.tw, p.th))) throw new Error("texture atlas full");
  // pages: as tall as their content, with room to grow
  S.atlas.pages.forEach(pg => (pg.h = Math.min(GLA.W, Math.ceil((pg.top * 1.2 + 128) / 64) * 64)));
  await glaPreloadImages(GLX.root);
  for (let pi = 0; pi < S.atlas.pages.length; pi++) {
    const pg = S.atlas.pages[pi],
      cv = document.createElement("canvas");
    cv.width = GLA.W;
    cv.height = pg.h;
    const ctx = cv.getContext("2d");
    const mine = tex.filter(p => p.slot.page === pi);
    for (const L of new Set(mine.map(p => p.layer))) {
      const jobs = mine
        .filter(p => p.layer === L)
        .map(p => ({ plane: p, x: p.slot.x + GLA.PAD, y: p.slot.y + GLA.PAD }));
      await glaDraw(glaDocument(S, jobs, GLA.W, pg.h), ctx);
    }
    pg.tex = glrPage(cv);
    cv.width = cv.height = 0;
  }
}
/* Some planes again (their DOM changed), in place: drawn packed in scratch canvases (as many as they need), then
   copied into their slots (new slots: the old ones are given back once the new planes are in, glaFree). False
   when the atlas has no room left. */
async function glaRasterSome(S, planes) {
  planes = planes.filter(p => p.tex);
  if (!planes.length) return true;
  for (const p of planes) {
    glaSize(S, p);
    const s = p.slot; // handed over by the plane it replaces (same size, same area): drawn again in place
    if (s && s.w >= p.tw + 2 * GLA.PAD && s.h >= p.th + 2 * GLA.PAD) continue;
    if (!(p.slot = glaAlloc(S, p.tw, p.th))) return false;
  }
  await glaPreloadImages(GLX.root);
  const pos = new Map(),
    P = GLA.PAD;
  let batch = [],
    x = 0,
    y = 0,
    rowH = 0,
    W = 1;
  const flush = async () => {
    const H = y + rowH;
    for (const L of new Set(batch.map(p => p.layer))) {
      const ps = batch.filter(p => p.layer === L),
        cv = document.createElement("canvas");
      cv.width = W;
      cv.height = H;
      const jobs = ps.map(p => ({ plane: p, x: pos.get(p)[0] + P, y: pos.get(p)[1] + P }));
      await glaDraw(glaDocument(S, jobs, W, H, true), cv.getContext("2d"));
      for (const p of ps) {
        const pg = S.atlas.pages[p.slot.page];
        if (!pg.tex) {
          pg.h = pg.h || GLA.W;
          pg.tex = glrTexture(GLA.W, pg.h);
        }
        glrSub(pg.tex, p.slot.x, p.slot.y, cv, pos.get(p)[0], pos.get(p)[1], p.tw + 2 * P, p.th + 2 * P);
      }
      cv.width = cv.height = 0;
    }
    batch = [];
    x = y = rowH = 0;
    W = 1;
  };
  for (const p of [...planes].sort((a, b) => b.th - a.th)) {
    const w = p.tw + 2 * P,
      h = p.th + 2 * P;
    if (x + w > GLA.W) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    if (y + h > GLA.W) await flush();
    pos.set(p, [x, y]);
    batch.push(p);
    x += w;
    W = Math.max(W, x);
    rowH = Math.max(rowH, h);
  }
  if (batch.length) await flush();
  return true;
}
