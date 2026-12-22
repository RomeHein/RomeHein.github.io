/* =====================================================================
   REPLAY — the same visit made on the first version and on this one:
   after each step, both have to say the same thing.

   node replay.mjs [panel] [phone] [maker]        all three by default
     panel   the side panel: projects, the links between its pages,
             addresses, arrow keys
     phone   the White Rabbit game, from the first carrot to the end
     maker   the maker face's game: the rabbit printed and assembled, two
             blocks placed, the carrot reached
   options: B=chrome|webkit|firefox  CALM=1 (less motion)
            (the first version is too slow in Firefox for its rabbit to jump
            on time: there, only the new build finishes the maker's game)
   ===================================================================== */
import { launch, open, serve } from "./page.mjs";

const VISITS = {
  async panel(p, note) {
    const state = async what =>
      note(what, [
        await p.evaluate(() => {
          const q = s => document.querySelector(s);
          return {
            part: q("#pPart").textContent,
            state: q("#pState").textContent,
            text: q("#pBody").textContent.length,
            links: q("#pBody").querySelectorAll("a, button").length,
            address: location.hash,
            colour: getComputedStyle(q("#panel")).getPropertyValue("--c"),
            pressed: [...document.querySelectorAll("#swRow button")].map(b => b.getAttribute("aria-pressed")).join(),
          };
        }),
        await p.js("return { app: MOB_UI.open, phone: MOB_UI.on }"),
      ]);
    const go = async (what, act, ms) => {
      await act();
      await p.waitForTimeout(ms);
      await state(what);
    };
    const click = selector => () => p.click(selector),
      address = hash => () => p.evaluate(h => void (location.hash = h), hash);
    await state("home");
    await go("AI", click("#swRow button:nth-child(2)"), 3200);
    for (const id of ["automation", "agents", "mcp", "rag", "prompts", "evals"]) {
      await go(`project ${id}`, click(`[data-proj=${id}]`), 120);
      await p.click(".p-back");
    }
    await p.click("[data-proj=agents]");
    await go("from the project to the job, on the web face", click(".proj-exp"), 5200);
    await go("from the job to its app, on the phone", click("#pBody [data-app]"), 6500);
    await go("back", click(".p-back"), 900);
    for (const id of ["nonagram", "openstrum", "widgetkit", "attest"]) {
      await go(`app ${id}`, click(`[data-app=${id}]`), 900);
      await go("back", click(".p-back"), 700);
    }
    await go("overview", click("#homeBtn"), 1800);
    await go("#maker", address("#maker"), 4500);
    await go("→", () => p.keyboard.press("ArrowRight"), 5200);
    await go("←", () => p.keyboard.press("ArrowLeft"), 5200);
    await go("no address", address(""), 3500);
  },

  async phone(p, note) {
    const say = async (what, code) => note(what, await p.js(`return ${code}`)),
      display = "RB.lcd.map(b => b.textContent).join('')";
    // one thing on the rabbit's way, where it is headed
    const meet = thing =>
      p.js(`RB.nextAt = 1e9; RB.objs = [{ x: RB.p, d: 1.9, seed: 1, hw: 0.15, h: 0, z: 7, ...arg }];`, thing);
    await p.keyboard.press("1");
    await p.until("MOB_UI.on");
    await p.waitForTimeout(1500);
    await p.press(526, 367);
    await p.until("RB.active && RB.pad.con.classList.contains('up')");
    await say("open", "[RB.state, MOB_UI.open, RB.pad.con.className, RB.pad.doors.className]");
    await p.waitForTimeout(700);
    await p.keyboard.press("Space");
    await p.until("RB.state === 'run'");
    await meet({ kind: "carrot" });
    await p.until("RB.got === 1");
    await say("a carrot", `[RB.got, ${display}, RB.flash && RB.flash.txt]`);
    await meet({ kind: "crate", h: 11, z: undefined });
    await p.until("RB.got === 0");
    await say("a crate", "[RB.got, RB.flash && RB.flash.txt, RB.hit > 0]");
    await p.waitForTimeout(1500);
    await meet({ kind: "hurdle", h: 10, hw: 0.37, z: undefined, d: 1.75 });
    await p.keyboard.press("ArrowUp");
    await p.waitForTimeout(900);
    await say("jumped over a hurdle", "[RB.hit, RB.z]");
    await p.js("RB.got = 4; RB.inv = 0");
    await meet({ kind: "carrot" });
    await p.until("RB.dark");
    await p.waitForTimeout(1200);
    await say("in the dark", `[RB.lcd.map(b => b.className), ${display}]`);
    await p.until("!RB.dark");
    await p.waitForTimeout(1500);
    await say("the lights are back", `[RB.state, RB.solved, RB.cells.className, ${display}]`);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(1800);
    await say("closed", "[RB.state, RB.active, MOB_UI.open, RB.pad.con.className, RB.pad.doors.className]");
  },

  async maker(p, note, kind) {
    const MODEL = [487, 500], // the printer's two buttons
      PRINT = [524, 480],
      selected = () => p.js("return MR_MODELS[MR.sel].id"),
      message = () => p.js("return (MR.msg && MR.msg.txt) || ''"),
      whole = v => v.map(Math.round);
    // where a point of the face is in the window
    const at = (x, y) =>
      p.js(
        kind === "new"
          ? `const [x, y] = mkProject()(...arg), r = view.canvas.getBoundingClientRect();
             return [r.left + view.tx + x * view.s, r.top + view.ty + y * view.s];`
          : `const [x, y] = mkProject(qMat(Q), ...arg), r = document.querySelector("#world").getBoundingClientRect();
             return [r.left + (x * r.width) / 1440, r.top + (y * r.width) / 1440];`,
        [x, y, 0],
      );
    const print = async id => {
      for (let i = 0; i < 9 && (await selected()) !== id; i++) await p.press(...MODEL);
      let said;
      do {
        await p.press(...PRINT);
        await p.waitForTimeout(120);
        said = await message();
      } while (/QUEUE IS FULL|WAIT FOR/.test(said));
      note(`print ${id}`, [await selected(), said]);
    };
    const place = async (x, y) => {
      await p.until("MR.placing", 60000);
      await p.rate(1);
      await p.mouse.move(...(await at(x, y)), { steps: 6 });
      await p.waitForTimeout(400);
      await p.press(...(await at(x, y)));
      await p.rate(4);
      await p.until("!MR.placing");
      note("placed", await p.js("return [MR.blocks.length, MR.msg && MR.msg.txt]"));
    };
    // the rabbit led to a point with the arrow keys; it jumps once `when(rabbit)` says so
    const down = new Set();
    const hold = async keys => {
      for (const k of down) if (!keys.includes(k)) down.delete(k), await p.keyboard.up(k);
      for (const k of keys) if (!down.has(k)) down.add(k), await p.keyboard.down(k);
    };
    const lead = async (x, y, when) => {
      for (const end = Date.now() + 6000; Date.now() < end; await p.waitForTimeout(12)) {
        const r = await p.js("const R = MR.rb; return { x: R.x, y: R.y, dirs: R.dirs }"),
          dx = x - r.x,
          dy = y - r.y,
          d = Math.hypot(dx, dy);
        if (d < 3) break;
        const [right, down] = r.dirs.map(v => (dx * v[0] + dy * v[1]) / d);
        await hold([
          ...(right > 0.38 ? ["ArrowRight"] : right < -0.38 ? ["ArrowLeft"] : []),
          ...(down > 0.38 ? ["ArrowDown"] : down < -0.38 ? ["ArrowUp"] : []),
        ]);
        if (when && when(r)) {
          when = null;
          await p.keyboard.press("Space", { delay: 60 });
        }
      }
      await hold([]);
      await p.waitForTimeout(350);
    };
    const stands = async what => note(what, whole([await p.js("return MR.rb.z")]));

    await p.keyboard.press("4");
    await p.until("MK.ready");
    await p.waitForTimeout(500);
    await print("head"); // refused: a rabbit starts with its legs
    await p.rate(4);
    for (const id of ["legs", "body", "head"]) await print(id);
    await p.until("MR.rb && MR.rb.alive", 90000);
    note("the rabbit is alive", await message());
    for (const id of ["cube", "block", "carrot"]) await print(id);
    await place(181, 157);
    await place(204, 157);
    await p.until("MR.carrot", 60000);
    note("the carrot is out", await p.js("return [MR.blocks.length, MR.msg && MR.msg.txt]"));
    await p.rate(1);
    await lead(150, 140);
    await stands("by the cube");
    await lead(181, 157, r => r.x > 152);
    await stands("on the cube");
    await lead(204, 157, () => true);
    await stands("on the block");
    const jump = lead(205, 200, () => true);
    await p.until("MR.solved", 9000);
    await jump;
    note("the carrot is reached", await message());
    await p.waitForTimeout(8000);
    note("after the blackout", await p.js("return [MR.solved, MR.blocks.length, !!MR.rb, MK.mode]"));
  },
};

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VISITS);
for (const w of wanted) if (!VISITS[w]) throw new Error(`no such visit: ${w}`);
const browser = await launch(process.env.B),
  base = await serve();
let differences = 0;
for (const name of wanted) {
  const [live, now] = await Promise.all(
    ["live", "new"].map(async kind => {
      const page = await open(browser, base, kind, { scale: 1, calm: !!process.env.CALM, fast: name === "maker" }),
        notes = [];
      await VISITS[name](page, (what, value) => notes.push([what, JSON.stringify(value)]), kind).catch(e =>
        notes.push(["stopped", e.message]),
      );
      await page.context().close();
      return notes;
    }),
  );
  for (let i = 0; i < Math.max(live.length, now.length); i++) {
    const [a, b] = [live[i] || ["", "nothing"], now[i] || ["", "nothing"]],
      same = a[1] === b[1] && a[0] !== "stopped";
    if (!same) differences++;
    console.log(same ? "same  " : "DIFFER", `${name}: ${a[0] || b[0]}  ${a[1].slice(0, 150)}${same ? "" : `\n       new: ${b[1]}`}`);
  }
}
console.log(differences ? `${differences} differences` : "the same all along");
await browser.close();
process.exitCode = differences ? 1 : 0;
