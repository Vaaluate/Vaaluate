import test from "node:test";
import assert from "node:assert/strict";
import { parseItem } from "../src/core/parse.js";
import { planSearch } from "../src/core/plan.js";
import { linesView } from "../src/app/view.js";

const mod = (kind) => (tier, text, name = "x", how = "") => `{ ${how}${kind} Modifier "${name}" (Tier: ${tier}) }\n${text}`;
const P = mod("Prefix"), S = mod("Suffix");
const item = (cls, base, mods, { props = "", implicit = "", end = "" } = {}) => parseItem(`Item Class: ${cls}\nRarity: Rare\nTest Piece\n${base}\n--------\n${props ? `${props}\n--------\n` : ""}Item Level: 82\n--------\n${implicit ? `{ Implicit Modifier }\n${implicit} (implicit)\n--------\n` : ""}${mods.join("\n")}\n${end}`);
const plan = (...a) => planSearch(item(...a));
const on = (p) => p.filters.filter((f) => f.on).map((f) => f.label);
const scores = (p) => Object.fromEntries(p.filters.filter((f) => f.rank).map((f) => [f.label, f.rank.score]));

test("the same mod is worth more on one kind of item than on another", () => {
  const rarity = S(1, "18(17-20)% increased Rarity of Items found"), label = "18% increased Rarity of Items found";
  assert.deepEqual(["Rings", "Helmets", "Gloves"].map((c, i) => scores(plan(c, ["Topaz Ring", "Full Greathelm", "Stocky Mitts"][i], [rarity]))[label]), [100, 80, 60]);
});
test("the tier moves a score, and a roll below the fifth is never picked", () => {
  const life = (tier) => plan("Boots", "Velour Shoes", [P(1, "35% increased Movement Speed"), P(tier, "+90(85-99) to maximum Life")]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((t) => scores(life(t))["+90 to maximum Life"]), [80, 75, 69, 65, 57, 35]);
  assert.ok(on(life(5)).includes("+90 to maximum Life") && !on(life(6)).includes("+90 to maximum Life"));
});
test("a ring is for attackers or for spell casters, and only their mods count", () => {
  const mods = [P(1, "Adds 15(12-19) to 27(22-32) Physical Damage to Attacks"), S(1, "20(19-20)% increased Cast Speed"), S(2, "+38(36-40)% to Fire Resistance")];
  assert.deepEqual(on(plan("Rings", "Iron Ring", mods)), ["Adds 15 to 27 Physical Damage to Attacks", "+38% to Fire Resistance"]);
  assert.deepEqual(on(plan("Rings", "Pearl Ring", mods)), ["20% increased Cast Speed", "+38% to Fire Resistance"]);
});
test("defences count when a high roll is in them, most of all when both kinds are high, and take one place together", () => {
  const props = "Evasion Rating: 400\nEnergy Shield: 120", rest = [S(1, "+43(41-45)% to Cold Resistance"), S(1, "+43(41-45)% to Fire Resistance"), P(1, "35% increased Movement Speed")];
  const flat = (t) => P(t, "+60(50-70) to Evasion Rating\n+20(18-22) to maximum Energy Shield"), more = (t) => P(t, "95(92-100)% increased Evasion and Energy Shield");
  const boots = (a, b) => plan("Boots", "Velour Shoes", [flat(a), more(b), ...rest], { props });
  assert.deepEqual([[1, 2], [3, 1], [3, 3]].map(([a, b]) => scores(boots(a, b))["95% increased Evasion and Energy Shield"]), [95, 80, 29]);
  assert.deepEqual(new Set(on(boots(1, 2))), new Set(["Evasion Rating", "Energy Shield", "35% increased Movement Speed", "+43% to Cold Resistance", "+43% to Fire Resistance"]));
  assert.ok(!on(boots(3, 3)).some((l) => /^(Evasion Rating|Energy Shield)$/.test(l)));
});
test("a mod that only comes in one tier gets nothing for being the first", () => {
  const p = plan("Boots", "Velour Shoes", [S(1, "+0.2(0.1-0.2) metres to Dodge Roll distance", "of Amanamu", "Desecrated "), S(3, "+32(31-35)% to Fire Resistance")]);
  assert.deepEqual(scores(p), { "+0.2 metres to Dodge Roll distance": 25, "+32% to Fire Resistance": 69 });
});
test("a base that gives the same as a good mod is searched with it, on top of the usual four", () => {
  const mods = [P(1, "+49(47-50) to Spirit"), P(2, "+130(120-139) to maximum Life"), S(1, "+3 to Level of all Spell Skills"), S(1, "+43(41-45)% to Cold Resistance")];
  assert.deepEqual(new Set(on(plan("Amulets", "Solar Amulet", mods, { implicit: "+15(10-15) to Spirit" }))), new Set(["+49 to Spirit", "+15 to Spirit", "+3 to Level of all Spell Skills", "+130 to maximum Life", "+43% to Cold Resistance"]));
  assert.ok(!on(plan("Amulets", "Solar Amulet", mods.slice(1), { implicit: "+15(10-15) to Spirit" })).includes("+15 to Spirit"));
});
test("jewel mods are worth more together", () => {
  const es = P(1, "17(12-18)% increased maximum Energy Shield"), chaos = P(1, "11(8-12)% increased Chaos Damage"), mana = S(1, "11(8-12)% increased Mana Regeneration Rate");
  assert.deepEqual(Object.values(scores(plan("Jewels", "Sapphire", [es, chaos, mana]))).sort((a, b) => b - a), [85, 65, 45]);
  assert.deepEqual(Object.values(scores(plan("Jewels", "Sapphire", [es]))), [65]);
  assert.equal(scores(plan("Jewels", "Sapphire", [mana]))["11% increased Mana Regeneration Rate"], 25);
});
test("what corruption added is searched when buyers want it", () => {
  const boots = (text) => plan("Boots", "Velour Shoes", [P(1, "35% increased Movement Speed"), `{ Corruption Enhancement }\n${text}`], { end: "--------\nCorrupted" });
  assert.ok(on(boots("+3(2-3)% to Maximum Lightning Resistance")).includes("+3% to Maximum Lightning Resistance"));
  assert.ok(!on(boots("25(20-30)% increased Stun Threshold")).some((l) => /Stun/.test(l)));
});
test("the card has each mod's score and why, and other lines have none", () => {
  const i = item("Gloves", "Stocky Mitts", [S(1, "15(14-16)% increased Attack Speed")], { props: "Armour: 70" }), lines = linesView(planSearch(i), i);
  const speed = lines.find((l) => /Attack Speed/.test(l.text));
  assert.deepEqual([speed.score, speed.says], [100, "One of the most wanted mods on gloves, with a top tier roll."]);
  assert.ok(lines.filter((l) => l !== speed).every((l) => l.score === undefined));
});
test("an item with nothing buyers want is searched by its best line, never by a total", () => {
  const p = plan("Rings", "Prismatic Ring", [S(7, "+15(11-15)% to Cold Resistance"), S(3, "5% increased Light Radius")], { implicit: "+8(7-10)% to all Elemental Resistances" });
  assert.ok(p.filters.some((f) => f.block === "totals"));
  assert.deepEqual(on(p), ["+15% to Cold Resistance"]);
});

