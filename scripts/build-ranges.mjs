// Turns Path of Building's MIT-licensed Path of Exile 2 mod tables into the small file of roll ranges this app loads.
// Usage: node scripts/build-ranges.mjs <folder holding ModItem.lua, ModJewel.lua, ModCharm.lua, ModFlask.lua, ModItemExclusive.lua, ModCorrupted.lua and the files from Data/Bases>
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("Pass the folder that holds Path of Building's data files");
const MODS = ["ModItem.lua", "ModJewel.lua", "ModCharm.lua", "ModFlask.lua"];
const text = (f) => readFileSync(join(dir, f), "utf8");
const words = (s) => [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const round = (n) => Math.round(n * 100) / 100;

/** Lowest and highest value of a line. A line with two numbers, such as added damage, counts as their average, as it does on the trade site. */
function rangeOf(line) {
  const rolls = [...line.matchAll(/\((-?[\d.]+)-(-?[\d.]+)\)|(-?\d+(?:\.\d+)?)/g)].map((m) => (m[3] === undefined ? [Number(m[1]), Number(m[2])] : [Number(m[3]), Number(m[3])]));
  if (!rolls.length) return null;
  return [0, 1].map((end) => round(rolls.reduce((t, r) => t + r[end], 0) / rolls.length));
}

const ENTRY = /^\t\["([^"]+)"\] = \{ type = "(Prefix|Suffix)", affix = "([^"]*)",.*? level = (\d+), group = "([^"]*)", weightKey = \{(.*?)\}, weightVal = \{(.*?)\},.*tradeHashes = \{(.*)\} \},/;
const groups = new Map();
const usedTags = new Set();
for (const file of MODS) for (const line of text(file).split("\n")) {
  const m = ENTRY.exec(line);
  if (!m) continue;
  const [, id, kind, name, level, group, keys, values, hashes] = m;
  const weights = values.match(/\d+/g) ?? [];
  const where = words(keys).map((k, i) => { usedTags.add(k); return `${Number(weights[i]) > 0 ? "" : "!"}${k}`; }).join(" ");
  const stats = [...hashes.matchAll(/\[(\d+)\] = \{ (.*?) \}/g)].map((h) => [h[1], rangeOf(words(h[2]).join(" "))]);
  if (!stats.some(([, r]) => r)) continue;
  const key = [file, id.replace(/\d+_*$/, ""), group, stats.map(([h]) => h).join()].join("|");
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push({ kind: kind.toLowerCase(), name, level: Number(level), where, stats });
}

const places = [], placeAt = (w) => (places.includes(w) ? places.indexOf(w) : places.push(w) - 1);
const families = [];
for (const tiers of groups.values()) {
  // Entries that share a level aren't steps of one ladder, so each stands alone.
  const ladder = new Set(tiers.map((t) => t.level)).size === tiers.length;
  for (const set of ladder ? [tiers] : tiers.map((t) => [t])) {
    set.sort((a, b) => b.level - a.level);
    families.push([set[0].kind, set[0].stats.map(([h]) => h), set.map((t) => [t.name, placeAt(t.where), ...t.stats.map(([, r]) => r)])]);
  }
}

const bases = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith(".lua") && !f.startsWith("Mod")))
  for (const m of text(file).matchAll(/^itemBases\["([^"]+)"\] = \{([\s\S]*?)^\}/gm)) {
    const tags = /tags = \{(.*?)\}/.exec(m[2])?.[1].match(/\w+(?= = true)/g)?.filter((t) => usedTags.has(t));
    const name = /^\tname = "([^"]+)"/m.exec(m[2])?.[1] ?? m[1];
    if (tags?.length) bases[name] ??= tags.join(" ");
  }

// Where the game puts each line on an item. Path of Building lists a mod's places in the order of its lines.
const order = {};
for (const file of [...MODS, "ModItemExclusive.lua", "ModCorrupted.lua"]) for (const line of text(file).split("\n")) {
  const m = /affix = "[^"]*", (.*?), statOrder = \{ ([\d., ]+) \}.*tradeHashes = \{(.*)\} \},/.exec(line);
  if (!m) continue;
  const lines = words(m[1]), at = m[2].split(",").map(Number);
  if (lines.length !== at.length) continue;
  for (const [, hash, said] of m[3].matchAll(/\[(\d+)\] = \{ (.*?) \}/g)) {
    const i = lines.indexOf(words(said)[0]);
    if (i >= 0) order[hash] ??= at[i];
  }
}
writeFileSync(new URL("../src/data/ranges.json", import.meta.url), JSON.stringify({ places, families, bases, order }));
console.log(`${families.length} mods, ${Object.keys(bases).length} bases`);
