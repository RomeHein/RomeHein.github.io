/* =====================================================================
   INTRO — the cube rises out of the dark, then the tower; a pick-and-place
   column lowers the core chip onto its pads; everything powers up.
   ===================================================================== */
import { $, $$, box, div, eout, hurry, reduce, tween, view } from "./core.js";
import { board, placeTower } from "./scene.js";
import { BGC, SEATS, bgPulse } from "./background.js";
import { CHIPBOX, TERM, chipFlash, typeScreen } from "./board.js";
import { nixieWarmUp, marqueeTick } from "./tower.js";
import { sinkCube } from "./orientation.js";
import { cityPower, cityShadow } from "./city.js";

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
/* before the first frame is drawn: everything is down, in the dark */
export function setIntro() {
  if (skipped()) return;
  $("#world").classList.add("off");
  cityPower(0);
  for (let i = 0; i < 6; i++) cityShadow(i, 0);
  sinkCube(820);
  placeTower(1000);
  BGC.cubes.forEach(({ g, c }) => {
    g.style.transform = "translateY(700px)";
    g.style.opacity = 0;
    if (c.seat) SEATS[c.seat.id].put(700, 0);
  });
  CHIPBOX.r.style.visibility = "hidden"; // not there while the cube rises
}
export async function intro() {
  if (skipped()) return powerUp();
  hurry(6000);
  await wait(250);
  BGC.cubes.forEach(({ g, c }, i) =>
    setTimeout(
      () =>
        tween(
          1400,
          t => {
            g.style.transform = `translateY(${(700 * (1 - t)).toFixed(1)}px)`;
            g.style.opacity = Math.min(1, t * 1.6);
            cityShadow(2 + i, Math.min(1, t * t));
            if (c.seat) SEATS[c.seat.id].put(700 * (1 - t), Math.min(1, t * 1.6));
          },
          easeBack,
        ),
      c.layer === "front" ? 1500 : 120 * i,
    ),
  );
  // 1) the cube rises out of the dark, 2) the tower follows
  const cubeUp = tween(1250, t => (sinkCube(820 * (1 - t)), cityShadow(0, Math.min(1, t * t))), easeBack);
  await wait(550);
  await tween(1150, t => (placeTower(1000 * (1 - t)), cityShadow(1, Math.min(1, t * t))), easeBack);
  await cubeUp;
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
    1500,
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
