/* =====================================================================
   EXTRACT — reads the DOM site once, in headless Chrome, and writes what
   the three.js build draws (three/data/):
   · the cube's boxes and cylinders as data (matrix, size, colours): the
     GPU builds them as real geometry;
   · every other surface of the cube baked into texture atlases by the
     js/gl capture (exact CSS look): faces, labels, screens, decorations;
   · the paths the wave pulses run along, in the cube's coordinates;
   · the tower and the background cubes as images (they never move), the
     14-segment display's segments and the nixie tubes' places, which the
     three.js build animates itself.
   usage: serve the repo root, then
     node three/tools/extract.mjs [http://127.0.0.1:8765/]
   (PLAYWRIGHT=/path/to/playwright/index.mjs if playwright is installed elsewhere)
   ===================================================================== */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "..", "data");
const url = process.argv[2] || "http://127.0.0.1:8765/";
fs.mkdirSync(out, { recursive: true });
const writePng = (name, dataUrl) =>
  fs.writeFileSync(path.join(out, name), Buffer.from(dataUrl.split(",")[1], "base64"));

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.goto(url);
await page.waitForFunction(() => !document.body.classList.contains("intro"), null, { timeout: 30000 });
await page.waitForTimeout(4500); // the screen types its text, the nixies warm up
if (process.env.REF) await page.screenshot({ path: process.env.REF }); // the DOM site, to compare with

/* a still page: every animation at its start, no timer left to change anything */
await page.evaluate(() => {
  for (let i = 1; i < 100000; i++) {
    clearTimeout(i);
    cancelAnimationFrame(i);
  }
  for (const a of document.getAnimations()) {
    if (a.effect && a.effect.getTiming().iterations === Infinity) a.currentTime = 0;
    a.pause();
  }
  const st = document.createElement("style");
  st.textContent = "*, *::before, *::after { transition: none !important; }";
  document.head.appendChild(st);
  document.getElementById("world").style.transform = "none"; // world coordinates = page pixels
});

