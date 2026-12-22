/* =====================================================================
   CHECK — the site's code, read without a browser (there is no build
   step to complain): every name is defined somewhere, nothing is defined
   for nobody, and index.html fetches every module ahead.

   node check.mjs
   ===================================================================== */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import * as acorn from "acorn";
import { analyze } from "eslint-scope";

const SITE = resolve(import.meta.dirname, ".."),
  read = f => readFileSync(f, "utf8"),
  short = f => relative(SITE, f),
  filesIn = (dir, end) => readdirSync(dir, { recursive: true }).filter(f => f.endsWith(end)).map(f => join(dir, f));
let wrong = 0;
const complain = (...words) => {
  wrong++;
  console.log(...words);
};

/* the names a declaration makes */
const names = id =>
  id.type === "ObjectPattern"
    ? id.properties.flatMap(p => names(p.value || p.argument))
    : id.type === "ArrayPattern"
      ? id.elements.filter(Boolean).flatMap(names)
      : id.type === "AssignmentPattern"
        ? names(id.left)
        : id.type === "RestElement"
          ? names(id.argument)
          : [id.name];
const declared = d => (d.declarations ? d.declarations.flatMap(x => names(x.id)) : [d.id.name]);

/* what a browser has, and what the page's plain scripts define for everybody */
const BROWSER = `window document location history matchMedia getComputedStyle innerWidth innerHeight devicePixelRatio
  addEventListener removeEventListener requestAnimationFrame cancelAnimationFrame requestIdleCallback Image
  Path2D DOMMatrix open`.split(/\s+/);
const known = new Set([...BROWSER, ...Object.getOwnPropertyNames(globalThis)]); // (the language and the rest: as in Node)
const html = read(join(SITE, "index.html")),
  scripts = [...html.matchAll(/<script defer src="([^"]+)"/g)].map(m => join(SITE, m[1])),
  plain = [
    ...scripts.map(read),
    ...[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]),
  ];
for (const code of plain)
  for (const n of acorn.parse(code, { ecmaVersion: "latest" }).body) if (/Declaration$/.test(n.type)) declared(n).forEach(x => known.add(x));

/* each module: what it gives, what it takes */
const modules = new Map();
for (const file of filesIn(join(SITE, "js"), ".js")) {
  if (scripts.includes(file)) continue;
  const tree = acorn.parse(read(file), { ecmaVersion: "latest", sourceType: "module", locations: true, ranges: true }),
    gives = new Set(),
    takes = []; // [module, name]
  for (const n of tree.body) {
    const from = n.source && (n.source.value.startsWith(".") ? resolve(dirname(file), n.source.value) : n.source.value);
    if (n.type === "ImportDeclaration") for (const s of n.specifiers) takes.push([from, s.imported ? s.imported.name : "*"]);
    if (n.type === "ImportDeclaration" && !n.specifiers.length) takes.push([from, "*"]);
    if (n.type !== "ExportNamedDeclaration") continue;
    if (n.declaration) declared(n.declaration).forEach(x => gives.add(x));
    for (const s of n.specifiers) {
      gives.add(s.exported.name);
      if (from) takes.push([from, s.local.name]);
    }
  }
  modules.set(file, { tree, gives, takes });
}

const used = new Set([...modules.values()].flatMap(m => m.takes.map(t => t.join("#")))),
  tools = filesIn(import.meta.dirname, ".mjs").filter(f => !f.includes("node_modules")).map(read).join("\n");
for (const [file, { tree, gives, takes }] of modules) {
  for (const [from, name] of takes) {
    const m = modules.get(from);
    if (!m && from !== "three") complain(short(file), "imports a file that is not there:", from);
    else if (m && name !== "*" && !m.gives.has(name)) complain(short(file), "imports", name, "which", short(from), "does not export");
  }
  // (the tools play the games through the names some modules export)
  for (const name of gives)
    if (!used.has(`${file}#${name}`) && !new RegExp(`\\b${name}\\b`).test(tools)) complain(short(file), "exports", name, "for nobody");
  const scopes = analyze(tree, { ecmaVersion: 2024, sourceType: "module" });
  for (const r of scopes.globalScope.through)
    if (!known.has(r.identifier.name)) complain(`${short(file)}:${r.identifier.loc.start.line}`, r.identifier.name, "is not defined");
  for (const scope of scopes.scopes)
    for (const v of scope.variables) {
      const d = v.defs[0];
      if (!d || ["Parameter", "CatchClause"].includes(d.type) || scope.type === "class" || scope.type === "function-expression-name") continue;
      if (scope.type === "module" && gives.has(v.name)) continue;
      if (!v.references.some(r => r.isRead())) complain(`${short(file)}:${d.name.loc.start.line}`, v.name, "is never read");
    }
}

/* what main.js leads to, and what index.html fetches ahead */
const reached = new Set(),
  follow = file => {
    if (reached.has(file)) return;
    reached.add(file);
    if (modules.has(file)) for (const [from] of modules.get(file).takes) if (from !== "three") follow(from);
  };
follow(join(SITE, "js/main.js"));
const ahead = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map(m => join(SITE, m[1])).filter(f => !f.includes("/vendor/"));
for (const f of reached) if (!ahead.includes(f)) complain("index.html does not fetch", short(f), "ahead (modulepreload)");
for (const f of ahead) if (!reached.has(f)) complain("index.html fetches", short(f), "ahead, and nothing imports it");
for (const f of modules.keys()) if (!reached.has(f)) complain(short(f), "is never imported");

console.log(wrong ? `${wrong} to look at` : `${modules.size} modules: all names defined, nothing unused, all fetched ahead`);
process.exitCode = wrong ? 1 : 0;
