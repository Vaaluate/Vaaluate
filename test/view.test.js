import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseItem } from "../src/core/parse.js";
import { planSearch, toQuery } from "../src/core/plan.js";
import { TradeClient } from "../src/core/trade.js";
import { PriceChecker } from "../src/core/check.js";
import { readListedItem } from "../src/core/listing.js";
import { dangerKey, kindsView, pricesView, pageOf, searchView, guessesView, headView, priceView, linesView, listingsView, modesView, noteView, rateView, readyView, resultView, waitsForSearch, waystoneView, trendView, wayOf, withChoices } from "../src/app/view.js";
import { pictureOf } from "../src/core/pictures.js";
import { demoFetch } from "../src/app/demo.js";

const item = (n) => parseItem(readFileSync(new URL(`./items/${n}.txt`, import.meta.url), "utf8"));
const p = (likely) => ({ likely, low: likely * 0.9, high: likely * 1.2 });

test("a divine or more is shown in divine, anything less in exalted", () => {
  const rates = { exalted: 1, divine: 180 };
  assert.deepEqual(priceView(p(180), rates), { unit: "divine", amount: "1", low: "0.9", high: "1.2" });
  assert.deepEqual(priceView(p(179), rates), { unit: "exalted", amount: "179", low: "161", high: "215" });
  assert.equal(priceView(p(576), rates).amount, "3.2");
  assert.equal(priceView(p(180), rates, "divine").unit, "exalted");
  assert.equal(priceView(p(500), { exalted: 1 }).unit, "exalted");
  assert.equal(priceView({ likely: null }, rates), null);
});
test("lines read as they do on the item", () => {
  const texts = linesView(planSearch(item("NewExplicitTypeDefinitions"))).map((l) => l.text);
  assert.ok(texts.includes("54% Total Elemental Resistance"));
  assert.ok(texts.includes("+3 to Level of all Spell Skills"));
  assert.ok(texts.includes("+90 to maximum Mana"));
  assert.ok(texts.includes("Item Level: 81"));
  assert.ok(linesView(planSearch(item("ArmourHighValueRareItem"))).some((l) => l.text === "Armour: 3,075"));
});
test("a result becomes a complete view", async () => {
  const i = item("NewExplicitTypeDefinitions");
  const checker = new PriceChecker(new TradeClient({ league: "Demo", fetch: demoFetch(), sleep: async () => {} }));
  const v = resultView({ item: i, ...(await checker.run(planSearch(i))) });
  assert.equal(v.price.unit, "divine");
  assert.equal(v.detail, "", "the price stands alone");
  assert.ok(v.total > 0);
  assert.deepEqual([v.sub, v.kind, v.rarity], ["Gold Amulet", "Amulet", "Rare"]);
});
test("each line shows the tier of the mods behind it, best first", () => {
  const tiers = (n) => Object.fromEntries(linesView(planSearch(item(n))).map((l) => [l.text, l.tiers]));
  const amulet = tiers("NewExplicitTypeDefinitions");
  assert.deepEqual(amulet["+30 to Spirit"], ["P5"]);
  assert.deepEqual([amulet["+37% to Cold Resistance"], amulet["+17% to Fire and Chaos Resistances"], amulet["54% Total Elemental Resistance"]], [["S2"], ["S1"], []]);
  assert.deepEqual(amulet["18% increased Rarity of Items found"], []);
  const bow = tiers("FracturedItem");
  assert.deepEqual([bow["Physical DPS: 624.4"], bow["188% increased Physical Damage"], bow["Adds 32 to 59 Physical Damage"]], [[], ["P4", "P4"], ["P1"]], "tiers belong to the mods, not to the numbers they add up to");
  assert.deepEqual(tiers("UniqueItem")["+26% to Lightning Resistance"], []);
});
test("the rate line says how old the rate is", () => {
  const rate = { exalted: 182.4, at: 0 };
  assert.deepEqual(rateView(rate, 30_000), { exalted: "182", age: "just now" });
  assert.equal(rateView(rate, 4.5 * 60_000).age, "4 min ago");
  assert.equal(rateView(rate, 130 * 60_000).age, "2 h ago");
  assert.equal(rateView(null, 0), null);
});
test("a listed item is readable whichever shape its mods arrive in", () => {
  const strings = readListedItem({
    name: "Doom Pendant", typeLine: "Gold Amulet", ilvl: 82, corrupted: true, sockets: [{}],
    properties: [{ name: "[Quality]", values: [["+20%", 1]] }, { name: "Lasts {0} Seconds", values: [["6.5", 0]] }, { name: "Amulet", values: [] }],
    explicitMods: ["+40% to [Resistances|Fire Resistance]", "+3 to [Spirit]"],
    extended: { mods: { explicit: [{ tier: "P5" }, { tier: "S1" }, { tier: "S2" }] }, hashes: { explicit: [["a", [2, 1]], ["b", null]] } },
  });
  assert.deepEqual(strings.mods, [{ text: "+40% to Fire Resistance", tiers: ["S1", "S2"], marks: [] }, { text: "+3 to Spirit", tiers: [], marks: [] }]);
  assert.deepEqual(strings.properties, ["Quality: +20%", "Lasts 6.5 Seconds", "Amulet", "Augment Sockets: 1"]);
  assert.deepEqual(strings.flags, ["Corrupted"]);
  const objects = readListedItem({ name: "", typeLine: "Gold Amulet", desecratedMods: [{ description: "+5 to [Spirit]", mods: [{ tier: "P3" }] }] });
  assert.deepEqual([objects.name, objects.base], ["Gold Amulet", null]);
  assert.deepEqual(objects.mods, [{ text: "+5 to Spirit", tiers: ["P3"], marks: ["desecrated"] }]);
  assert.equal(readListedItem(undefined), null); assert.deepEqual(readListedItem({}).mods, []);
});
test("listings keep the seller's own currency and say how old they are", () => {
  const at = Date.parse("2026-12-22T10:00:00Z");
  const [a, b] = listingsView([
    { amount: 3, currency: "divine", seller: "Someone#1234", listedAt: "2026-12-20T09:00:00Z", item: { level: 65, dps: 430.2 } },
    { amount: 4.5, currency: "chaos", stock: 1200 },
  ], at);
  assert.deepEqual([a.amount, a.currency, a.level, a.dps, a.seller, a.age], ["3", "divine", "65", "430", "Someone", "2 days"]);
  assert.deepEqual([b.amount, b.stock, b.level, b.age, b.item], ["4.5", "1,200", "", "", null]);
});
test("each line names the kinds of mod behind it", () => {
  const marks = (i) => Object.fromEntries(linesView(planSearch(i)).map((l) => [l.text, l.marks]));
  const amulet = marks(item("NewExplicitTypeDefinitions"));
  assert.deepEqual(amulet["+37% to Cold Resistance"], ["fractured"]);
  assert.deepEqual(amulet["+17% to Fire and Chaos Resistances"], ["desecrated"]);
  assert.deepEqual(amulet["18% increased Rarity of Items found"], ["implicit"]);
  assert.deepEqual(amulet["+30 to Spirit"], []);
  const ring = (header) => parseItem(`Item Class: Rings\nRarity: Rare\nDoom Loop\nGold Ring\n--------\nItem Level: 80\n--------\n{ ${header} }\n12% increased Cast Speed\n--------\nSanctified`);
  const cast = (header) => marks(ring(header))["12% increased Cast Speed"];
  assert.deepEqual(cast('Crafted Suffix Modifier "of X" (Tier: 3)'), ["crafted"]);
  assert.deepEqual(cast('Fractured Crafted Suffix Modifier "of X" (Tier: 3)'), ["fractured", "crafted"]);
  assert.deepEqual(cast("Corruption Enhancement"), ["corrupted"]);
  assert.deepEqual(cast("Vaal Unique Modifier"), ["mutated"]);
  assert.deepEqual(headView(ring("Enhancement")).flags, ["Sanctified"]);
});

