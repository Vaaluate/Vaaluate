import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addMods, STATS } from "../src/core/data.js";
import { PriceChecker } from "../src/core/check.js";
import { matchStat, parseItem } from "../src/core/parse.js";
import { ease, planSearch, toQuery } from "../src/core/plan.js";
import { searchView } from "../src/app/view.js";

const text = (n) => readFileSync(new URL(`./items/${n}.txt`, import.meta.url), "utf8");
const item = (n) => parseItem(text(n));
const body = (i, o) => toQuery(planSearch(i, o)).query;
const flags = (i, o) => Object.fromEntries(Object.entries(body(i, o).filters.misc_filters?.filters ?? {}).map(([k, v]) => [k, v.option]));
const line = (plan, id) => plan.filters.find((f) => f.id === id);

test("defences and physical damage are searched as if at 20% quality, and shown as they are", () => {
  const helmet = (quality, end = "") => parseItem(`Item Class: Helmets\nRarity: Rare\nDoom Veil\nSome Helmet\n--------\n${quality ? `Quality: +${quality}% (augmented)\n` : ""}Armour: 500\nRunic Ward: 100\n--------\nItem Level: 80\n--------\n{ Prefix Modifier "a" (Tier: 1) }\n+90(85-99) to maximum Life${end}`);
  const asked = (i) => { const plan = planSearch(i); for (const f of plan.filters) f.on = true; const e = toQuery(plan).query.filters.equipment_filters.filters; return [e.ar.min, e.ward.min]; };
  assert.deepEqual(asked(helmet(0)), [599, 119], "half a point is left for the game's rounding");
  assert.deepEqual(asked(helmet(10)), [Math.floor(499.5 * 120 / 110), Math.floor(99.5 * 120 / 110)]);
  for (const i of [helmet(20), helmet(23), ...["Corrupted", "Mirrored", "Sanctified"].map((s) => helmet(0, `\n--------\n${s}`))]) assert.deepEqual(asked(i), [500, 100], "nothing left to add");
  const { lines } = searchView(helmet(0), planSearch(helmet(0))), armour = lines.find((l) => /^Armour/.test(l.text));
  assert.deepEqual([armour.text, armour.range], ["Armour: 500", { min: 500, max: null }]);
});
test("only the physical part of a weapon's damage gains from quality", () => {
  const bow = parseItem("Item Class: Bows\nRarity: Rare\nDoom Song\nSome Bow\n--------\nPhysical Damage: 50-150\nFire Damage: 50-150 (fire)\nAttacks per Second: 1.00\n--------\nItem Level: 80\n--------\n{ Prefix Modifier \"a\" (Tier: 1) }\nAdds 50(40-60) to 150(140-160) Fire Damage");
  const plan = planSearch(bow);
  for (const f of plan.filters) f.on = true;
  const e = toQuery(plan).query.filters.equipment_filters.filters;
  assert.deepEqual([e.pdps.min, e.dps.min, e.edps.min], [119, 219, 100]);
});

const BELT = text("Mageblood");
test("a unique with a list of mods is searched by the ones it has", () => {
  const { stats } = body(parseItem(BELT), { mode: "exact" }), ids = stats.flatMap((s) => s.filters);
  assert.deepEqual(ids.filter((f) => /264262054/.test(f.id)), [5, 11, 8, 7].map((n) => ({ id: `explicit.stat_264262054|${n}`, value: {} })));
  const twice = parseItem(BELT.replace("Legacy of Jade", "Legacy of Gold")), plan = planSearch(twice, { mode: "exact" });
  assert.deepEqual(toQuery(plan).query.stats.flatMap((s) => s.filters).filter((f) => /264262054/.test(f.id)).map((f) => [f.id.split("|")[1], f.value.min]), [["5", 2], ["11", undefined], ["8", undefined]]);
  assert.ok(searchView(twice, plan).lines.some((l) => l.text === "2 × Legacy of Gold"));
  const eased = ease(plan);
  assert.equal(eased.filters.filter((f) => f.on && f.variant).length, 3, "they stay when the rolls are lowered");
});
test("the game may name the ends of the list instead of three dots", () => {
  const belt = parseItem(BELT.replaceAll("(...)", "(Amethyst-Topaz)"));
  assert.deepEqual(belt.mods.filter((m) => /^Legacy/.test(m.text)).map((m) => [m.option, m.choice]), [[5, true], [11, true], [8, true], [7, true]]);
  assert.ok(belt.mods.every((m) => !/Amethyst/.test(m.text)));
});
test("a level that belongs to one skill keeps its number", () => {
  const m = matchStat("+3 to Level of all Arc Skills", "explicit", { group: "jewel" });
  assert.deepEqual([m.value, m.option], [3, 98]);
  const jewel = parseItem("Item Class: Jewels\nRarity: Unique\nPrism of Belief\nDiamond\n--------\nItem Level: 80\n--------\n{ Unique Modifier }\n+3(1-3) to Level of all Arc Skills\n--------\nPlace into");
  assert.deepEqual(body(jewel, { mode: "exact" }).stats[0].filters, [{ id: "explicit.stat_448592698|98", value: { min: 3 } }]);
});

