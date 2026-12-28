import { STATS, ITEMS, BASE_NAMES, CLASSES } from "./data.js";
import { marksOf } from "./marks.js";
import { isTraded } from "./exchange.js";

const num = (s) => Number(s.replace(/,/g, ""));
const TAGS = { rune: "rune", enchant: "enchant", implicit: "implicit", fractured: "fractured", desecrated: "desecrated", crafted: "crafted" };

export function isItemText(text) {
  return /^(Item Class|Rarity): /.test(text);
}

/**
 * The item's text with only its name and what decides its price by name, for when something else on it can't be handled.
 * Null for an item that is worth what its mods are.
 */
export function essentials(text) {
  const [head, ...rest] = text.split(/^-{8}\r?\n?/m);
  if (/^Rarity: (Magic|Rare)/m.test(head) || !/^Rarity: /m.test(head)) return null;
  return [head, ...rest.filter((s) => /^(Corrupted|Twice Corrupted|Mirrored|Sanctified|Unidentified|Stack Size: |Level: )/m.test(s)).map((s) => `${s.split(/\r?\n/).filter((l) => /^(Corrupted|Twice Corrupted|Mirrored|Sanctified|Unidentified|Stack Size: |Level: )/.test(l)).join("\n")}\n`)].join("--------\n");
}

/** Reads the text the game puts on the clipboard, in the plain (Ctrl+C) or detailed (Ctrl+Alt+C) form. */
export function parseItem(text) {
  if (!isItemText(text)) throw new Error("Copy an item from Path of Exile 2, with the game set to English.");
  const sections = text.replace(/\u200b/g, "").split(/\r?\n/).join("\n").split(/\n?^-{8}$\n?/m)
    .map((s) => s.split("\n").map((l) => l.trim()).filter(Boolean)).filter((s) => s.length);
  if (sections[0].at(-1)?.startsWith("You cannot use this item")) {
    sections[0].pop();
    if (sections[0].length <= 2 && sections[1]) sections.splice(0, 2, [...sections[0], ...sections[1]]);
  }

  const item = {
    itemClass: null, rarity: null, name: null, base: null, group: "other", category: null, tradeTag: null,
    itemLevel: null, quality: 0, props: {}, sockets: 0, stack: null, gemLevel: null, tier: null,
    corrupted: false, twiceCorrupted: false, mirrored: false, sanctified: false, fractured: false, identified: true,
    affixes: { prefix: 0, suffix: 0 }, facts: [], mods: [], unknown: [], text,
  };
  const names = [];
  for (const line of sections.shift()) {
    if (line.startsWith("Item Class: ")) item.itemClass = line.slice(12);
    else if (line.startsWith("Rarity: ")) item.rarity = line.slice(8);
    else names.push(line);
  }
  const known = CLASSES[item.itemClass];
  if (known) [item.group, item.category] = known;

  for (const lines of sections) {
    const unknown = /^Unidentified(?: \(Tier (\d+)\))?/.exec(lines[0]);
    if (unknown) { item.identified = false; item.unidentifiedTier = Number(unknown[1]) || null; }
    for (const l of lines) {
      if (l === "Corrupted" || l === "Twice Corrupted") item.corrupted = true;
      if (l === "Twice Corrupted") item.twiceCorrupted = true;
      if (l === "Mirrored") item.mirrored = true;
      if (l === "Sanctified") item.sanctified = true;
      if (l === "Fractured Item") item.fractured = true;
    }
  }
  resolveName(item, names);

  let modSections = [];
  for (const lines of sections) if (!readProperties(item, lines)) modSections.push(lines);
  // Unique flavour text, help text and "Corrupted" lines match no stat, so they fall out in readMods.
  const detailed = /^\{ .* \}$/m.test(text);
  modSections.forEach((lines) => readMods(item, lines, detailed));
  if (detailed) item.unknown = item.unknown.filter((u) => u.type);
  else item.unknown = item.unknown.filter((u) => /\d/.test(u.text) && !/^(Right click|Place into|Can be used|Used )/i.test(u.text));
  return item;
}