test("currency and other traded items have a picture, and gear has none", () => {
  const shown = (i) => searchView(i, planSearch(i)).picture;
  for (const n of ["UniqueItem", "MagicItem", "RareMap", "UnidentifiedBase", "Mageblood"]) assert.equal(shown(item(n)), null, n);
  assert.match(shown(item("UncutSkillGem")), /\.png$/);
  assert.match(pictureOf("Divine Orb"), /^https:\/\/web\.poecdn\.com\/gen\/image\/.+\.png$/);
  assert.equal(pictureOf("Nothing Like It"), null);
  const guesses = guessesView({ rarity: "Unique", identified: false, base: "Plate Belt" });
  assert.ok(guesses.length > 1 && guesses.every((g) => /\.png$/.test(g.picture)), "but the uniques to pick from do");
  assert.equal(new Set(guesses.map((g) => g.picture)).size, guesses.length);
});

test("lines sit where they do on the item, and each still points at its own search line", () => {
  const plan = planSearch(item("NewExplicitTypeDefinitions"));
  const lines = linesView(plan);
  assert.deepEqual(lines.map((l) => l.text), [
    "Item Level: 81", "Allocates Cooked", "18% increased Rarity of Items found", "29% increased Spell Damage", "+90 to maximum Mana",
    "+30 to Spirit", "+3 to Level of all Spell Skills", "+37% to Cold Resistance", "+17% to Fire and Chaos Resistances", "54% Total Elemental Resistance",
  ]);
  for (const l of lines) assert.equal(l.on, plan.filters[l.index].on);
});

