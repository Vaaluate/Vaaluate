// Turns a price result into exactly what the overlay draws. No DOM here, so it can be tested.
import { ITEMS } from "../core/data.js";
import { trendOf } from "../core/market.js";
import { pictureOf } from "../core/pictures.js";
import { leftOut, marketName, modesFor, numbersWith, onlyBase, sharedWith, uniquesOn } from "../core/plan.js";
import { noRolls } from "../core/parse.js";
import { modsPage } from "../core/ranges.js";
const PERCENT = new Set(["block", "crit", "quality", "drops", "effect"]);

export function lineText(f) {
  if (f.id === "ilvl") return `Item Level: ${f.value}`;
  if (f.id === "unidentified_tier") return `Unidentified Tier ${f.value}`;
  if (f.id === "gem_level") return `Level ${f.value}`;
  if (f.id === "sockets") return `Augment Sockets: ${f.value}${f.empty ? " Empty" : ""}`;
  if (f.stat && !f.id.startsWith("pseudo.")) return f.label;
  const pct = PERCENT.has(f.id) || /Resistance/.test(f.label);
  const value = `${f.value.toLocaleString("en-GB")}${pct ? "%" : ""}`;
  return f.stat ? `${value} ${f.label}` : `${f.label}: ${value}`; // the item's own numbers read as they do in the game
}

const tidy = (n) => n >= 100 ? Math.round(n).toLocaleString("en-GB") : n >= 0.1 ? String(Math.round(n * 10) / 10) : String(Number(n.toPrecision(1)));

/** Divine once it is worth at least one, exalted below that. A Divine Orb itself is priced in exalted. */
export function priceView(price, rates, tag) {
  if (price.likely == null) return null;
  const divine = rates.divine && price.likely >= rates.divine && tag !== "divine";
  const [unit, per] = divine ? ["divine", rates.divine] : ["exalted", 1];
  const n = (v) => tidy(v / per);
  return { unit, amount: n(price.likely), low: n(price.low), high: n(price.high) };
}

/** The line at the top of the card: what one Divine Orb costs, and how old that figure is. */
export function rateView(rate, now) {
  if (!rate) return null;
  return { exalted: tidy(rate.exalted), age: ago(now - rate.at) };
}

function ago(ms) {
  const minutes = Math.floor(ms / 60_000), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (!(minutes >= 1)) return "just now";
  return hours < 1 ? `${minutes} min ago` : days < 1 ? `${hours} h ago` : `${days} day${days === 1 ? "" : "s"} ago`;
}

/** The picture of a currency by its trade site name. The three that prices are shown in come with the app. */
function orbPicture(tag) {
  if (["exalted", "chaos", "divine"].includes(tag)) return `assets/${tag}.png`;
  orbs ??= new Map([...ITEMS].filter(([, i]) => i.tradeTag).map(([key, i]) => [i.tradeTag, key.slice(key.indexOf("|") + 1)]));
  return orbs.has(tag) ? pictureOf(orbs.get(tag)) : null;
}
let orbs;

