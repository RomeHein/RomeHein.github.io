/* =====================================================================
   BACKGROUND CUBES — dimmer cubes around the scene, drawn flat with the
   scene's exact isometric projection (the camera never moves). A few
   traces each; now and then one carries a pulse of light. Four of them have
   a seat on top, soldered to their traces, for a rabbit (faces/rabbits.js).
   ===================================================================== */
import { div, reduce } from "./core.js";
import { SILLS, bgBack, bgFront } from "./scene.js";
import { ROLL } from "./orientation.js";

export const BGC = { cubes: [], traces: [] };
/* H: how tall it is, so that it stands on the board under the cube (city.js), clear of its neighbours;
   seat: whose rabbit, and where on the column's top */
const BG_LAYOUT = [
  { layer: "back", cx: 470, cy: 70, S: 190, H: 640, seat: { id: "mobile", u: 63, v: 127, back: [58, 84, 70] } },
  { layer: "back", cx: 930, cy: 118, S: 170, H: 590, seat: { id: "maker", u: 80, v: 90, back: [66, 50, 72] } },
  { layer: "back", cx: 1330, cy: 700, S: 260, H: 312, seat: { id: "web", u: 208, v: 139, back: [112, 78, 96] } },
  { layer: "front", cx: 30, cy: 862, S: 300, H: 300, seat: { id: "ai", u: 224, v: 126, back: [100, 72, 88] } },
];
/* the seats: { at: where it is in the world, g: its column, feeds: the light in its traces } */
export const SEATS = {};
export const SEAT = { r: 31, pads: [-11, 0, 11], out: 41 }; // the foot's radius; its pads, on three sides, and how far out they go
const ROOT = 60; // px of a column under the board: it comes out a little too far before it settles (intro.js)
const GRADIENTS = `<defs><linearGradient id="bgcLit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2383"/><stop offset=".6" stop-color="#2a1868"/><stop offset="1" stop-color="#1c1050"/></linearGradient>
    <linearGradient id="bgcDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1050"/><stop offset="1" stop-color="#080a3a"/></linearGradient></defs>`;
