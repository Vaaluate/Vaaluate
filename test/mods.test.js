// Every mod must find its own search on every kind of item it can roll on. One that can't is shown in grey and left out of the price.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STATS, CLASSES } from "../src/core/data.js";
import { matchStat, parseItem } from "../src/core/parse.js";
import { planSearch } from "../src/core/plan.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../src/data/${name}.json`, import.meta.url)));
const { places, families, bases } = read("ranges");
const TAGS = { body_armour: "Body Armours", helmet: "Helmets", gloves: "Gloves", boots: "Boots", quiver: "Quivers", focus: "Foci", str_shield: "Shields", str_dex_shield: "Targes", str_int_shield: "Crest Shields", shield: "Bucklers", ring: "Rings", amulet: "Amulets", belt: "Belts", life_flask: "Life Flasks", mana_flask: "Mana Flasks", utility_flask: "Charms", bow: "Bows", crossbow: "Crossbows", spear: "Spears", flail: "Flails", warstaff: "Quarterstaves", talisman: "Talismans", dagger: "Daggers", claw: "Claws", wand: "Wands", staff: "Staves", sceptre: "Sceptres", sword: "One Hand Swords", axe: "One Hand Axes", mace: "Two Hand Maces" };
const itemOf = (itemClass, base = "Base", rest) => ({ itemClass, group: CLASSES[itemClass]?.[0] ?? "other", base, name: "Name", rarity: "Rare", ...rest });
const idsOf = (m) => Object.values(m?.ids ?? {}).flat();
const written = (text) => text.trim().replace(/#/g, "7");

/** Whether a mod can roll on a base: the first of its places that the base has decides. */
function rolls(place, tags) {
  const first = places[place].split(" ").find((w) => tags.has(w.replace("!", "")));
  return !!first && first[0] !== "!";
}

test("every mod that can roll on an item is searched as itself", () => {
  const texts = new Map();
  for (const [text, hits] of STATS) for (const { stat } of hits) for (const id of stat.ids.explicit ?? []) {
    const hash = /stat_(\d+)/.exec(id)?.[1];
    if (hash && !/^Grants Skill/.test(text)) texts.set(hash, [...(texts.get(hash) ?? []), text]);
  }
  const seen = new Set(), wrong = new Set(), missing = new Set();
  let checked = 0;
  for (const [base, words] of Object.entries(bases)) {
    const tags = new Set(words.split(" ")), itemClass = Object.entries(TAGS).find(([tag]) => tags.has(tag))?.[1] ?? (/jewel/.test(words) ? "Jewels" : null);
    if (!itemClass || seen.has(itemClass + words)) continue;
    seen.add(itemClass + words);
    for (const [, hashes, tiers] of families) if (tiers.some((t) => rolls(t[1], tags))) for (const hash of hashes) {
      if (!texts.has(hash)) missing.add(hash);
      for (const text of texts.get(hash) ?? []) {
        checked++;
        if (!idsOf(matchStat(written(text), "explicit", itemOf(itemClass, base))).some((id) => id.endsWith(`stat_${hash}`))) wrong.add(`${text} on ${itemClass}`);
      }
    }
  }
  assert.ok(checked > 3000, `only ${checked} checked`);
  assert.deepEqual([...wrong], []);
  assert.deepEqual([...missing], [], "mods the trade site has no search for");
});

test("every line in the trade list can be found on some item", () => {
  const items = [...Object.keys(CLASSES), "Relics"].map((c) => itemOf(c)), lost = new Set();
  const all = read("stats").flatMap((e) => (e.group ?? [e]).map((stat, i) => ({ stat, test: e.tests?.[i] })));
  for (const { stat, test: only } of all) for (const type of Object.keys(stat.ids)) if (type !== "pseudo") for (const { s } of stat.m) {
    const uniques = typeof only === "string" ? [itemOf("Rings", only, { name: only, rarity: "Unique" })] : [];
    if (![...items, ...uniques].some((i) => stat.ids[type].every((id) => matchStat(written(s), type, i)?.ids[type]?.includes(id)))) lost.add(`${type}: ${s}`);
  }
  // This Spirit is what a rune in a body armour gives, so an item's own Spirit goes by the other one.
  assert.deepEqual([...lost], ["explicit: # to Spirit", "fractured: # to Spirit", "desecrated: # to Spirit"]);
});

test("the same mod twice on a staff is searched as one total", () => {
  const item = parseItem(`Item Class: Staves
Rarity: Rare
Storm Song
Permafrost Staff
--------
Item Level: 80
--------
Grants Skill: Level 18 Freezing Shards
--------
{ Prefix Modifier "Wizard's" (Tier: 4) — Damage, Caster }
33(30-36)% more Spell Damage
{ Prefix Modifier "Mage's" (Tier: 6) — Damage, Caster }
15(13-17)% more Spell Damage
--------
Corrupted`);
  assert.deepEqual(item.unknown.map((u) => u.text), []);
  const line = planSearch(item).filters.find((f) => /Spell Damage/.test(f.label));
  assert.equal(line.label, "48% more Spell Damage");
  assert.deepEqual(line.tiers, [4, 6]);
  assert.ok(line.on && line.stat.includes("explicit.stat_2886964002"));
});

test("lines the trade site words another way are still found", () => {
  const find = (text, itemClass, type = "explicit") => idsOf(matchStat(text, type, itemOf(itemClass)));
  assert.ok(find("22% more Spell Damage", "Foci").includes("explicit.stat_3217704906"));
  assert.ok(find("Grenade Skills have +1 Cooldown Use", "Crossbows").length);
  assert.ok(find("+100% of Armour also applies to Lightning Damage", "Body Armours").includes("explicit.stat_2134207902"));
  assert.ok(find("Enemies you kill while they are affected by Abyssal Wasting\ngrant 100% increased Flask Charges", "Belts").length);
  assert.deepEqual(find("10% increased Armour", "Relics"), ["sanctum.stat_1737465970"]);
  const slow = matchStat("Notable Passive Skills in Radius also grant 4% reduced Slowing Potency of Debuffs on You", "explicit", itemOf("Jewels"));
  assert.deepEqual([slow.value, slow.better], [-4, -1]);
});
test("what a mod is called doesn't change what kind of mod it is", () => {
  const names = new Set(families.flatMap((f) => f[2].map((r) => r[0])).filter(Boolean));
  assert.ok(names.has("of Enchanting"));
  const kinds = { "Prefix Modifier": ["explicit", "prefix"], "Suffix Modifier": ["explicit", "suffix"], "Fractured Suffix Modifier": ["fractured", "suffix"], "Desecrated Prefix Modifier": ["desecrated", "prefix"], "Crafted Suffix Modifier": ["crafted", "suffix"] };
  for (const name of names) for (const [kind, [type, affix]] of Object.entries(kinds)) {
    const [mod] = parseItem(`Item Class: Jewels\nRarity: Rare\nGale Cut\nSapphire\n--------\nItem Level: 82\n--------\n{ ${kind} "${name}" (Tier: 1) — Caster, Speed }\n2(2-4)% increased Cast Speed`).mods;
    assert.deepEqual([mod.type, mod.head.affix, mod.head.name, mod.marks], [type, affix, name, type === "explicit" ? [] : [type]], `${kind} ${name}`);
  }
});