/** One row per listing, in the currency the seller asked for. `shared` compares its lines with the player's item. Bulk offers have no item to look at. */
export function listingsView(listings, now, shared = () => null, number = () => null, base = null) {
  const compared = (mods = []) => mods.map((m) => ({ ...m, shared: shared(m.text, m.marks.includes("rune")) }));
  return listings.map((l) => ({
    amount: tidy(l.amount), currency: l.currency, icon: orbPicture(l.currency),
    level: l.item?.level ? String(l.item.level) : "", dps: l.item?.dps ? tidy(l.item.dps) : "", stock: l.item || !l.stock ? "" : l.stock.toLocaleString("en-GB"),
    seller: (l.seller ?? "").replace(/#\d+$/, ""), age: l.listedAt ? ago(now - Date.parse(l.listedAt)).replace(/ ago$/, "") : "",
    item: l.item ? { ...l.item, sameBase: base && l.item.type === base ? base : null, properties: (l.item.properties ?? []).map((text) => ({ text, match: number(text)?.match ?? "" })), before: compared(l.item.before), mods: compared(l.item.mods) } : null,
  }));
}

const isGear = (item) => !!item.itemClass && !["currency", "gem", "uncut"].includes(item.group);
/** "Helmets" is what the game copies, and "Helmet" is what it shows. */
const kindOf = (name) => (/^(Gloves|Boots)$/.test(name) ? name : name.replace(/staves$/i, (s) => (s[0] === "S" ? "Staff" : "staff")).replace(/s$/, "").replace(/^Foci$/, "Focus"));

export function headView(item) {
  const gear = isGear(item);
  return {
    name: item.group === "uncut" ? marketName(item) : item.name, rarity: item.rarity, kind: gear ? kindOf(item.itemClass) : null, level: gear || item.group === "uncut" ? null : item.itemLevel || null,
    sub: item.base !== item.name && !(gear && item.rarity === "Magic") ? item.base : "", // a magic item's name has its base in it
    flags: [item.sanctified && "Sanctified", item.corrupted && "Corrupted", item.mirrored && "Mirrored", !item.identified && "Unidentified"].filter(Boolean),
  };
}

/** Which colour a change such as "+4%" has: green for up, red for down, grey for none. */
export const wayOf = (change) => ({ "+": "up", "\u2212": "down" })[change?.[0]] ?? "level-off";

/** The trade site counts "30% reduced" as -30. Here it is 30, as on the item. A line that reads "-6%" keeps its minus. */
const turned = (f) => f.flip && !f.minus;
const rangeOf = (f) => (f.exact ? null : turned(f) ? { min: minus(f.max), max: minus(f.min) } : { min: f.min ?? null, max: f.max ?? null });
const minus = (n) => (n == null ? null : 0 - n);

/** The plan with the player's own ticks and numbers in it. `lines` holds { index, on, range } and a missing range leaves the numbers alone. `base` limits it to the item's own base. */
export function withChoices(plan, lines, base = !!plan.type) {
  const next = onlyBase(structuredClone(plan), base);
  delete next.loosened; delete next.eased; delete next.vague; delete next.left; delete next.apart;
  next.edited = true;
  for (const { index, on, range } of lines) {
    const f = next.filters[index];
    f.on = on;
    if (!range) continue;
    const { min, max } = turned(f) ? { min: minus(range.max), max: minus(range.min) } : range;
    f.min = min ?? undefined; f.max = max ?? undefined;
  }
  return next;
}

// The order of an item in the game. The first two blocks are its own numbers and what it needs.
const BLOCKS = ["numbers", "needs", "enchant", "rune", "skill", "implicit", "mods", "empty", "totals"];
const NEEDS = ["ilvl", "sockets"];
const blockOf = (f) => (NEEDS.includes(f.id) ? "needs" : f.block ?? "numbers");
// Which search line each of the game's own numbers belongs to.
const FACTS = { Quality: "quality", Armour: "ar", "Evasion Rating": "ev", "Energy Shield": "es", "Runic Ward": "ward", "Block chance": "block", Spirit: "spirit", "Critical Hit Chance": "crit", "Attacks per Second": "aps", "Waystone Drop Chance": "drops", "Monster Effectiveness": "effect", "Item Rarity": "iir", "Pack Size": "pack", "Monster Rarity": "monsters", "Revives Available": "revives", "Item Level": "ilvl", Sockets: "sockets", "Waystone Tier": "" };

const NUMBERS = ["Total DPS", "Physical DPS", "Elemental DPS", "Quality", "Armour", "Evasion Rating", "Energy Shield", "Runic Ward", "Block Chance", "Spirit", "Physical Damage", "Fire Damage", "Cold Damage", "Lightning Damage", "Elemental Damage", "Chaos Damage", "Critical Hit Chance", "Attacks per Second",
  "Monster Level", "Revives Available", "Item Rarity", "Pack Size", "Monster Rarity", "Monster Effectiveness", "Waystone Drop Chance"];

/** One of the item's own numbers as it reads on the card, or null for nothing worth showing, such as a price note that hides the item from the trade site. */
function factText(key, value) {
  if (key === "Note" && value.startsWith("~")) { const [, price] = /^~(?:b\/o|price) (.+)$/.exec(value) ?? []; return price ? `Listed for ${price}` : null; }
  if (key === "Block chance") return `Block Chance: ${value}`;
  return `${key}: ${/^\d{4,}$/.test(value) ? Number(value).toLocaleString("en-GB") : value}`;
}

/** The item's own numbers that aren't lines of the search, such as its requirements, put in where the game has them. */
function withFacts(lines, item, plan) {
  if (!isGear(item) || plan.kind !== "search") return lines;
  const has = new Set(plan.filters.map((f) => f.id)), shown = item.facts.filter(({ key, value }) => key !== "Sockets" && !has.has(FACTS[key]) && factText(key, value));
  const fact = ({ key, value }) => ({ block: key === "Requires" || key === "Item Level" ? "needs" : "numbers", text: factText(key, value) });
  const needs = shown.map(fact).filter((f) => f.block === "needs"), numbers = shown.map(fact).filter((f) => f.block === "numbers");
  const at = lines.findIndex((l) => l.block !== "numbers"), first = at < 0 ? lines.length : at;
  const rank = (l) => NUMBERS.findIndex((n) => l.text.startsWith(`${n}: `)) >>> 0; // one that isn't listed goes last
  return [...[...numbers, ...lines.slice(0, first)].sort((a, b) => rank(a) - rank(b)), ...needs, ...lines.slice(first)];
}

// These read exactly as the game writes them, such as "16.00%". Other numbers are ours to round.
const COPIED = new Map(Object.entries(FACTS).filter(([, id]) => ["quality", "crit", "aps", "block", "drops", "effect", "iir", "pack", "monsters", "revives"].includes(id)).map(([key, id]) => [id, key]));
function asCopied(f, item) {
  const key = COPIED.get(f.id), fact = key && item.facts?.find((x) => x.key === key);
  return fact ? factText(key, fact.value) : null;
}

/** Adds the lines that can't be searched, each after the one that comes before it on the item. They have no `index`. */
function withLeftOut(lines, item, plan) {
  if (!isGear(item) || plan.kind !== "search") return lines;
  const all = [...lines];
  for (const { at, block, text, marks } of leftOut(item, plan)) {
    const mine = (l) => l.block === block, before = all.filter((l) => mine(l) && l.at <= at).sort((a, b) => a.at - b.at).at(-1);
    const first = all.findIndex((l) => BLOCKS.indexOf(l.block) >= BLOCKS.indexOf(block));
    all.splice(before ? all.indexOf(before) + 1 : first < 0 ? all.length : first, 0, { block, at, text, marks: marks.filter((m) => m !== "rune"), off: true });
  }
  return all;
}

/** Laid out like the item in the game. `index` is the line's place in the plan, which runs from most to least important. */
export function linesView(plan, item = {}) {
  // The game sorts the mods it shows. Where the place of one isn't known, they stay in the order it copied them.
  const sorted = (plan.filters ?? []).every((f) => blockOf(f) !== "mods" || f.order != null);
  const at = (f) => (sorted && blockOf(f) === "mods" ? f.order : f.at) ?? 0;
  const place = (f) => BLOCKS.indexOf(blockOf(f));
  return (plan.filters ?? [])
    .map((f, index) => ({ f, index }))
    .sort((a, b) => place(a.f) - place(b.f) || NEEDS.indexOf(a.f.id) - NEEDS.indexOf(b.f.id) || at(a.f) - at(b.f) || (a.f.at ?? 0) - (b.f.at ?? 0) || a.index - b.index)
    .map(({ f, index }) => {
      const text = asCopied(f, item) ?? lineText(f), own = f.rolls?.own, heads = f.heads ?? [];
      const isDps = f.id === "dps" || (f.id === "pdps" && !plan.filters.some((x) => x.id === "dps")) || (f.id === "edps" && !plan.filters.some((x) => x.id === "dps" || x.id === "pdps"));
      return {
        index, at: f.at, block: blockOf(f), text, range: rangeOf(f), marks: f.marks ?? [], on: f.on, from: runeNames(f.runes),
        tiers: heads.map((h) => `${{ prefix: "P", suffix: "S" }[h.affix] ?? "T"}${h.tier}`),
        // Shown while the line is pointed at.
        rolls: own && own[0] !== own[1] ? (own[0] < 0 ? `${own[0]} to ${own[1]}` : f.minus ? `-${own[0]} to -${own[1]}` : `${own[0]}\u2013${own[1]}`) : "", mod: heads.length === 1 ? heads[0].name ?? "" : "",
        ...(isDps && { dps: true }),
        ...(item.rarity === "Unique" && blockOf(f) !== "rune" && own && own[0] !== own[1] && { roll: rollOf(f) }),
      };
    });
}

/** How good a unique's roll is, from "0%" for the worst to "100%" for the best. */
function rollOf({ value, rolls: { own: [low, high] }, lowRoll }) {
  const part = Math.min(1, Math.max(0, ((low < 0 ? value : Math.abs(value)) - low) / (high - low)));
  const lowIsGood = low < 0 && value < 0 ? !lowRoll : lowRoll; // `lowRoll` goes by the number without its minus
  return `${Math.round((lowIsGood ? 1 - part : part) * 100)}%`;
}

/** A waystone mod without its numbers, so that marking it once marks it at every roll. */
export const dangerKey = (text) => text.replace(/\d+(?:[.,]\d+)*/g, "#");

const SHORT = { "Item Rarity": "Item rarity", "Pack Size": "Pack size", "Waystone Drop Chance": "Waystone drop chance", "Revives Available": "Revives", "Monster Rarity": "Monster rarity", "Monster Effectiveness": "Monster effectiveness", "Magic Monsters": "Magic monsters", "Rare Monsters": "Rare monsters" };
const FIRST = Object.keys(SHORT);
/** The waystone screen, or null for anything else. A mod that isn't in our data is shown too, because it may be the dangerous one. */
export function waystoneView(item) {
  if (item.group !== "waystone") return null;
  const { name, rarity, sub, flags } = headView(item);
  const mods = [...item.mods, ...item.unknown].map((m) => noRolls(m.text).replace(/ — Unscalable Value/g, "").replace(/\n/g, " "));
  const facts = new Map(item.facts.filter((f) => SHORT[f.key]).sort((a, b) => FIRST.indexOf(a.key) - FIRST.indexOf(b.key)).map((f) => [f.key, { label: SHORT[f.key], value: f.value }]));
  return { name, rarity, sub, flags: flags.filter((f) => f !== "Unidentified"), identified: item.identified, mods: mods.map((text) => ({ text, danger: dangerKey(text) })), facts: [...facts.values()] };
}

/** "2 × Greater Iron Rune", under what the runes add up to. */
const runeNames = (runes = []) => runes.map(({ name, count }) => (count > 1 ? `${count} × ${name}` : name)).join(", ");

const plainRoll = (text) => text.replace(/\(-?[\d.]+(?:-{1,2}[\d.]+)?\)/g, "").replace(/ — Unscalable Value$/, "").replace(/\n/g, ", ");

/** The one thing about the search that matters most for the price, in a short line under the item, or null. */
export function noteView(plan) {
  if (plan.left) return `Too many lines for the trade site, so this leaves out ${[plan.left.slice(0, -1).join(", "), plan.left.at(-1)].filter(Boolean).join(" and ")}. Yours may be worth more.`;
  if (plan.vague) return "Many matches, so yours may be worth more.";
  if (plan.eased || plan.loosened) return "Few match your rolls, so yours may be worth more.";
  const missed = [...new Set((plan.missed ?? []).map(plainRoll))];
  if (missed.length) return missed.length === 1 ? "The grey line can't be searched." : "The grey lines can't be searched.";
  return plan.notes?.[0] ?? null;
}

/** What the item's page is called on PoE2DB and the wiki: a unique's or gem's name, and the base of anything else. On PoE2DB, gear opens the mods it can roll. */
export function pageOf(item, site) {
  const name = item.rarity === "Unique" ? (item.identified ? item.name : item.guess ?? item.base) : item.base;
  if (site === "wiki") return name.replace(/^Runemastered /, ""); // it has one page for both
  return (item.rarity !== "Unique" && modsPage(item)) || name.replace(/['’]/g, "");
}

/** Everything about the item and its search, without the price. */
export const searchView = (item, plan) => ({
  ...headView(item), base: plan.base ? { name: plan.base.name, on: !!plan.type } : null, lines: withFacts(withLeftOut(linesView(plan, item), item, plan), item, plan), note: noteView(plan), modes: modesView(item, plan), guesses: guessesView(item), fixed: plan.kind === "exchange",
  picture: plan.kind === "exchange" ? pictureOf(item.base) : null, // gear has none, except where the player picks an unidentified unique
  searched: [plan.flags?.sanctified && "Sanctified", plan.flags?.corrupted && "Corrupted"].filter(Boolean), // of the flags at the bottom
  pages: plan.kind !== "exchange", // the currency card stays one row
});

/** Looking over a rare item costs no search. The player sees its mods and tiers first, then asks for a price. */
export const waitsForSearch = (item) => item.rarity === "Rare";
export const readyView = (item, plan) => ({ state: "ready", ...searchView(item, plan), detail: "" });

export function resultView({ item, plan, rates, price, url, listings = [] }, now = Date.now()) {
  const p = priceView(price, rates, plan.tag);
  let detail = "";
  if (!p && listings.length) detail = "These sellers want a currency Vaaluate has no rate for. Their prices are in the listings.";
  else if (!p) detail = plan.filters?.some((f) => f.on) ? "Nothing similar for sale. Click a highlighted line to leave it out." : "None for sale right now.";
  else if (price.confidence === "low" && !plan.vague && !plan.loosened && !plan.eased) detail = price.used && price.used < 3 ? `Rough guess, from only ${price.used} seller${price.used === 1 ? "" : "s"}` : "Rough guess"; // the note says why for the others
  return { state: "done", ...searchView(item, plan), ...(!p && { note: null }), price: p, worth: p && plan.kind === "exchange" ? worthView(price, plan, rates) : null, detail, url, listings: listingsView(listings, now, ...(item ? [sharedWith(item, plan), numbersWith(item, plan), plan.name ? null : item.base] : [])), total: price.total ?? 0 };
}

const KIND_NAMES = {
  Currency: "Currency", Essences: "Essences", Delirium: "Delirium", Breach: "Breach", Abyss: "Abyss", Ritual: "Ritual", Expedition: "Expedition", Fragments: "Fragments", Runes: "Runes", SoulCores: "Soul cores", Idols: "Idols", UncutGems: "Uncut gems", LineageSupportGems: "Lineage gems",
  UniqueArmours: "Armours", UniqueWeapons: "Weapons", UniqueAccessories: "Accessories", UniqueJewels: "Jewels", UniqueFlasks: "Flasks", UniqueCharms: "Charms", UniqueTablets: "Tablets", UniqueSanctumRelics: "Relics",
};
/** What stands beside each kind: the game's own icon for it, from `ui/assets/kinds`, or else an item everyone knows. */
const KIND_ICONS = {
  Currency: "currency", Essences: "essences", Delirium: "delirium", Breach: "breach", Abyss: "abyss", Ritual: "ritual", Expedition: "expedition", Fragments: "fragments", SoulCores: "soul-cores",
  UniqueArmours: "armours", UniqueWeapons: "weapons", UniqueFlasks: "flasks", UniqueTablets: "tablets",
};
const KIND_ITEMS = {
  Runes: "Glacial Rune", Idols: "Fox Idol", UncutGems: "Uncut Skill Gem", LineageSupportGems: "Dialla's Desire",
  UniqueAccessories: "Andvarius", UniqueJewels: "Megalomaniac", UniqueCharms: "Nascent Hope", UniqueSanctumRelics: "Urn Relic",
};
const kindPicture = (id) => (KIND_ICONS[id] ? `assets/kinds/${KIND_ICONS[id]}.webp` : pictureOf(KIND_ITEMS[id], KIND_ITEMS[id]));
/** The pages of poe.ninja behind one kind. It keeps Verisium apart, but to players it is part of Expedition. */
export const pagesOf = (kind) => (kind === "Expedition" ? ["Expedition", "Verisium"] : [kind]);
/** What the list can be narrowed to, uniques apart. */
export const kindsView = (kind) => ["Exchange", "Uniques"].map((title) => ({ title, kinds: Object.entries(KIND_NAMES).filter(([id]) => id.startsWith("Unique") === (title === "Uniques")).map(([id, label]) => ({ id, label, picture: kindPicture(id), on: id === kind })) }));

/**
 * The list beside the card, from the game's exchange and poe.ninja: one kind of item from dear to cheap, with the player's favourites above currency.
 * A search looks through every kind that has been fetched. `favourites` holds { id, kind }.
 */
export function pricesView(book, rate, now, { query = "", kind = "Currency", favourites = [] } = {}) {
  const divine = rate?.exalted ?? book.rates.divine, rates = { exalted: 1, divine }; // the rate at the top of the card
  const plain = (s) => s.toLowerCase().replace(/['’]/g, ""), words = plain(query).split(/\s+/).filter(Boolean), chosen = new Set(favourites.map((f) => f.id));
  const priced = (i) => (i.base !== undefined ? i : { ...i, ...book.prices.get(i.name), ...(i.name === "Divine Orb" && { each: divine }) });
  const listed = (items) => items.map(priced).filter((i) => i.each > 0 && i.name !== "Exalted Orb").sort((a, b) => b.each - a.each);
  const rows = (items) => items.map((i) => {
    const { unit, amount } = inOne(i, i.each, rates, i.name === "Divine Orb" ? "divine" : null), trend = trendView(i.base === undefined ? trendOf(book, i.name) : i.trend);
    const twice = i.base !== undefined && items.some((x) => x.name === i.name && x.id !== i.id);
    return {
      id: i.id, kind: i.kind, name: i.name, base: twice ? i.base : "", picture: i.picture ?? pictureOf(i.name.replace(/ \(Level \d+\)$/, "")), unit, amount, rough: !!i.rough, favourite: chosen.has(i.id),
      line: trend ? `M${trend.points.map((p) => `${p.x} ${p.y}`).join("L")}` : "", change: trend?.total ?? "",
    };
  });
  const age = ago(now - book.at), all = [...book.kinds.values()].flat();
  if (words.length) return { age, groups: [{ title: "", rows: rows(listed(all.filter((i) => words.every((w) => plain(i.name).includes(w)))).slice(0, 40)) }] };
  const mine = kind === "Currency" ? favourites.flatMap((f) => all.find((i) => i.id === f.id) ?? []).map(priced).filter((i) => i.each > 0) : [];
  const rest = listed(pagesOf(kind).flatMap((k) => book.kinds.get(k) ?? [])).filter((i) => !mine.some((m) => m.id === i.id));
  return { age, waiting: !pagesOf(kind).every((k) => book.kinds.has(k)), groups: [...(mine.length ? [{ title: "Favourites", rows: rows(mine) }] : []), { title: "", rows: rows(rest) }] };
}

/**
 * What a stack is worth: { count, asks, unit, amount, each, also, rough }, in the currency that `shownAs` picks.
 * `asks` is for things the game doesn't count when it copies them, such as fragments.
 * `also` is the same in exalted. Where that is what it is in already, `each` is the price of a single one.
 */
function worthView(price, plan, rates) {
  const count = plan.stack > 1 ? plan.stack : 1, stack = { count: count.toLocaleString("en-GB"), many: count > 1, asks: !!plan.uncounted, rough: price.confidence === "low" };
  const { unit, each: one } = shownAs(price, price.likely, rates, plan.tag, count), total = price.likely * count, each = precise(one);
  const also = unit === "exalted" || plan.tag === "exalted" ? null : { unit: "exalted", amount: tidy(total) };
  // The total goes by the price on show wherever that is on the card, so that the sum is right.
  return { ...stack, unit, amount: count > 1 ? short(also ? one * count : Number(each.replaceAll(",", "")) * count) : each, each: also ? null : each, also };
}
/** The price of one on a single short line. */
function inOne(price, each, rates, tag) {
  const shown = shownAs(price, each, rates, tag);
  return { unit: shown.unit, amount: short(shown.each) };
}
/**
 * What one costs, in the currency to show `count` of them in: divine if they are worth at least one, and below that the one they are traded for most,
 * or exalted if they come to less than one of that. A Divine Orb isn't priced in divine, nor an Exalted Orb in exalted.
 */
function shownAs({ as }, each, rates, tag, count = 1) {
  const known = as?.each * count >= 1, dear = tag !== "divine" && each * count >= rates.divine;
  if (known && (as.unit === "divine" || !dear)) return as; // what was paid in divine beats working it out
  const unit = dear ? "divine" : tag === "exalted" ? ["chaos", "divine"].find((u) => rates[u]) : "exalted";
  return unit && unit !== "exalted" ? { unit, each: each / rates[unit] } : { unit: "exalted", each };
}
/** Three digits, or more for a large number, so that multiplying it by a stack stays right. */
const precise = (n) => (n >= 1000 ? Math.round(n) : n >= 100 ? Math.round(n * 10) / 10 : Number(n.toPrecision(3))).toLocaleString("en-GB", { maximumFractionDigits: 9 });
/** Three digits below ten, where a rounded one would be far off, and otherwise as `tidy` has it. */
const short = (n) => (n < 10 ? precise(n) : tidy(n));

const NO_PRICE = { quest: "Can't be traded", random: "Random", unread: "Can't read", later: "Try again soon", unknown: "No price", unlisted: "None for sale" };

/** The tag beside each Runeshape reward, in exalted, or divine from one up, so that they compare at a glance. The most valuable one is marked. */
export function rewardTags(rows, rates) {
  const best = Math.max(...rows.map((r) => r.price?.total ?? 0));
  return rows.map((r) => {
    const at = { x: r.x, y: (r.y + r.bottom) / 2 };
    if (!r.price) return { ...at, note: "Checking" };
    if (r.price.none) return { ...at, note: NO_PRICE[r.price.none] };
    const { unit, amount } = priceView({ likely: r.price.total, low: r.price.total, high: r.price.total }, rates);
    return { ...at, unit, amount, about: r.price.rough, each: r.count === null, best: r.price.total === best };
  });
}

const MODES = { quick: "Quick Price", exact: "Exact", broad: "Broad" };

/** The tabs for the kind of search, or none when there is only one. */
export function modesView(item, plan) {
  const modes = plan.kind === "exchange" ? [] : modesFor(item);
  return modes.length > 1 ? modes.map((id) => ({ id, label: MODES[id], ...(id === "broad" && plan.broad && { less: `-${plan.broad}%` }), on: id === plan.mode })) : [];
}

/** Asks for a league when the chosen one is no longer on the trade site, as happens when it ends. */
export const leagueView = (gone, leagues) => ({ state: "done", name: "Pick your league", sub: `${gone} is no longer on the trade site.`, lines: [], leagues: leagues.map((l) => ({ id: l.id, name: l.text })), detail: "You can change it later in Settings.", fresh: true });

/** The uniques an unidentified item could be, when the player has to say which. */
export function guessesView(item) {
  if (item.identified || item.rarity !== "Unique") return [];
  const names = uniquesOn(item.base);
  return names.map((name) => ({ name, picture: pictureOf(item.base, name), on: name === item.guess }));
}

/**
 * How the price has moved: a point for each day, placed on a graph 100 wide and 56 high, with what to say when it is pointed at.
 * `start` is the height of the first price, and the last point is now.
 */
export function trendView(trend) {
  if (!trend) return null;
  const changes = trend.points.map((p) => p.change), lo = Math.min(...changes), hi = Math.max(...changes), days = trend.points[0].ago;
  const round = (n) => Math.round(n * 10) / 10, y = (c) => (hi === lo ? 28 : round(52 - ((c - lo) / (hi - lo)) * 48));
  const points = trend.points.map(({ ago, change }, i) => ({
    x: round(((days - ago) / days) * 100), y: y(change),
    when: ago === 0 ? (days === 1 ? "Since yesterday" : `Last ${days} days`) : ago === 1 ? "1 day ago" : `${ago} days ago`,
    text: ago === 0 ? "" : i === 0 ? "Starting price" : moved(change),
  }));
  return { points, start: points[0].y, total: moved(changes.at(-1)) };
}
function moved(change) {
  const size = Math.abs(change), by = size >= 10 ? Math.round(size) : Math.round(size * 10) / 10;
  return by === 0 ? "0%" : `${change > 0 ? "+" : "\u2212"}${by.toLocaleString("en-GB")}%`;
}