export function buildBgCubes() {
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  BG_LAYOUT.forEach(c => {
    const { cx, cy, S } = c,
      H = c.H + ROOT,
      k = 0.7071,
      q = 0.4082,
      r = 0.8165;
    const top = (u, v) => {
      const x = u - S / 2,
        z = v - S / 2;
      return [cx + (x + z) * k, cy + q * (z - x)];
    };
    const left = (v, y) => {
      const z = v - S / 2;
      return [cx + (-S / 2 + z) * k, cy + r * y + q * (z + S / 2)];
    };
    const frontF = (u, y) => {
      const x = u - S / 2;
      return [cx + (x + S / 2) * k, cy + r * y + q * (S / 2 - x)];
    };
    const poly = pts => pts.map(p => p.map(n => n.toFixed(1)).join(",")).join(" ");
    let h = `<polygon class="bgc-left" points="${poly([left(0, 0), left(S, 0), left(S, H), left(0, H)])}"/>
      <polygon class="bgc-front" points="${poly([frontF(0, 0), frontF(S, 0), frontF(S, H), frontF(0, H)])}"/>`,
      lid = `<polygon class="bgc-top" points="${poly([top(0, 0), top(S, 0), top(S, S), top(0, S)])}"/>
      <polyline class="bgc-edge" points="${poly([top(0, 0), top(0, S), top(S, S)])}"/>`;
    // traces: a few 45° runs on each visible face, ending on vias
    const G = S / 12,
      paths = [];
    for (let t = 0; t < 4; t++) {
      // top face, from the far edge inward
      const u0 = G * (2 + Math.floor(rnd() * 8)),
        pts = [[u0, 0]];
      let u = u0,
        v = 0;
      const n = 3 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        if (rnd() < 0.4) {
          u += rnd() < 0.5 ? -G : G;
          v += G;
        } else v += G;
        pts.push([Math.max(G, Math.min(S - G, u)), v]);
      }
      paths.push({ pts: pts.map(([a, b]) => top(a, b)), on: true });
    }
    for (let t = 0; t < 3; t++) {
      // left face, down from the top edge
      const v0 = G * (2 + Math.floor(rnd() * 8)),
        pts = [[v0, 0]];
      let v = v0,
        y = 0;
      for (let i = 0; i < 4 + Math.floor(rnd() * 3); i++) {
        if (rnd() < 0.35) {
          v += rnd() < 0.5 ? -G : G;
          y += G;
        } else y += G * 1.4;
        pts.push([v, y]);
      }
      paths.push({ pts: pts.map(([a, b]) => left(a, b)) });
    }
    for (let t = 0; t < 3; t++) {
      // front face
      const u0 = G * (2 + Math.floor(rnd() * 8)),
        pts = [[u0, 0]];
      let u = u0,
        y = 0;
      for (let i = 0; i < 4 + Math.floor(rnd() * 3); i++) {
        if (rnd() < 0.35) {
          u += rnd() < 0.5 ? -G : G;
          y += G;
        } else y += G * 1.4;
        pts.push([u, y]);
      }
      paths.push({ pts: pts.map(([a, b]) => frontF(a, b)) });
    }
    const line = pts => "M" + pts.map(p => p.map(n => n.toFixed(1)).join(" ")).join("L"),
      via = ([x, y]) => `<ellipse class="bgc-via" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(S / 60).toFixed(1)}" ry="${(S / 85).toFixed(1)}"/>`;
    let light = "";
    if (c.seat) {
      const { up, down, runs, socket } = seatTraces(c, G, top, left, frontF);
      h += down.map(p => `<path class="bgc-tr seat" d="${line(p)}"/>${via(p[0])}`).join("");
      lid += up.map(p => `<path class="bgc-tr seat" d="${line(p.pts)}"/>${p.via ? via(p.pts[0]) : ""}`).join("") + socket;
      light = runs.map(p => `<path class="live bgc-pulse" d="${line(p)}"/><path class="live bgc-feed ${c.seat.id}" d="${line(p)}"/>`).join("");
    } else
      paths.forEach(({ pts, on }) => {
        const d = line(pts),
          s = `<path class="bgc-tr" d="${d}"/>${via(pts[pts.length - 1])}`;
        if (on) lid += s;
        else h += s;
        light += `<path class="live bgc-pulse" d="${d}"/>`;
      });
    // each cube is two drawings, cropped to its outline: its sides, and its top, less blurred when something stands on it
    const x0 = cx - S * k - 4,
      y0 = cy - S * q - 4,
      w = 2 * S * k + 8,
      hh = 2 * S * q + H * r + 8;
    const g = div("bgc", c.layer === "front" ? bgFront : bgBack, { left: x0, top: y0, width: w, height: hh });
    [
      [hh, GRADIENTS + h, ""],
      [2 * S * q + 8, lid + light, c.seat ? " lid seat" : " lid"],
    ].forEach(([tall, inner, cls]) => {
      const s = div("bgc-draw" + cls, g, { width: w, height: tall }, "svg");
      s.setAttribute("viewBox", `${x0} ${y0} ${w} ${tall}`);
      s.innerHTML = inner;
    });
    g.style.opacity = 1; // (seen through, they would show the city behind them)
    g.querySelectorAll(".bgc-pulse").forEach(el => BGC.traces.push(el));
    SILLS[c.layer].find(v => !v.w).set(cx, S * k, cy + S * q + c.H * r, 1);
    BGC.cubes.push({ g, c });
    if (c.seat) SEATS[c.seat.id] = { at: top(c.seat.u, c.seat.v), g, feeds: g.querySelectorAll(".bgc-feed") };
  });
}
/* The copper of a column with a seat. Three traces come up each visible side, over the edge, and end on the seat's pads;
   three more leave it for vias further back. up: what is on the top, down: on the sides, runs: whole, towards the seat */
