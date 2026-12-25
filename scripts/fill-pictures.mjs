// Fills in the unique items' pictures that build-data.mjs has none for, or only the plain base's, from poe.ninja's price lists.
// Usage: node scripts/fill-pictures.mjs   (run it after build-data.mjs)
import { readFileSync, writeFileSync } from "node:fs";

const FILE = new URL("../src/data/pictures.json", import.meta.url), HOST = "https://web.poecdn.com/gen/image/", SITE = "https://poe.ninja/poe2/api/";
const TYPES = ["UniqueAccessories", "UniqueArmours", "UniqueWeapons", "UniqueJewels", "UniqueFlasks", "UniqueCharms", "UniqueTablets"];
const get = async (path) => { const r = await fetch(SITE + path); return r.ok ? r.json() : null; };

const pictures = JSON.parse(readFileSync(FILE, "utf8"));
const names = JSON.parse(readFileSync(new URL("../src/data/items.json", import.meta.url), "utf8")).filter(([kind]) => kind === "UNIQUE").map(([, name]) => name);
const own = (path) => path && !/Basetypes/i.test(Buffer.from(path.split("/")[0], "base64")) && !bases.has(path);
const bases = new Set(Object.entries(pictures).filter(([k]) => k.startsWith("ITEM|")).map(([, path]) => path));

const { economyLeagues, oldEconomyLeagues } = await get("data/index-state");
for (const { name: league } of [...economyLeagues, ...oldEconomyLeagues]) for (const type of TYPES) {
  const page = await get(`economy/stash/current/item/overview?${new URLSearchParams({ league, type })}`);
  for (const { name, icon } of page?.lines ?? []) {
    const path = icon?.startsWith(HOST) && icon.slice(HOST.length);
    if (names.includes(name) && !own(pictures[`UNIQUE|${name}`]) && own(path)) pictures[`UNIQUE|${name}`] = path;
  }
}
for (const n of names) if (!own(pictures[`UNIQUE|${n}`])) delete pictures[`UNIQUE|${n}`]; // the app then takes it from a listing
writeFileSync(FILE, JSON.stringify(pictures));
const missing = [...new Set(names)].filter((n) => !own(pictures[`UNIQUE|${n}`]));
console.log(`${missing.length} uniques still have no picture of their own: ${missing.join(", ")}`);