/* ---------------- the cube: js/gl capture, then parts / decals ---------------- */
const cube = await page.evaluate(async () => {
  glxStyle();
  await document.fonts.ready;
  glxRoles();
  let undo = glxCanonical();
  GLX.root.querySelectorAll(".fc-title").forEach(el => fitText(el, 26, 14));
  undo();
  // the screen's cursor blinks on the GPU: baked without it
  const cursor = document.querySelector(".cube .cursor");
  if (cursor) cursor.style.visibility = "hidden";
  await glaLoadCSS();
  glxIndexRules();
  GLX.k = 2;
  const S = glxCapture();
  const pages = [];
  window.glrPage = cv => {
    pages.push({ w: cv.width, h: cv.height, png: cv.toDataURL("image/png") });
    return null;
  };
  await glaRasterAll(S);
  if (cursor) cursor.style.visibility = "";

  const r3 = v => +v.toFixed(3),
    unpre = c => (c && c[3] > 0 ? [c[0] / c[3], c[1] / c[3], c[2] / c[3], c[3]].map(r3) : null),
    b64 = u8 => btoa(String.fromCharCode(...u8));
  const faceOf = el => {
    for (let e = el; e && e !== GLX.rig; e = e.parentElement) if (GLX.faceOf.has(e)) return GLX.faceOf.get(e);
    return -1;
  };
  // what a click on a part does: a module's index, 4 for the core chip (back to the overview)
  const actionOf = el => {
    const m = el.closest(".module");
    if (m) return modules.indexOf(m);
    return CHIPBOX && CHIPBOX.r.contains(el) ? 4 : -1;
  };
  const kid = (n, cls) => [...n.el.children].map(c => S.nodes.get(c)).find(k => k && k.el.classList.contains(cls));
  const consumed = new Set();

  // boxes: four solid sides and a top are drawn by the GPU as one box; textured surfaces stay decals over it
  const boxes = [];
  for (const [el, n] of S.nodes) {
    if (!el.classList.contains("box") || !n.cont || !n.F || !n.vis) continue;
    const top = kid(n, "bx-top"),
      sides = [...el.children].map(c => S.nodes.get(c)).filter(k => k && k.el.classList.contains("bx-s"));
    if (!top || sides.length !== 4 || !top.L) continue;
    const cs = getComputedStyle(el),
      v = name => {
        const s = cs.getPropertyValue(name).trim();
        return s ? glxColor(s) : null;
      };
    let t = v("--t"),
      sd = v("--sd"),
      sl = v("--sl");
    for (const p of top.planes) if (p.solid && p.solid[3] > 0.99) t = p.solid;
    for (const s of sides)
      for (const p of s.planes)
        if (p.solid && p.solid[3] > 0.99) {
          sd = p.solid;
          if (p.after) sl = p.after;
        }
    if (![t, sd].every(c => c && c[3] > 0.99)) continue; // see-through: left to the decals
    for (const k of [top, ...sides]) for (const p of k.planes) if (p.solid && p.solid[3] > 0.99) consumed.add(p);
    boxes.push({
      m: Array.from(n.F, r3),
      s: [r3(n.size[0]), r3(n.size[1]), r3(top.L[14])],
      t: unpre(t).slice(0, 3),
      sd: unpre(sd).slice(0, 3),
      sl: unpre(sl || sd).slice(0, 3),
      f: faceOf(el),
      a: actionOf(el),
    });
  }

  // cylinders: a real cylinder (the CSS draws a disc, a camera-facing body and a cap)
  const cyls = [];
  for (const [el, n] of S.nodes) {
    if (!el.classList.contains("cyl") || !n.cont || !n.F || !n.vis) continue;
    const body = kid(n, "cyl-body"),
      top = kid(n, "cyl-top"),
      bot = kid(n, "cyl-bot");
    if (!body) continue;
    const ramp = glxRamp(getComputedStyle(body.el).backgroundImage);
    if (!ramp) continue;
    let t = top ? glxColor(getComputedStyle(top.el).backgroundColor) : null;
    for (const k of [body, bot].filter(Boolean)) k.planes.forEach(p => consumed.add(p));
    if (top)
      for (const p of top.planes)
        if (p.solid && p.solid[3] > 0.99) {
          consumed.add(p);
          t = p.solid;
        }
    cyls.push({
      m: Array.from(n.F, r3),
      s: [r3(n.size[0]), r3(body.size[1])],
      t: t && t[3] > 0 ? unpre(t).slice(0, 3) : null,
      ramp: b64(ramp),
      f: faceOf(el),
      a: actionOf(el),
    });
  }

  // everything else: a quad with its texture (or flat colour), lit / dimmed / shaded like the CSS does
  const knobTop = el => el.classList.contains("cyl-top") && el.parentElement.classList.contains("knob");
  const decals = [];
  for (const p of S.planes) {
    const n = p.node;
    if (consumed.has(p) || !n.vis || !(n.op > 0)) continue;
    if (p.grad >= 0 && p.solid && p.solid[3] === 0) continue; // a camera-facing gradient alone: cylinder bottoms
    const d = {
      c: p.c.map(q => q.map(r3)),
      n: p.n.map(r3),
      l: [p.ext[0], p.ext[1], p.ext[2], p.ext[3]].map(r3),
      r: p.rank,
      o: r3(p.order),
      m: [p.bind, p.dimFace, p.cull, r3(n.op)],
      b: n.back ? 1 : 0,
    };
    if (p.solid) d.solid = p.solid.map(r3);
    else {
      const s = S.k * p.f;
      d.tex = [
        p.slot.page,
        p.slot.x + GLA.PAD,
        p.slot.y + GLA.PAD,
        (p.ext[2] - p.ext[0]) * s,
        (p.ext[3] - p.ext[1]) * s,
      ].map(r3);
    }
    if (p.after) d.after = p.after.map(r3);
    if (p.lgroup < 0 && p.lstatic != null) d.ls = r3(p.lstatic);
    if (knobTop(n.el)) {
      d.hint = actionOf(n.el); // the module's knob: it glows now and then (knobHint)
      d.box = n.size.map(r3);
    }
    decals.push(d);
  }
  // the screen's cursor: a small quad of its own that blinks
  if (cursor) {
    let e = cursor;
    while (e && !S.nodes.has(e)) e = e.parentElement;
    const n = S.nodes.get(e),
      html = document.documentElement;
    html.classList.add("glx-measure");
    const R = e.getBoundingClientRect(),
      r = cursor.getBoundingClientRect(),
      color = glxColor(getComputedStyle(cursor).backgroundColor);
    html.classList.remove("glx-measure");
    const F = n.F,
      at = (x, y) => [0, 1, 2].map(i => r3(F[i] * x + F[4 + i] * y + F[12 + i]));
    const x0 = r.left - R.left,
      y0 = r.top - R.top,
      x1 = x0 + r.width,
      y1 = y0 + r.height;
    decals.push({
      c: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)],
      n: [F[1] * F[6] - F[2] * F[5], F[2] * F[4] - F[0] * F[6], F[0] * F[5] - F[1] * F[4]].map(r3),
      l: [x0, y0, x1, y1].map(r3),
      r: 99,
      o: 1e6,
      m: [-1, faceOf(e), faceOf(e), 1],
      b: 1,
      solid: color.map(r3),
      blink: 1,
    });
  }

  // the wave's paths, sampled every 3 px, in the cube's coordinates (the plane they are drawn on × the SVG)
  undo = glxCanonical();
  const html = document.documentElement;
  const waves = WAVE.map(w => {
    const svg = w.el.ownerSVGElement;
    let e = svg;
    while (e && !S.nodes.has(e)) e = e.parentElement;
    const n = S.nodes.get(e),
      F = n.F;
    html.classList.add("glx-measure");
    const R = e.getBoundingClientRect(),
      r = svg.getBoundingClientRect();
    html.classList.remove("glx-measure");
    const ctm = w.el.getCTM(),
      len = w.el.getTotalLength(),
      N = Math.max(2, Math.ceil(len / 3) + 1),
      pts = [];
    for (let i = 0; i < N; i++) {
      const q = w.el.getPointAtLength((len * i) / (N - 1)),
        x = ctm.a * q.x + ctm.c * q.y + ctm.e + r.left - R.left,
        y = ctm.b * q.x + ctm.d * q.y + ctm.f + r.top - R.top;
      for (let k = 0; k < 3; k++) pts.push(+(F[k] * x + F[4 + k] * y + F[12 + k]).toFixed(2));
    }
    const top = w.el.classList.contains("pulse");
    return {
      f: GLX_FACES.indexOf(w.face),
      d0: r3(w.d0),
      w: top ? 5 : 4.5,
      op: top ? 1 : 0.85,
      n: [F[1] * F[6] - F[2] * F[5], F[2] * F[4] - F[0] * F[6], F[0] * F[5] - F[1] * F[4]].map(r3),
      pts,
    };
  });
  undo();
  return {
    k: S.k,
    cam: S.cam.map(r3),
    pages,
    boxes,
    cyls,
    decals,
    waves,
    topics: TOPICS.map(t => ({ id: t.id, color: t.color, label: t.label })),
  };
});
cube.pages.forEach((p, i) => writePng(`atlas-${i}.png`, p.png));
console.log(
  `cube: ${cube.boxes.length} boxes, ${cube.cyls.length} cylinders, ${cube.decals.length} decals ` +
    `(${cube.decals.filter(d => d.tex).length} textured, ${cube.pages.length} atlas page(s)), ${cube.waves.length} wave paths`,
);