function seatTraces({ S, seat }, G, top, left, frontF) {
  const { u, v } = seat,
    { pads, out } = SEAT,
    up = [],
    down = [],
    runs = [];
  // `gap`: from the edge to the seat's middle; `mid`: where the seat is along that edge
  const bundle = (gap, mid, onTop, onSide) => {
    const room = gap - out - 3,
      spread = Math.min(2 * G, 11 + Math.max(0, room - 4) * 0.8);
    pads.forEach((p, i) => {
      const e = Math.max(G * 0.8, Math.min(S - G * 0.8, mid + (i - 1) * spread)), // where it goes over the edge
        t = mid + p,
        a = onTop([
          [0, e],
          [room - Math.abs(t - e), e],
          [room, t],
          [gap - out + 8, t],
        ]);
      // down the side: a step outwards (the middle one: none), then straight, to a via
      const y = G * [3.2, 5.4, 2.4][i],
        far = Math.max(G * 0.8, Math.min(S - G * 0.8, e + (i - 1) * G)),
        b = onSide([
          [e, 0],
          [e, y],
          [far, y + Math.abs(far - e)],
          [far, y + G * [4.5, 3.6, 5.8][i]],
        ]).reverse();
      up.push({ pts: a });
      down.push(b);
      runs.push([...b, ...a.slice(1)]);
    });
  };
  bundle(u, v, l => l.map(([d, t]) => top(d, t)), l => l.map(([t, y]) => left(t, y)));
  bundle(S - v, u, l => l.map(([d, t]) => top(t, S - d)), l => l.map(([t, y]) => frontF(t, y)));
  pads.forEach((p, i) => {
    const y = v - seat.back[i],
      x = Math.max(G * 0.6, Math.min(S - G * 0.6, u + p + (i - 1) * G)),
      k = Math.abs(x - u - p),
      pts = [
        [x, y],
        [x, v - out - 5 - k],
        [u + p, v - out - 5],
        [u + p, v - out + 8],
      ].map(q => top(...q));
    up.push({ pts, via: true });
    runs.push(pts);
  });
  // where the seat is soldered: its outline in white ink, and the pads
  const poly = pts => pts.map(p => p.map(n => n.toFixed(1)).join(",")).join(" "),
    pad = (x0, y0, x1, y1) => `<polygon class="bgc-pad" points="${poly([top(u + x0, v + y0), top(u + x1, v + y0), top(u + x1, v + y1), top(u + x0, v + y1)])}"/>`,
    ink = Array.from({ length: 48 }, (_, i) => top(u + (SEAT.r + 4) * Math.cos((i * Math.PI) / 24), v + (SEAT.r + 4) * Math.sin((i * Math.PI) / 24)));
  const socket =
    `<polygon class="bgc-ink" points="${poly(ink)}"/>` +
    pads.map(p => pad(-out, p - 3.2, -26, p + 3.2) + pad(p - 3.2, 26, p + 3.2, out) + pad(p - 3.2, -out, p + 3.2, -26)).join("");
  return { up, down, runs, socket };
}
/* a column comes out of the dark, 0…1 (the intro leaves them in full light: then there is nothing to do) */
export function columnUp(c, k) {
  c.rest = c.rest ?? +c.g.style.opacity;
  c.g.style.opacity = +(c.rest + (Math.max(c.rest, Math.min(0.95, c.rest + 0.36)) - c.rest) * k).toFixed(3);
}
/* now and then, a random trace on a random background cube carries a soft pulse */
export function bgPulse() {
  if (!reduce && !ROLL.active && BGC.traces.length) {
    const el = BGC.traces[Math.floor(Math.random() * BGC.traces.length)],
      len = el.getTotalLength(),
      seg = Math.max(18, len * 0.18);
    el.style.stroke = ["#63c6dc", "#b64fd8", "#ffb547", "#58a9ff"][Math.floor(Math.random() * 4)];
    el.style.strokeDasharray = `${seg} ${len + seg}`;
    el.animate(
      [
        { strokeDashoffset: seg, opacity: 0 },
        { opacity: 0.9, offset: 0.15 },
        { strokeDashoffset: -len, opacity: 0.9 },
      ],
      { duration: 900 + len * 4, easing: "ease-in-out" },
    );
  }
  setTimeout(bgPulse, 500 + Math.random() * 1300);
}