test("every mod is listed as it is on the item, in the game's order, with totals of several underneath", () => {
  const ring = parseItem(`Item Class: Rings\nRarity: Rare\nBrimstone Twirl\nPearl Ring\n--------\nRequires: Level 60\n--------\nItem Level: 82\n--------\n{ Implicit Modifier }\n10(7-10)% increased Cast Speed\n--------
{ Prefix Modifier "Electrocuting" (Tier: 3) }\nAdds 2(1-4) to 47(40-60) Lightning damage to Attacks\n{ Prefix Modifier "Annealed" (Tier: 3) }\nAdds 11(10-15) to 20(18-26) Physical Damage to Attacks\n{ Prefix Modifier "Cremator's" (Tier: 1) }\n36(27-36)% increased Fire Damage
{ Suffix Modifier "of the Polar Bear" (Tier: 2) }\n+38(36-40)% to Cold Resistance\n{ Suffix Modifier "of the Maelstrom" (Tier: 3) }\n+34(31-35)% to Lightning Resistance\n{ Suffix Modifier "of Light" (Tier: 1) }\n22(18-22)% increased Mana Regeneration Rate\n15% increased Light Radius`);
  const shown = (mode) => linesView(planSearch(ring, { mode })).filter((l) => ["mods", "totals"].includes(l.block));
  assert.deepEqual(shown("quick").map((l) => l.text), [
    "Adds 11 to 20 Physical Damage to Attacks", "Adds 2 to 47 Lightning damage to Attacks", "36% increased Fire Damage", "+38% to Cold Resistance",
    "+34% to Lightning Resistance", "22% increased Mana Regeneration Rate", "15% increased Light Radius", "72% Total Elemental Resistance"]);
  const resists = (mode) => shown(mode).filter((l) => /resistance/i.test(l.text)).map((l) => l.on);
  assert.deepEqual([resists("quick"), resists("exact")], [[true, true, false], [true, true, false]], "each is searched as itself, and never the total");
  const gloves = linesView(planSearch(item("ArmourGloves"))).map((l) => l.text);
  assert.ok(gloves.includes("+26 to Strength") && gloves.includes("+179 to Armour") && !gloves.some((t) => /total/.test(t)));
});
test("currency shows what the stack is worth in divine from one divine up, and in exalted below that", () => {
  const v = (likely, stack, more) => resultView({ item: item("UncutSkillGem"), plan: { kind: "exchange", tag: "chaos", stack }, rates: { exalted: 1, divine: 280 }, price: { likely, low: likely, high: likely, ...more } }).worth;
  assert.deepEqual(v(145.5, 1), { count: "1", many: false, asks: false, unit: "exalted", amount: "145.5", each: "145.5", also: null, rough: false });
  assert.deepEqual(v(792, 3), { count: "3", many: true, asks: false, unit: "divine", amount: "8.49", each: null, also: { unit: "exalted", amount: "2,376" }, rough: false });
  const few = v(13.41, 20); // the sum on the card has to be right
  assert.deepEqual([few.unit, few.each, few.amount], ["exalted", "13.4", "268"]);
  assert.equal(v(13.41, 297).amount, "14.2");
  assert.deepEqual(v(4.9, 1, { confidence: "low" }), { count: "1", many: false, asks: false, unit: "exalted", amount: "4.9", each: "4.9", also: null, rough: true });
  assert.equal(v(null, 5), null);
});
test("currency is shown in what it is traded for most, with the same in exalted under it", () => {
  const v = (each, as, stack = 1, tag = "x") => { const w = resultView({ item: item("UncutSkillGem"), plan: { kind: "exchange", tag, stack }, rates: { exalted: 1, chaos: 14, divine: 350 }, price: { likely: each, low: each, high: each, as } }).worth; return [w.amount, w.unit, w.also && `${w.also.amount} ${w.also.unit}`, w.each]; };
  assert.deepEqual(v(226.24, { unit: "chaos", each: 16.16 }), ["16.2", "chaos", "226 exalted", null]);
  assert.deepEqual(v(226.24, { unit: "chaos", each: 16.16 }, 9), ["145", "chaos", "2,036 exalted", null], "chaos stays chaos past one divine");
  assert.deepEqual(v(4.4, { unit: "divine", each: 0.0127 }), ["4.4", "exalted", null, "4.4"], "less than one divine");
  assert.deepEqual(v(4.4, { unit: "divine", each: 0.0127 }, 57), ["251", "exalted", null, "4.4"]);
  assert.deepEqual(v(4.4, { unit: "divine", each: 0.0127 }, 100), ["1.27", "divine", "440 exalted", null], "the whole stack decides");
  assert.deepEqual(v(3.5, { unit: "exalted", each: 3.5 }, 20), ["70", "exalted", null, "3.5"]);
  assert.deepEqual(v(3.5, { unit: "exalted", each: 3.5 }, 200), ["700", "exalted", "2 divine", null]);
  assert.deepEqual(v(350, { unit: "chaos", each: 26.27 }, 1, "divine"), ["26.3", "chaos", "350 exalted", null]);
  assert.deepEqual(v(1, { unit: "divine", each: 0.0029 }, 20, "exalted"), ["1.43", "chaos", null, "0.0714"], "exalted aren't priced in exalted");
});
test("one short note, about what matters most for the price", () => {
  assert.equal(noteView({ vague: true, missed: ["a", "b"], notes: ["c"] }), "Many matches, so yours may be worth more.");
  assert.equal(noteView({ missed: ["a", "b"], notes: ["c"] }), "The grey lines can't be searched.");
  assert.equal(noteView({ notes: ["c", "d"] }), "c");
  assert.deepEqual(noteView(planSearch(item("CharmQuality"))), "The grey line can't be searched.");
  assert.deepEqual(noteView(planSearch(item("UncutSkillGem"))), null);
  assert.deepEqual(noteView(planSearch(item("NewExplicitTypeDefinitions"))), null);
});

