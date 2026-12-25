import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseItem } from "../src/core/parse.js";
import { planSearch, toQuery } from "../src/core/plan.js";
import { readListedItem } from "../src/core/listing.js";
import { linesView, listingsView } from "../src/app/view.js";
import { numbersWith, sharedWith } from "../src/core/plan.js";

const item = (n) => parseItem(readFileSync(new URL(`items/${n}.txt`, import.meta.url), "utf8"));
const runeLines = (i, o) => linesView(planSearch(i, o)).filter((l) => l.block === "rune").map((l) => [l.text, l.from]);

test("the card shows what is in the sockets, by name where that is certain enough", () => {
  assert.deepEqual(runeLines(item("ArmourGloves")), [["18% increased Armour, Evasion and Energy Shield", "Greater Iron Rune"]]);
  assert.deepEqual(runeLines(item("FracturedItem")), [["36% increased Physical Damage", "2 × Greater Iron Rune"]]);
  assert.deepEqual(runeLines(item("BowThreeAugments")), [["38% increased Physical Damage", "Greater Iron Rune, Perfect Iron Rune"], ["Bow Attacks fire an additional Arrow", "Countess Seske's Rune of Archery"]]);
  assert.deepEqual(linesView(planSearch(item("SpectreIncSpirit"))).filter((l) => l.block === "needs").map((l) => l.text), ["Item Level: 79", "Augment Sockets: 1 Empty"]);
  assert.deepEqual(runeLines(item("BloodMagicHelmet")).length, 1); // a unique
});
test("runes are not searched unless asked, in any kind of search", () => {
  for (const mode of ["quick", "exact", "broad"]) {
    const plan = planSearch(item("ArmourGloves"), { mode });
    assert.ok(plan.filters.filter((f) => f.block === "rune").every((f) => !f.on), mode);
    assert.doesNotMatch(JSON.stringify(toQuery(plan)), /rune/);
  }
  const least = (mode) => planSearch(item("ArmourGloves"), { mode }).filters.find((f) => f.id.startsWith("rune:")).min;
  assert.deepEqual([least("quick"), least("exact")], [18, 18]);
  const plan = planSearch(item("ArmourGloves"));
  plan.filters.find((f) => f.id.startsWith("rune:")).on = true;
  assert.match(JSON.stringify(toQuery(plan)), /rune\.stat_3523867985/);
});
test("a listing marks the lines it shares with the player's item", () => {
  const mine = item("NewExplicitTypeDefinitions"), mod = (text, marks = []) => ({ text, tiers: [], marks });
  const shared = sharedWith(mine, planSearch(mine));
  const [row] = listingsView([{ amount: 1, currency: "divine", item: { before: [], mods: [mod("+35 to Spirit"), mod("+40% to Cold Resistance"), mod("9% increased Movement Speed"), mod("+35 to Spirit", ["rune"])] } }], 0, shared);
  assert.deepEqual(row.item.mods.map((m) => m.shared), [{ match: "good" }, { match: "good" }, null, null]);
});
test("the numbers at the top of a listing are compared too", () => {
  const gloves = item("ArmourGloves"), better = numbersWith(gloves, planSearch(gloves));
  assert.deepEqual(["Armour: 636", "Armour: 518", "Armour: 436", "Evasion Rating: 100", "Quality: +20%", "Gloves"].map((t) => better(t)?.match), ["good", "good", "lower", undefined, undefined, undefined]);
  const bow = item("RareItem"), number = numbersWith(bow, planSearch(bow));
  assert.deepEqual(["Total DPS: 170", "Physical DPS: 50", "Physical Damage: 40-61", "Attacks per Second: 1.15", "Critical Hit Chance: 5%"].map((t) => number(t).match), ["good", "lower", "good", "lower", "good"]);
  const listed = readListedItem({ typeLine: "Rider Bow", properties: [{ name: "Bow", values: [] }, { name: "Physical Damage", values: [["40-61", 0]] }], extended: { dps: 161.44, pdps: 58, edps: 103.4 } });
  assert.deepEqual(listed.properties, ["Bow", "Total DPS: 161.4", "Physical DPS: 58", "Elemental DPS: 103.4", "Physical Damage: 40-61"]);
});

const HOOD = `Item Class: Helmets
Rarity: Unique
Radiant Grief
Lace Hood
--------
Evasion Rating: 180 (augmented)
--------
Sockets: S
--------
Item Level: 86
--------
{ Corruption Enhancement }
20(20-15)% reduced Attribute Requirements
--------
+18% to Cold Resistance (rune)
--------
Grants Skill: Level 20 Radiance
--------
{ Unique Modifier — Evasion }
88(80-100)% increased Evasion Rating
{ Unique Modifier — Life }
+37(30-50) to maximum Life
{ Unique Modifier — Resistance }
+33(25-35)% to Fire Resistance
{ Unique Modifier }
30% increased Light Radius
{ Unique Modifier }
Increases and Reductions to Light Radius also
apply to Ignite Magnitude — Unscalable Value
--------
Corrupted
`;
test("a unique shows every line it has, with the skill it grants, and only searches the ones that vary", () => {
  const hood = parseItem(HOOD), lines = linesView(planSearch(hood)).map((l) => l.text);
  for (const l of ["Grants Skill: Level 20 Radiance", "30% increased Light Radius", "Increases and Reductions to Light Radius also apply to Ignite Magnitude", "88% increased Evasion Rating"]) assert.ok(lines.includes(l), `${l} in ${lines}`);
  const exact = planSearch(hood, { mode: "exact" });
  assert.deepEqual(exact.filters.filter((f) => f.fixed && f.on).map((f) => f.block), ["skill"], "of what never varies, only a top skill level is searched");
  const shared = sharedWith(hood, planSearch(hood));
  assert.deepEqual(shared("Grants Skill: Level 18 Radiance", false), { match: "lower", own: "Yours is level 20" });
  assert.deepEqual(shared("Grants Skill: Level 20 Radiance", false), { match: "good" });
  assert.deepEqual(shared("+34% to Fire Resistance", false), { match: "good" });
  assert.deepEqual(shared("Increases and Reductions to Light Radius also apply to Ignite Magnitude", false), { match: "good" });
});
test("a skill an item grants isn't mistaken for something in its sockets", () => {
  const listed = readListedItem({ name: "Radiant Grief", typeLine: "Lace Hood", ilvl: 79, sockets: [{}], socketedItems: [{ typeLine: "Radiance" }, { typeLine: "Greater Glacial Rune" }] });
  assert.deepEqual(listed.properties, ["Augment Sockets: 1 (Greater Glacial Rune)"]);
});
test("granted skills and lines without a number can be searched", () => {
  const wand = planSearch(item("WandRareItem"));
  const skill = wand.filters.find((f) => f.block === "skill");
  assert.equal(skill.min, 20); assert.ok(!skill.on);
  assert.ok(!wand.missed.some((m) => /Grants Skill/.test(m)));
  skill.on = true;
  assert.match(JSON.stringify(toQuery(wand)), /skill\.chaosbolt/);
});
