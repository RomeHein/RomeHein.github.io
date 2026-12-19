/* =====================================================================
   MOTION — the clock of the scene, and what moves on it: CSS transitions
   and keyframes played on the parts, tweens and waits for the code.
   Everything runs from tick(), once per drawn frame, and only for faces
   that can be seen.
   ===================================================================== */
import { keyframes, sub } from "./style.js";
import { len, split } from "./css.js";
import { transform, blend } from "./mat.js";
import { MOVED, LOOK, SHOW, quick } from "./part.js";

export const clock = { now: performance.now(), dt: 16 };

/* ---------------- easing ---------------- */
function bezier(x1, y1, x2, y2) {
  const f = (t, a, b) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  return x => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let a = 0,
      b = 1,
      t = x;
    for (let i = 0; i < 24; i++) {
      const v = f(t, x1, x2);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) a = t;
      else b = t;
      t = (a + b) / 2;
    }
    return f(t, y1, y2);
  };
}
const EASE = {
  linear: t => t,
  ease: bezier(0.25, 0.1, 0.25, 1),
  "ease-in": bezier(0.42, 0, 1, 1),
  "ease-out": bezier(0, 0, 0.58, 1),
  "ease-in-out": bezier(0.42, 0, 0.58, 1),
  "step-start": () => 1,
  "step-end": t => (t >= 1 ? 1 : 0),
};
/* a CSS timing function → a function of 0…1 */
export function easing(str) {
  if (!str) return EASE.ease;
  if (EASE[str]) return EASE[str];
  const n = (str.match(/-?[\d.]+/g) || []).map(Number);
  let f = EASE.ease;
  if (str.startsWith("cubic-bezier")) f = bezier(...n);
  else if (str.startsWith("steps")) f = /start/.test(str) ? t => Math.min(1, Math.ceil(t * n[0] + 1e-9) / n[0] || 1 / n[0]) : t => (t >= 1 ? 1 : Math.floor(t * n[0]) / n[0]);
  return (EASE[str] = f);
}
const isEase = w => /^(linear|ease|step-|cubic-bezier|steps)/.test(w);
const isTime = w => /^-?[\d.]+m?s$/.test(w);
const ms = w => parseFloat(w) * (w.endsWith("ms") ? 1 : 1000);
const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/* ---------------- transitions ---------------- */
const lists = new Map();
function transitions(str) {
  let l = lists.get(str);
  if (l) return l;
  l = str === "none" ? [] : split(str).map(t => {
    const w = split(t, " "),
      time = w.filter(isTime).map(ms),
      ease = w.find(isEase);
    return { prop: camel(w.find(x => !isTime(x) && x !== ease) || "all"), dur: time[0] || 0, delay: time[1] || 0, ease: easing(ease) };
  });
  lists.set(str, l);
  return l;
}
/* how a property of this style changes: { dur, delay, ease }, or null for at once */
export function transitionOf(cs, ...props) {
  if (!cs.transition) return null;
  let hit = null;
  for (const t of transitions(cs.transition)) if (t.prop === "all" || props.includes(t.prop)) hit = t;
  if (hit && cs.transitionDuration) hit = { ...hit, dur: ms(cs.transitionDuration) };
  return hit && hit.dur + hit.delay > 0 && !clock.still ? hit : null;
}
const alphaOf = cs => (cs.opacity === undefined || cs.opacity === "" ? 1 : Math.min(1, Math.max(0, len(cs.opacity, 1))));

