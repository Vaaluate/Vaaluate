// Every item the app knows must get a card, also when something on it is new.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLASSES } from "../src/core/data.js";
import { essentials, parseItem } from "../src/core/parse.js";
import { modesFor, planSearch, toQuery } from "../src/core/plan.js";
import { guessesView, resultView, searchView } from "../src/app/view.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../src/data/${name}.json`, import.meta.url)));
const ITEMS = read("items"), TRADED = new Set(Object.values(read("exchange")));
const CLASS = { CrestShield: "Crest Shields", Staff: "Staves", Focus: "Foci", Warstaff: "Quarterstaves", Flask: "Life Flasks", Map: "Waystones", TowerAugment: "Tablet", TrapTool: "Traps", SoulCore: "Augment", Currency: "Stackable Currency", MapFragment: "Map Fragments" };
const classOf = (category) => CLASS[category] ?? [category, `${category}s`].find((c) => CLASSES[c]) ?? category;
const REST = "--------\nLimited to: 1 Ancient Augment\n--------\nRequires: Level 60\n--------\nItem Level: 80\n--------\nHelmets: Something nobody has seen with 5 things\nAdds 7% of a wholly new thing\n--------\nFlavour text.\n";
const text = (itemClass, rarity, names, end = "") => `Item Class: ${itemClass}\nRarity: ${rarity}\n${names.join("\n")}\n${REST}${end}`;
const HIDDEN = "--------\nUnidentified\n";

/** Everything the card shows, before and after the price arrives. Throws where the player would see "Can't read this item". */
function card(copied) {
  const item = parseItem(copied), price = { likely: 5, low: 5, high: 5, confidence: "high", total: 3 }, rates = { exalted: 1, chaos: 10, divine: 300 };
  for (const mode of modesFor(item)) for (const plan of [planSearch(item, { mode })].flatMap((p) => [p, p.search ?? []].flat())) {
    if (plan.kind === "search") toQuery(plan);
    searchView(item, plan); guessesView(item);
    assert.ok(resultView({ item, plan, price, rates }).price);
  }
  return item;
}

test("every item in the game gets a card, whatever new lines it has", () => {
  const base = new Map(ITEMS.filter(([ns]) => ns === "ITEM").map(([, name, category]) => [name, category])), failed = new Set();
  const attempt = (name, copied) => { try { return card(copied); } catch (e) { failed.add(`${name}: ${e.message}`); } };
  for (const [ns, name, category, , on] of ITEMS) {
    if (ns === "GEM") attempt(name, text("Skill Gems", "Gem", [name]));
    else if (ns === "UNIQUE") { const c = classOf(base.get(on)); attempt(name, text(c, "Unique", [name, on])); attempt(on, text(c, "Unique", [on], HIDDEN)); }
    else for (const rarity of ["Currency", "Normal", "Magic", "Rare"]) { attempt(name, text(classOf(category), rarity, rarity === "Rare" ? ["Doom Spell", name] : [name])); attempt(name, text(classOf(category), rarity, [name], HIDDEN)); }
  }
  assert.deepEqual([...failed], []);
});

test("everything the game's exchange trades is priced from it", () => {
  const wrong = [...TRADED].filter((name) => {
    const uncut = /^Uncut .*\(Level \d+\)$/.test(name), gem = !uncut && ITEMS.some(([ns, n]) => ns === "GEM" && n === name);
    return planSearch(card(text(gem ? "Support Gems" : "Augment", gem ? "Gem" : "Currency", [name]))).kind !== "exchange";
  });
  assert.deepEqual(wrong, []);
});

test("an abyssal eye is priced like any other augment", () => {
  for (const name of ["Amanamu's Gaze", "Kurgal's Gaze", "Tecrod's Gaze", "Ulaman's Gaze"]) {
    const plan = planSearch(card(text("Augment", "Currency", [name])));
    assert.deepEqual([plan.kind, plan.title], ["exchange", name]);
  }
});

test("something sold by name still gets its price when the rest of it can't be read", () => {
  const unique = `Item Class: Belts\nRarity: Unique\nSolerai's Radiance\nPlate Belt\n${REST}--------\nCorrupted\n`, least = parseItem(essentials(unique));
  assert.deepEqual([least.name, least.base, least.corrupted, least.unknown.length], ["Solerai's Radiance", "Plate Belt", true, 0]);
  assert.equal(parseItem(essentials("Item Class: Augment\r\nRarity: Currency\r\nHawk Idol\r\n--------\r\nStack Size: 3/10\r\n--------\r\nWhatever\r\n")).stack, 3);
  assert.equal(essentials(text("Rings", "Rare", ["Viper Turn", "Amethyst Ring"])), null, "a rare is worth what its mods are");
});