function resolveName(item, names) {
  const clean = (n) => n?.replace(/^(Superior|Exceptional) /, "");
  if (item.rarity === "Gem") {
    item.group = "gem"; item.name = item.base = clean(names[0]);
  } else if (names.length > 1) {
    item.name = names[0]; item.base = clean(names[1]);
  } else {
    item.name = item.base = clean(names[0]);
    if (item.rarity === "Magic" && item.identified && !ITEMS.has(`ITEM|${item.base}`)) {
      // Magic items read "Prefix Base of Suffix", so find the longest known base inside the name.
      item.base = BASE_NAMES.find((b) => ` ${item.name} `.includes(` ${b} `)) ?? item.base;
    }
  }
  const uncut = /^(Uncut .* Gem) \(Level (\d+)\)$/.exec(item.name ?? "");
  if (uncut) { item.name = item.base = uncut[1]; item.gemLevel = Number(uncut[2]); item.group = "uncut"; }
  const tier = /\(Tier (\d+)\)$/.exec(item.base ?? "");
  if (tier) item.tier = Number(tier[1]);
  const row = ITEMS.get(`ITEM|${item.base}`);
  item.tradeTag = row?.tradeTag ?? null;
  // Not everything has a trade site tag, such as the abyssal eyes, but it is all bought and sold by name.
  if (item.group === "other" && (item.tradeTag || item.rarity === "Currency" || isTraded(item.base))) item.group = "currency";
}

const PROPS = {
  "Armour": "ar", "Evasion Rating": "ev", "Energy Shield": "es", "Runic Ward": "ward", "Block chance": "block",
  "Waystone Drop Chance": "drops", "Monster Effectiveness": "effect", "Item Rarity": "iir", "Pack Size": "pack", "Monster Rarity": "monsters", "Revives Available": "revives",
  "Spirit": "spirit", "Attacks per Second": "aps", "Critical Hit Chance": "crit",
};
const DAMAGE = { "Physical Damage": "phys", "Fire Damage": "ele", "Cold Damage": "ele", "Lightning Damage": "ele", "Elemental Damage": "ele", "Chaos Damage": "chaos" };

function readProperties(item, lines) {
  let hit = false;
  for (const line of lines) {
    const m = /^([^:{}]+): (.+)$/.exec(line);
    if (!m) continue;
    const [, key, raw] = m;
    const value = raw.replace(/ \((augmented|unmet|gem|max)\)/gi, "");
    if (key === "Item Level") item.itemLevel = num(value);
    else if (key === "Quality") item.quality = num(value.replace(/[+%]/g, ""));
    else if (key === "Sockets") item.sockets = item.group === "gem" ? value.split(" ").length : (value.match(/S/g) ?? []).length;
    else if (key === "Stack Size") item.stack = num(value.split("/")[0]);
    else if (key === "Level" && item.group === "gem") item.gemLevel = parseInt(value, 10);
    else if (key === "Waystone Tier") item.tier = num(value);
    else if (PROPS[key]) item.props[PROPS[key]] = parseFloat(value.replace(/,/g, ""));
    else if (DAMAGE[key]) {
      const kind = DAMAGE[key];
      const sum = [...value.matchAll(/([\d,]+)-([\d,]+)/g)].reduce((t, r) => t + (num(r[1]) + num(r[2])) / 2, 0);
      item.props[kind] = (item.props[kind] ?? 0) + sum;
    } else if (!/^(Requires|Note|Reload Time|Requirements|Limited to|Radius|Monster Level|Magic Monsters|Rare Monsters|Reservation|Cooldown Time|Weapon Range)$/.test(key)) continue;
    item.facts.push({ key, value: raw.replace(/ \((augmented|unmet|gem|max)\)/gi, "") });
    hit = true;
  }
  if (hit && item.props.aps) {
    const p = item.props;
    p.pdps = round((p.phys ?? 0) * p.aps); p.edps = round((p.ele ?? 0) * p.aps);
    p.dps = round(((p.phys ?? 0) + (p.ele ?? 0) + (p.chaos ?? 0)) * p.aps);
  }
  return hit;
}
const round = (n) => Math.round(n * 10) / 10;

