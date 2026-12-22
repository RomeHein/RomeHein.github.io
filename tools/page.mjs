/* =====================================================================
   PAGE — what the other tools share: the repository served on a free port,
   a browser, and the two versions of the site opened in it, "live" (the
   first one, in DOM and CSS 3D, read from the history) and "new".
   ===================================================================== */
import http from "node:http";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { chromium, firefox, webkit } from "playwright";

export const ROOT = resolve(import.meta.dirname, "..");
const FIRST = "411d1d1"; // the last commit with the first version, served at /first/
const first = path => execFileSync("git", ["show", `${FIRST}:${path}`], { cwd: ROOT, maxBuffer: 1 << 26, stdio: "pipe" });
const TYPES = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

/* the site's address: URL=… for one that is already served */
export async function serve() {
  if (process.env.URL) return process.env.URL.replace(/\/$/, "");
  const server = http.createServer(async (req, res) => {
    const asked = decodeURIComponent(req.url.split("?")[0]),
      path = asked.endsWith("/") ? asked + "index.html" : asked,
      file = join(ROOT, path);
    let body = null;
    try {
      if (path.startsWith("/first/")) body = first(path.slice(7));
      else if (file.startsWith(ROOT + sep)) body = await readFile(file);
    } catch {} // (not found)
    res.writeHead(body ? 200 : 404, { "content-type": TYPES[extname(file).slice(1)] || "application/octet-stream" });
    res.end(body || "");
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  server.unref();
  return `http://127.0.0.1:${server.address().port}`;
}

const ENGINES = { chrome: chromium, webkit, firefox };
/* chrome is the installed one; the other two are Playwright's (npx playwright install webkit firefox) */
export const engineOf = name => [
  ENGINES[name],
  { headless: !process.env.HEADED, ...(name === "chrome" ? { channel: "chrome" } : {}) },
];
export async function launch(name = "chrome") {
  const [engine, options] = engineOf(name);
  return engine.launch(options);
}

/* The page's clock, which __rate(k) makes k times faster. Only the scripts' time: the live site's CSS animations keep
   their own */
function clock() {
  let k = 1,
    t0 = performance.now(),
    v0 = t0;
  const now = performance.now.bind(performance),
    at = t => v0 + (t - t0) * k,
    epoch = Date.now() - now(),
    later = window.setTimeout.bind(window),
    every = window.setInterval.bind(window),
    frame = window.requestAnimationFrame.bind(window);
  window.__rate = n => {
    const t = now();
    v0 = at(t);
    t0 = t;
    k = n;
  };
  performance.now = () => at(now());
  Date.now = () => epoch + at(now());
  window.setTimeout = (f, d, ...a) => later(f, (d || 0) / k, ...a);
  window.setInterval = (f, d, ...a) => every(f, (d || 0) / k, ...a);
  window.requestAnimationFrame = f => frame(t => f(at(t)));
}

/* the modules whose names a script can use in the new build (in the live site they are all global) */
const MODULES = [
  "orientation",
  "board",
  "blackout",
  "engine/input",
  "faces/maker",
  "faces/maker-rabbit",
  "faces/mobile",
  "faces/rabbit",
  "core",
];

/* One version, once its intro is over (skipped, unless `intro`). `calm`: a visitor who asks for less motion; `fast`:
   with the clock above. On the page: rate(k), js(code, arg) runs code with the scene's names at hand, until(condition)
   waits, press(x, y) */
export async function open(
  browser,
  base,
  kind,
  { width = 1440, height = 900, scale = 2, touch = false, calm = false, intro = false, fast = false } = {},
) {
  const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      hasTouch: touch,
      reducedMotion: calm ? "reduce" : "no-preference",
    }),
    page = await context.newPage();
  page.on("console", m => {
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) console.log(`${kind}: ${m.text().slice(0, 400)}`);
  });
  page.on("pageerror", e => console.log(`${kind}: ${(e.stack || e.message).slice(0, 800)}`));
  if (fast) await page.addInitScript(clock);
  const rewrite = (file, from, to) =>
    page.route(file, async route => {
      const response = await route.fetch(),
        text = await response.text();
      if (!text.includes(from)) console.log(`${file} has changed: its intro is not skipped`);
      await route.fulfill({ response, body: text.replace(from, to) });
    });
  if (!intro && kind === "live")
    await rewrite("**/js/intro.js", "  if (reduce) {\n    powerUp();", "  if (true) {\n    powerUp();");
  if (!intro && kind === "new")
    await rewrite(
      "**/js/main.js",
      "await intro();",
      `const { clock } = await import("./engine/motion.js"); clock.still = true; await intro(); clock.still = ${calm};`,
    );
  await page.goto(base + (kind === "live" ? "/first/" : "/"));
  await page.waitForFunction(
    () => document.readyState === "complete" && !document.body.classList.contains("intro"),
    null,
    { timeout: 30000 },
  );
  await page.waitForTimeout(800);

  page.rate = k => page.evaluate(k => window.__rate(k), k);
  page.js = (code, arg) =>
    page.evaluate(
      async ([code, arg, modules]) => {
        if (!modules) return (0, eval)(`(async arg => { ${code} })`)(arg);
        const names = Object.assign({}, ...(await Promise.all(modules.map(m => import(`/js/${m}.js`)))));
        return new Function("arg", ...Object.keys(names), `return (async () => { ${code} })()`)(
          arg,
          ...Object.values(names),
        );
      },
      [code, arg, kind === "new" && MODULES],
    );
  page.until = async (condition, ms = 30000) => {
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(40))
      if (await page.js(`return !!(${condition})`)) return;
    throw new Error(`${kind}: "${condition}" did not come true in ${ms / 1000} s`);
  };
  page.press = async (x, y) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(60);
    await page.mouse.up();
  };
  return page;
}