// Every tablet's own mods, with the score each should get.
const OWN_MODS = {
  Breach: [
    ["40(30-60)% increased Quantity of Hiveblood found in Map", 85],
    ["40(30-60)% increased Quantity of Wombgifts found in Map", 85],
    ["10(5-20)% increased Effectiveness of Rare Breach Monsters in Map", 65],
    ["Breaches in Map have 10(5-15)% increased Pack Size", 45],
    ["Unstable Breaches in Map have 30(20-50)% increased chance to contain Vruun, Marshal of Xesht", 45],
    ["Unstable Breaches in Map spawn 2(1-2) additional Rare Monsters when Stabilised", 65],
    ["Wombgifts have 20(10-30)% chance to drop one Level higher in Map", 65],
  ],
  Abyss: [
    ["2(2-3) additional Rare Monsters are spawned from Abysses in Map", 65],
    ["25(20-30)% increased chance for Abyssal monsters in Map to have Abyssal Modifiers", 45],
    ["25(20-30)% increased chance for Desecrated Currency from Abysses in Map", 85],
    ["Abyss Pits in Map are twice as likely to have Rewards", 65],
    ["Abyssal Monsters have 10(8-12)% increased Effectiveness for each closed Pit, up to 100%", 65],
    ["Abysses in Map have 15(10-20)% increased chance to lead to an Abyssal Depths", 65],
    ["Abysses in Map spawn 25(20-30)% increased Monsters", 45],
    ["Map contains an additional Abyss", 45],
    ["Map has 30(20-40)% chance to contain four additional Abysses", 85],
  ],
  Delirium: [
    ["20(15-30)% increased Stack size of Simulacrum Splinters found in Map", 85],
    ["Delirium Encounters in Map are 20(15-30)% more likely to spawn Unique Bosses", 65],
    ["Delirium Fog in Map applies 20(15-30)% increased Deliriousness to Players", 65],
    ["Delirium Fog in Map dissipates 25(30-20)% slower", 65],
    ["Delirium Fog in Map lasts 8(6-12) additional seconds before dissipating", 45],
    ["Delirium Fog in Map spawns 20(12-26)% increased Mirror Shards", 45],
    ["Delirium Fog in Map spawns 20(15-30)% increased Fracturing Mirrors", 65],
    ["Delirium Monsters in Map have 20(15-30)% increased Pack Size", 45],
    ["Slaying Rare Monsters in Map pauses the Delirium Mirror Timer for 4(3-5) seconds", 65],
  ],
  Expedition: [
    ["20(15-25)% increased Expedition Monster Rarity in Map", 65],
    ["20(15-25)% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map", 85],
    ["7(5-10)% increased Expedition Explosive Area of Effect in Map", 45],
    ["Expeditions contain 2(1-2) Additional Bosses encased in ice in Map", 65],
    ["Expeditions contain 2(1-2) Additional Verisium Sentries in Map", 45],
    ["Expeditions contain 2(1-2) buried Strongboxes in Map", 45],
    ["Expeditions contain 2(1-2) Vaal Relics in Map", 45],
    ["Expeditions have +35(30-40)% Surpassing chance to contain an additional Verisium Remnant", 85],
    ["Expeditions have +35(30-40)% Surpassing chance to Duplicate Runic Monsters in Map", 65],
    ["Map contains 20(15-25)% increased number of Runic Monster Markers", 65],
    ["Monsters from Verisium Remnants drop 20(15-25)% increased Verisium", 65],
    ["The first 2(1-2) unearthed Runic Monsters will be Rare Monsters in Map", 45],
    ["Verisium Remnants have +30(25-35)% chance to add an additional Runic Modifier in Map", 85],
  ],
  Overseer: [
    ["15(13-20)% increased Quantity of Items dropped by Map Bosses", 85],
    ["25(18-30)% increased Quantity of Waystones dropped by Map Bosses", 85],
    ["45(35-60)% increased Rarity of Items dropped by Map Bosses", 65],
    ["Map Bosses grant 50(40-80)% increased Experience", 45],
  ],
  Ritual: [
    ["Deferring Favours at Ritual Altars in Map costs 25(30-20)% reduced Tribute", 65],
    ["Favours Deferred at Ritual Altars in Map reappear 30(25-40)% sooner", 45],
    ["Favours Rerolled at Ritual Altars in Map have 5(3-6)% chance to cost no Tribute", 45],
    ["Monsters Sacrificed at Ritual Altars in Map grant 25(18-30)% increased Tribute", 65],
    ["Rerolling Favours at Ritual Altars in Map costs 25(30-20)% reduced Tribute", 65],
    ["Revived Monsters from Ritual Altars in Map have 30(25-40)% increased chance to be Rare", 45],
    ["Revived Monsters from Ritual Altars in Map have 50(35-70)% increased chance to be Magic", 45],
    ["Ritual Altars in Map allow rerolling Favours 3(1-3) additional times", 85],
    ["Ritual Favours in Map have 50(35-70)% increased chance to be Omens", 85],
  ],
  Temple: [
    ["15(10-25)% chance to add a Vaal Beacon Unique Monster to the Map", 85],
    ["20(10-30)% increased Pack Size for Monsters around Vaal Beacons in Map", 45],
    ["30(25-50)% increased chance Vaal Beacons summon additional Monsters in Map", 65],
    ["40(30-60)% chance for an extra packs of Monsters around Vaal Beacons in Map", 45],
    ["40(30-60)% increased chance Vaal Beacon Chests are Rare in Map", 65],
    ["7(5-10)% chance to gain an additional Crystal from Vaal Beacons in Map", 85],
    ["1 extra pack of Monsters around Vaal Beacons in Map", 45],
  ],
};
const SHARED = {
  45: ["Monsters have 12(10-15)% increased Effectiveness", "10(8-12)% increased Rarity of Items found in Map", "Map has 30(25-35)% increased number of Rare Monsters", "Map has 17(15-20)% increased Monster Rarity", "6(5-7)% increased Pack Size in Map", "35(30-40)% increased Quantity of Waystones found in Map", "Map has 2(1-2) additional random Modifiers"],
  25: ["Map has 35(30-40)% increased Magic Monsters", "30(25-35)% increased Gold found in Map", "15(12-18)% increased Experience gain in Map", "Map contains an additional Shrine", "Map contains 2(1-2) additional Strongboxes", "Map contains an additional Essence", "Map contains an additional Azmeri Spirit", "Map has 80(70-100)% increased chance to contain Rogue Exiles", "Map contains an additional Summoning Circle"],
};
const tablet = (kind, prefixes, suffixes = []) => plan("Tablet", `${kind} Tablet`, [...prefixes.map((t) => P(1, t)), ...suffixes.map((t) => S(1, t))]);
test("every mod a tablet can have gets its score, and the tier it says it is changes nothing", () => {
  const score = (kind, text) => tablet(kind, [], [text]).filters.map((f) => f.rank?.score);
  for (const [kind, mods] of Object.entries(OWN_MODS)) for (const [text, n] of mods) assert.deepEqual(score(kind, text), [n], text);
  for (const [n, mods] of Object.entries(SHARED)) for (const text of mods) assert.deepEqual(score("Irradiated", text), [+n], text);
});
test("a tablet's own mechanic comes before what any tablet can have, and one with nothing wanted is an ordinary one", () => {
  const p = tablet("Breach", [SHARED[45][0], SHARED[25][0]], ["Breaches in Map have 10(5-15)% increased Pack Size", SHARED[45][6]]);
  assert.deepEqual(on(p), ["Breaches in Map have 10% increased Pack Size", "Monsters have 12% increased Effectiveness", "Map has 2 additional random Modifiers"]);
  assert.deepEqual(on(tablet("Breach", [SHARED[25][0]], [SHARED[25][3]])), []);
});
test("a tablet mod that the trade site counts below zero is searched for the same roll or better", () => {
  const range = (kind, text) => { const [f] = tablet(kind, [], [text]).filters; return [f.min, f.max]; };
  assert.deepEqual(range("Delirium", "Delirium Fog in Map dissipates 25(30-20)% slower"), [undefined, -25]);
  assert.deepEqual(range("Abyss", "Abyss Pits in Map are twice as likely to have Rewards"), [undefined, -50]);
  assert.deepEqual(range("Ritual", "Rerolling Favours at Ritual Altars in Map costs 25(30-20)% reduced Tribute"), [undefined, -25]);
});