test("a line's numbers can be changed", () => {
  const plan = planSearch(item("NewExplicitTypeDefinitions")), lines = linesView(plan);
  const line = (t) => lines.find((l) => l.text === t);
  const spell = line("29% increased Spell Damage");
  assert.deepEqual(spell.range, { min: 29, max: null });
  assert.deepEqual([spell.rolls, spell.mod !== ""], ["27\u201330", true]);
  const next = withChoices(plan, lines.map((l) => ({ index: l.index, on: l === spell, range: l === spell ? { min: 20, max: 25 } : null })));
  assert.deepEqual(toQuery(next).query.stats.flatMap((s) => s.filters).map((f) => f.value)[0], { min: 20, max: 25 });
  assert.equal(next.filters.filter((f) => f.on).length, 1);
  assert.equal(plan.filters[spell.index].min, 29, "the original plan is left alone");
});
test("reduced lines are edited as they read, and searched the way the trade site counts", () => {
  const plan = planSearch(item("ArmourHighValueRareItem"));
  const l = linesView(plan).find((x) => /reduced Critical/.test(x.text)), f = plan.filters[l.index];
  assert.ok(l.range.min > 0);
  const g = withChoices(plan, [{ index: l.index, on: true, range: { min: 30, max: null } }]).filters[l.index];
  assert.deepEqual([g.min, g.max], f.flip ? [undefined, -30] : [30, undefined]);
});
test("the kinds of search", () => {
  const gear = item("NewExplicitTypeDefinitions");
  assert.deepEqual(modesView(gear, planSearch(gear)).map((m) => m.label), ["Quick Price", "Exact", "Broad", "Craft Base"]);
  assert.deepEqual(modesView(item("MagicItem"), planSearch(item("MagicItem"))).map((m) => m.label), ["Quick Price", "Exact", "Broad"]);
  const less = (tolerance) => modesView(gear, planSearch(gear, { tolerance })).map((m) => m.less ?? "");
  assert.deepEqual([less(0.1), less(0.05)], [["", "", "-10%", ""], ["", "", "-5%", ""]], "Broad says how far it goes, as set in Settings");
  assert.deepEqual(modesView(item("UncutSkillGem"), planSearch(item("UncutSkillGem"))), []);
  const ticked = (mode, i = gear) => planSearch(i, { mode }).filters.filter((f) => f.on);
  const exact = planSearch(gear, { mode: "exact" });
  assert.equal(exact.type, "Gold Amulet");
  assert.equal(exact.filters.find((f) => /Spell Damage/.test(f.label)).min, 29);
  assert.ok(ticked("exact").length > ticked("quick").length);
  assert.deepEqual(ticked("broad").map((f) => f.label), ticked("quick").map((f) => f.label), "Broad searches the same lines, only lower");
  const white = planSearch(parseItem("Item Class: Amulets\nRarity: Normal\nGold Amulet\n--------\nItem Level: 81"));
  assert.deepEqual([white.type, white.rarity, white.filters.filter((f) => f.on).map((f) => [f.id, f.min])], ["Gold Amulet", "normal", [["ilvl", 81]]], "a plain base is priced by its base and item level");
});
test("an unidentified unique offers the uniques it could be", () => {
  const unid = { identified: false, rarity: "Unique", base: "Utility Belt", name: "Utility Belt", mods: [], unknown: [], props: {}, group: "jewellery" };
  assert.deepEqual(guessesView(unid).map((g) => g.name).sort(), ["Cat O' Nine Tails", "Ingenuity", "Mageblood"]);
  const { query } = toQuery(planSearch({ ...unid, guess: "Mageblood" }));
  assert.deepEqual([query.name, query.type, query.filters.misc_filters?.filters.identified], ["Mageblood", "Utility Belt", { option: "false" }]);
  assert.deepEqual(guessesView(gearless()), []);
});
const gearless = () => item("UnidentifiedBase");
test("a trend has a point and a sentence for each day", () => {
  const seen = (changes) => trendView({ points: changes.map((change, i) => ({ ago: changes.length - 1 - i, change })) });
  assert.deepEqual(seen([0, -2.66, 1430.4, 0.04, 5]).points.map((p) => p.text), ["Starting price", "\u22122.7%", "+1,430%", "0%", ""]);
  const week = seen([0, 10, 20, 30, 0, -5, -10, -20]);
  assert.deepEqual(week.points.map((p) => p.when), ["7 days ago", "6 days ago", "5 days ago", "4 days ago", "3 days ago", "2 days ago", "1 day ago", "Last 7 days"]);
  assert.deepEqual(week.points[0], { x: 0, y: week.start, when: "7 days ago", text: "Starting price" });
  assert.deepEqual([week.points[3].y, week.points[7].y, week.points[7].x], [4, 52, 100]);
  assert.deepEqual(seen([0, 0, 0]).points.map((p) => p.y), [28, 28, 28]);
  assert.equal(trendView(null), null);
});
test("a new league's trend covers only the days there are", () => {
  assert.deepEqual(["+4%", "\u22124%", "0%", ""].map(wayOf), ["up", "down", "level-off", "level-off"]);
  const view = trendView({ points: [{ ago: 3, change: 0 }, { ago: 1, change: -84.62 }, { ago: 0, change: -23.08 }] });
  assert.deepEqual(view.points.map((p) => [p.x, p.when]), [[0, "3 days ago"], [66.7, "1 day ago"], [100, "Last 3 days"]]);
  assert.equal(trendView({ points: [{ ago: 1, change: 0 }, { ago: 0, change: 4 }] }).points[1].when, "Since yesterday");
});