/* ---------------- the tower and the background cubes: images, plus what moves on them ---------------- */
const rectOf = async sel =>
  page.evaluate(sel => {
    const r = [1e9, 1e9, -1e9, -1e9];
    for (const el of document.querySelectorAll(sel)) {
      const b = el.getBoundingClientRect();
      if (!b.width && !b.height) continue;
      r[0] = Math.min(r[0], b.left);
      r[1] = Math.min(r[1], b.top);
      r[2] = Math.max(r[2], b.right);
      r[3] = Math.max(r[3], b.bottom);
    }
    return r;
  }, sel);
// shoot one layer of the world: only `show` visible, transparent around it
async function shoot(file, show, pad) {
  await page.evaluate(show => {
    document.documentElement.style.background = document.body.style.background = "none";
    const layers = [".tower-cam", ".nx-overlay", ".cube-fade", ".bg-cubes.back", ".bg-cubes.front", "#panel", "canvas"];
    for (const s of layers)
      document.querySelectorAll(s).forEach(el => (el.style.visibility = show.includes(s) ? "visible" : "hidden"));
  }, show);
  const r = await rectOf(show.map(s => `${s} *`).join(",")); // what they hold (the overlays are world-sized SVGs)
  const x = Math.max(0, Math.floor(r[0] - pad)),
    y = Math.max(0, Math.floor(r[1] - pad)),
    rect = [x, y, Math.min(1440, Math.ceil(r[2] + pad)) - x, Math.min(900, Math.ceil(r[3] + pad)) - y];
  await page.screenshot({
    path: path.join(out, file),
    omitBackground: true,
    clip: { x: rect[0], y: rect[1], width: rect[2], height: rect[3] },
  });
  return { file, rect };
}

