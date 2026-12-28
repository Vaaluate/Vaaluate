// Room for more mods, which crafters pay for.
import test from "node:test";
import assert from "node:assert/strict";
import { parseItem } from "../src/core/parse.js";
import { loosen, planSearch, toQuery } from "../src/core/plan.js";
import { linesView } from "../src/app/view.js";

const LIFE = '{ Prefix Modifier "a" (Tier: 1) }\n+200(190-214) to maximum Life', HYBRID = '{ Prefix Modifier "b" (Tier: 4) }\n20(15-26)% increased Armour\n+20(15-26) to maximum Life', SPEED = '{ Suffix Modifier "c" (Tier: 1) }\n35% increased Movement Speed';
const FIRE = '{ Suffix Modifier "d" (Tier: 1) }\n+45(41-45)% to Fire Resistance', COLD = '{ Suffix Modifier "e" (Tier: 6) }\n+12(11-15)% to Cold Resistance', STUN = '{ Prefix Modifier "f" (Tier: 6) }\n+50(40-60) to Stun Threshold';
const boots = (mods, { end = "", rarity = "Rare", itemClass = "Boots", base = "Tasalian Greaves", implicit = "" } = {}) => parseItem(`Item Class: ${itemClass}\nRarity: ${rarity}\nDoom Step\n${base}\n--------\nItem Level: 82\n--------\n${implicit ? `{ Implicit Modifier }\n${implicit}\n--------\n` : ""}${mods.join("\n")}${end && `\n--------\n${end}`}`);
const empties = (item, o) => planSearch(item, o).filters.filter((f) => f.block === "empty").map((f) => [f.label, f.on]);

test("an open prefix or suffix is searched for when the item has two good mods", () => {
  const item = boots([LIFE, HYBRID, STUN, SPEED, FIRE]), plan = planSearch(item);
  assert.deepEqual(empties(item), [["1 Empty Suffix", true]]);
  assert.deepEqual(toQuery(plan).query.stats[0].filters.at(-1), { id: "pseudo.pseudo_number_of_empty_suffix_mods", value: { min: 1 } });
  assert.equal(linesView(plan, item).at(-1).text, "1 Empty Suffix");
  assert.deepEqual(empties(item, { mode: "exact" }), [["1 Empty Suffix", true]]);
});
test("on a weaker item it is only there to be ticked, in every kind of search", () => {
  for (const mode of ["quick", "exact", "broad"]) assert.deepEqual(empties(boots([HYBRID, STUN, COLD]), { mode }), [["1 Empty Prefix", false], ["2 Empty Suffixes", false]]);
});
test("a mod with two lines takes one place, and a full item has none", () => {
  assert.deepEqual(empties(boots([LIFE, HYBRID, STUN, SPEED, FIRE, COLD])), []);
});
test("jewels have two of each, and some jewellery has more or fewer", () => {
  assert.deepEqual(empties(boots(['{ Prefix Modifier "a" (Tier: 1) }\n12(5-15)% increased Spell Damage', '{ Suffix Modifier "b" (Tier: 1) }\n3(2-4)% increased Cast Speed', '{ Suffix Modifier "c" (Tier: 1) }\n20(15-25)% increased Shock Duration'], { itemClass: "Jewels", base: "Sapphire" })).map(([l]) => l), ["1 Empty Prefix"]);
  const ring = (implicit) => empties(boots([LIFE, FIRE, COLD], { itemClass: "Rings", base: "Dusk Ring", implicit })).map(([l]) => l);
  assert.deepEqual(ring("+1 Prefix Modifier allowed\n-1 Suffix Modifier allowed"), ["3 Empty Prefixes"]);
  assert.deepEqual(ring("+1 Suffix Modifier allowed"), ["2 Empty Prefixes", "2 Empty Suffixes"]);
});
test("there is none on an item that can't be crafted on, or whose text doesn't say which mods are prefixes", () => {
  const mods = [LIFE, SPEED, FIRE];
  for (const end of ["Corrupted", "Mirrored", "Sanctified"]) assert.deepEqual(empties(boots(mods, { end })), [], end);
  assert.deepEqual(empties(boots(mods, { rarity: "Magic" })), []);
  assert.deepEqual(empties(boots(mods.map((m) => m.split("\n")[1]))), []);
});
test("it is the first thing to go when too few match, and is never searched for less", () => {
  let plan = planSearch(boots([LIFE, HYBRID, STUN, SPEED, FIRE]));
  while (plan.filters.some((f) => f.block === "empty" && f.on)) {
    assert.equal(plan.filters.find((f) => f.block === "empty").min, 1);
    const on = plan.filters.filter((f) => f.on).length;
    plan = loosen(plan);
    if (!plan.filters.some((f) => f.block === "empty" && f.on)) assert.equal(plan.filters.filter((f) => f.on).length, on - 1);
  }
});
