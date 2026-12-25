// Turns Path of Building's MIT-licensed table of runes, soul cores and other augments into the small file this app loads.
// Usage: node scripts/build-runes.mjs <folder holding ModRunes.lua>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const runes = [];
for (const [, name, body] of readFileSync(join(process.argv[2], "ModRunes.lua"), "utf8").matchAll(/^\t\["([^"]+)"\] = \{\n([\s\S]*?)^\t\},/gm)) {
  const places = {};
  for (const [, place, lines] of body.matchAll(/^\t\t\["([^"]+)"\] = \{\n([\s\S]*?)^\t\t\},/gm))
    // Only the lines at this depth are what the socket gives. Bonded lines sit deeper, and work for some characters only.
    places[place] = [...lines.matchAll(/^\t{4}"([^"]+)",$/gm)].map((m) => m[1]);
  runes.push([name, places]);
}
writeFileSync(new URL("../src/data/runes.json", import.meta.url), JSON.stringify(runes));
console.log(`${runes.length} runes`);
