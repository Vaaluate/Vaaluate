/** Reads a data file, from disk under Node and from the app when it runs in the overlay. */
export async function load(file) {
  const url = new URL(`../data/${file}`, import.meta.url);
  if (url.protocol !== "file:") return (await fetch(url)).json();
  return JSON.parse((await import("node:fs")).readFileSync(url, "utf8"));
}

/** matcher text -> [{ stat, matcher, test }] */
export const STATS = new Map();
for (const entry of await load("stats.json")) {
  const group = entry.group ?? [entry];
  group.forEach((stat, i) => {
    for (const matcher of stat.m) {
      for (const text of new Set([matcher.s, matcher.a].filter(Boolean).map((t) => t.trim()))) {
        if (!STATS.has(text)) STATS.set(text, []);
        STATS.get(text).push({ stat, matcher, test: entry.tests?.[i] ?? null });
      }
    }
  });
}

/** "ITEM|Divine Orb" -> { name, category, tradeTag, base } */
export const ITEMS = new Map();
export const BASE_NAMES = [];
for (const [ns, name, category, tradeTag, base] of await load("items.json")) {
  const key = `${ns}|${name}`;
  if (!ITEMS.has(key)) ITEMS.set(key, { name, category, tradeTag, base });
  if (ns === "ITEM") BASE_NAMES.push(name);
}
BASE_NAMES.sort((a, b) => b.length - a.length);

// "Item Class" line -> [group, trade site category]
export const CLASSES = {
  "Bows": ["weapon", "weapon.bow"], "Crossbows": ["weapon", "weapon.crossbow"],
  "Spears": ["weapon", "weapon.spear"], "Flails": ["weapon", "weapon.flail"],
  "Quarterstaves": ["weapon", "weapon.warstaff"], "Talismans": ["weapon", "weapon.talisman"],
  "One Hand Maces": ["weapon", "weapon.onemace"], "Two Hand Maces": ["weapon", "weapon.twomace"],
  "One Hand Swords": ["weapon", "weapon.onesword"], "Two Hand Swords": ["weapon", "weapon.twosword"],
  "One Hand Axes": ["weapon", "weapon.oneaxe"], "Two Hand Axes": ["weapon", "weapon.twoaxe"],
  "Daggers": ["weapon", "weapon.dagger"], "Claws": ["weapon", "weapon.claw"],
  "Wands": ["caster", "weapon.wand"], "Staves": ["caster", "weapon.staff"], "Sceptres": ["caster", "weapon.sceptre"],
  "Helmets": ["armour", "armour.helmet"], "Body Armours": ["armour", "armour.chest"],
  "Gloves": ["armour", "armour.gloves"], "Boots": ["armour", "armour.boots"],
  "Shields": ["armour", "armour.shield"], "Targes": ["armour", "armour.targe"],
  "Crest Shields": ["armour", "armour.crestshield"], "Tower Shields": ["armour", "armour.towershield"],
  "Bucklers": ["armour", "armour.buckler"], "Foci": ["armour", "armour.focus"],
  "Quivers": ["jewellery", "armour.quiver"], "Rings": ["jewellery", "accessory.ring"],
  "Amulets": ["jewellery", "accessory.amulet"], "Belts": ["jewellery", "accessory.belt"],
  "Jewels": ["jewel", "jewel"], "Charms": ["flask", "flask.charm"],
  "Life Flasks": ["flask", "flask"], "Mana Flasks": ["flask", "flask"],
  "Waystones": ["waystone", "map.waystone"], "Tablet": ["tablet", "map.tablet"], "Tablets": ["tablet", "map.tablet"],
};
