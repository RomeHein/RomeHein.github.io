/* =====================================================================
   STYLE — the looks of the parts are written in CSS (css/parts/*.css).
   No browser element ever carries them: this small reader parses the
   files, finds the rules a part matches and works out its values, for the
   painter (css.js) and the GPU (stage.js).
   It knows the CSS the scene uses: nested selectors, custom properties,
   var() and calc(), ::before / ::after, transitions and keyframes.
   ===================================================================== */
import { split } from "./css.js";

const camel = s => (s.startsWith("--") ? s : s.replace(/^-webkit-/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase()));

/* ---------------- parsing ---------------- */
/* each "prelude { body }" of a piece of CSS */
function blocks(css, fn) {
  let i = 0;
  for (;;) {
    const o = css.indexOf("{", i);
    if (o < 0) return;
    let d = 1,
      j = o + 1;
    while (d && j < css.length) {
      const c = css[j++];
      if (c === "{") d++;
      else if (c === "}") d--;
    }
    fn(css.slice(i, o).trim(), css.slice(o + 1, j - 1));
    i = j;
  }
}
/* "color: red; --x: 1px" → [[prop, value, important], …] */
export function declarations(body) {
  const out = [];
  for (const d of split(body, ";")) {
    const i = d.indexOf(":");
    if (i < 0) continue;
    let v = d.slice(i + 1).trim().replace(/\s+/g, " ");
    const imp = v.endsWith("!important");
    if (imp) v = v.slice(0, -10).trim();
    out.push([camel(d.slice(0, i).trim()), v, imp]);
  }
  return out;
}
/* ".a:is(.b, .c) > .d" → both, spelled out */
function spell(sel) {
  const i = sel.indexOf(":is(");
  if (i < 0) return [sel];
  let d = 1,
    j = i + 4;
  while (d) {
    const c = sel[j++];
    if (c === "(") d++;
    else if (c === ")") d--;
  }
  return split(sel.slice(i + 4, j - 1)).flatMap(a => spell(sel.slice(0, i) + a + sel.slice(j)));
}
/* a selector, read right to left: [{ tag, id, cls, attr, not, nth, … , rel: how the next one relates to it }] */
const compile = sel => {
  const list = [];
  let cur = null,
    rel = "",
    el = "",
    spec = 0;
  const re = /\s*([>+~])\s*|(\s+)|([.#])?([\w-]+|\*)|\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]|(::?)([\w-]+)(?:\(((?:[^()]|\([^()]*\))*)\))?/gy;
  const next = () => {
    if (cur) list.push(cur);
    cur = null;
  };
  let m;
  while ((m = re.exec(sel))) {
    if (m[1] || m[2]) {
      next();
      rel = m[1] || " ";
      continue;
    }
    if (!cur) {
      cur = { tag: "", id: "", cls: [], attr: [], not: [], nth: 0, rel: "" };
      cur.rel = rel;
      rel = "";
    }
    if (m[4]) {
      if (m[3] === ".") {
        cur.cls.push(m[4]);
        spec += 100;
      } else if (m[3] === "#") {
        cur.id = m[4];
        spec += 10000;
      } else if (m[4] !== "*") {
        cur.tag = m[4];
        spec += 1;
      }
    } else if (m[5]) {
      cur.attr.push([m[5], m[6]]);
      spec += 100;
    } else if (m[8] === "before" || m[8] === "after") {
      el = m[8];
      spec += 1;
    } else if (m[8] === "not") {
      const c = compile(m[9]);
      cur.not.push(c.list[0]);
      spec += c.spec;
    } else {
      spec += 100;
      if (m[8] === "first-child") cur.nth = 1;
      else if (m[8] === "last-child") cur.nth = -1;
      else if (m[8] === "nth-child") cur.nth = +m[9];
      else if (m[8] === "root") cur.tag = "html";
      else if (m[8] === "empty") cur.empty = true;
      else cur.cls.push(":" + m[8]); // :hover, :active, :focus-visible: set on parts like classes
    }
  }
  next();
  return { list: list.reverse(), spec, el };
};

/* ---------------- matching ---------------- */
function fits(c, n) {
  if (c.tag && c.tag !== n.tag) return false;
  if (c.id && c.id !== n.id) return false;
  for (const k of c.cls) if (!n.names.has(k)) return false;
  for (const [k, v] of c.attr) if (v === undefined ? n.getAttribute(k) == null : n.getAttribute(k) !== v) return false;
  for (const x of c.not) if (fits(x, n)) return false;
  if (c.empty && (n.kids.length || n.text)) return false;
  if (c.nth) {
    const sib = n.parent ? n.parent.kids.filter(k => k.tag !== "#text") : [n];
    if (sib[c.nth > 0 ? c.nth - 1 : sib.length - 1] !== n) return false;
  }
  return true;
}
function match(list, i, n) {
  const c = list[i];
  if (!fits(c, n)) return false;
  if (i === list.length - 1) return true;
  if (c.rel === ">") return !!n.parent && match(list, i + 1, n.parent);
  if (c.rel === " ") {
    for (let p = n.parent; p; p = p.parent) if (match(list, i + 1, p)) return true;
    return false;
  }
  const sib = n.parent ? n.parent.kids : [],
    at = sib.indexOf(n);
  if (c.rel === "+") return at > 0 && match(list, i + 1, sib[at - 1]);
  return sib.slice(0, at).some(s => match(list, i + 1, s));
}
const selectors = new Map();
/* does a part match this selector list? (querySelector, closest…) */
export function matches(n, sel) {
  let s = selectors.get(sel);
  if (!s) selectors.set(sel, (s = split(sel).flatMap(spell).map(compile)));
  return s.some(c => match(c.list, 0, n));
}

/* ---------------- the style sheet ---------------- */
const rules = new Map(), // what the last compound asks for (".x", "#y", "tag" or "*") + pseudo-element → its rules
  frames = new Map(), // @keyframes: name → [{ at, set: {prop: value}, ease }]
  reach = new Map(), // class → the parts below it that its coming and going may change
  found = new Map(); // memo: which rules a chain of names matches
let order = 0,
  positional = new Set(); // keys whose rules look at a part's place among its siblings: not memoized
const intern = new Map();
/* a number for a part's own names, to key the memo with */
export function nameId(n) {
  if (n.nid !== undefined) return n.nid;
  const k = `${n.tag}#${n.id}.${[...n.names].sort().join(".")}`;
  let id = intern.get(k);
  if (id === undefined) intern.set(k, (id = intern.size));
  return (n.nid = id);
}
export function addSheet(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const read = (sel, body) => {
    if (sel.startsWith("@keyframes")) {
      const stops = [];
      blocks(body, (at, b) => {
        const d = declarations(b),
          ease = d.find(x => x[0] === "animationTimingFunction");
        for (const t of split(at)) {
          stops.push({
            at: t === "from" ? 0 : t === "to" ? 1 : parseFloat(t) / 100,
            set: Object.fromEntries(d.filter(x => x[0] !== "animationTimingFunction")),
            ease: ease && ease[1],
          });
        }
      });
      frames.set(sel.slice(10).trim(), stops.sort((a, b) => a.at - b.at));
      return;
    }
    if (sel.startsWith("@media")) {
      if (matchMedia(sel.slice(6)).matches) blocks(body, read);
      return;
    }
    if (sel[0] === "@") return;
    const decl = declarations(body);
    for (const s of split(sel).flatMap(spell)) {
      const c = compile(s),
        last = c.list[0],
        key = (last.id ? "#" + last.id : last.cls.length ? "." + last.cls[last.cls.length - 1] : last.tag || "*") + "|" + c.el;
      let l = rules.get(key);
      if (!l) rules.set(key, (l = []));
      l.push({ ...c, decl, order: order++ });
      if (c.list.some(x => x.nth || x.empty || x.rel === "+" || x.rel === "~")) positional.add(key);
      // for each class asked of an ancestor: what it can change below
      const all = x => [...x.cls, ...x.not.flatMap(all)];
      c.list.slice(1).forEach(x => {
        for (const k of all(x)) {
          let r = reach.get(k);
          if (!r) reach.set(k, (r = new Set()));
          r.add(key.slice(0, key.indexOf("|")));
        }
      });
    }
  };
  blocks(css, read);
  found.clear();
}
/* what a class changes below the part it is put on: a list of keys, or null */
export const reaches = cls => reach.get(cls) || null;
/* all the keys a part answers to */
const keysOf = n => {
  const k = ["*", n.tag];
  for (const c of n.names) k.push("." + c);
  if (n.id) k.push("#" + n.id);
  return k;
};
export const answers = (n, keys) => {
  if (keys.has("*") || keys.has(n.tag) || (n.id && keys.has("#" + n.id))) return true;
  for (const c of n.names) if (keys.has("." + c)) return true;
  return false;
};
const NONE = Object.freeze({});
/* the declarations of all the rules a part (or its ::before / ::after) matches, merged in the cascade's order */
export function cascade(n, el = "") {
  const keys = keysOf(n);
  let memo = "",
    lists = null;
  for (const k of keys) {
    const l = rules.get(k + "|" + el);
    if (!l) continue;
    (lists || (lists = [])).push(l);
    if (positional.has(k + "|" + el)) memo = null;
  }
  if (!lists) return NONE;
  if (memo !== null) {
    memo = el;
    for (let p = n; p; p = p.parent) memo += "/" + nameId(p);
    const hit = found.get(memo);
    if (hit) return hit;
  }
  const on = [];
  for (const l of lists) for (const r of l) if (match(r.list, 0, n)) on.push(r);
  let out = NONE;
  if (on.length) {
    on.sort((a, b) => a.spec - b.spec || a.order - b.order);
    out = {};
    const strong = {};
    for (const r of on)
      for (const [p, v, imp] of r.decl) {
        if (!imp && strong[p]) continue;
        if (imp) strong[p] = true;
        put(out, p, v);
      }
  }
  if (memo !== null) found.set(memo, out);
  return out;
}
/* one declaration on top of others; shorthands reset the longhands they cover */
export function put(out, p, v) {
  if (p === "inset") {
    const n = split(v, " ");
    out.top = n[0];
    out.right = n[1] ?? n[0];
    out.bottom = n[2] ?? n[0];
    out.left = n[3] ?? n[1] ?? n[0];
  } else if (p === "margin" || p === "padding") {
    const n = split(v, " ");
    out[p + "Top"] = n[0];
    out[p + "Right"] = n[1] ?? n[0];
    out[p + "Bottom"] = n[2] ?? n[0];
    out[p + "Left"] = n[3] ?? n[1] ?? n[0];
  } else if (p === "background") {
    delete out.backgroundImage;
    delete out.backgroundSize;
    delete out.backgroundPosition;
    delete out.backgroundColor;
    out.background = v;
  } else if (p === "border") {
    for (const k of ["borderTop", "borderBottom", "borderColor"]) delete out[k];
    out.border = v;
  } else if (p === "font") {
    const m = /^(?:(italic|normal)\s+)?(?:(\w+)\s+)?([\d.]+px|[\d.]+em)(?:\s*\/\s*([\d.]+(?:px|em)?))?\s+(.+)$/.exec(v);
    if (!m) return;
    out.fontWeight = m[2] || "400";
    out.fontSize = m[3];
    if (m[4]) out.lineHeight = m[4];
    else delete out.lineHeight;
    out.fontFamily = m[5];
  } else out[p] = v;
}
export const keyframes = name => frames.get(name);

/* ---------------- values ---------------- */
/* var(--x, fallback) replaced by what it stands for; null when it stands for nothing: the declaration is void */
export function sub(v, vars) {
  let i;
  while ((i = v.indexOf("var(")) >= 0) {
    let d = 1,
      j = i + 4,
      comma = -1;
    while (d) {
      const c = v[j++];
      if (c === "(") d++;
      else if (c === ")") d--;
      else if (c === "," && d === 1 && comma < 0) comma = j - 1;
    }
    const name = v.slice(i + 4, comma < 0 ? j - 1 : comma).trim(),
      val = vars[name],
      s = val !== undefined ? val : comma < 0 ? null : sub(v.slice(comma + 1, j - 1).trim(), vars);
    if (s === null) return null;
    v = v.slice(0, i) + s + v.slice(j);
  }
  return v;
}