test("sanctified and twice corrupted items are compared with their own kind", () => {
  const ring = (end) => parseItem(`Item Class: Rings\nRarity: Rare\nDoom Loop\nGold Ring\n--------\nItem Level: 80\n--------\n{ Suffix Modifier "a" (Tier: 1) }\n+43(41-45)% to Cold Resistance${end && `\n--------\n${end}`}`);
  assert.deepEqual(flags(ring("")), { corrupted: "false", mirrored: "false", sanctified: "false" });
  assert.deepEqual(flags(ring("Corrupted")), { corrupted: "true", mirrored: "false", twice_corrupted: "false" });
  assert.deepEqual(flags(ring("Twice Corrupted")), { corrupted: "true", mirrored: "false", twice_corrupted: "true" });
  assert.deepEqual(flags(ring("Sanctified")), { mirrored: "false", sanctified: "true" });
  const seen = ring("Sanctified");
  assert.deepEqual(searchView(seen, planSearch(seen)).searched, ["Sanctified"]);
  assert.deepEqual(flags(parseItem(BELT)), { corrupted: "false" }, "only a rare item can be sanctified");
});

/** Finds nothing until the search allows for `ok`. */
function shop(ok) {
  const asked = [];
  const client = {
    league: "L", now: () => 1e9, knows: () => false, hold() {}, room: () => 1,
    find: async ({ query }) => { asked.push(query); const total = ok(query) ? 20 : 0; return { total, ids: [], url: "u" }; },
    read: async ({ total }) => ({ total, url: "u", listings: [1, 2, 3, 4, 5].map((n) => ({ amount: n, currency: "divine", seller: `s${n}` })) }),
  };
  return { asked, checker: new PriceChecker(client, {}, async () => ({ at: 1, rates: { exalted: 1, divine: 100, chaos: 5 }, prices: new Map() })) };
}
test("with none like it for sale, the search opens up to the others and the card says so", async () => {
  const ring = `Item Class: Rings\nRarity: Rare\nDoom Loop\nGold Ring\n--------\nItem Level: 80\n--------\n{ Suffix Modifier "a" (Tier: 1) }\n+43(41-45)% to Cold Resistance\n--------\n`;
  for (const [end, key] of [["Sanctified", "sanctified"], ["Twice Corrupted", "twice_corrupted"]]) {
    const { asked, checker } = shop((q) => !q.filters.misc_filters.filters[key]), i = parseItem(ring + end), r = await checker.run(planSearch(i));
    assert.equal(asked.length, 2);
    assert.deepEqual(asked[1].stats, asked[0].stats, "its rolls still count");
    assert.match(searchView(i, r.plan).note, new RegExp(`for sale ${end}`, "i"));
    assert.ok(r.price.likely > 0);
  }
  const { asked, checker } = shop((q) => !JSON.stringify(q.stats).includes("264262054")), r = await checker.run(planSearch(parseItem(BELT), { mode: "exact" }));
  assert.equal(asked.length, 3);
  assert.ok(r.price.likely > 0 && r.plan.name === "Mageblood");
});