/* a part's style was worked out again: its opacity and transform go to their new values, its animations start or stop */
export function restyled(p, was, cs) {
  const a = alphaOf(cs),
    t = cs.transform || "none",
    m = transform(t, p.w, p.h);
  if (!was || was === cs) {
    p.a0 = p.a = a;
    p.tf0 = p.tf = m;
  } else {
    if (a !== alphaOf(was)) {
      const tr = transitionOf(cs, "opacity");
      if (tr) play(p, "a", { from: p.a, to: a, ...tr });
      else {
        stop(p, "a");
        p.a0 = p.a = a;
      }
    }
    const old = was.transform || "none";
    if (t !== old) {
      const tr = transitionOf(cs, "transform");
      if (tr) {
        // from where it is now: part-way through another transition, its matrix will do
        const mid = p.play && p.play.tf ? p.tf.slice() : null,
          to = m || transform("translateZ(0)");
        play(p, "tf", { way: mid ? u => mid.map((v, i) => v + (to[i] - v) * u) : blend(old, t, p.w, p.h), to: m, ...tr });
      } else {
        stop(p, "tf");
        p.tf0 = p.tf = m;
      }
    } else if (!(p.play && p.play.tf)) p.tf0 = p.tf = m;
  }
  const key = cs.animation && cs.animation !== "none" ? [cs.animation, cs.animationDelay, cs.animationDuration].join("|") : "";
  if (key !== (p.animKey || "")) {
    p.animKey = key;
    p.anims = key && !clock.still ? animations(p, cs) : null;
    p.frames = null;
    p.mixing = null;
    p.a = p.a0;
    p.tf = p.tf0;
    p.lum = null;
    p.period = p.tile || null;
    p.scroll = null;
    if (p.anims) {
      moving.add(p);
      for (const { tracks: T } of p.anims) if (T.scroll) p.period = tilesOf(T.scroll);
    }
    p.mark(LOOK);
  }
  p.paused = /paused/.test(cs.animationPlayState || "") || (/\bpaused\b/.test(cs.animation || "") && !/running/.test(cs.animationPlayState || ""));
}
const moving = new Set(); // the parts with something running
function play(p, what, o) {
  (p.play || (p.play = {}))[what] = { ...o, t: -o.delay };
  moving.add(p);
}
function stop(p, what) {
  if (p.play) delete p.play[what];
}
/* a surface whose paint changes softly: from what it showed to what it shows now */
export const fade = (p, tr) => play(p, "look", { ...tr });

/* ---------------- keyframes ---------------- */
function animations(p, cs) {
  const delays = cs.animationDelay ? split(cs.animationDelay).map(d => (isTime(d) ? ms(d) : 1000 * len(d))) : [],
    durs = cs.animationDuration ? split(cs.animationDuration).map(ms) : [];
  return split(cs.animation)
    .map((str, i) => {
      const w = split(str, " "),
        time = w.filter(isTime).map(ms),
        ease = w.find(isEase),
        word = r => w.find(x => r.test(x)),
        n = word(/^(infinite|[\d.]+)$/),
        name = w.find(x => !isTime(x) && x !== ease && x !== n && !/^(normal|reverse|alternate|alternate-reverse|none|forwards|backwards|both|running|paused)$/.test(x)),
        k = keyframes(name);
      if (!k) return null;
      return {
        name,
        dur: durs[i] || time[0] || 1,
        delay: delays[i] ?? time[1] ?? 0,
        n: n === "infinite" ? Infinity : n ? +n : 1,
        dir: word(/^(normal|reverse|alternate|alternate-reverse)$/) || "normal",
        fill: word(/^(forwards|backwards|both)$/) || "none",
        tracks: tracks(p, k, easing(ease)),
        t: 0,
      };
    })
    .filter(Boolean);
}
const BRIGHT = /^brightness\(([\d.]+%?)\)$/;
/* the keyframes sorted by what they change: opacity, transform, brightness, the scrolling of a pattern, and the paint */
function tracks(p, stops, ease) {
  const T = { a: [], tf: [], lum: [], scroll: [], dash: [], look: [] },
    base = { a: null, tf: null, lum: 1, scroll: "0 0", dash: 0, look: null };
  for (const s of stops) {
    const e = s.ease ? easing(s.ease) : ease,
      paint = {};
    let has = false;
    for (const k in s.set) {
      const v = s.set[k].includes("var(") ? sub(s.set[k], p.vars) : s.set[k];
      if (k === "opacity") T.a.push({ at: s.at, v: +v, e });
      else if (k === "transform") T.tf.push({ at: s.at, v, e });
      else if (k === "filter" && BRIGHT.test(v)) T.lum.push({ at: s.at, v: len(BRIGHT.exec(v)[1], 1), e });
      else if (k === "backgroundPosition" || k === "backgroundPositionX" || k === "backgroundPositionY")
        T.scroll.push({ at: s.at, v: k.endsWith("Y") ? "0 " + v : k.endsWith("X") ? v + " 0" : v, e });
      else if (k === "strokeDashoffset") T.dash.push({ at: s.at, v: len(v), e });
      else {
        paint[k] = v;
        has = true;
      }
    }
    if (has) T.look.push({ at: s.at, v: paint, e });
  }
  for (const k in T) {
    const l = T[k];
    if (!l.length) {
      delete T[k];
      continue;
    }
    if (l[0].at > 0) l.unshift({ at: 0, v: base[k], e: ease });
    if (l[l.length - 1].at < 1) l.push({ at: 1, v: base[k], e: ease });
  }
  return T;
}
/* a pattern whose position is animated goes from one tile to another: that distance, on each axis, is what is painted
   beyond the surface, for it to scroll (look.js) */
