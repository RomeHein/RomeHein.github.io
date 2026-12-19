# three.js build (test)

The same scene as the DOM site, drawn by the GPU with three.js: one canvas, no CSS 3D. Open `three/index.html`
through any static server from the repo root, e.g. `python3 -m http.server 8765` then
http://127.0.0.1:8765/three/. Keys 1–4, ← →, Esc, and clicks on the board's modules work as on the site.

## How it is built

- `tools/extract.mjs` reads the DOM site once, in headless Chrome, and writes `data/`:
  - the cube's boxes and cylinders as data (matrix, size, colours): the GPU builds them as real geometry;
  - every other surface of the cube (faces, labels, screens, decorations) baked into texture atlases by the
    `js/gl` capture;
  - the paths the wave pulses run along;
  - the tower and the background cubes as images (they never move), plus the 14-segment display's segments and
    the nixie tubes' places.
- `js/cube.js` draws the cube: instanced boxes and cylinders lit with the CSS's own formulas, the baked
  surfaces (opaque pixels first, then the see-through ones back to front), the wave.
- `js/backdrop.js` draws the background, the background cubes with their pulses, and the tower with its
  flickering nixie tubes and scrolling display.
- `js/nav.js` rolls the cube (same quaternions, durations and easing as the site) and picks clicked parts.
- `js/main.js` boots it all. Frames are drawn at the display's rate while the cube rolls or a wave runs,
  at 60 fps for the slow ambient motion. `?fps=N` changes that rate, `?bloom=1` adds a full-screen glow pass.

Run the extractor again after changing the DOM site (serve the repo root first):
`node three/tools/extract.mjs` (needs `playwright` and Chrome).

## Not ported yet

The AI brain, the AI lab machines, the factory and workstation animations, the phone's screens, the mini-games,
the intro, the side panel, the screen LEDs and chip flash, the mobile layout. Camera-facing cards (LED caps…)
keep the angle they had at home.
