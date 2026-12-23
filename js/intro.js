/* =====================================================================
   INTRO — the columns and the tower pop up out of the board, the cube falls
   onto its pads; a pick-and-place column lowers the core chip onto its pads; everything powers up.
   ===================================================================== */
import { $, $$, box, div, eout, hurry, reduce, tween, view } from "./core.js";
import { TOWER, board, placeTower } from "./scene.js";
import { BGC, SEATS, bgPulse } from "./background.js";
import { CHIPBOX, TERM, chipFlash, typeScreen } from "./board.js";
import { nixieWarmUp, marqueeTick } from "./tower.js";
import { sinkCube } from "./orientation.js";
import { cityPower, cityShadow, cityWave, WAVE_MS } from "./city.js";

export const INTRO = { dark: true };
const easeBack = t => {
  const c = 1.25,
    u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
function powerUp() {
  INTRO.dark = false;
  setTimeout(bgPulse, reduce ? 0 : 600);
  if (!skipped()) tween(2600, cityPower, eout); // the city lights up, from the cube outwards
  // the copper lights up slowly
  const copper = $$(".board-svg, .face-svg");
  for (const s of copper) s.style.transition = "fill 1.2s";
  $("#world").classList.remove("off");
  setTimeout(() => copper.forEach(s => (s.style.transition = "")), 1500);
  typeScreen("ROMAIN CAYZAC", "RC-BOARD", IDLE_SCREEN).then(() => (TERM.on = true)); // then it takes the keyboard
  nixieWarmUp();
  setTimeout(marqueeTick, reduce ? 0 : 700);
  document.body.classList.remove("intro");
}
const skipped = () => reduce || !view.renderer;
/* a column (its place in BGC.cubes) or the tower, out of the board: 0 flush with it, 1 in place */
function rise(i, t) {
  const { g, c } = BGC.cubes[i],
    dy = c.H * 0.8165 * (1 - t);
  g.style.transform = `translateY(${dy.toFixed(1)}px)`;
  if (c.seat) SEATS[c.seat.id].put(dy, 1);
  cityShadow(2 + i, Math.max(0, Math.min(1, t)));
}
function riseTower(t) {
  placeTower((TOWER.foot + 700) * 0.8165 * (1 - t));
  cityShadow(1, Math.max(0, Math.min(1, t)));
}
const HIGH = 1300; // px: where the cube falls from, out of view
/* before the first frame is drawn: only the board, in the dark, the columns' tops level with it */
export function setIntro() {
  if (skipped()) return;
  $("#world").classList.add("off");
  cityPower(0);
  cityWave(0);
  sinkCube(-HIGH);
  cityShadow(0, 0);
  riseTower(0);
  BGC.cubes.forEach((_, i) => rise(i, 0));
  CHIPBOX.r.style.visibility = "hidden"; // not there while the cube falls
}
export async function intro() {
  if (skipped()) return powerUp();
  hurry(6000);
  await wait(500);
  // 1) the columns and the tower pop up out of the board, from the back to the front
  const up = (after, ms, fn) => wait(after).then(() => tween(ms, fn, easeBack));
  BGC.cubes.forEach((_, i) => up([0, 130, 330, 480][i], 900, t => rise(i, t)));
  up(180, 1050, riseTower);
  await wait(950);
  // 2) the cube falls onto its pads: a wave runs through the board, the buildings pop up on its way, and it bounces once, barely
  const fall = (from, ms, ease) =>
    tween(
      ms,
      t => {
        const h = from * (1 - t);
        sinkCube(-h);
        cityShadow(0, Math.max(0, 1 - h / 420) ** 2);
      },
      ease,
    );
  await fall(HIGH, 620, t => t * t);
  tween(WAVE_MS, t => cityWave(WAVE_MS * t), t => t);
  await fall(16, 220, t => (2 * t - 1) ** 2); // (up and down again)
  await wait(120);
  // 3) the pick-and-place column (high above the view) lowers the chip onto its pads; a light pool gathers underneath
  const col = div("mk-g", board, { left: 280, top: 280 });
  box(col, -20, -20, 40, 40, 10, "col-nozzle", 14);
  box(col, -34, -34, 68, 68, 16, "col-head", 24);
  box(col, -9, -9, 18, 18, 1100, "col-shaft", 40);
  const glow = div("intro-glow", board, { left: 280, top: 280 }),
    ring = div("intro-ring", board, { left: 280, top: 280 });
  const setLift = dz => (CHIPBOX.r.style.transform = col.style.transform = `translateZ(${dz.toFixed(1)}px)`);
  setLift(760);
  CHIPBOX.r.style.visibility = "";
  await tween(
    1250,
    t => {
      setLift(760 * (1 - t));
      glow.style.opacity = 0.15 + 0.6 * t;
    },
    t => 1 - Math.pow(1 - t, 3.2),
  );
  setLift(0);
  ring.classList.add("go");
  glow.style.opacity = 1;
  chipFlash("#63c6dc");
  await wait(180);
  // 4) the column lets go and shoots back up; 5) power-up
  tween(700, t => {
    col.style.transform = `translateZ(${(900 * t * t).toFixed(1)}px)`;
    glow.style.opacity = 1 - t;
  }).then(() => {
    col.remove();
    glow.remove();
    ring.remove();
  });
  powerUp();
}
