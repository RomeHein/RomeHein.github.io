/* =====================================================================
   COMPARE — the first version of the site and this one taken through the same steps
   at the same time, and pictures of both, side by side (the first on the left).

   node compare.mjs key:2 3000 shot:ai key:4 6000 shot:maker
   steps:   a number (ms to wait) · key:X · keydown:X · keyup:X · type:text
            click:x,y · move:x,y · down:x,y · up · js:code · shot:name
   options: B=chrome|webkit|firefox  OUT=folder  W=, H= (the window)
            CLIP=x,y,w,h  CALM=1 (less motion)  TOUCH=1  INTRO=1 (played)
   ===================================================================== */
import { mkdir } from "node:fs/promises";
import { launch, open, serve } from "./page.mjs";

const { B, OUT = "out", W = 1440, H = 900, CLIP, CALM, TOUCH, INTRO } = process.env,
  steps = process.argv.slice(2),
  numbers = s => s.split(",").map(Number);
if (!steps.length) {
  console.log("node compare.mjs <step>…   for example: key:2 3000 shot:ai   (all the steps: at the top of this file)");
  process.exit(1);
}
const [x, y, width, height] = numbers(CLIP || `0,0,${W},${H}`),
  clip = { x, y, width, height },
  shots = {}; // name → [live, new]

const DO = {
  key: (p, v) => p.keyboard.press(v),
  keydown: (p, v) => p.keyboard.down(v),
  keyup: (p, v) => p.keyboard.up(v),
  type: (p, v) => p.keyboard.type(v, { delay: 40 }),
  click: (p, v) => p.press(...numbers(v)),
  move: (p, v) => p.mouse.move(...numbers(v), { steps: 4 }),
  down: (p, v) => p.mouse.move(...numbers(v)).then(() => p.mouse.down()),
  up: p => p.mouse.up(),
  js: async (p, v, i) => {
    const result = await p.js(v);
    if (result !== undefined) console.log(i ? "new: " : "live:", JSON.stringify(result));
  },
  shot: async (p, v, i) => ((shots[v] = shots[v] || [])[i] = await p.screenshot({ clip })),
};
const todo = steps.map(step => {
  const [, name, value] = step.match(/^(\w+)(?::([\s\S]*))?$/) || [];
  if (/^\d+$/.test(step)) return p => p.waitForTimeout(+step);
  if (DO[name]) return (p, i) => DO[name](p, value, i);
  throw new Error(`no such step: ${step}`);
});

await mkdir(OUT, { recursive: true });
const browser = await launch(B),
  base = await serve(),
  options = { width: +W, height: +H, calm: !!CALM, touch: !!TOUCH, intro: !!INTRO },
  pages = await Promise.all(["live", "new"].map(kind => open(browser, base, kind, options)));
await Promise.all(
  pages.map(async (p, i) => {
    for (const fn of todo) await fn(p, i);
  }),
);
/* both pictures on one page, and a picture of it */
const sheet = await browser.newPage({ viewport: { width: width * 2 + 12, height }, deviceScaleFactor: 1 });
for (const [name, pair] of Object.entries(shots)) {
  const img = b => `<img width="${width}" src="data:image/png;base64,${b.toString("base64")}">`;
  await sheet.setContent(`<body style="margin:0;background:red;display:flex;gap:12px">${pair.map(img).join("")}`);
  await sheet.waitForFunction(() => [...document.images].every(i => i.complete));
  await sheet.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`${OUT}/${name}.png`);
}
await browser.close();