test("a line under the price only when it says something", () => {
  const i = item("NewExplicitTypeDefinitions"), rates = { exalted: 1, divine: 180, regal: 0.7 }, plan = planSearch(i);
  const v = (price, more = {}, listings = []) => resultView({ item: i, plan: { ...plan, ...more }, rates, listings, price: { likely: 120, low: 100, high: 130, used: 5, total: 24, ...price } });
  assert.equal(v({ confidence: "high" }).detail, "");
  const none = { likely: null };
  assert.equal(v({ confidence: "low", used: 2 }).detail, "Rough guess, from only 2 sellers");
  assert.equal(v({ confidence: "low" }, { vague: true }).detail, "", "the note has said it");
  assert.match(v(none).detail, /^Nothing similar for sale\. Click a highlighted line/);
  assert.equal(v(none, { filters: [] }).detail, "None for sale right now.");
  assert.match(v(none, {}, [{ amount: 1, currency: "odd" }]).detail, /no rate for/);
});

test("a league that has ended is named, with the ones to pick from", async () => {
  const { leagueView } = await import("../src/app/view.js");
  const v = leagueView("Old League", [{ id: "Standard", text: "Standard" }]);
  assert.match(v.sub, /^Old League/);
  assert.deepEqual(v.leagues, [{ id: "Standard", name: "Standard" }]);
});
test("listings show the picture of whatever currency they ask for", () => {
  const icons = listingsView(["exalted", "chaos", "divine", "regal", "no-such-orb"].map((currency) => ({ amount: 5, currency })), 0).map((l) => l.icon);
  assert.equal(icons[0], "assets/exalted.png");
  assert.equal(icons[1], "assets/chaos.png");
  assert.match(icons[3], /^https:\/\/web\.poecdn\.com\/.*CurrencyUpgradeMagicToRare\.png$/);
  assert.equal(icons[4], null);
});
test("the card has the item's own numbers and blocks in the game's order", () => {
  const i = parseItem(`Item Class: Helmets
Rarity: Unique
Radiant Grief
Lace Hood
--------
Quality: +20% (augmented)
Evasion Rating: 190 (augmented)
--------
Requires: Level 30, 20 (augmented) Dex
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
{ Unique Modifier }
+33(25-35)% to Fire Resistance
--------
Corrupted`);
  const plan = planSearch(i), v = resultView({ item: i, plan, rates: { exalted: 1 }, price: { likely: null } });
  assert.deepEqual(v.lines.map((l) => l.text), ["Quality: +20%", "Evasion Rating: 190", "Requires: Level 30, 20 Dex", "Item Level: 86", "Augment Sockets: 1",
    "20% reduced Attribute Requirements", "+18% to Cold Resistance", "Grants Skill: Level 20 Radiance", "+33% to Fire Resistance"]);
  assert.deepEqual([v.kind, v.flags], ["Helmet", ["Corrupted"]]);
  assert.deepEqual(v.lines.filter((l) => l.on).map((l) => l.text), ["Grants Skill: Level 20 Radiance", "+33% to Fire Resistance"], "a top skill level counts, and easier requirements or an ordinary socket don't");
  assert.equal(plan.filters.find((f) => f.on).block, "skill", "and it is the last to be left out");
  assert.deepEqual(["Staves", "Quarterstaves", "Foci", "Boots", "Body Armours"].map((itemClass) => headView({ ...i, itemClass }).kind), ["Staff", "Quarterstaff", "Focus", "Boots", "Body Armour"]);
});

test("a rare item shows its tiers before anything is searched, and other items don't wait", () => {
  const item = parseItem(readFileSync(new URL("../src/app/demo-item.txt", import.meta.url), "utf8")), v = readyView(item, planSearch(item));
  assert.ok(waitsForSearch(item));
  assert.equal(v.state, "ready");
  assert.ok(v.lines.some((l) => l.tiers?.length) && !v.price);
  for (const rarity of ["Unique", "Magic", "Normal", "Currency", "Gem"]) assert.equal(waitsForSearch({ rarity }), false);
});

test("a weapon leads with its damage per second, all of it first", () => {
  const seen = (n) => { const i = item(n); return resultView({ item: i, plan: planSearch(i), rates: {}, price: { likely: null } }).lines.slice(0, 3).map((l) => [l.text, !!l.dps]); };
  assert.deepEqual(seen("HighDamageRareItem").slice(0, 2), [["Physical DPS: 1,508", true], ["Quality: +29%", false]]);
  const bow = seen("BowThreeAugments");
  assert.match(bow[0][0], /^Total DPS/); assert.ok(bow[0][1]);
  assert.deepEqual([bow[1][1], bow[2][1]], [false, false]);
});

test("a unique's roll shows how good it is", () => {
  const lines = (n) => { const i = item(n); return linesView(planSearch(i), i); };
  assert.deepEqual(lines("UniqueItem").filter((l) => l.roll).map((l) => [l.text, l.roll]).sort(), [["+26% to Lightning Resistance", "60%"], ["56% increased Energy Shield", "30%"]]);
  const call = parseItem("Item Class: Wands\nRarity: Unique\nRuneseeker's Call\nRunemastered Runic Fork\n--------\nItem Level: 86\n--------\n{ Implicit Modifier — Caster }\n36(30-50)% chance for Spell Skills to fire 2 additional Projectiles\n--------\nCorrupted");
  assert.equal(linesView(planSearch(call), call).find((l) => /36%/.test(l.text)).roll, "30%", "a rolled implicit counts too");
});