const tilesOf = l => {
  const at = l.map(s => split(s.v, " ").map(v => len(v)));
  return [0, 1].map(j => Math.max(...at.map(v => v[j] || 0)) - Math.min(...at.map(v => v[j] || 0)));
};
/* where an animation is: 0…1 in its cycle, or null when it shows nothing */
function phase(a) {
  let t = a.t - a.delay;
  if (t < 0) {
    if (a.fill !== "backwards" && a.fill !== "both") return null;
    t = 0;
  }
  let i = t / a.dur,
    u;
  if (i >= a.n) {
    a.over = true;
    if (a.fill !== "forwards" && a.fill !== "both") return null;
    i = a.n;
    u = a.n % 1 || 1;
    i = Math.ceil(a.n) - 1;
  } else {
    u = i % 1;
    i = Math.floor(i);
  }
  const back = a.dir === "reverse" || (a.dir === "alternate" && i % 2) || (a.dir === "alternate-reverse" && !(i % 2));
  return back ? 1 - u : u;
}
/* the two keyframes around a moment, and how far between them */
function around(l, u) {
  let i = 0;
  while (i < l.length - 2 && u >= l[i + 1].at) i++;
  const a = l[i],
    b = l[i + 1] || a,
    k = b.at > a.at ? Math.min(1, Math.max(0, (u - a.at) / (b.at - a.at))) : 1;
  return [i, a, b, a.e(k)];
}
function animate(p, dt) {
  let left = false,
    seen = false,
    look = null;
  for (const a of p.anims) {
    if (!p.paused) a.t += dt;
    const u = phase(a),
      T = a.tracks;
    if (!a.over) left = true;
    if (u === null) continue;
    seen = true;
    if (T.a) {
      const [, x, y, k] = around(T.a, u),
        from = x.v ?? p.a0,
        v = from + ((y.v ?? p.a0) - from) * k;
      if (v !== p.a) {
        p.a = v;
        p.mark(MOVED);
      }
    }
    if (T.tf) {
      const [i, x, y, k] = around(T.tf, u);
      a.ways = a.ways || [];
      const own = p.cs.transform || "none",
        way = a.ways[i] || (a.ways[i] = blend(x.v ?? own, y.v ?? own, p.w, p.h));
      p.tf = way(k);
      p.mark(MOVED);
    }
    if (T.lum) {
      const [, x, y, k] = around(T.lum, u);
      p.lum = x.v + (y.v - x.v) * k;
      p.mark(SHOW);
    }
    if (T.scroll) {
      const [, x, y, k] = around(T.scroll, u),
        A = split(x.v, " ").map(v => len(v)),
        B = split(y.v, " ").map(v => len(v));
      p.scroll = [0, 1].map(j => (A[j] || 0) + ((B[j] || 0) - (A[j] || 0)) * k);
      p.mark(SHOW);
    }
    if (T.dash) {
      const [, x, y, k] = around(T.dash, u);
      p.dashAt = x.v + (y.v - x.v) * k;
      p.mark(SHOW);
    }
    if (T.look) {
      const [i, , , k] = around(T.look, u);
      look = { stops: T.look, i, j: Math.min(i + 1, T.look.length - 1), k };
    }
  }
  if (look) {
    const m = p.mixing;
    if (!m || m.stops !== look.stops || m.i !== look.i) p.mark(LOOK);
    else if (m.k !== look.k) p.mark(SHOW);
    p.mixing = look;
  } else if (p.mixing) {
    p.mixing = null;
    p.mark(LOOK);
  }
  if (!seen && (p.a !== p.a0 || p.tf !== p.tf0 || p.lum != null)) {
    p.a = p.a0;
    p.tf = p.tf0;
    p.lum = null;
    p.mark(MOVED);
  }
  if (!left) p.anims = null;
  return left;
}

