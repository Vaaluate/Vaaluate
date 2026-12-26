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