test("the waystone screen shows every mod, known at any roll, and what the map gives", () => {
  const w = waystoneView(item("Map8Mod")), map = w.mods.map((m) => m.danger);
  assert.equal(map.length, 10);
  assert.deepEqual([w.name, w.sub, w.flags, w.identified], ["Tranquil Progression", "Waystone (Tier 15)", ["Corrupted"], true]);
  assert.deepEqual(w.facts.map((f) => `${f.label} ${f.value}`), ["Item rarity +12%", "Pack size +29%", "Waystone drop chance +100%", "Revives 0", "Monster rarity +19%", "Monster effectiveness +26%"]);
  assert.equal(waystoneView(item("RareMapFakeAllProps")).facts.length, 8, "a number that is there twice counts once");
  const odd = waystoneView(parseItem("Item Class: Waystones\nRarity: Magic\nWaystone (Tier 3) of Newness\n--------\nItem Level: 70\n--------\n{ Suffix Modifier \"of Newness\" (Tier: 1) }\nMonsters do 12(10-15)% something nobody has seen — Unscalable Value"));
  assert.deepEqual(odd.mods, [{ text: "Monsters do 12% something nobody has seen", danger: "Monsters do #% something nobody has seen" }]);
  assert.equal(waystoneView(item("RareItem")), null);
  for (const m of ["Monsters have #% increased Critical Hit Chance", "Area has patches of Shocked Ground"]) assert.ok(map.includes(m), m);
  assert.equal(dangerKey("Players have 27% less Cooldown Recovery Rate"), dangerKey("Players have 30% less Cooldown Recovery Rate"));
});

test("negative rolls read as in the game, keep their minus, and are searched the right way", () => {
  const made = (cls, rarity, base, mod) => parseItem(`Item Class: ${cls}\nRarity: ${rarity}\nGraven Crosscut\n${base}\n--------\nItem Level: 80\n--------\n{ Suffix Modifier "of X" (Tier: 1) }\n${mod}`);
  const stone = (mod) => waystoneView(made("Waystones", "Rare", "Waystone (Tier 15)", mod)).mods[0];
  assert.deepEqual(stone("-6(-8--6)% maximum Player Resistances"), { text: "-6% maximum Player Resistances", danger: "-#% maximum Player Resistances" });
  assert.equal(stone("-8(-8--6)% maximum Player Resistances").danger, stone("-6(-8--6)% maximum Player Resistances").danger);
  const ring = (rarity, mod) => { const i = made("Rings", rarity, "Ruby Ring", mod), plan = planSearch(i), l = linesView(plan, i).find((x) => /Fire/.test(x.text)); return { plan, l, f: plan.filters[l.index] }; };
  const rare = ring("Rare", "-17(-20--10)% to Fire Resistance");
  assert.deepEqual([rare.l.text, rare.l.rolls], ["-17% to Fire Resistance", "-10 to -20"]);
  assert.equal(rare.l.range.min, rare.f.min);
  assert.equal(withChoices(rare.plan, [{ index: rare.l.index, on: true, range: { min: -15, max: null } }]).filters[rare.l.index].min, -15);
  const bad = ring("Unique", "-17(-20--10)% to Fire Resistance"), good = ring("Unique", "-10(-20--10)% to Fire Resistance"), mixed = ring("Unique", "-5(-20-30)% to Fire Resistance");
  assert.deepEqual([bad.f.on, bad.f.min, bad.l.roll], [false, -17, "30%"]);
  assert.deepEqual([good.f.on, good.f.min, good.l.roll], [true, -10, "100%"]);
  assert.deepEqual([mixed.f.on, mixed.f.min, mixed.l.roll, mixed.l.rolls], [false, -5, "30%", "-20 to 30"]);
  const less = made("Belts", "Unique", "Plate Belt", "25(20-25)% reduced Attribute Requirements"), f = planSearch(less).filters.find((x) => /Attribute/.test(x.label));
  assert.deepEqual([f.priority, f.min, f.max], [60, undefined, -25], "more of a reduction is better");
});

test("each item knows its page on PoE2DB and the wiki", () => {
  assert.equal(pageOf(item("UniqueItem"), "wiki"), "The Eternal Spark");
  assert.equal(pageOf(item("HighDamageRareItem"), "db"), "Crossbows#ModifiersCalc");
  const pages = { "Massive Mitts": "Gloves_str", "Conqueror Plate": "Body_Armours_str", "Grand Regalia": "Body_Armours_str_dex_int", "Ringmail Gauntlets": "Gloves_str_dex", "Gauze Wraps": "Gloves_dex_int", "Leather Buckler": "Bucklers", "Hardwood Targe": "Targes", "Oak Greathammer": "Two_Hand_Maces", "Dull Hatchet": "One_Hand_Axes", "Time-Lost Ruby": "Time-Lost_Ruby", "Urn Relic": "Urn_Relic", "Breach Tablet": "Breach_Tablet", "Thawing Charm": "Charms" };
  for (const [base, page] of Object.entries(pages)) assert.equal(pageOf({ rarity: "Rare", base }, "db"), `${page}#ModifiersCalc`);
  assert.equal(pageOf(item("Map8Mod"), "db"), "Waystones#WaystonesMods");
  assert.equal(pageOf({ rarity: "Rare", base: "Grand Visage" }, "db"), "Grand Visage", "no page of mods for this one");
  assert.equal(pageOf(item("Map8Mod"), "wiki"), "Waystone (Tier 15)");
  const call = { rarity: "Unique", identified: true, name: "Runeseeker's Call", base: "Runemastered Runic Fork" };
  assert.equal(pageOf(call, "db"), "Runeseekers Call");
  assert.equal(pageOf({ ...call, rarity: "Rare" }, "wiki"), "Runic Fork");
});