test("mods from the trade site's own list can be searched, and what the app knows already stays", () => {
  const ids = new Set([...STATS.values()].flat().flatMap((h) => Object.values(h.stat.ids).flat())), old = [...ids].map((id) => ({ id, text: "something else entirely" }));
  const before = JSON.stringify(matchStat("+90 to maximum Life", "explicit", { group: "armour" })), size = STATS.size;
  assert.equal(addMods([{ id: "explicit.stat_1", text: "#% more Nonsense" }]), null, "a list unlike ours is left alone");
  assert.equal(STATS.size, size);
  const fresh = [
    { id: "explicit.stat_2541588780|12", text: "Grants Lesser Vitae Affinity" }, { id: "explicit.stat_2541588780|11", text: "Grants Greater Aegis Affinity" },
    { id: "explicit.stat_900001", text: "#% increased [Brand|New Thing] Effect" }, { id: "desecrated.stat_900001", text: "#% increased New Thing Effect" },
    { id: "enchant.stat_2954116742|99999", text: "Allocates Brand New Notable" }, { id: "pseudo.pseudo_new", text: "# new" }, { id: "explicit.stat_3299347043", text: "+# to maximum [Life|Life]" }, { id: 5 }, null,
  ].filter(Boolean);
  const added = addMods([...old.filter((o) => !fresh.some((f) => f.id === o.id)), ...fresh]).map((m) => m.id);
  assert.deepEqual(added.filter((id) => fresh.some((f) => f.id === id)), fresh.slice(0, 5).map((f) => f.id));
  assert.equal(JSON.stringify(matchStat("+90 to maximum Life", "explicit", { group: "armour" })), before);
  const jewel = parseItem("Item Class: Jewels\nRarity: Unique\nPale Sovereign's Demand\nDiamond\n--------\nItem Level: 80\n--------\n{ Unique Modifier }\nGrants Lesser Vitae Affinity(...) — Unscalable Value\n--------\nPlace into");
  assert.deepEqual([body(jewel, { mode: "exact" }).stats[0].filters, jewel.unknown], [[{ id: "explicit.stat_2541588780|12", value: {} }], []]);
  assert.deepEqual([matchStat("12% increased New Thing Effect", "desecrated", {}).ids.desecrated, matchStat("12% reduced New Thing Effect", "explicit", {}).value], [["desecrated.stat_900001"], -12]);
  assert.equal(matchStat("Allocates Brand New Notable", "enchant", {}).option, 99999);
  const again = STATS.size;
  assert.deepEqual(addMods(fresh, true), [], "the kept ones can be added again");
  assert.equal(STATS.size, again);
});

const ROBE = `Item Class: Body Armours
Rarity: Rare
Demon Hide
Vile Robe
--------
Quality: +20% (augmented)
Energy Shield: 640 (augmented)
--------
Item Level: 80
--------
Grants Skill: Level 18 Heart of Ice
--------
{ Fractured Suffix Modifier "of Ice" }
Grants Skill: Heart of Ice
{ Fractured Prefix Modifier "a" (Tier: 5) }
+57(54-60) to maximum Energy Shield
{ Prefix Modifier "b" (Tier: 2) }
98(92-100)% increased Energy Shield
{ Desecrated Prefix Modifier "c" (Tier: 5) }
+46(44-50) to Spirit
{ Crafted Suffix Modifier "d" (Tier: 3) }
+34(31-35)% to Fire Resistance
{ Suffix Modifier "e" (Tier: 5) }
+23(21-25)% to Lightning Resistance`;
test("a mod that gives an item a skill is searched, and Quick Price picks it", () => {
  for (const text of [ROBE, ROBE.replace(/^\{.*\n/gm, "").replace("Grants Skill: Heart of Ice", "Grants Skill: Heart of Ice (fractured)"), ROBE.replace(/^\{.*\n/gm, "")]) {
    const robe = parseItem(text), plan = planSearch(robe), { lines, note } = searchView(robe, plan);
    const on = plan.filters.filter((f) => f.on).map((f) => f.label);
    if (text === ROBE) assert.deepEqual(on, ["Grants Skill: Heart of Ice", "+46 to Spirit", "Energy Shield", "+34% to Fire Resistance"]); else assert.equal(on[0], "Grants Skill: Heart of Ice");
    assert.ok(toQuery(plan).query.stats[0].filters.some((f) => f.id === "explicit.stat_309313137" && !Object.keys(f.value).length));
    assert.deepEqual([lines.filter((l) => l.off), lines.filter((l) => /Heart of Ice/.test(l.text)).map((l) => l.block), note], [[], ["skill", "mods"], null]);
  }
  const shield = parseItem("Item Class: Shields\nRarity: Rare\nDoom Ward\nSome Shield\n--------\nItem Level: 80\n--------\nGrants Skill: Raise Shield\n--------\n{ Prefix Modifier \"a\" (Tier: 1) }\n+90(85-99) to maximum Life");
  assert.deepEqual(shield.mods.map((m) => m.type), ["skill", "explicit"], "a skill that comes with the base stays one");
  for (const name of ["Decompose", "Impurity", "Purity of Fire", "Purity of Ice", "Purity of Lightning", "Sigil of Power", "Spellslinger", "Unleash", "Withering Presence"])
    assert.equal(parseItem(ROBE.replace("Grants Skill: Heart of Ice", `Grants Skill: ${name}`)).mods.find((m) => m.text === `Grants Skill: ${name}`).type, "fractured", name);
});