function readMods(item, lines, detailed) {
  let head = null;
  for (let i = 0; i < lines.length; i++) {
    const h = /^\{ (.+) \}$/.exec(lines[i]);
    if (h) { head = readHeader(h[1]); if (head.affix) item.affixes[head.affix]++; continue; } // a mod with two lines takes up one place
    if (/^\(.*\)$/.test(lines[i])) continue; // reminder text
    if (/^(Corrupted|Twice Corrupted|Mirrored|Sanctified|Fractured Item|Unidentified.*)$/.test(lines[i])) continue;

    let found = null, used = 1, tag = null;
    for (let n = Math.min(4, lines.length - i); n >= 1 && !found; n--) {
      const chunk = lines.slice(i, i + n);
      if (chunk.slice(1).some((l) => l.startsWith("{"))) continue;
      const t = / \((rune|enchant|implicit|fractured|desecrated|crafted)\)$/.exec(chunk.at(-1));
      const joined = chunk.map((l) => l.replace(/ \((rune|enchant|implicit|fractured|desecrated|crafted)\)$/, "").replace(/ — Unscalable Value$/, "")).join("\n");
      const rolled = t ? TAGS[t[1]] : head?.type ?? "explicit", grants = joined.startsWith("Grants Skill: ");
      // The mod that gives an item a skill reads like the skill itself, only without its level.
      const mod = grants && !joined.startsWith("Grants Skill: Level ") ? matchStat(joined, rolled, item) : null;
      const type = grants && !mod?.ids.explicit ? "skill" : rolled;
      found = mod?.ids.explicit ? { ...mod, value: null } : matchStat(joined, type, item);
      if (found) { used = n; tag = type; }
    }
    if (found) {
      item.mods.push({ ...found, head, type: tag, ...(lines.slice(i, i + used).some((l) => CHOICE.test(l)) && { choice: true }), marks: marksOf(tag === "enchant" && head?.marks.includes("corrupted") ? head.marks : [tag, ...(head?.marks ?? [])]), tier: head?.tier ?? null, affix: head?.affix ?? null, text: noRolls(lines.slice(i, i + used).join("\n")).replace(/ \((rune|enchant|implicit|fractured|desecrated|crafted)\)/g, "") });
      i += used - 1;
    } else {
      const rune = / \(rune\)$/.test(lines[i]);
      item.unknown.push({ at: item.mods.length, text: lines[i].replace(/ \(rune\)$/, ""), type: rune ? "rune" : detailed ? head?.type ?? null : "explicit" });
    };
  }
}

/** What follows a mod that is one of a list: "(...)", or the first and the last of it, such as "(Amethyst-Topaz)". */
const CHOICE = /(?<=\S)\((?:\.\.\.|[A-Z][^()\d]*-[A-Z][^()\d]*)\)/;
const CHOICES = new RegExp(CHOICE, "g");
/** Takes out what a line could have rolled, such as "(20-25)" or "(-8--6)", or could have been. */
export const noRolls = (text) => text.replace(/\(-?[\d.]+--?[\d.]+\)/g, "").replace(CHOICES, "");

function readHeader(text) {
  const name = /"([^"]+)"/.exec(text)?.[1] ?? null;
  const label = text.replace(/"[^"]*"/, "").split(" — ")[0]; // a mod's own name can say anything, such as "of Enchanting"
  const type = /Implicit/.test(label) ? "implicit" : /^Fractured/.test(label) ? "fractured" : /^Desecrated/.test(label) ? "desecrated"
    : /^Crafted/.test(label) ? "crafted" : /Enhancement|Enchant/.test(label) ? "enchant" : "explicit";
  const marks = [type]; // one mod can be two things, such as fractured and crafted
  for (const [word, mark] of [["Fractured", "fractured"], ["Desecrated", "desecrated"], ["Crafted", "crafted"], ["Vaal Unique", "mutated"]]) if (label.includes(word)) marks.push(mark);
  if (/^Corruption/.test(label)) marks.splice(0, 1, "corrupted");
  return { type, marks, name, tier: Number(/\(Tier: (\d+)\)/.exec(label)?.[1]) || null, affix: /Prefix/.test(label) ? "prefix" : /Suffix/.test(label) ? "suffix" : null };
}