/* ---------------- light along a path ---------------- */
/* element.animate(), for the only thing the scene asks of it: a dash that runs along a path, and its opacity */
quick.animate = (p, frames, o) => {
  if (p.runs) p.runs.cancel();
  let done;
  const n = frames.length - 1,
    list = frames.map((f, i) => ({ at: f.offset ?? i / n, f })),
    track = (k, d) => {
      const l = list.filter(x => x.f[k] !== undefined).map(x => ({ at: x.at, v: +x.f[k], e: EASE.linear }));
      return l.length ? l : [{ at: 0, v: d, e: EASE.linear }];
    },
    run = {
      dash: track("strokeDashoffset", p.dashAt || 0),
      a: track("opacity", null),
      t: -(o.delay || 0),
      dur: o.duration,
      n: o.iterations || 1,
      ease: easing(o.easing || "linear"),
      cancel() {
        if (p.runs !== run) return;
        p.runs = null;
        p.dashAt = parseFloat(p.own.strokeDashoffset) || 0;
        p.a = p.a0 ?? 1;
        p.mark(MOVED);
        done();
      },
      finished: new Promise(r => (done = r)),
      onfinish: null,
    };
  p.runs = run;
  if (run.t >= 0) stepRun(p, 0);
  moving.add(p);
  return run;
};
function stepRun(p, dt) {
  const r = p.runs;
  r.t += dt;
  if (r.t < 0) return true;
  if (r.t >= r.dur * r.n) {
    r.cancel();
    if (r.onfinish) r.onfinish();
    return false;
  }
  const u = r.ease((r.t / r.dur) % 1),
    at = l => {
      const [, x, y, k] = around(l, u);
      return x.v + (y.v - x.v) * k;
    };
  p.dashAt = at(r.dash);
  if (r.a[0].v !== null) p.a = at(r.a);
  p.mark(MOVED);
  return true;
}

/* ---------------- each frame ---------------- */
let queue = [];
const tweens = new Set();
/* fn(now) before the next frame is drawn (the scene's requestAnimationFrame) */
export function onFrame(fn) {
  queue.push(fn);
  return fn;
}
export function offFrame(fn) {
  queue = queue.filter(f => f !== fn);
}
/* fn(0 → 1, eased) over `dur` ms; resolves at the end. stop() on the promise leaves it where it is */
export function tween(dur, fn, ease = t => t) {
  let done;
  const p = new Promise(r => (done = r));
  if (clock.still || dur <= 0) {
    fn(1);
    done(true);
    p.stop = () => {};
    return p;
  }
  const t = { t: 0, dur, fn, ease, done };
  tweens.add(t);
  p.stop = () => {
    if (tweens.delete(t)) done(false);
  };
  return p;
}
export const wait = d => new Promise(r => setTimeout(r, clock.still ? 0 : d));
export function tick(now) {
  clock.dt = Math.min(100, now - clock.now);
  clock.now = now;
  const run = queue;
  queue = [];
  for (const fn of run) fn(now);
  for (const t of [...tweens]) {
    t.t += clock.dt;
    const u = Math.min(1, t.t / t.dur);
    t.fn(t.ease(u));
    if (u >= 1 && tweens.delete(t)) t.done(true);
  }
  for (const p of moving) {
    if (!p.stage || !p.cs) {
      moving.delete(p);
      p.play = p.anims = p.mixing = p.runs = null;
      p.animKey = "";
      continue;
    }
    if (!p.stage.visible && !p.play && !p.runs) continue;
    let busy = false;
    if (p.runs) busy = stepRun(p, clock.dt) || busy;
    for (const k in p.play) {
      const o = p.play[k];
      o.t += clock.dt;
      const u = Math.min(1, Math.max(0, o.t / o.dur)),
        e = o.ease(u);
      if (k === "a") {
        p.a0 = p.a = o.from + (o.to - o.from) * e;
        p.mark(MOVED);
      } else if (k === "tf") {
        p.tf0 = p.tf = u < 1 ? o.way(e) : o.to;
        p.mark(MOVED);
      } else {
        p.fading = u < 1 ? e : null;
        p.mark(SHOW);
      }
      if (u >= 1) delete p.play[k];
      else busy = true;
    }
    if (p.anims && p.stage.visible) busy = animate(p, clock.dt) || busy;
    else if (p.anims) busy = true;
    if (!busy) moving.delete(p);
  }
}
/* is anything playing on a face that shows? */
export function busy() {
  if (tweens.size) return true;
  for (const p of moving) if (p.stage && p.stage.visible && !p.paused) return true;
  return false;
}
