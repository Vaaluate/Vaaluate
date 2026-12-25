import { marksOf } from "./marks.js";
import { isRune } from "./runes.js";

// Reads the item inside a trade site listing. Every field is optional there, and mods come in two shapes:
// plain strings with their tiers kept separately, or objects that carry their own.
const KINDS = ["enchant", "rune", "implicit", "fractured", "explicit", "desecrated", "crafted", "mutated"];
const BEFORE = new Set(["enchant", "rune", "implicit"]);

/** "[Resistances|Fire Resistance]" is the site's markup for "Fire Resistance". */
const plain = (s) => String(s ?? "").replace(/\[([^\]|]+)\|?([^\]]*)\]/g, (_, a, b) => b || a);
/** "P1" for a prefix and "S1" for a suffix, as the site writes them. */
const tierOf = (t) => /^[PS]?\d+$/.exec(t ?? "")?.[0] ?? null;
const byTier = (a, b) => parseInt(a.replace(/\D/, "")) - parseInt(b.replace(/\D/, ""));

/** What the trade site numbers the damage in a list of values with. */
const DAMAGE = { 4: "fire", 5: "cold", 6: "lightning", 7: "chaos" };

function lineOf({ name, values = [] }) {
  const shown = values.map((v) => `${plain(v[0])}${DAMAGE[v[1]] && / Damage\]?$/.test(name) ? ` (${DAMAGE[v[1]]})` : ""}`); // as the game copies it
  const text = plain(name);
  if (/\{\d\}/.test(text)) return text.replace(/\{(\d)\}/g, (_, i) => shown[i] ?? "");
  return shown.length ? (text ? `${text}: ${shown.join(", ")}` : shown.join(", ")) : text;
}

function modsOf(raw, kind) {
  const info = raw.extended?.mods?.[kind], hashes = raw.extended?.hashes?.[kind];
  return (raw[`${kind}Mods`] ?? []).map((m, i) => {
    const tiers = typeof m === "string" ? (hashes?.[i]?.[1] ?? []).map((n) => info?.[n]?.tier) : (m.mods ?? []).map((x) => x.tier);
    return { text: plain(typeof m === "string" ? m : m.description), tiers: tiers.map(tierOf).filter(Boolean).sort(byTier), marks: marksOf([kind]) };
  });
}

export function readListedItem(raw) {
  if (!raw) return null;
  const base = plain(raw.typeLine || raw.baseType), name = plain(raw.name) || base;
  const mods = { before: [], main: [] };
  for (const kind of KINDS) {
    if (kind === "implicit") mods.before.push(...(raw.grantedSkills ?? []).map((s) => ({ text: lineOf(s), tiers: [], marks: [], skill: true })));
    mods[BEFORE.has(kind) ? "before" : "main"].push(...modsOf(raw, kind));
  }
  const sockets = raw.sockets?.length ?? 0;
  const inside = (raw.socketedItems ?? []).map((s) => plain(s.typeLine || s.baseType)).filter(isRune);
  const names = [...new Set(inside)].map((n) => { const count = inside.filter((x) => x === n).length; return count > 1 ? `${count} × ${n}` : n; });
  // The game doesn't show damage per second, so it goes where the price card has it.
  const { dps, pdps, edps } = raw.extended ?? {}, perSecond = [["Total DPS", dps], ["Physical DPS", pdps], ["Elemental DPS", edps]].filter(([, n], i) => n && (!i || n !== dps)).map(([k, n]) => `${k}: ${Math.round(n * 10) / 10}`);
  const properties = (raw.properties ?? []).map(lineOf).filter(Boolean), at = properties[0]?.includes(": ") ? 0 : 1;
  // As in the game, the first property is often just the kind of item, such as "Belt".
  return {
    name, rarity: raw.rarity ?? [null, "Magic", "Rare", "Unique"][raw.frameType] ?? null, base: base === name ? null : base, type: plain(raw.baseType) || base, itemLevel: raw.ilvl || null,
    properties: [...properties.slice(0, at), ...perSecond, ...properties.slice(at), ...(sockets ? [`Augment Sockets: ${sockets}${names.length ? ` (${names.join(", ")})` : ""}`] : [])],
    before: mods.before, mods: mods.main,
    level: Number((raw.requirements ?? []).find((r) => plain(r.name) === "Level")?.values?.[0]?.[0]) || null, dps: dps || null,
    flags: [raw.sanctified && "Sanctified", raw.identified === false && "Unidentified", raw.corrupted && "Corrupted", raw.duplicated && "Mirrored"].filter(Boolean),
  };
}
