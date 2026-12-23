# romehein.github.io

Romain Cayzac's site: a cube whose faces show what they do, drawn with three.js. The scene is drawn by the GPU on one
canvas. The first version (at 411d1d1 in the history) was made of thousands of elements in CSS 3D; this one takes the
processor about ten times less work in Chrome and Safari, six times less in Firefox.

To run it, from this folder:

```bash
python3 -m http.server 8765
```

then open http://127.0.0.1:8765/. There is no build step: what is pushed on `main` is what is published.

It runs in Safari 16.4, Chrome 99 and Firefox 112, or later. Older browsers, and those without WebGL, get the texts in the
side panel.

## What is where

| | |
| --- | --- |
| `index.html`, `css/page.css`, `css/panel.css` | the page and the side panel: ordinary HTML and CSS |
| `js/*.js`, `js/faces/*.js` | the scene: the board, the tower, the faces and their machines |
| `css/parts/*.css` | the look of everything in the scene |
| `js/engine/` | what draws it: see below |
| `vendor/` | three.js r187, as published (`three.module.min.js` and `three.core.min.js`, renamed) |
| `tools/` | scripts that check all this: see below |
| `js/content.js`, `js/pcb-data.js`, `img/` | texts, copper routes and pictures |

## How it works

The scene is built with `div()`, `box()` and `cyl()`, classes and CSS. What they make are not
elements but **parts** (`engine/part.js`): light objects with the few things the scene's code uses (`classList`,
`style`, `innerHTML`, `querySelector`, `addEventListener`…). At each frame, the engine looks at what changed:

1. `style.js` reads `css/parts/*.css` and finds the rules each part matches; `layout.js` works out its size and
   place, and those of the text and small elements on it.
2. `look.js` describes what is painted on it. `css.js` and `svg.js` paint it once on a canvas, with the browser's own
   rules, and `atlas.js` keeps it in a texture. Two parts that look the same share one picture.
3. `stage.js` keeps one line of numbers per part (where it is, its size, its colours) for the GPU. A face is drawn in a
   few calls: all its boxes, all its cylinders, all its surfaces.
4. `shaders.js` lights the boxes and cylinders from their real shape. `trails.js` runs light along the copper.
   `pen.js` draws what is new at each frame: sparks, lasers, smoke, holograms, the brain.
5. `motion.js` plays transitions and keyframes, and the code's own moves. `input.js` finds what is under the pointer.
   `view.js` holds the camera and the loop.

Nothing is worked out for a face that does not show, and nothing is painted twice. Moving a part costs a few numbers;
changing its text, colours or size costs a small picture.

Three faces of the cube are always turned away, with what stands on them put down inside it. When the cube is about to
turn to one of them, the face is painted and its machines come up behind the cube, out of sight; they go back down once
the face is out of sight again (`js/orientation.js`). So nothing appears or disappears in the middle of a turn.

### The city

The cube, the tower and the columns stand on a circuit board as large as the view (`js/city.js`): chips for buildings,
windows, copper with light running along it. It is one square tile, repeated, and drawn first. `STANDS` holds the feet
of what stands on it: the board draws their pads and shadows and leaves the place clear, so what moves there or changes
size has to be moved there too. The small buildings come up in the shader, as the wave of the cube's landing reaches
them (`cityWave`). In the intro (`js/intro.js`), the tower and the columns come up through the board: `SILLS`
(`scene.js`) says where each one meets it, and nothing of them is drawn below (`above()`, `shaders.js`). `cityTint()`
gives the city's light the colour of the open face, `cityPower()` switches it on from the cube outwards.

### The safe

The cube's last face (`js/faces/vault.js`) opens when "HAL" is typed on the board's screen, once the four hidden games are
won (`secretFound()`, `js/board.js`). Four of the columns around the cube have a seat soldered to their traces
(`js/background.js`): when a game is won and its blackout is over, its rabbit pops out there (`js/faces/rabbits.js`). It
stands unlit until the safe's face is up. Each knob of the safe turns a rabbit and, through a mechanism of
its own (gears, a chain, a planetary set, coupling rods), a disc of the lock: `settle()` moves them all from one number, the rabbit's heading. Under the plate, a knob is
linked to the next one of a chain and drags it along at half its speed, and so on down the chain, so they have to be set
in that order. It is drawn at each visit (`shuffled()`), and `VAULT.chain` tells it. The gears are in `js/faces/movement.js`: they really mesh, each angle coming from the gear
before it, so moving an arbor means keeping its distance to its neighbours (the sum of their radii, 1.5 px a tooth).
With the
four lasers in, `unlock()` draws the bolts back one by one (`draw()`), sends the light to the ruby (`js/faces/gem.js`),
puts the lasers out and opens the lock (if the cube turns away before that, `relock()` puts it all back); then `stand()` raises the
discs into a pyramid (`VAULT.tall`, 0 to 1), and lays it flat again whenever the cube turns away. `SWING` moves the
mechanisms out of its way: they have to stay clear of the largest disc.
The web and AI games do not exist yet: their rabbits are stand-ins, the maker's in other colours. To try the safe
before then, add `?safe` to the address: it counts the four games as won, one after the other, then goes there.

### Writing for it

- Move things with `transform` and `opacity`: they cost nothing. Avoid animating a size, a colour or a shadow.
- What changes at every frame belongs to a pen, not to parts.
- The style reader knows the CSS the scene uses, not all of it: nested selectors, custom properties, `calc()`,
  `color-mix()`, gradients, shadows, masks, flex and grid, `::before` and `::after`, transitions and keyframes. A colour
  it does not know shows in magenta.
- Seven custom properties are its own:

| | |
| --- | --- |
| `--dims: 1` | takes the light of the face it is on (`uLum`; `js/orientation.js`) |
| `--adds: 1` | its light adds up with what is behind |
| `--rim: 1` | the edge of something round: lit where it looks up, on an upright face |
| `--faces: 1`, `2` or `3` | turns to the viewer: around its x axis, around the axis out of its plane, or fully |
| `--pass: n` | drawn after the parts with a lower number |
| `--flat: 1` | on a cylinder: glass, drawn as its outline |
| `--k: n` | painted at `n` times the screen's resolution (less than 1 for what is blurred) |
| `--tile: x y` | a pattern the code scrolls with `background-position`, and what it repeats by |

- After adding a module, add it to the list in `index.html` (`node tools/check.mjs` says so).

## Tools

They need Node 22 or later and, once, `cd tools && npm install && npx playwright install webkit firefox`.
Each one says what it takes at the top of its file; `B=webkit` or `B=firefox` picks another browser than Chrome.

| | |
| --- | --- |
| `node compare.mjs key:2 3000 shot:ai` | the same steps on the first version and this one, and pictures side by side |
| `node replay.mjs` | a whole visit on both versions: the panel, then each game from start to end; says where they differ |
| `node speed.mjs` | processor time and frames per second, face by face, for both |
| `node check.mjs` | undefined or unused names, modules missing from `index.html` |
