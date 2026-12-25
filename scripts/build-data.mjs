// Turns Exiled Exchange 2's MIT-licensed English data files into the small files this app loads.
// Usage: node scripts/build-data.mjs <folder holding items.ndjson and stats.ndjson>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("Pass the folder that holds items.ndjson and stats.ndjson");
const read = (f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const slim = (s) => {
  const out = { ref: s.ref, better: s.better, m: s.matchers.map((m) => {
    const o = { s: m.string };
    if (m.negate) o.n = 1;
    if (m.value !== undefined) o.v = m.value;
    if (m.advanced) o.a = m.advanced;
    return o;
  }), ids: s.trade?.ids ?? {} };
  if (s.trade?.inverted) out.inv = 1;
  if (s.trade?.option) out.opt = 1;
  return out;
};
const stats = read("stats.ndjson").map((s) =>
  s.stats ? { tests: s.resolve?.test ?? null, group: s.stats.map(slim) } : slim(s));

const seen = new Set();
const items = [];
const PICTURES = "https://web.poecdn.com/gen/image/";
const pictures = {};
for (const i of read("items.ndjson")) {
  const name = i.refName ?? i.name;
  if (!name) continue;
  if (i.icon?.startsWith(PICTURES)) pictures[`${i.namespace}|${name}`] ??= i.icon.slice(PICTURES.length);
  const row = [i.namespace, name, i.craftable?.category ?? null, i.tradeTag ?? null, i.unique?.base ?? null];
  const key = JSON.stringify(row);
  if (!seen.has(key)) { seen.add(key); items.push(row); }
}
writeFileSync(new URL("../src/data/stats.json", import.meta.url), JSON.stringify(stats));
writeFileSync(new URL("../src/data/items.json", import.meta.url), JSON.stringify(items));
writeFileSync(new URL("../src/data/pictures.json", import.meta.url), JSON.stringify(pictures));
console.log(`${stats.length} stats, ${items.length} items, ${Object.keys(pictures).length} pictures`);
