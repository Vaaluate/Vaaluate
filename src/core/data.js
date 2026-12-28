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
      for (const text of new Set([matcher.s, matcher.a].filter(Boolean).map((t) => t.trim().replace(/\s*\n\s*/g, " ").replace(/(?<![\w#])\+(?=\d)/g, "")))) {
        if (!STATS.has(text)) STATS.set(text, []);
        STATS.get(text).push({ stat, matcher, test: entry.tests?.[i] ?? null });
      }
    }
  });
}

// A few are written with the sign in front of the number, such as "+# Cooldown Use", while lines are looked up with it as part of the number.
for (const [text, hits] of [...STATS]) {
  const plain = text.replace(/(?<![\w#])[+-]#/g, "#");
  if (plain !== text && !STATS.has(plain)) STATS.set(plain, hits.map((h) => (/(?<![\w#])-#/.test(text) ? { ...h, matcher: { ...h.matcher, n: h.matcher.n ? undefined : 1 } } : h)));
}

// Jewels that also grant something in their radius: the list knows only the "increased" wording of a few that come as "reduced", and which way is better is in the plain mod.
for (const [text, [hit]] of [...STATS]) {
  const inner = /^(?:Notable|Small) Passive Skills in Radius also grant (#% increased .+)$/.exec(text)?.[1], reduced = text.replace("% increased ", "% reduced ");
  if (inner && !STATS.has(reduced)) STATS.set(reduced, [{ ...hit, stat: { ...hit.stat, better: STATS.get(inner)?.[0].stat.better ?? hit.stat.better }, matcher: { s: reduced, n: 1 } }]);
}

// Two tablet mods the trade site counts below zero, so further below is the better roll: fog that goes slower, and pits less likely to be empty.
for (const text of ["Delirium Fog in Map dissipates #% slower", "Abyss Pits in Map are twice as likely to have Rewards"]) for (const { stat } of STATS.get(text) ?? []) stat.better = -1;

const marks = (text) => text.split("#").length - 1;
const KIND = /^(explicit|implicit|fractured|crafted|enchant|desecrated|rune|sanctum|skill)\.\w+$/;
/** As lines are looked up: without the site's markup, its "(Local)" and the sign in front of a number. */
const lookedUp = (text) => String(text ?? "").replace(/\[([^\]|]+)\|?([^\]]*)\]/g, (_, a, b) => b || a).replace(/ \(Local\)$/, "").replace(/\s*\n\s*/g, " ").replace(/(?<![\w#])\+(?=[\d#])/g, "").trim();
/**
 * Adds what the trade site's own list of mods, as { id, text }, has and ours hasn't, and returns that part of it. What ours has already is never changed,
 * because it also knows how the game words a mod and which way is better. A list that has little in common with ours isn't used at all.
 */
export function addMods(entries, partial = false) {
  const known = new Map(), live = new Set(entries.map((e) => String(e?.id).split("|")[0])), added = [];
  for (const hits of STATS.values()) for (const { stat } of hits) for (const ids of Object.values(stat.ids)) for (const id of ids) known.set(id, stat);
  if (!partial && [...known.keys()].filter((id) => live.has(id)).length < known.size / 2) return null;
  const put = (text, stat, more = {}) => STATS.set(text, [...(STATS.get(text) ?? []), { stat, matcher: { s: text, ...more }, test: null }]);
  for (const { id, text } of entries) {
    const [base, part] = String(id).split("|"), kind = KIND.exec(base)?.[1], place = part === undefined ? null : Number(part), line = lookedUp(text);
    if (!kind || !line || line.length > 400 || /-#/.test(line) || (part !== undefined && (!(place > 0) || known.has(id)))) continue;
    const hits = STATS.get(line), stat = known.get(base);
    if (stat) {
      // One more in a list, or a mod that is worded differently now.
      if (hits || !!stat.opt !== !!place || (!place && (marks(line) !== marks(stat.ref) || stat.inv || /\b(reduced|less|fewer|slower)\b/.test(line)))) continue;
      put(line, stat, place ? { v: place } : {});
    } else if (hits) {
      // The same mod got onto items in a new way, or under a new number.
      const hit = hits.find((h) => !h.matcher.n && (h.stat.opt ? h.matcher.v : null) === place && !h.stat.ids[kind]?.some((x) => live.has(x)));
      if (!hit) continue;
      hit.stat.ids[kind] = [base];
      known.set(base, hit.stat);
    } else {
      const fresh = { ref: line, better: 1, ids: { [kind]: [base] }, ...(place && { opt: 1 }) }, less = line.replace(/\bincreased\b/, "reduced").replace(/\bmore\b/, "less");
      put(line, fresh, place ? { v: place } : {});
      if (!place && less !== line && !STATS.has(less)) put(less, fresh, { n: 1 });
      known.set(base, fresh);
    }
    added.push({ id, text });
  }
  return added;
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