test("the price list has favourites above currency, one kind at a time, and a search through all of them", () => {
  const trends = new Map([["Vaal Orb", { points: [{ ago: 1, change: 0 }, { ago: 0, change: 25 }] }]]);
  const prices = new Map([["Vaal Orb", { each: 4 }], ["Mirror of Kalandra", { each: 560_000 }], ["Exalted Orb", { each: 1 }], ["Perfect Jeweller's Orb", { each: 140, rough: true }], ["Greater Iron Rune", { each: 2 }], ["Divine Orb", { each: 300 }]]);
  const items = (kind, ...names) => [kind, names.map((name) => ({ id: name, name, kind }))], tabula = (base, each) => ({ id: `Tabula Rasa|${base}`, name: "Tabula Rasa", base, kind: "UniqueArmours", each, trend: null });
  const kinds = new Map([items("Currency", "Vaal Orb", "Mirror of Kalandra", "Exalted Orb", "Perfect Jeweller's Orb", "Divine Orb"), items("Runes", "Greater Iron Rune"), ["UniqueArmours", [tabula("Garment", 90), tabula("Runeforged Garment", 4200)]]]);
  const book = { at: 0, rates: { divine: 300 }, prices, trends, kinds }, favourites = [{ id: "Vaal Orb", kind: "Currency" }, { id: "Gone Orb", kind: "Currency" }];
  const seen = (wanted) => pricesView(book, { exalted: 280 }, 16 * 60_000, wanted).groups.map((g) => [g.title, ...g.rows.map((r) => `${r.name}${r.base && `, ${r.base}`} ${r.amount} ${r.unit}`)]);
  assert.deepEqual(seen({ favourites }), [["Favourites", "Vaal Orb 4 exalted"], ["", "Mirror of Kalandra 2,000 divine", "Divine Orb 280 exalted", "Perfect Jeweller's Orb 140 exalted"]]);
  assert.deepEqual(seen({ favourites, kind: "UniqueArmours" }), [["", "Tabula Rasa, Runeforged Garment 15 divine", "Tabula Rasa, Garment 90 exalted"]]);
  assert.deepEqual(seen({ query: "iron rune" }), [["", "Greater Iron Rune 2 exalted"]]);
  assert.deepEqual(seen({ query: "jewellers" }), [["", "Perfect Jeweller's Orb 140 exalted"]]);
  const [vaal] = pricesView(book, null, 0, { query: "vaal", favourites }).groups[0].rows;
  assert.deepEqual([vaal.change, vaal.favourite, vaal.line], ["+25%", true, "M0 52L100 4"]);
  assert.equal(pricesView(book, null, 0, { kind: "Breach" }).waiting, true);
});
test("the base can be searched or left out, and starts as the kind of search has it", () => {
  const gloves = item("ArmourGloves"), white = item("NormalItem");
  const start = (i, mode) => readyView(i, planSearch(i, { mode })).base;
  assert.deepEqual([start(gloves, "quick"), start(gloves, "exact")], [{ name: "Massive Mitts", on: false }, { name: "Massive Mitts", on: true }]);
  assert.equal(start(white, "quick").on, true);
  assert.equal(start(item("UniqueItem"), "exact"), null);
  const asked = (plan, base) => { const { query } = toQuery(withChoices(plan, [], base)); return [query.type, query.filters.type_filters?.filters.category?.option]; };
  const quick = planSearch(gloves), exact = planSearch(gloves, { mode: "exact" });
  assert.deepEqual([asked(quick), asked(quick, true), asked(exact), asked(exact, false)], [[undefined, "armour.gloves"], ["Massive Mitts", "armour.gloves"], ["Massive Mitts", "armour.gloves"], [undefined, "armour.gloves"]]);
  assert.deepEqual(asked(planSearch(white), false), [undefined, white.category]);
  const listed = (raw) => listingsView([{ amount: 1, currency: "divine", item: readListedItem(raw) }], 0, undefined, undefined, "Massive Mitts")[0].item.sameBase;
  assert.deepEqual([listed({ typeLine: "Hale Massive Mitts of Ice", baseType: "Massive Mitts" }), listed({ name: "A", typeLine: "Destroyer Mitts", baseType: "Destroyer Mitts" })], ["Massive Mitts", null]);
});

test("every kind in the price list has a picture of its own", () => {
  const kinds = kindsView("Runes").flatMap((g) => g.kinds);
  assert.deepEqual(kinds.filter((k) => !k.picture).map((k) => k.id), []);
  assert.equal(new Set(kinds.map((k) => k.picture)).size, kinds.length);
  for (const { picture } of kinds) assert.ok(picture.startsWith("https://") || readFileSync(new URL(`../src/app/ui/${picture}`, import.meta.url)).length, picture);
});

