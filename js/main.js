/* =====================================================================
   NAVIGATION & BOOT — select() runs a topic's whole sequence (roll the
   cube, open its face, fill the panel); keys, deep links, fitting the
   scene to the window, and the start-up sequence.
   ===================================================================== */
import { $$, eio, el, onFrame, reduce, tween } from "./core.js";
import { displayEl, FACES, blinkScreenLeds, buildModules, buildParts, buildScreen, buildTraces, chipFlash, fitAll, modules, pressKnob, secretsAll, setLed, wave } from "./board.js";
import { buildDisplay, buildNixie, buildTower, buildTowerParts, placeLinks, showSeg } from "./tower.js";
import { aiChatter, aiClose, aiOpen, buildAI } from "./faces/ai.js";
import { buildMobile, mobOff, mobOn } from "./faces/mobile.js";
import { buildSoftware, swClose, swOpen } from "./faces/software.js";
import { buildMaker, makClose, makSet, makStart } from "./faces/maker.js";
import { fitLabels } from "./faces/kit.js";
import { buildVault, vaultClose, vaultOpen } from "./faces/vault.js";
import { buildRabbits } from "./faces/rabbits.js";
import { buildBgCubes } from "./background.js";
import { buildCity, cityTint, UNDER } from "./city.js";
import { intro, setIntro } from "./intro.js";
import { renderPanel, switches } from "./panel.js";
import { applyQ, bring, FACE_UP, HOME, Q, rollTo } from "./orientation.js";
import { faces, glassStage, towerStage } from "./scene.js";
import { soon, stages } from "./engine/stage.js";
import { createView, fit, run, sharpness, view } from "./engine/view.js";
import { listen } from "./engine/input.js";
import { forgetText } from "./engine/layout.js";

let current = null,
  seqId = 0;
/* the topic that is open (its index in TOPICS), -1 or null for none */
export const topic = () => current;
/* the cube's last face, underneath: no topic of its own, it turns up when "HAL" is typed on the board's screen */
export const HAL = 4;
const HAL_COLOR = "#ff3b3b";
/* deep link (#ai, #maker…). Sandboxed previews forbid touching the URL: never let that break the animation */
function setHash(i) {
  try {
    if (i >= 0) history.replaceState(null, "", "#" + TOPICS[i].id);
    else history.replaceState(null, "", location.pathname + location.search);
  } catch (e) {
    /* not allowed here (e.g. sandboxed iframe) */
  }
}
const sleep = ms => new Promise(r => setTimeout(r, reduce ? 0 : ms));
const isHome = () => Math.abs(Q[0]) > 0.9999;
export async function select(i, press = false) {
  if (i === current) return;
  current = i;
  const my = ++seqId;
  const color = i === HAL ? HAL_COLOR : i >= 0 ? TOPICS[i].color : "#63c6dc";
  document.documentElement.style.setProperty("--accent", color); // the page's (focus rings, panel)…
  displayEl.style.setProperty("--accent", color); // …and the screen's
  modules.forEach((m, k) => m.classList.toggle("active", k === i));
  $$(".feed").forEach((f, k) => f.classList.toggle("active", k === i));
  switches.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
  cityTint(color);
  renderPanel(i);
  setHash(i === HAL ? -1 : i);
  const face = i === HAL ? "bottom" : FACES[i];
  if (i === HAL) soon(faces.bottom.stage, faces.back.stage); // (the maker's shows next to HAL)
  else if (face) soon(faces[face].stage);

  if (i !== HAL) stepBack(0);

  // 0) a topic face is up: roll the board back on top first. What works on that face goes on until it is out of sight
  bring(null);
  aiClose();
  mobOff();
  swClose();
  makClose();
  vaultClose();
  if (!isHome()) {
    setLed("pink", true);
    await rollTo(HOME, 900);
    if (my !== seqId) return;
  }
  // 1) the core chip fires and a pulse runs through every track in the module's colour; meanwhile, behind the cube,
  // what stands on the topic's face comes up: it is all there when the cube turns
  if (press && i >= 0 && i !== HAL) pressKnob(modules[i]._knob, 6);
  chipFlash(color);
  wave(color, i === HAL ? ["top", "front", "right", "left"] : i >= 0 ? ["top", face] : ["top", "front", "left"]);
  blinkScreenLeds(color);
  if (i < 0) {
    setLed("pink", false);
    return;
  }
  if (face === "back") makSet();
  bring(face);
  await sleep(650);
  if (my !== seqId) return;
  // 2) the cube rolls over the module's edge: the topic's own face comes up on top (HAL's: it turns right over)
  setLed("pink", true);
  if (face === "front") aiOpen();
  if (i === HAL) {
    stepBack(1);
    // the pulse has run down the cube; as the safe comes up, it climbs to it on the sides that will show
    sleep(1070).then(() => my === seqId && wave(color, ["left", "back"]));
  }
  await rollTo(FACE_UP[face], i === HAL ? 2000 : 1400);
  if (my !== seqId) return;
  if (face === "left") mobOn();
  if (face === "right") swOpen();
  if (face === "back") makStart();
  if (face === "bottom") vaultOpen();
  setLed("pink", false);
}

addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
  if (/^[1-4]$/.test(e.key)) select(+e.key - 1, true);
  else if (e.key === "ArrowRight") select(((current === HAL ? -1 : (current ?? -1)) + 1) % 4, true);
  else if (e.key === "ArrowLeft") select(((current === HAL ? 0 : (current ?? 0)) + 3) % 4, true);
  else if (e.key === "Escape") select(-1);
});
const topicFromHash = h => TOPICS.findIndex(t => "#" + t.id === h || (t.alias && "#" + t.alias === h));
addEventListener("hashchange", () => select(topicFromHash(location.hash)));

/* ---------------- fit the 1440×900 composition ---------------- */
const canvas = el("#canvas");
let back = 0, // small screens: how far the view has stepped back, 0…1, to show the columns around the cube (the safe)
  stepping = null;
function stepBack(to) {
  if (stepping) stepping.stop();
  const from = back;
  if (from === to) return;
  stepping = tween(
    900,
    t => {
      back = from + (to - from) * t;
      if (innerWidth <= 1100) resize();
    },
    eio,
  );
}
function resize() {
  const W = document.documentElement.clientWidth || innerWidth,
    H = innerHeight,
    wide = innerWidth > 1100;
  if (wide) {
    canvas.style.height = "";
    const s = Math.min(W / 1440, H / 900);
    fit({ w: W, h: H, s, tx: (W - 1440 * s) / 2, ty: (H - 900 * s) / 2 });
  } else {
    // the cube alone, the panel under it
    const s = Math.min(W / 860, 0.9),
      h = Math.round(700 * s),
      far = Math.min(W / 1420, h / 880),
      mix = (a, b) => a + (b - a) * back;
    canvas.style.height = h + UNDER + "px"; // (its end is under the panel)
    fit({ w: W, h: h + UNDER, s: mix(s, far), tx: mix(W / 2 - 600 * s, W / 2 - 722 * far), ty: mix(-120 * s, (h - 880 * far) / 2) });
  }
  towerStage.show(wide || back > 0);
  glassStage.show(wide || back > 0);
  if (back && !wide) return; // (sharp enough: it shows less than before)
  // painted again when the screen shows more (or fewer) pixels
  const k = sharpness();
  for (const s of stages) if (s.k !== k) s.repaint(k);
  if (wide) onFrame(placeLinks);
}
let sizing = 0;
addEventListener("resize", () => {
  cancelAnimationFrame(sizing);
  sizing = requestAnimationFrame(resize);
});

/* the images live in img/: once the intro is over, warm the cache so they show up
   instantly when a face or the panel needs them */
function preloadImages() {
  const load = () => [...Object.values(MOB_IMG), ...Object.values(EXP_IMG)].forEach(src => (new Image().src = src));
  if ("requestIdleCallback" in window) requestIdleCallback(load);
  else setTimeout(load, 1000);
}
/* the lettering is painted once: its fonts have to be there (two seconds at most, then with what there is) */
const FONTS = ["400 20px Michroma", "400 20px 'Chakra Petch'", "500 20px 'Chakra Petch'", "600 20px 'Chakra Petch'", "400 20px 'Share Tech Mono'"];
async function fonts() {
  const css = el("#fonts");
  if (!css.sheet) await new Promise(r => (css.addEventListener("load", r), css.addEventListener("error", r)));
  await Promise.all(FONTS.map(f => document.fonts.load(f, "Aé›·")));
}
/* everything that is sized by measuring its letters */
function fitLetters() {
  forgetText();
  fitLabels();
  fitAll();
}
/* fonts that come after the lettering was painted: once more, then */
function watchFonts() {
  const loaded = () => [...document.fonts].filter(f => f.status === "loaded").length;
  let n = loaded();
  document.fonts.addEventListener("loadingdone", () => {
    if (n === (n = loaded())) return;
    fitLetters();
    for (const s of stages) s.repaint();
  });
}

/* ---------------- boot ---------------- */
async function boot() {
  if (!createView(canvas)) {
    document.body.classList.add("no-webgl");
    canvas.insertAdjacentHTML("beforeend", "<p>The 3D scene needs WebGL, which is off in this browser. The panel has everything.</p>");
  }
  const lettering = Promise.race([fonts(), new Promise(r => setTimeout(r, 2000))]).catch(() => {});
  buildDisplay();
  buildTraces();
  buildModules();
  buildScreen();
  buildParts();
  buildTower();
  buildNixie();
  buildTowerParts();
  buildAI();
  aiChatter();
  buildMobile();
  buildMaker();
  buildSoftware();
  buildBgCubes();
  buildCity();
  buildRabbits();
  buildVault();
  fitAll(); // (every part gets its style here: done while the fonts are on their way)
  await lettering;
  fitLetters();
  watchFonts();
  resize();
  showSeg("");
  applyQ(HOME);
  setIntro();
  if (view.renderer) listen(canvas);
  run();
  const initial = topicFromHash(location.hash);
  await intro();
  placeLinks(); // (the tower stands where it stays)
  if (/[?&]safe\b/.test(location.search)) {
    const my = seqId;
    secretsAll(reduce || innerWidth <= 1100 ? 0 : 650).then(() => setTimeout(() => my === seqId && select(HAL), reduce ? 0 : 1300));
  } else select(initial);
  preloadImages();
}
boot();
