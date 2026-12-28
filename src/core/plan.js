import { orderOf, rollsOf } from "./ranges.js";
import { ITEMS } from "./data.js";
import { isTraded } from "./exchange.js";
import { marksOf } from "./marks.js";
import { noRolls } from "./parse.js";
import { leadDps, PICK, rank } from "./rank.js";
import { numbersOf, oneLine, patternOf, runesIn } from "./runes.js";

// Decides what to search for, so the player doesn't have to. Everything it picks stays editable.

export const DEFAULTS = { tolerance: 0.1, maxFilters: 4, status: "securable", mode: "quick" }; // "securable" is the trade site's word for instant buyout

const EXPLICIT_TYPES = ["explicit", "fractured", "desecrated", "crafted"];
const MOD_COUNT = "pseudo.pseudo_number_of_affix_mods";
const PSEUDO = {
  life: "pseudo.pseudo_total_life", mana: "pseudo.pseudo_total_mana", eleRes: "pseudo.pseudo_total_elemental_resistance",
  chaosRes: "pseudo.pseudo_total_chaos_resistance", attributes: "pseudo.pseudo_total_attributes", es: "pseudo.pseudo_total_energy_shield",
};
// The trade site's own total for a line, which is one line of a search where the mod itself takes four, one for each way it can get onto an item.
// Life and mana aren't here, because their totals count what Strength and Intelligence give too, and let items through with far less on the mod itself.
const ONE = [
  [/^#% to (Fire|Cold|Lightning|Chaos) Resistance$/, "total_$1_resistance"],
  [/^#% to all Elemental Resistances$/, "total_all_elemental_resistances"], [/^# to (Strength|Dexterity|Intelligence)$/, "total_$1"], [/^# to all Attributes$/, "total_all_attributes"],
  [/^# to maximum Energy Shield$/, "total_energy_shield"],
].map(([re, name]) => [re, `pseudo.pseudo_${name}`]);
// How much of each total one line contributes.
const SUMS = [
  [/^# to maximum Life$/, { life: 1 }],
  [/^# to maximum Mana$/, { mana: 1 }],
  [/^#% to (Fire|Cold|Lightning) Resistance$/, { eleRes: 1 }],
  [/^#% to all Elemental Resistances$/, { eleRes: 3 }],
  [/^#% to (Fire|Cold|Lightning) and (Fire|Cold|Lightning) Resistances$/, { eleRes: 2 }],
  [/^#% to (Fire|Cold|Lightning) and Chaos Resistances$/, { eleRes: 1, chaosRes: 1 }],
  [/^#% to Chaos Resistance$/, { chaosRes: 1 }],
  [/^# to (Strength|Dexterity|Intelligence)$/, { attributes: 1 }],
  [/^# to (Strength|Dexterity|Intelligence) and (Strength|Dexterity|Intelligence)$/, { attributes: 2 }],
  [/^# to all Attributes$/, { attributes: 3 }],
];
const TOTALS = { // label, priority
  life: ["Total Maximum Life", 80], eleRes: ["Total Elemental Resistance", 75], chaosRes: ["Total Chaos Resistance", 60],
  mana: ["Total Maximum Mana", 40], attributes: ["Total Attributes", 30], es: ["Total Maximum Energy Shield", 70],
};
// These lines are already counted inside a weapon's damage or an armour piece's defences.
const GOOD_ROLL = 0.6; // from this far up its range, a unique's roll is part of the price
const TOUCH = 0.05; // the first step down for numbers that come from several mods
const VARIES = /as though it was |^Map also counts as|starting point$|^Possessed by|^# to Level of (?!all ).+ Skills$/; // which one of a list a unique has got, where the game doesn't say that it could have been another
const TOP_SKILL = 20; // the highest level an item grants a skill at
const MINOR = /Attribute Requirements/; // nobody pays more for a good roll of these
const LOCAL_WEAPON = /^(Adds # to # (Physical|Fire|Cold|Lightning|Chaos) Damage|#% increased (Physical Damage|Attack Speed)|#% to Critical Hit Chance)$/;
const LOCAL_ARMOUR = /^(# to (Armour|Evasion Rating|maximum Energy Shield)|#% increased (Armour|Evasion Rating|Energy Shield|Armour and Evasion( Rating)?|Armour and Energy Shield|Evasion( Rating)? and Energy Shield|Armour, Evasion and Energy Shield))$/;
// Which number each of those lines goes into.
const FEEDS = {
  pdps: /Physical Damage|Attack Speed/, edps: /(Fire|Cold|Lightning) Damage|Attack Speed/, dps: /Damage|Attack Speed/,
  aps: /Attack Speed/, crit: /Critical/, ar: /Armour/, ev: /Evasion/, es: /Energy Shield/, spirit: /Spirit/,
};
// What a waystone's mods add up to, and about the most that six of them can give. Every mod adds to one of the first four, so a waystone is wanted for the ones it has a lot of.
const WAYSTONE = [["iir", "Item Rarity", 87], ["pack", "Pack Size", 51], ["monsters", "Monster Rarity", 85], ["effect", "Monster Effectiveness", 86]];
const MUCH = 0.4; // from this much of the most, it is part of the price
const USES = /\buses? remaining$/, USES_LEFT = "pseudo.pseudo_number_of_uses_remaining";
const GEAR = ["armour", "weapon", "caster", "jewellery", "jewel"];
const WORTH_CRAFTING = 75; // two mods this good, such as a wanted one at tier 2, and buyers pay for the room beside them
/** The name an item goes by on the game's exchange and poe.ninja. */
export const marketName = (item) => (item.group === "uncut" ? `${item.base} (Level ${item.gemLevel})` : item.group === "currency" ? item.base : item.name);

/** The kinds of search that make sense for an item. With only one, there is nothing to choose. */
export function modesFor(item) {
  if (!item.identified || item.rarity === "Normal" || ["currency", "gem", "uncut"].includes(item.group)) return ["quick"];
  return ["quick", "exact", "broad"];
}

/** More than the kind of item usually has. */
const moreSockets = (item) => item.sockets > (TWO_SOCKETS.test(item.itemClass) ? 2 : 1);

/** The search an item opens on, the same as in PoE Overlay 2. */
export function modeFor(item) {
  if (!modesFor(item).includes("exact")) return "quick";
  if (item.rarity === "Unique" || item.mirrored || /(Relics|Flasks|Charms|Coins)$/.test(item.itemClass ?? "")) return "exact";
  return "quick";
}

/** The uniques an unidentified one could turn out to be. */
export const uniquesOn = (base) => [...ITEMS].filter(([key, i]) => key.startsWith("UNIQUE|") && i.base === base).map(([, i]) => i.name);

/**
 * Builds an editable search for a parsed item. Quick Price starts from the item's own rolls or better, because a price that turns out too high
 * can come down, but an item sold too cheap is gone. `loose` on a line is how far it may be lowered when too few match.
 */
export function planSearch(item, options = {}) {
  const o = { ...DEFAULTS, ...options };
  if (!modesFor(item).includes(o.mode)) o.mode = "quick";
  return Object.assign(planFor(item, o), { broad: Math.round(o.tolerance * 100) }); // how far down Broad would go, in percent
}
function planFor(item, o) {
  if (o.mode === "exact" && modeFor(item) === "exact") return withFallback(build(item, o), build(item, { ...o, mode: "quick" }), o);
  if (o.mode !== "quick") return build(item, o);
  const plan = build(item, { ...o, tolerance: 0 });
  if (plan.kind !== "search") return plan;
  const loose = new Map(build(item, o).filters.map((f) => [f.id, f]));
  for (const f of plan.filters) { const { min, max } = loose.get(f.id); if (min !== f.min || max !== f.max) f.loose = { min, max }; }
  return Object.assign(plan, { margin: Math.round(o.tolerance * 100) });
}

/** An item that opens on Exact should still get a price when nobody sells one like it. `ease` then asks for its good rolls only, and a little less of those. */
function withFallback(plan, quick, o) {
  const by = new Map(quick.filters.map((f) => [f.id, f]));
  for (const f of plan.filters) { const q = by.get(f.id); f.loose = { min: q?.min, max: q?.max, on: !!q?.on }; }
  return Object.assign(plan, { margin: Math.round(o.tolerance * 100) });
}

function build(item, o) {
  if (o.mode === "exact") o = { ...o, tolerance: 0 };
  const plan = quickSearch(item, o);
  plan.mode = o.mode;
  if (o.mode === "broad") plan.margin = Math.round(o.tolerance * 100);
  if (plan.kind === "search" && item.identified && !["gem", "uncut"].includes(item.group)) socketed(plan, item, o);
  if (plan.kind === "search" && item.identified) plan.own = !plan.name && ["Magic", "Rare"].includes(item.rarity) && GEAR.includes(item.group); // gear with rolled mods
  if (o.mode === "exact") exactly(plan, item);
  if (plan.kind === "search" && !plan.name && item.category && !["waystone", "tablet", "gem", "uncut"].includes(item.group)) plan.base = { name: item.base, category: item.category };
  return plan;
}

/** Limits a search to the item's own base, or opens it up to everything of its kind, such as any gloves. */
export function onlyBase(plan, on) { return plan.base ? { ...plan, type: on ? plan.base.name : null, category: on ? plan.category : plan.base.category } : plan; }

/** The same base with every line the item has, at least as good. Totals and lines that only feed the item's own numbers would say the same twice. */
function exactly(plan, item) {
  if (!plan.name) plan.type = item.base;
  for (const f of plan.filters) if (f.block && f.block !== "enchant" && f.block !== "rune" && !f.fixed) f.on = f.block === "empty" ? f.on : f.block !== "totals" && f.counted !== "number";
}

function quickSearch(item, o) {
  const plan = { kind: "search", title: item.name, status: o.status, name: null, type: null, category: null, rarity: null, flags: {}, filters: [], notes: [], missed: [] };

  // Everything the game's own exchange trades has a going rate, so no search is needed. An item without a trade site tag is searched for if nobody knows it.
  const plain = !item.corrupted && !(item.group === "gem" && item.quality);
  if (o.exchange !== false && (item.group === "currency" || (plain && isTraded(marketName(item)))))
    return { kind: "exchange", title: marketName(item), tag: item.tradeTag, stack: item.stack ?? 1, ...(item.stack == null && { uncounted: true }), notes: [], ...(!item.tradeTag && { search: planSearch(item, { ...o, exchange: false }) }) };
  if (item.mirrored) plan.notes.push("Mirrored items sell for less than these listings.");

  if (item.group === "gem" || item.group === "uncut") {
    plan.type = item.base;
    add(plan, { id: "gem_level", label: "Gem level", value: item.gemLevel, min: item.gemLevel, on: item.gemLevel != null, priority: 100 });
    if (item.quality) add(plan, { id: "quality", label: "Quality", value: item.quality, min: item.quality, on: item.quality >= 20, priority: 60 });
    if (item.group === "gem") plan.flags.corrupted = item.corrupted;
    return plan;
  }

  states(plan, item);
  if (item.rarity !== "Unique") plan.flags.mirrored = item.mirrored;

  if (item.rarity === "Unique" && item.identified) {
    plan.name = item.name; plan.type = item.base;
    plan.missed = item.unknown.map((u) => u.text);
    // Only rolls that can vary matter on a unique, and a weak roll shouldn't narrow the search.
    let varies = false;
    for (const m of merged(item)) {
      if (m.type === "rune") continue;
      if (!m.range || m.range[0] === m.range[1] || m.value === null) { // the same on every copy, except for what was added to this one
        const varied = EXPLICIT_TYPES.includes(m.type) && (m.option || m.choice || VARIES.test(m.ref));
        if (varied) add(plan, ofList(statFilter(m, o.tolerance, { on: true, priority: 70 }))); // the reason this copy costs more or less than another
        else add(plan, { ...statFilter(m, m.type === "skill" ? 0 : o.tolerance, m.type === "skill" && m.value >= TOP_SKILL ? { on: true, priority: 90 } : { on: false, priority: 1 }), fixed: true });
        continue;
      }
      const [lo, hi] = [Math.min(...m.range), Math.max(...m.range)];
      const q = (m.value - lo) / (hi - lo);
      const goodRoll = m.better < 0 ? 1 - q : q;
      // Buyers pay for the better rolls, whatever the line: even Light Radius matters to the builds that some uniques are made for.
      add(plan, near(statFilter(m, o.tolerance, { on: goodRoll >= GOOD_ROLL && !MINOR.test(m.ref), priority: 50 + goodRoll * 10 }), m, lo, hi, o.tolerance));
      varies = true;
    }
    const settled = item.corrupted || item.mirrored; // it can't be given sockets or another enchant later
    const extra = settled && moreSockets(item); // more than it could have without being corrupted
    if (settled) sockets(plan, item, extra);
    trim(plan, extra ? 4 : 3);
    if (varies && o.mode === "quick" && !plan.filters.some((f) => f.on && f.rolls)) plan.notes.push("No roll stands out, so this is the price of an ordinary one.");
    if (settled) enchants(plan, item, o);
    usesLeft(plan);
    return plan;
  }

  if (!item.identified) {
    plan.type = item.base;
    plan.flags.identified = false;
    plan.notes.push(item.guess ? `Priced as ${item.guess}, sold unidentified.` : "Priced against others sold unidentified.");
    if (item.guess) { plan.name = item.guess; return plan; } // the player says which unique it is
    plan.rarity = item.rarity.toLowerCase();
    // From tier 5 the hidden mods are held to a higher standard, which is what buyers of unidentified items pay for.
    if (item.unidentifiedTier) add(plan, { id: "unidentified_tier", label: "Unidentified tier", value: item.unidentifiedTier, min: item.unidentifiedTier, on: item.unidentifiedTier >= 5, priority: 95 });
    ilvl(plan, item, item.group !== "jewel"); // every jewel mod can roll at any item level
    return plan;
  }

  if (item.group === "waystone" || item.group === "tablet") {
    plan.type = item.base;
    if (item.rarity !== "Normal") plan.rarity = item.rarity.toLowerCase();
    if (item.group === "waystone") {
      const count = new Set(item.mods.filter((m) => m.affix).map((m) => m.head)).size, p = item.props;
      const own = (id, label, on, priority) => { if (p[id]) add(plan, { id, label, value: p[id], min: lowest(p[id], o.tolerance), on, priority }); };
      const most = Math.max(...WAYSTONE.map(([id, , full]) => (p[id] ?? 0) / full));
      for (const [id, label, full] of WAYSTONE) { const part = (p[id] ?? 0) / full; own(id, label, part >= Math.min(MUCH, most), 90 + part * 10); }
      own("drops", "Waystone Drop Chance", true, 85);
      if (count) add(plan, { id: MOD_COUNT, stat: [MOD_COUNT], label: "Modifiers", value: count, min: count, on: true, priority: 80 });
      own("revives", "Revives Available", false, 10);
    }
    const lines = merged(item), ranks = item.group === "tablet" ? rank(item, lines) : null;
    for (const m of lines) {
      const r = ranks?.get(m), f = statFilter(m, o.tolerance, { on: r?.score >= PICK, priority: r ? r.score + (r.own ? 0.5 : 0) : 20 });
      add(plan, f && r ? { ...f, rank: r.score } : f);
    }
    // A tablet with nothing on it that buyers look for is worth what any other of its kind is, so then no mod is searched for.
    trim(plan, o.maxFilters);
    usesLeft(plan);
    return plan;
  }

  if (item.rarity === "Normal") {
    plan.type = item.base; plan.rarity = "normal";
    ilvl(plan, item, true);
    sockets(plan, item, moreSockets(item));
    if (item.quality) add(plan, { ...quality(item), on: item.quality > 20, priority: 85 });
    return plan;
  }

  // Magic and rare gear: search the slot, not the base, and let the item's best lines decide.
  if (item.category) plan.category = item.category; else plan.type = item.base;
  plan.rarity = item.rarity === "Magic" ? "magic" : "nonunique";
  const min = (v) => lowest(v, o.tolerance);
  const p = item.props, lines = merged(item), ranks = rank(item, lines), at20 = atTwenty(item);
  // Without a list for this kind of item, the tier alone decides.
  const score = (m) => (ranks ? ranks.get(m)?.score ?? 0 : m.tier ? Math.max(0, 50 - m.tier) : 40);
  const ranked = (f, m) => { const r = ranks?.get(m); if (f && r) f.rank = r.score; return f; };
  const best = (id) => Math.max(0, ...lines.filter((m) => ranks?.get(m)?.part && FEEDS[id].test(m.ref)).map(score)); // of the mods inside one of the item's own numbers

  if (item.group === "weapon" && p.dps) {
    const lead = leadDps(p);
    const names = { pdps: "Physical DPS", edps: "Elemental DPS", dps: "Total DPS" };
    for (const k of ["pdps", "edps", "dps"]) if (p[k] && (k === lead || p[k] !== p[lead])) add(plan, { id: k, label: names[k], value: p[k], min: min(p[k]), scale: at20[k], on: k === lead, priority: k === lead ? 120 : 25 });
    // A base with a lot of it is wanted for that, whatever rolled on it.
    const crit = Math.max(p.crit >= 9 ? PICK : 0, ...lines.filter((m) => m.ref === "#% to Critical Hit Chance").map(score));
    if (p.crit) add(plan, { id: "crit", label: "Critical Hit Chance", value: p.crit, min: p.crit, on: crit >= PICK, priority: Math.max(24, crit) });
    add(plan, { id: "aps", label: "Attacks per Second", value: p.aps, min: p.aps, on: false, priority: 24 });
  }
  if (item.group === "armour") {
    const names = { ar: "Armour", ev: "Evasion Rating", es: "Energy Shield", ward: "Runic Ward" };
    const has = Object.keys(names).filter((k) => p[k]);
    // Together they count as one of the few. Runic Ward comes with the base, and nothing that rolls adds to it.
    has.forEach((k) => { const n = k === "ward" ? 65 : best(k); add(plan, { id: k, label: names[k], value: p[k], min: min(p[k]), scale: at20.all, on: n >= PICK, priority: Math.max(30, n) - has.indexOf(k) / 10, slot: "defence" }); });
    if (p.block) add(plan, { id: "block", label: "Block Chance", value: p.block, min: p.block, on: false, priority: 20 });
  }
  const spirit = Math.max(0, ...lines.filter((m) => m.ref === "#% increased Spirit").map(score));
  if (p.spirit) add(plan, { id: "spirit", label: "Spirit", value: p.spirit, min: min(p.spirit), on: spirit >= PICK, priority: Math.max(30, spirit) });

  const adds = {}; // what goes into each total
  const rest = [], parts = [];
  const inNumber = (m) => add(plan, { ...ranked(statFilter(m, o.tolerance, { on: false, priority: 8 }), m), counted: "number", into: Object.keys(FEEDS).filter((id) => FEEDS[id].test(m.ref)) });
  for (const m of lines) {
    if (m.type === "rune") continue;
    if (p.spirit && m.ref === "#% increased Spirit") { inNumber(m); continue; }
    if ((item.group === "weapon" && LOCAL_WEAPON.test(m.ref)) || (item.group === "armour" && LOCAL_ARMOUR.test(m.ref))) {
      inNumber(m);
      continue;
    }
    const sum = SUMS.find(([re]) => re.test(m.ref))?.[1] ?? (item.group !== "armour" && m.ref === "# to maximum Energy Shield" ? { es: 1 } : null);
    if (!sum || m.value === null) { rest.push(m); continue; }
    parts.push(m);
    for (const [k, x] of Object.entries(sum)) (adds[k] ??= []).push({ m, value: m.value * x });
  }
  const picked = (m) => m.type !== "implicit" && m.type !== "enchant" && m.type !== "skill" && score(m) >= PICK;
  // Totals are there for the player to pick. They are never searched otherwise, because 30 Strength isn't 30 Dexterity to a buyer.
  for (const [k, from] of Object.entries(adds).filter(([, from]) => from.length > 1)) {
    const value = from.reduce((n, a) => n + a.value, 0), [label, priority] = TOTALS[k];
    add(plan, { id: PSEUDO[k], stat: [PSEUDO[k]], label, value, min: min(value), block: "totals", on: false, priority });
  }
  for (const m of parts) {
    const f = ranked(statFilter(m, o.tolerance, { on: picked(m), priority: Math.max(6, score(m)) }), m), one = ONE.find(([re]) => re.test(m.ref));
    // The site's total would also count the item's other lines for the same resistance or attribute, so with one of those the mod itself is searched.
    const kind = /Fire|Cold|Lightning|Chaos|Strength|Dexterity|Intelligence/.exec(m.ref)?.[0], twice = parts.some((x) => x !== m && (x.ref === m.ref || (kind && (x.ref.includes(kind) || (kind !== "Chaos" && /to all (Elemental Resistances|Attributes)/.test(x.ref) && /Resistance/.test(x.ref) === /Resistance/.test(m.ref))))));
    if (f && one && !twice) f.stat = [m.ref.replace(...one).toLowerCase()];
    if (f) f.into = Object.keys(adds).filter((k) => adds[k].some((a) => a.m === m)).map((k) => PSEUDO[k]);
    add(plan, f && !picked(m) ? { ...f, counted: "total" } : f);
  }
  // The player should know when part of the item isn't in the price, whether or not they could have ticked it.
  const untradeable = item.mods.filter((m) => m.type !== "rune" && !statFilter({ ...m, heads: [] }, 0, {}));
  plan.missed = item.group === "currency" ? [] : [...item.unknown, ...untradeable].map((m) => m.text); // what a rune or a fragment says is the same on every copy
  const settled = item.corrupted || item.mirrored; // its enchant can't be replaced, so it is part of the price
  for (const m of rest) {
    if (settled && m.type === "enchant") continue;
    add(plan, ranked(statFilter(m, m.type === "skill" ? 0 : o.tolerance, { on: picked(m), priority: score(m) }), m));
  }
  ilvl(plan, item, false);
  if (item.quality > 20) add(plan, { ...quality(item), on: false, priority: 15 });

  // The base's own line for the same thing as a good mod goes with it, on top of the usual few.
  const twins = [...(ranks ?? [])].filter(([, r]) => r.twin).map(([m, r]) => [idOf(m), plan.filters.find((f) => f.id === idOf(r.twin))]).filter(([, f]) => f);
  for (const [id, f] of twins) f.priority = plan.filters.find((x) => x.id === id).priority - 0.1;
  trim(plan, o.maxFilters);
  for (const [id, f] of twins) f.on = plan.filters.find((x) => x.id === id).on;
  if (settled) enchants(plan, item, o, lines, ranks);
  const first = plan.filters.find((f) => f.block !== "totals"); // something has to be searched for, but the app never picks a total
  if (first && !plan.filters.some((f) => f.on)) first.on = true;
  empty(plan, item, lines.filter((m) => EXPLICIT_TYPES.includes(m.type) && score(m) >= WORTH_CRAFTING).length > 1);
  return plan;
}

/** The item's own lines that the search has nothing for, as { block, at, text, marks }. `at` is where the item has them. Most have no number the trade site knows. */
export function leftOut(item, plan) {
  const has = new Set(plan.filters.map((f) => f.id)), kinds = (m) => (EXPLICIT_TYPES.includes(m.type) ? EXPLICIT_TYPES : [m.type]);
  const block = ({ type }) => (["skill", "enchant", "rune", "implicit"].includes(type) ? type : "mods");
  return [
    ...item.mods.map((m, at) => ({ m, at })).filter(({ m }) => !kinds(m).some((type) => has.has(idOf({ ...m, type })))),
    ...item.unknown.map((m) => ({ m, at: m.at - 0.5 })),
  ].map(({ m, at }) => ({ block: block(m), at, text: oneLine(noRolls(m.text)), marks: m.marks ?? [] }));
}

/** The trade site has its own switch for each of these. An item that is neither is only compared with others that can still be changed. */
function states(plan, item) {
  const gear = item.identified && !["waystone", "tablet"].includes(item.group);
  if (gear && item.sanctified) { plan.flags.sanctified = true; return; }
  // Nobody minds whether a waystone or tablet is corrupted once its mods are on it.
  const done = item.identified && item.rarity === "Rare" && ["waystone", "tablet"].includes(item.group);
  if (!done) plan.flags.corrupted = item.corrupted;
  if (gear && item.corrupted) plan.flags.twice_corrupted = item.twiceCorrupted;
  else if (gear && item.rarity === "Rare") plan.flags.sanctified = false;
}

/** The trade site counts armour and physical damage as if every item had 20% quality, unless it can't be given any more. This is what each number has to be multiplied by for that. */
function atTwenty({ quality: q, corrupted, mirrored, sanctified, props: { pdps, dps } }) {
  const all = q < 20 && !corrupted && !mirrored && !sanctified ? 120 / (100 + q) : 1;
  return { all, pdps: all, dps: dps ? 1 + ((pdps ?? 0) * (all - 1)) / dps : 1 };
}

/** Room for more mods, on a rare that can still be crafted on. Only the longer text the game copies says which mods are prefixes. Last, so that a search that finds too little drops it first. */
function empty(plan, item, on) {
  const { prefix, suffix } = item.affixes, most = item.group === "jewel" ? 2 : 3;
  if (!GEAR.includes(item.group) || item.rarity !== "Rare" || item.corrupted || item.mirrored || item.sanctified || !(prefix + suffix) || /unrevealed/i.test(item.text)) return;
  for (const [kind, has, name] of [["prefix", prefix, "Prefix"], ["suffix", suffix, "Suffix"]]) {
    const more = item.mods.filter((m) => m.ref === `# ${name} Modifier allowed`).reduce((n, m) => n + m.value, 0), free = most + more - has; // some rings and amulets change how many they can have
    if (free > 0) add(plan, { id: `empty_${kind}`, stat: [`pseudo.pseudo_number_of_empty_${kind}_mods`], label: `${free} Empty ${name}${free > 1 ? "es" : ""}`, value: free, min: free, block: "empty", on, priority: 1 });
  }
}

/** A used tablet sells for less, so how many uses are left always counts, on top of the usual few. */
function usesLeft(plan) {
  const f = plan.filters.find((x) => x.block === "implicit" && USES.test(x.id));
  if (f) Object.assign(f, { stat: [USES_LEFT], min: f.value, least: f.value, on: true, fixed: false, priority: 95 });
}

const ofList = (f) => f && { ...f, variant: true, slot: "variant" };

/** A line without a number, such as "Blood Magic", is searched by being there at all. */
function add(plan, f) { if (f?.stat || f?.value != null) plan.filters.push(f); }

/** Best first, with only the strongest few switched on. */
function trim(plan, max) {
  plan.filters.sort((a, b) => b.priority - a.priority);
  const taken = new Set();
  for (const f of plan.filters) if (f.on) { const slot = f.slot ?? f.id; if (taken.size < max) taken.add(slot); else if (!taken.has(slot)) f.on = false; }
  return plan;
}

/** Anyone can bring a base to 20%, so more than that is what buyers pay for, and a search for it never goes down to 20 or leaves it out. */
const quality = ({ quality: q }) => ({ id: "quality", label: "Quality", value: q, min: q, ...(q > 20 && { least: 21 }) });

function sockets(plan, item, on) {
  if (item.sockets) add(plan, { id: "sockets", label: "Augment sockets", value: item.sockets, min: item.sockets, on, priority: on ? 80 : 40 });
}

/**
 * What's in the sockets, with the names of the runes where they can be worked out. Shown, but not searched unless the player wants it:
 * a rune's armour or damage is already in the item's own numbers.
 */
function socketed(plan, item, o) {
  if (!plan.filters.some((f) => f.id === "sockets")) sockets(plan, item, false);
  const runes = merged(item).filter((m) => m.type === "rune"), names = runesIn(item, runes.map((m) => m.text));
  const count = plan.filters.find((f) => f.id === "sockets");
  if (count) Object.assign(count, { block: "rune", at: -1, empty: !runes.length && !item.unknown.some((u) => u.type === "rune") });
  for (const m of runes) {
    const f = m.value !== null && statFilter(m, o.tolerance, { on: false, priority: 5 });
    if (f) add(plan, { ...f, runes: names?.[m.text] ?? [] }); else plan.missed.push(m.text);
  }
  return plan;
}

/**
 * How a line on another item compares with this one's: "good" when it is at least as good, "lower" when it is the same line with a worse number,
 * or null when this item hasn't got it. A total that the player has switched on, such as elemental resistance, takes in every line that counts towards it.
 */
export function sharedWith(item, plan) {
  const own = new Map([...item.mods, ...item.unknown].map((m) => [`${m.type === "rune"}|${patternOf(m.text)}`, m]));
  const totals = Object.keys(PSEUDO).filter((k) => plan.filters?.some((f) => f.on && f.id === PSEUDO[k]));
  const size = (text) => numbersOf(text).reduce((a, b) => a + Math.abs(b), 0);
  return (text, isRune) => {
    const mine = own.get(`${isRune}|${patternOf(text)}`);
    if (!mine) return !isRune && totals.some((k) => SUMS.some(([re, adds]) => adds[k] && re.test(patternOf(text)))) ? { match: "good" } : null;
    const more = (size(text) - size(mine.text)) * (mine.better < 0 ? -1 : 1);
    return { match: more < 0 ? "lower" : "good", ...(more && mine.type === "skill" && { own: `Yours is level ${mine.value}` }) };
  };
}

const COMPARED = /^(Total DPS|Physical DPS|Elemental DPS|(Physical|Fire|Cold|Lightning|Elemental|Chaos) Damage|Armour|Evasion Rating|Energy Shield|Runic Ward|Block chance|Spirit|Critical Hit Chance|Attacks per Second|Quality|Item Rarity|Pack Size|Monster Rarity|Monster Effectiveness|Waystone Drop Chance)$/i;
/** The same for the numbers at the top of an item, such as "Armour: 636". Damage goes by its middle. Quality only counts where it is part of the search. */
export function numbersWith(item, plan) {
  const middle = (text) => [...text.replace(/,/g, "").matchAll(/(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?/g)].reduce((n, [, a, b = a]) => n + (Number(a) + Number(b)) / 2, 0);
  const { dps, pdps, edps } = item.props;
  const own = new Map([...item.facts.map(({ key, value }) => [key.toLowerCase(), middle(value)]), ["total dps", dps], ["physical dps", pdps], ["elemental dps", edps]]);
  const searched = plan.filters?.some((f) => f.on && f.id === "quality");
  return (text) => {
    const [, name, value] = /^(.+?): (.+)$/.exec(text) ?? [], mine = own.get(name?.toLowerCase());
    if (!mine || !COMPARED.test(name) || (name === "Quality" && !searched)) return null;
    return { match: middle(value) < mine ? "lower" : "good" };
  };
}

/** Ticked on top of the usual few. Listed after them, so a search that finds too little drops these first. */
const TWO_SOCKETS = /Body Armours|Two Hand|Staves|Quarterstaves|Bows|Crossbows|Spears/;
function enchants(plan, item, o, lines = merged(item), ranks = null) {
  const at = plan.filters.findLastIndex((f) => f.on) + 1;
  const extra = lines.filter((m) => m.type === "enchant" && (m.value !== null || m.option)).map((m) => {
    const r = ranks?.get(m), f = statFilter(m, o.tolerance, { on: r ? r.score >= PICK : !MINOR.test(m.ref), priority: 0 });
    return f && r ? { ...f, rank: r.score } : f;
  }).filter(Boolean);
  const seen = new Set(extra.map((f) => f.id));
  const kept = plan.filters.filter((f) => !seen.has(f.id));
  plan.filters = [...kept.slice(0, at), ...extra, ...kept.slice(at)];
}

function ilvl(plan, item, relevant) {
  if (!item.itemLevel) return;
  // High item levels unlock the top tiers, so 82, 81, 79 and 75 are the steps buyers search by.
  const step = [82, 81, 79, 75].find((s) => item.itemLevel >= s) ?? item.itemLevel;
  add(plan, { id: "ilvl", label: "Item level", value: item.itemLevel, min: step, on: relevant && item.itemLevel >= 75, priority: relevant ? 90 : 12 });
}

/** A narrower search, for when so many items match that the cheapest ones say little about this one: up to two more of its good lines, or null. */
export function tighten(plan) {
  const next = structuredClone(plan);
  const more = next.filters.filter((f) => !f.on && f.stat && !f.counted && f.block === "mods" && f.rank >= PICK).slice(0, 2);
  for (const f of more) f.on = true;
  return more.length ? next : null;
}

/** Adds together lines that are the same stat, such as two increased physical damage lines. */
function merged(item) {
  const by = new Map();
  for (const [at, m] of item.mods.entries()) {
    const kind = EXPLICIT_TYPES.includes(m.type) ? "explicit" : m.type;
    const key = `${kind}|${m.ref}${m.option ? `|${m.option}` : ""}`; // the four legacies on one belt are four mods
    const prev = by.get(key);
    if (!prev) by.set(key, { ...m, at, count: 1, texts: [m.text], heads: m.tier ? [m.head] : [] });
    else {
      if (m.value !== null) prev.value += m.value;
      if (m.range && prev.range) prev.range = [prev.range[0] + m.range[0], prev.range[1] + m.range[1]];
      if (m.tier && (!prev.tier || m.tier < prev.tier)) prev.tier = m.tier;
      if (m.tier) prev.heads.push(m.head);
      prev.marks = [...prev.marks, ...m.marks];
      prev.texts.push(m.text);
      prev.count++;
    }
  }
  // A total of several mods has no single range to show.
  for (const m of by.values()) if (m.count === 1) m.rolls = rollsOf(item, m);
  return [...by.values()];
}

function statFilter(m, tolerance, { on, priority }) {
  const explicit = EXPLICIT_TYPES.includes(m.type);
  // The site's explicit search covers fractured, desecrated and crafted mods too. Naming those as well made each mod count as four, which is more than it allows.
  const ids = (explicit ? ["explicit", m.type, ...EXPLICIT_TYPES, "sanctum"] : [m.type]).map((t) => m.ids[t]).find((l) => l?.length); // sanctum is a relic's mods
  if (!ids) return null;
  const f = { id: idOf(m), stat: m.option ? ids.map((id) => `${id}|${m.option}`) : ids, label: labelOf(m), value: m.value, ...originOf([m]), ...placeOf([m]), on, priority, rolls: m.rolls ?? null };
  if (m.value === null) { f.exact = true; if (m.count > 1) f.times = m.count; return f; }
  const v = m.inverted ? -m.value : m.value;
  // A negative trade value means "reduced", where the larger roll is further from zero.
  if (v < 0) f.flip = true;
  if (/(^|\s)-\d/.test(f.label)) f.minus = true; // as it reads on the item
  const loose = lowest(Math.abs(v), tolerance);
  const lowIsGood = m.better < 0 !== m.inverted;
  if (lowIsGood === v > 0) f.lowRoll = true; // the smaller the number on the item, the better
  if (v < 0) { if (lowIsGood) f.max = -loose; else f.min = floorNice(v * (1 + tolerance)); }
  else if (lowIsGood) f.max = Math.ceil(v * (1 + tolerance)); else f.min = loose;
  return f;
}
/** On a unique, "close to your roll" is measured along what the line can roll: 10% below 94 is worthless when it always rolls 80 to 100. */
function near(f, m, lo, hi, tolerance) {
  if (!f || f.exact) return f;
  if (m.inverted) [lo, hi] = [-hi, -lo];
  const room = tolerance * (hi - lo), whole = Number.isInteger(lo) && Number.isInteger(hi), v = m.inverted ? -m.value : m.value;
  const least = Math.max(lo, whole ? Math.ceil(v - room - 1e-9) : Math.round((v - room) * 100) / 100), most = Math.min(hi, whole ? Math.floor(v + room + 1e-9) : Math.round((v + room) * 100) / 100);
  if (f.max !== undefined) f.max = most; else f.min = least;
  return f;
}
/** Best first. A hybrid mod fills two lines but is one mod, so it counts once. */
const tiersOf = (heads) => [...new Set(heads)].map((h) => h.tier).sort((a, b) => a - b);
/** Where a number comes from: the tiers and the kinds of the mods behind it. */
const originOf = (mods) => ({ heads: [...new Set(mods.flatMap((m) => m.heads))].sort((a, b) => a.tier - b.tier).map(({ affix, tier, name }) => ({ affix, tier, name })), tiers: tiersOf(mods.flatMap((m) => m.heads)), marks: marksOf(mods.flatMap((m) => m.marks)) });
/** Where a line sits on the item in the game: which block, and how far down it. */
function placeOf(mods) {
  const block = (m) => (["skill", "enchant", "rune", "implicit"].includes(m.type) ? m.type : "mods");
  const rolled = mods.filter((m) => block(m) === "mods"), first = (rolled.length ? rolled : mods).reduce((a, b) => (b.at < a.at ? b : a));
  return { block: block(first), at: first.at, order: orderOf(first) };
}
const idOf = (m) => `${m.type}:${m.ref}${m.option ? `:${m.option}` : ""}`;
/** As on the item. Mods that were added together read like one mod with the sum of their numbers. */
function labelOf(m) {
  if (!(m.count > 1)) return oneLine(m.text);
  if (m.option && m.value === null) return `${m.count} × ${oneLine(m.text)}`;
  const texts = m.texts.map(oneLine), pattern = patternOf(texts[0]);
  if (!texts.every((t) => patternOf(t) === pattern)) return m.ref.replace("#", String(m.value)); // such as one that adds and one that takes away
  const all = texts.map(numbersOf), signed = texts[0].match(/[+-]?\d+(?:\.\d+)?/g) ?? [], fixed = (m.ref.match(/#|\d+(?:\.\d+)?/g) ?? []).map((x) => x !== "#"); // a number that is part of the mod's wording stays
  let i = 0;
  return pattern.replace(/#/g, () => { const at = i++, sum = all.reduce((n, a) => n + a[at], 0); return fixed[at] ? signed[at] : `${/^\+/.test(signed[at]) ? "+" : ""}${Math.round(sum * 100) / 100}`; });
}
function floorNice(v) { return Math.abs(v) >= 10 ? Math.floor(v) : Math.floor(v * 10) / 10; }
/** Small whole numbers such as +3 to skill levels have no "slightly lower" version worth matching. */
function lowest(v, tolerance) { return Number.isInteger(v) && v < 10 ? Math.ceil(v * (1 - tolerance)) : floorNice(v * (1 - tolerance)); }

const PROPERTY_GROUP = {
  dps: "equipment_filters", pdps: "equipment_filters", edps: "equipment_filters", crit: "equipment_filters", aps: "equipment_filters",
  ar: "equipment_filters", ev: "equipment_filters", es: "equipment_filters", ward: "equipment_filters", block: "equipment_filters", spirit: "equipment_filters",
  drops: "map_filters", effect: "map_filters", iir: "map_filters", pack: "map_filters", monsters: "map_filters", revives: "map_filters", sockets: "equipment_filters", ilvl: "type_filters", quality: "type_filters", gem_level: "misc_filters", unidentified_tier: "misc_filters",
};

// Where the trade site's name for a filter isn't the obvious one. Monster Rarity and Effectiveness took over the old filters for rare and magic monsters.
const TRADE_NAME = { sockets: "rune_sockets", drops: "map_bonus", effect: "map_magic_monsters", iir: "map_iir", pack: "map_packsize", monsters: "map_rare_monsters", revives: "map_revives" };

/** The game shows rounded numbers, so half a point is left for that. */
const scaled = (n, by = 1, up = 0) => (by === 1 ? n : up ? Math.ceil((n + 0.5) * by) : Math.max(0, Math.floor((n - 0.5) * by)));

/** Turns a plan into the body the trade site expects. */
export function toQuery(plan) {
  const query = { status: { option: plan.status }, stats: [{ type: "and", filters: [] }], filters: {} };
  const set = (group, key, value) => { (query.filters[group] ??= { filters: {} }).filters[key] = value; };
  if (plan.name) query.name = plan.name;
  if (plan.type) query.type = plan.type;
  if (plan.category) set("type_filters", "category", { option: plan.category });
  if (plan.rarity) set("type_filters", "rarity", { option: plan.rarity });
  for (const [k, v] of Object.entries(plan.flags)) if (v !== undefined) set("misc_filters", k, { option: String(v) });

  for (const f of plan.filters) {
    if (!f.on) continue;
    const value = f.exact ? { ...(f.times && { min: f.times }) } : { ...(f.min !== undefined && { min: scaled(f.min, f.scale) }), ...(f.max !== undefined && { max: scaled(f.max, f.scale, 1) }) };
    if (!f.stat) set(PROPERTY_GROUP[f.id], TRADE_NAME[f.id] ?? f.id, value);
    else if (f.stat.length === 1) query.stats[0].filters.push({ id: f.stat[0], value });
    else query.stats.push({ type: "count", value: { min: 1 }, filters: f.stat.map((id) => ({ id, value })) });
  }
  return { query, sort: { price: "asc" } };
}

const STEPS = new Set(["ilvl", "gem_level", "unidentified_tier", "empty_prefix", "empty_suffix"]); // a little lower means nothing for these

/**
 * Lowers what a Quick Price search asks for: first to the bottom of each mod's own tier, then to the player's margin.
 * Exact does so in one step, and only for what opens on it. Null when it already asks for no more than that.
 */
export function ease(plan) {
  if (plan.mode === "exact") {
    if (plan.eased || !plan.filters.some((f) => f.on && f.loose)) return null;
    const next = structuredClone(plan), any = next.filters.some((f) => f.on && f.loose?.on);
    for (const f of next.filters) if (f.on && f.loose) { const { min, max, on } = f.loose; f.min = min; f.max = max; f.on = on || (!plan.name && (!any || !!f.exact)); } // a charm's "Used when" stays
    return Object.assign(next, { eased: "margin" });
  }
  for (const eased of plan.eased === "tier" ? ["margin"] : plan.eased ? [] : ["tier", "margin"]) {
    const next = structuredClone(plan);
    let changed = false;
    for (const f of next.filters) {
      if (!f.on || !f.loose) continue;
      let { min, max } = f.loose;
      if (eased === "tier" && min > 0) min = Math.max(min, f.rolls?.own ? f.rolls.own[0] : lowest(f.value, TOUCH)); // armour and damage have no tier of their own
      if (min === f.min && max === f.max) continue;
      if (eased === "tier" && !(min > 0)) continue;
      if (min !== undefined) f.min = min; if (max !== undefined) f.max = max;
      changed = true;
    }
    if (changed) return Object.assign(next, { eased });
  }
  return null;
}

/** For when nothing at all matches: a little less of only the strongest lines, half of them but at least two. */
export function strip(plan) {
  const next = ease(plan) ?? structuredClone(plan), on = next.filters.filter((f) => f.on), spare = on.slice(Math.max(2, on.length >> 1)).filter((f) => !f.least);
  if (!spare.length) return null;
  for (const f of spare) f.on = false;
  return Object.assign(next, { loosened: (plan.loosened ?? 0) + 1 });
}

/** For when nobody sells one that is sanctified or twice corrupted like this one. Null for an item that is neither. */
export function anyState(plan) {
  const { sanctified, twice_corrupted: twice } = plan.flags;
  if (!sanctified && !twice) return null;
  const next = structuredClone(plan);
  if (sanctified) { delete next.flags.sanctified; next.flags.corrupted = false; } else delete next.flags.twice_corrupted;
  return Object.assign(next, { apart: true, notes: [sanctified ? "None like it for sale sanctified. This is the price of others." : "None like it for sale twice corrupted. This is the price of others."] });
}

/** For a unique that nobody sells with the same mods from its list: any copy of it. */
export function anyVariant(plan) {
  if (!plan.filters.some((f) => f.on && f.variant)) return null;
  const next = structuredClone(plan);
  for (const f of next.filters) if (f.variant) f.on = false;
  return Object.assign(next, { loosened: (plan.loosened ?? 0) + 1 });
}

/** One step looser: widen the ranges first, then drop the least important filter. Null when nothing is left to loosen. */
export function loosen(plan, total = 0) {
  const next = structuredClone(plan);
  if (plan.name && plan.flags.identified === false) { // a unique nobody sells unidentified
    if (total) return null;
    delete next.flags.identified;
    next.loosened = (plan.loosened ?? 0) + 1;
    next.notes = ["None for sale unidentified. This is the price of identified ones."];
    return next;
  }
  const step = (next.loosened = (plan.loosened ?? 0) + 1);
  const on = next.filters.filter((f) => f.on);
  if (step === 1 && !plan.eased && on.some((f) => f.min > 0 && !STEPS.has(f.id) && !f.exact)) {
    for (const f of on) if (f.min > 0 && !STEPS.has(f.id)) f.min = Math.max(floorNice(f.min * 0.88), f.least ?? -Infinity);
    return next;
  }
  const spare = on.findLast((f) => !f.least && !f.variant);
  if (on.length < 2 || !spare) return null;
  spare.on = false;
  return next;
}
