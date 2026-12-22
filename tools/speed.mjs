/* =====================================================================
   SPEED — what each face costs: the processor time of all the browser's
   processes (100 % is one core), and how smoothly the frames come.

   node speed.mjs [live] [new]          both by default, one after the other
   options: B=chrome|webkit|firefox  T=5000 (ms measured on each face)
            HEADED=1 (a visible window, nearer to what a visitor gets)
   To compare two measures, close what else keeps the computer busy, and
   leave the window in front. (A processor with little to do slows down,
   and the same work then takes more of its time: the lowest figures look
   higher than they are.) macOS and Linux.
   ===================================================================== */
import { execSync } from "node:child_process";
import { engineOf, open, serve } from "./page.mjs";

const { B = "chrome", T = 5000 } = process.env,
  WINDOW = { width: 1512, height: 860 }, // a 14-inch MacBook's
  kinds = process.argv.slice(2).length ? process.argv.slice(2) : ["live", "new"],
  sleep = ms => new Promise(r => setTimeout(r, ms));

/* seconds of processor time so far, of the browser's processes (`ps` writes [days-]hours:minutes:seconds) */
const seconds = t => {
  const [clock, days = 0] = t.split("-").reverse();
  return clock.split(":").reduce((s, v) => s * 60 + +v, 0) + days * 86400;
};
function spent(root) {
  const all = execSync("ps -axo pid=,ppid=,time=,command=", { maxBuffer: 1 << 26 })
    .toString()
    .split("\n")
    .map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, parent, time, command]) => ({ pid: +pid, parent: +parent, time: seconds(time), command }));
  const ours = new Set([root]);
  for (let n = 0; n < ours.size; ) {
    n = ours.size;
    for (const p of all) if (ours.has(p.parent)) ours.add(p.pid);
  }
  // (WebKit's helpers are not its children)
  return all
    .filter(p => ours.has(p.pid) || (B === "webkit" && p.command.includes("ms-playwright/webkit")))
    .reduce((s, p) => s + p.time, 0);
}

for (const kind of kinds) {
  const [engine, options] = engineOf(B),
    server = await engine.launchServer(options),
    browser = await engine.connect(server.wsEndpoint()),
    page = await open(browser, await serve(), kind, { ...WINDOW, intro: true });
  await page.evaluate(() => {
    window.__frames = [];
    const tick = now => (window.__frames.push(now), requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  });
  await sleep(6000);
  console.log(`\n${kind}, in ${B}${process.env.HEADED ? "" : " (no window)"}\n${" ".repeat(18)}one core   frames/s   longest frame`);
  const measure = async (what, ms, act) => {
    const root = server.process().pid,
      cpu = spent(root),
      from = performance.now();
    await page.evaluate(() => (window.__frames.length = 0));
    if (act) await act();
    await sleep(ms);
    const frames = await page.evaluate(() => [...window.__frames]),
      share = ((spent(root) - cpu) / (performance.now() - from)) * 1e5,
      gaps = frames.slice(1).map((t, i) => t - frames[i]);
    const rate = (gaps.length / (frames.at(-1) - frames[0])) * 1000;
    console.log(
      `${what.padEnd(16)} ${share.toFixed(0).padStart(7)} % ${rate.toFixed(0).padStart(9)} ${Math.max(...gaps).toFixed(0).padStart(12)} ms`,
    );
  };
  await measure("home", +T);
  for (const [face, key] of [
    ["AI", "2"],
    ["web", "3"],
    ["maker", "4"],
    ["mobile", "1"],
  ]) {
    await measure(`turning to ${face}`, 3500, () => page.keyboard.press(key));
    await sleep(3000);
    await measure(face, +T);
  }
  // the White Rabbit game, behind the phone
  const s = Math.min(WINDOW.width / 1440, WINDOW.height / 900);
  await page.press((WINDOW.width - 1440 * s) / 2 + 526 * s, (WINDOW.height - 900 * s) / 2 + 367 * s);
  await sleep(1800);
  await page.keyboard.press("Space");
  await measure("rabbit game", +T);
  await browser.close();
  await server.close();
}
process.exit(0);