/** Finds the trade-site stat for one line, trying each way of leaving numbers in or replacing them with "#". */
export function matchStat(line, type, item) {
  return statOf(line, type, item) ?? (CHOICE.test(line) ? statOf(line.replace(CHOICES, ""), type, item) : null);
}
function statOf(line, type, item) {
  const rolls = [];
  const template = line.replace(/(?<![\d)\w])([+-]?\d+(?:\.\d+)?)(?:\((-?[\d.]+)(?:-(-?[\d.]+))?\))?/g, (_, v, a, b) => {
    rolls.push({ raw: v, value: Number(v), range: a === undefined ? null : [Number(a), Number(b ?? a)] });
    return "\u0001";
  });
  if (rolls.length > 5) return null;
  let unsearchable = null; // the same words as another kind of mod, which is no use unless nothing better turns up
  for (let mask = 0; mask < 1 << rolls.length; mask++) {
    let i = 0;
    const kept = [];
    const text = template.replace(/\u0001/g, () => {
      const r = rolls[i], literal = mask & (1 << i); i++;
      if (literal) return r.raw.replace("+", "");
      kept.push(r);
      return "#";
    });
    const hits = STATS.get(text.replace(/\s*\n\s*/g, " ")); // where a long line breaks doesn't matter
    if (!hits) continue;
    const hit = pick(hits, type, item);
    if (!hit) continue;
    const { stat, matcher, usable } = hit;
    const sign = matcher.n ? -1 : 1;
    const rolled = kept.length ? sign * avg(kept.map((k) => k.value)) : null, value = stat.opt ? rolled : matcher.v ?? rolled; // for one of a list, `v` is its place in it
    const match = { ref: stat.ref, ids: stat.ids, better: stat.better, inverted: !!stat.inv, option: stat.opt ? matcher.v : null, value, range: rangeOf(kept)?.map((n) => n * sign) ?? null };
    if (usable) return match;
    unsearchable ??= match;
  }
  return unsearchable;
}
/** What the line could have rolled. Lines with two numbers, such as added damage, count as their average, like the value, and have its sign. */
const rangeOf = (rolls) => (rolls.some((r) => r.range) ? [0, 1].map((end) => avg(rolls.map((r) => r.range?.[end] ?? r.value))) : null);
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;

const isWeapon = (i) => i.group === "weapon" || i.group === "caster";
/** Everything a stat's test may call this item: the singular of its class ("Staff" for "Staves"), its base, its name, or "Unique". */
const ODD = { Staves: "Staff", Foci: "Focus", Boots: "Boots", Gloves: "Gloves", Relics: "Sanctum Relic", "Life Flasks": "Flask", "Mana Flasks": "Flask", Tablet: "TowerAugment", Tablets: "TowerAugment" };
const called = (i) => [ODD[i.itemClass] ?? i.itemClass?.replace(/s$/, ""), i.base, i.name, i.rarity];
function pick(hits, type, item) {
  const fits = (test) => {
    if (typeof test === "string") {
      if (test === "ARMOUR") return item.group === "armour";
      if (test === "WEAPON") return isWeapon(item);
      return called(item).includes(test);
    }
    if (test && typeof test === "object") return Object.entries(test).some(([k, v]) => k === type && called(item).includes(v));
    return false;
  };
  const kinds = item.itemClass === "Relics" ? ["sanctum"] : type === "rune" ? ["rune"] : [type, "explicit"];
  const pool = kinds.map((k) => hits.filter((h) => h.stat.ids[k])).find((p) => p.length), usable = !!pool, from = pool ?? hits;
  const own = from.find((h) => h.test && fits(h.test));
  if (own) return { ...own, usable };
  // Some lines read the same as another one, such as armour on the item itself and armour for the whole character. When nothing tells them apart, either will do.
  const plain = from.filter((h) => !h.test), same = plain.length ? plain : from, [first] = same;
  const ids = {};
  if (usable) for (const { stat, matcher } of same) if (matcher.n === first.matcher.n && matcher.v === first.matcher.v) for (const [k, list] of Object.entries(stat.ids)) ids[k] = [...new Set([...(ids[k] ?? []), ...list])];
  return { ...first, usable, stat: usable ? { ...first.stat, ids } : first.stat };
}
