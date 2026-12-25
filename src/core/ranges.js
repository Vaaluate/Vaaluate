// What each mod could roll, tier by tier, from Path of Building's data.
import { load } from "./data.js";

const { places, families, bases, order } = await load("ranges.json");
const byStat = new Map();
for (const f of families) for (const h of f[1]) (byStat.get(h) ?? byStat.set(h, []).get(h)).push(f);

const hashesOf = (ids) => ids.map((id) => /stat_(\d+)/.exec(id)?.[1]).filter(Boolean);
/** Where the game puts a line among an item's mods, or null when that isn't known. The text it copies has them in another order. */
export const orderOf = (mod) => hashesOf(Object.values(mod.ids).flat()).map((h) => order[h]).find((n) => n !== undefined) ?? null;

const CLASS_PAGES = {
  quiver: "Quivers", focus: "Foci", str_shield: "Tower_Shields", str_dex_shield: "Targes", str_int_shield: "Crest_Shields",
  ring: "Rings", amulet: "Amulets", belt: "Belts", life_flask: "Life_Flasks", mana_flask: "Mana_Flasks", utility_flask: "Charms",
  bow: "Bows", crossbow: "Crossbows", spear: "Spears", flail: "Flails", warstaff: "Quarterstaves", talisman: "Talismans", trap: "Traps",
  dagger: "Daggers", claw: "Claws", wand: "Wands", staff: "Staves", sceptre: "Sceptres",
};
const TWO_KINDS = { sword: "Swords", axe: "Axes", mace: "Maces" }, WORN = { body_armour: "Body_Armours", helmet: "Helmets", gloves: "Gloves", boots: "Boots" };
/**
 * The PoE2DB page with every mod an item can roll, or null where it has none. Its names come from poe2db.tw/us/Modifiers.
 * Armour has a page for each mix of attributes. All three together have one for body armour only.
 */
export function modsPage(item) {
  const { base } = item, tags = new Set((bases[base] ?? "").split(" ")), first = (table) => table[Object.keys(table).find((t) => tags.has(t))];
  if (item.group === "waystone") return "Waystones#WaystonesMods";
  const worn = first(WORN), needs = [...tags].map((t) => /^((?:str|dex|int)(?:_(?:dex|int))*)_armour$/.exec(t)?.[1]).find(Boolean), melee = first(TWO_KINDS);
  const page = worn ? needs && (needs !== "str_dex_int" || tags.has("body_armour")) && `${worn}_${needs}`
    : melee ? `${tags.has("two_hand_weapon") ? "Two" : "One"}_Hand_${melee}`
    : tags.has("shield") && tags.has("dex_armour") ? "Bucklers"
    : /^(Time-Lost )?(Ruby|Emerald|Sapphire|Diamond)$|^\w+ (Relic|Tablet)$/.test(base) ? base.replace(" ", "_") : first(CLASS_PAGES);
  return page ? `${page}#ModifiersCalc` : null;
}

/** Whether a tier can appear on a base. The game reads the list in order, and the first tag the base has decides. */
function canRoll(place, tags) {
  for (const word of places[place].split(" ")) {
    const no = word.startsWith("!"), tag = no ? word.slice(1) : word;
    if (tags.has(tag)) return !no;
  }
  return false;
}
const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 0.02 && Math.abs(a[1] - b[1]) < 0.02;

/**
 * The tiers a mod could have rolled on this item, best first, as [{ tier, min, max, yours }].
 * Null when it isn't certain which mod this is, because a wrong range is worse than none.
 */
function tiersFor(item, mod) {
  const name = mod.head?.name, kind = mod.affix;
  if (!name || !kind) return null;
  const tags = new Set((bases[item.base] ?? "").split(" "));
  const own = mod.range && [Math.min(...mod.range.map(Math.abs)), Math.max(...mod.range.map(Math.abs))];
  const hashes = new Set(hashesOf(Object.values(mod.ids).flat()));
  const found = [];
  for (const hash of hashes) for (const [k, stats, rows] of byStat.get(hash) ?? []) {
    if (k !== kind) continue;
    const at = 2 + stats.indexOf(hash);
    const named = rows.find((r) => r[0] === name);
    if (!named?.[at]) continue;
    const size = (r) => r[at].map(Math.abs).sort((a, b) => a - b);
    const exact = same(size(named), own ?? [Math.abs(mod.value), Math.abs(mod.value)]), here = canRoll(named[1], tags);
    if (!exact && !here) continue;
    const usable = rows.filter((r) => r[at] && (!here || canRoll(r[1], tags)));
    found.push({ score: exact * 2 + here, lines: stats.length, tiers: usable.map((r, i) => ({ tier: i + 1, min: size(r)[0], max: size(r)[1], yours: exact && r === named })) });
  }
  const best = Math.max(...found.map((f) => f.score));
  const top = found.filter((f) => f.score === best);
  return top.length && top.every((f) => JSON.stringify(f.tiers) === JSON.stringify(top[0].tiers)) ? top[0].tiers : null;
}

/** What a line could have rolled: every tier when they are known, and the range the game wrote on the item itself. Null when neither is. */
export function rollsOf(item, mod) {
  const tiers = tiersFor(item, mod) ?? [];
  const mixed = mod.range && Math.min(...mod.range) < 0 && Math.max(...mod.range) > 0; // such as -20 to 30, where the sign matters
  const own = mod.range ? mod.range.map((n) => (mixed ? n : Math.abs(n))).sort((a, b) => a - b) : null;
  return tiers.length || own ? { tiers, own, where: item.itemClass?.toLowerCase() ?? null } : null;
}