test("Verisium items are listed under Expedition, from dear to cheap", () => {
  const item = (name, kind, each) => ({ id: name, name, kind, each });
  const book = { at: 0, prices: new Map([["Exotic Coinage", { each: 3 }], ["Exceptional Verisium", { each: 5 }], ["Sun Artifact", { each: 1 }]]), trends: new Map(), rates: { exalted: 1, divine: 280 }, kinds: new Map([["Expedition", [item("Exotic Coinage", "Expedition"), item("Sun Artifact", "Expedition")]]]) };
  assert.equal(pricesView(book, null, 0, { kind: "Expedition" }).waiting, true);
  book.kinds.set("Verisium", [item("Exceptional Verisium", "Verisium")]);
  const seen = pricesView(book, null, 0, { kind: "Expedition" });
  assert.deepEqual([seen.waiting, seen.groups[0].rows.map((r) => r.name)], [false, ["Exceptional Verisium", "Exotic Coinage", "Sun Artifact"]]);
  assert.ok(!kindsView("Expedition").flatMap((g) => g.kinds).some((k) => k.id === "Verisium"));
});

const seenOn = (name, mode) => { const i = item(name), plan = planSearch(i, { mode }); return { plan, view: searchView(i, plan) }; };
test("lines that can't be searched stay in their place on the card", () => {
  const { lines } = seenOn("CharmQuality").view;
  assert.deepEqual(lines.slice(-3).map((l) => [l.text, !!l.off, l.index === undefined]), [["Used when you are affected by a Slow", false, false], ["Recover 106 Life when Used", false, false], ["51% increased Charges", true, true]]);
  assert.deepEqual(seenOn("HeartOfTheWell").view.lines.filter((l) => l.off).map((l) => l.text), [..."PPSSS"].map((a) => `Desecrated ${a === "P" ? "Prefix" : "Suffix"}`));
});
test("mods that are a choice from a list are told apart", () => {
  const { plan, view } = seenOn("Mageblood"), legacies = plan.filters.filter((f) => /^Legacy/.test(f.label));
  assert.deepEqual(view.lines.filter((l) => /^Legacy/.test(l.text)).map((l) => l.text), ["Legacy of Gold", "Legacy of Silver", "Legacy of Quicksilver", "Legacy of Jade"]);
  assert.equal(new Set(legacies.map((f) => f.id)).size, 4);
  for (const f of legacies) f.on = true;
  assert.deepEqual(toQuery(plan).query.stats.flatMap((s) => (s.type === "count" ? [s.filters[0].value.option] : [])), [5, 11, 8, 7]);
});
test("numbers read as the game writes them", () => {
  const { lines } = seenOn("ArmourHighValueRareItem").view, texts = lines.map((l) => l.text);
  for (const t of ["+326 to Armour", "Armour: 3,075", "Listed for 10 divine"]) assert.ok(texts.includes(t), t);
  assert.ok(seenOn("RareItem").view.lines.some((l) => l.text === "Critical Hit Chance: 5.00%"));
});
test("nothing for sale comes with no word on what it may be worth", () => {
  const { plan } = seenOn("RareItem");
  assert.equal(resultView({ item: item("RareItem"), plan: { ...plan, eased: "margin" }, rates: { exalted: 1 }, price: { likely: null } }).note, null);
});
test("Exalted Orbs are priced in divine", () => {
  const { worth } = resultView({ item: item("UncutSkillGem"), plan: { kind: "exchange", tag: "exalted", stack: 14 }, rates: { exalted: 1, divine: 280 }, price: { likely: 1, low: 1, high: 1 } });
  assert.deepEqual([worth.count, worth.amount, worth.unit], ["14", "0.05", "divine"]);
});
test("elemental damage on a listing says which kind it is", () => {
  const { properties } = readListedItem({ typeLine: "Bow", properties: [{ name: "Bow" }, { name: "[ElementalDamage|Elemental Damage]", values: [["27-36", 4], ["9-13", 5]] }, { name: "Physical Damage", values: [["36-61", 1]] }] });
  assert.deepEqual(properties.slice(1), ["Elemental Damage: 27-36 (fire), 9-13 (cold)", "Physical Damage: 36-61"]);
});

test("what the game doesn't count when it copies it asks the player how many there are", () => {
  const seen = (more) => { const i = parseItem(`Item Class: Map Fragments\nRarity: Normal\nAn Audience with the King\n--------\n${more}On the edge of existence, he watches with ire.\n`), plan = planSearch(i); return resultView({ item: i, plan, rates: { exalted: 1, divine: 344 }, price: { likely: 178.9, low: 178.9, high: 178.9 } }).worth; };
  assert.deepEqual([seen("").count, seen("").asks], ["1", true]);
  const nine = seen("Stack Size: 9/10\n--------\n");
  assert.deepEqual([nine.count, nine.asks, nine.amount, nine.unit, nine.also.amount], ["9", false, "4.68", "divine", "1,610"]);
});
test("searches only look at instant buyout", () => assert.equal(toQuery(planSearch(item("RareItem"))).query.status.option, "securable"));