// the display with every segment dark: the GPU lights them
await page.evaluate(() => digits.forEach(m => Object.values(m).forEach(g => g.classList.remove("on"))));
const towerOn = await shoot("tower.png", [".tower-cam", ".nx-overlay"], 30);
// the same tubes cold, to blend with when one flickers
const tubeSel = ".nx-tube, .nx-tube *, .nx-glass, .nx-glass *, .nx-halo";
const tubeRect = await rectOf(tubeSel);
await page.evaluate(() =>
  NIXIE.forEach(t => {
    t.plane.classList.remove("warm", "hum", "flick");
    t.halo.style.setProperty("--on", 0);
    t.halo.classList.remove("flick");
    t.gl.classList.remove("warm");
  }),
);
const tx = Math.floor(tubeRect[0] - 20),
  ty = Math.floor(tubeRect[1] - 20),
  tubesRect = [tx, ty, Math.ceil(tubeRect[2] + 20) - tx, Math.ceil(tubeRect[3] + 20) - ty];
await page.screenshot({
  path: path.join(out, "tubes-off.png"),
  omitBackground: true,
  clip: { x: tubesRect[0], y: tubesRect[1], width: tubesRect[2], height: tubesRect[3] },
});
const tower = await page.evaluate(() => {
  const r3 = v => +v.toFixed(3);
  // each tube's centre on screen (its glyph)
  const tubes = NIXIE.map(t => {
    const b = t.plane.querySelector(".nx-glyph").getBoundingClientRect();
    return [r3(b.left + b.width / 2), r3(b.top + b.height / 2)];
  });
  // the display's segments, on screen: SVG user space → the box top it fills → the world (3 points fix the map)
  const svg = document.querySelector(".dsp-svg"),
    top = svg.parentElement,
    mark = (x, y) => {
      const m = document.createElement("div");
      m.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:0;height:0`;
      top.appendChild(m);
      const b = m.getBoundingClientRect();
      m.remove();
      return [b.left, b.top];
    };
  const o = mark(0, 0),
    ex = mark(100, 0),
    ey = mark(0, 100),
    A = [(ex[0] - o[0]) / 100, (ex[1] - o[1]) / 100, (ey[0] - o[0]) / 100, (ey[1] - o[1]) / 100, o[0], o[1]];
  const segs = digits.map((m, d) =>
    Object.entries(m).map(([k, g]) =>
      [...g.querySelectorAll("polygon")].map(poly => {
        const c = poly.getCTM(),
          pts = [];
        for (const q of poly.points) {
          const x = c.a * q.x + c.c * q.y + c.e,
            y = c.b * q.x + c.d * q.y + c.f;
          pts.push(r3(A[0] * x + A[2] * y + A[4]), r3(A[1] * x + A[3] * y + A[5]));
        }
        return { d, k, l: poly.classList.contains("l") ? 1 : 0, pts };
      }),
    ),
  );
  return { tubes, segs: segs.flat(2), glyph: GLYPH, marquee: MARQUEE, ndig: NDIG };
});
const bgBack = await shoot("bg-back.png", [".bg-cubes.back"], 12);
const bgFront = await shoot("bg-front.png", [".bg-cubes.front"], 12);
const traces = await page.evaluate(() =>
  BGC.traces.map(el => {
    const len = el.getTotalLength(),
      N = Math.max(2, Math.ceil(len / 3) + 1),
      c = el.getCTM(),
      pts = [];
    for (let i = 0; i < N; i++) {
      const q = el.getPointAtLength((len * i) / (N - 1));
      pts.push(+(c.a * q.x + c.c * q.y + c.e).toFixed(2), +(c.b * q.x + c.d * q.y + c.f).toFixed(2));
    }
    return {
      front: el.closest(".bg-cubes").classList.contains("front") ? 1 : 0,
      op: +el.parentElement.getAttribute("opacity") || 1,
      pts,
    };
  }),
);
await browser.close();

const { pages, ...rest } = cube;
const scene = {
  ...rest,
  atlas: pages.map((p, i) => ({ file: `atlas-${i}.png`, w: p.w, h: p.h })),
  tower: { ...tower, on: towerOn, off: { file: "tubes-off.png", rect: tubesRect } },
  bg: { back: bgBack, front: bgFront, traces },
};
fs.writeFileSync(path.join(out, "scene.json"), JSON.stringify(scene));
console.log(
  `wrote ${path.relative(process.cwd(), out)}/scene.json (${(JSON.stringify(scene).length / 1024).toFixed(0)} KB)`,
);
