// Makes the table that turns the item ids in GGG's Currency Exchange history into names.
// Usage: node scripts/build-exchange.mjs <base_items.json> <one or more saved hours of the history>
// base_items.json: https://raw.githubusercontent.com/repoe-fork/poe2/master/data/base_items.json
import { readFileSync, writeFileSync } from "node:fs";
import { ITEMS } from "../src/core/data.js";

const [basesFile, ...hours] = process.argv.slice(2), read = (f) => JSON.parse(readFileSync(f, "utf8"));
const bases = read(basesFile), names = {}, PREFIX = "Metadata/Items/";
const add = (id) => { if (bases[id]?.name) names[id.slice(PREFIX.length)] = bases[id].name; };
for (const h of hours) for (const m of read(h).markets) m.market_pair.forEach(add);
// Items that nobody traded in those hours, as long as the name can only mean one of them.
const known = new Set(Object.values(names)), others = {};
for (const [id, { name }] of Object.entries(bases)) if (!known.has(name) && ITEMS.get(`ITEM|${name}`)?.tradeTag) (others[name] ??= []).push(id);
for (const ids of Object.values(others)) if (ids.length === 1) add(ids[0]);
writeFileSync(new URL("../src/data/exchange.json", import.meta.url), JSON.stringify(names));
console.log(`${Object.keys(names).length} items`);
