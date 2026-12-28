import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parseItem, isItemText } from "../src/core/parse.js";
import { modeFor, planSearch, toQuery, ease, loosen } from "../src/core/plan.js";
import { RateLimiter } from "../src/core/limiter.js";
import { TradeClient } from "../src/core/trade.js";
import { PriceChecker } from "../src/core/check.js";
import { estimate, formatPrice } from "../src/core/estimate.js";

const sample = (n) => readFileSync(new URL(`./items/${n}.txt`, import.meta.url), "utf8");
const on = (plan) => plan.filters.filter((f) => f.on && f.block !== "empty").map((f) => f.label);
const plan = (n) => planSearch(parseItem(sample(n)));

test("every sample item parses and produces a plan", () => {
  for (const f of readdirSync(new URL("./items", import.meta.url))) {
    const item = parseItem(sample(f.replace(".txt", "")));
    assert.ok(item.name && item.base, f);
    assert.ok(planSearch(item), f);
  }
});
test("rejects text that is not an item", () => {
  assert.equal(isItemText("hunter2"), false);
  assert.throws(() => parseItem("hunter2"));
});
test("reads name, base, level and damage", () => {
  const i = parseItem(sample("BowThreeAugments"));
  assert.deepEqual([i.name, i.base, i.itemLevel, i.sockets, i.corrupted], ["Oblivion Branch", "Obliterator Bow", 80, 3, true]);
  assert.equal(i.props.pdps, 522);
});
test("finds the base inside a magic name", () => assert.equal(parseItem(sample("MagicItem")).base, "Temple Maul"));
test("tells local armour from global armour", () => {
  const m = parseItem(sample("ArmourHighValueRareItem")).mods.find((x) => x.text === "+70 to Armour");
  assert.deepEqual(m.ids.explicit, ["explicit.stat_3484657501"]);
});
test("plain Ctrl+C text finds the same stats as the detailed form", () => {
  const detailed = sample("TwoImplicitItem");
  const plain = detailed.replace(/^\{.*\}\n/gm, "").replace(/\([\d.]+-[\d.]+\)/g, "");
  const refs = (t) => parseItem(t).mods.map((m) => [m.ref, m.value]);
  assert.deepEqual(refs(plain), refs(detailed));
});
test("Windows line endings make no difference", () => {
  assert.equal(parseItem(sample("RareItem").replace(/\n/g, "\r\n")).mods.length, parseItem(sample("RareItem")).mods.length);
});
test("picks the lines that carry the price", () => {
  assert.deepEqual(on(plan("BowThreeAugments")), ["Physical DPS", "Critical Hit Chance"]);
  assert.deepEqual(on(plan("NewExplicitTypeDefinitions")), ["+3 to Level of all Spell Skills", "29% increased Spell Damage", "+30 to Spirit", "+37% to Cold Resistance"]);
  assert.equal(plan("NewExplicitTypeDefinitions").filters[0].min, 3);
});
test("life, attributes and resistances are searched as themselves", () => {
  const life = JSON.stringify(toQuery(plan("ArmourGloves"))); // these have 148 life and 26 Strength, which gives life too
  assert.match(life, /"explicit\.stat_3299347043","value":{"min":148}/); assert.doesNotMatch(life, /pseudo/);
  const ring = (lines) => planSearch(parseItem(`Item Class: Rings\nRarity: Rare\nA\nRuby Ring\n--------\nItem Level: 80\n--------\n${lines}`));
  const mod = (tier, text) => `{ Suffix Modifier "x" (Tier: ${tier}) }\n${text}\n`;
  const three = ring(mod(1, "+45(41-45)% to Fire Resistance") + mod(2, "+38(36-40)% to Cold Resistance") + mod(7, "+8(6-10)% to Lightning Resistance"));
  assert.deepEqual(on(three), ["+45% to Fire Resistance", "+38% to Cold Resistance"], "a weak one isn't worth narrowing the search for");
  const ids = (p) => toQuery(p).query.stats.flatMap((s) => s.filters.map((f) => f.id)).filter((id) => !id.includes("empty"));
  assert.deepEqual(ids(three), ["pseudo.pseudo_total_fire_resistance", "pseudo.pseudo_total_cold_resistance"]);
  const both = ids(ring(`{ Implicit Modifier }\n+30(20-30)% to Fire Resistance\n--------\n${mod(1, "+45(41-45)% to Fire Resistance")}`));
  assert.ok(both.length && both.every((id) => !id.startsWith("pseudo")), "the site's total would be 75");
});
test("a unique is searched by name and by the rolls that are good for it", () => {
  const p = plan("UniqueItem");
  assert.deepEqual([p.name, p.type, p.filters.filter((f) => f.on).map((f) => [f.label, f.min])], ["The Eternal Spark", "Crystal Focus", [["+26% to Lightning Resistance", 26]]]);
  const belt = (ignite, light) => planSearch(parseItem(`Item Class: Belts\nRarity: Unique\nSolerai's Radiance\nPlate Belt\n--------\nItem Level: 79\n--------\n{ Unique Modifier }\n+40(30-50)% to Fire Resistance\n{ Unique Modifier }\n${light}(10-20)% increased Light Radius\n{ Unique Modifier }\nIgnites you inflict on Blinded targets deal Damage ${ignite}(80-100)% faster\n--------\nCorrupted`));
  assert.deepEqual(belt(94, 20).filters.filter((f) => f.on).map((f) => [f.value, f.min]), [[20, 20], [94, 94]], "at the roll itself");
  const plain = belt(84, 12);
  assert.equal(on(plain).length, 0);
  assert.match(plain.notes[0], /ordinary one/);
});
test("a mod is matched whether it is natural, fractured, desecrated or crafted", () => {
  const all = plan("NewExplicitTypeDefinitions");
  for (const f of all.filters) f.on = f.block === "mods";
  const { query } = toQuery(all);
  assert.equal(query.stats.length, 1, "the site's explicit search covers them all, and naming each kind makes a search too heavy");
  assert.ok(query.stats[0].filters.length && query.stats[0].filters.every((f) => /^(explicit|pseudo)\./.test(f.id)));
});
test("reduced penalties search the right direction", () => {
  const f = plan("ArmourHighValueRareItem").filters.find((x) => /Bleeding/.test(x.label));
  assert.equal(f.max, -48); assert.equal(f.loose.max, -43); assert.equal(f.min, undefined);
});
test("a thin search goes to the bottom of each mod's own tier, then to the margin", () => {
  const mins = (p) => p && Object.fromEntries(p.filters.filter((f) => f.on).map((f) => [/Life/.test(f.label) ? "life" : f.id === "ar" ? "armour" : "elemental", f.min]));
  const p = plan("ArmourGloves"), tier = ease(p), margin = ease(tier);
  assert.deepEqual([p, tier, margin].map(mins), [{ elemental: 42, life: 148, armour: 518 }, { elemental: 39, life: 145, armour: 492 }, { elemental: 37, life: 133, armour: 466 }]);
  assert.equal(ease(margin), null);
  assert.equal(ease(planSearch(parseItem(sample("ArmourGloves")), { mode: "exact" })), null);
});
test("loosening widens first, then drops the weakest filter, then stops", () => {
  let p = plan("NewExplicitTypeDefinitions");
  const mins = p.filters.map((f) => f.min);
  p = loosen(p); assert.ok(p.filters[1].min < mins[1]); assert.equal(on(p).length, 4);
  p = loosen(p); assert.equal(on(p).length, 3);
  p = loosen(loosen(p)); assert.equal(on(p).length, 1);
  assert.equal(loosen(p), null);
});

test("estimate ignores bait and repeat sellers", () => {
  const l = (seller, amount, currency = "exalted") => ({ seller, amount, currency });
  const e = estimate([l("bait", 1), l("a", 40), l("a", 41), l("b", 42), l("c", 45), l("d", 50), l("e", 0.5, "divine")], { exalted: 1, divine: 100 });
  assert.equal(e.ignored, 1); assert.equal(e.low, 40); assert.equal(e.likely, 45); assert.equal(e.confidence, "high");
});
test("estimate admits when it has nothing", () => assert.equal(estimate([], { exalted: 1 }).confidence, "none"));
test("prices read naturally", () => {
  assert.deepEqual(formatPrice(350, { divine: 100 }), { amount: "3.5", currency: "divine" });
  assert.deepEqual(formatPrice(12.3, { divine: 100 }), { amount: "12.5", currency: "exalted" });
});

const headers = (o = {}) => new Headers({ "x-rate-limit-rules": "Ip", "x-rate-limit-ip": "5:10:60,15:60:300", "x-rate-limit-ip-state": "1:10:0,1:60:0", ...o });
test("limiter learns the rules and stays one request short of them", () => {
  let t = 1_000_000;
  const l = new RateLimiter(() => t);
  l.record(); assert.ok(l.wait() > 0);
  l.update(200, headers()); assert.equal(l.wait(), 0);
  for (let i = 0; i < 3; i++) l.record();
  assert.equal(l.wait(), 12_000); t += 12_000; assert.equal(l.wait(), 0);
});
test("limiter counts requests made elsewhere and honours Retry-After", () => {
  let t = 1_000_000;
  const l = new RateLimiter(() => t);
  l.update(200, headers({ "x-rate-limit-ip-state": "5:10:0,5:60:0" })); assert.ok(l.wait() > 0);
  l.update(429, headers({ "retry-after": "90" })); t += 91_000; assert.ok(l.wait() > 0); t += 1_001; assert.equal(l.wait(), 0);
});
test("older requests from elsewhere don't hold up the next one", () => {
  const l = new RateLimiter(() => 1_000_000), rules = { "x-rate-limit-ip": "5:10:60,15:60:300,30:300:1800" };
  l.record(); l.update(200, headers({ ...rules, "x-rate-limit-ip-state": "1:10:0,1:60:0,20:300:0" }));
  assert.equal(l.wait(), 0);
  assert.ok(l.room() < 0.35);
  assert.equal(l.rules.at(-1).seconds, 300);
});
test("a restart doesn't forget a limit", () => {
  let t = 1_000_000;
  const l = new RateLimiter(() => t);
  assert.equal(l.save(), null);
  l.record(); l.update(429, headers({ "retry-after": "600" }));
  const saved = JSON.parse(JSON.stringify(l.save()));
  t += 100_000;
  assert.equal(new RateLimiter(() => t, saved).wait(), 502_000);
  for (const bad of [{}, { rules: [] }, { rules: [{ max: 1, seconds: 1 }], sent: ["x"] }, "x", null]) assert.equal(new RateLimiter(() => t, bad).wait(), 0);
});

// A stand-in trade site. Replies follow the shapes Exiled Exchange 2 reads today.
function fakeSite({ totals = [40], status = 200 } = {}) {
  const calls = [];
  let searches = 0, now = 5_000_000;
  const fetch = async (url, init) => {
    const body = init.body && JSON.parse(init.body);
    calls.push({ url, body });
    const reply = (data) => ({ status, ok: status < 400, headers: headers(status === 429 ? { "retry-after": "30" } : {}), json: async () => data });
    if (url.includes("/exchange/")) {
      const each = body.query.want[0] === "divine" ? 200 : 2;
      return reply({ id: "x", total: 3, result: Object.fromEntries([1, 2, 3].map((i) => [i, { listing: { account: { name: `s${i}` }, offers: [{ exchange: { currency: "exalted", amount: each * 10 }, item: { amount: 10, stock: 50 } }] } }])) });
    }
    if (url.includes("/search/")) {
      const total = totals[Math.min(searches++, totals.length - 1)];
      return reply({ id: "q1", total, result: Array.from({ length: Math.min(total, 100) }, (_, i) => `id${i}`) });
    }
    const ids = url.split("/fetch/")[1].split("?")[0].split(",");
    return reply({ result: ids.map((id, i) => ({ id, listing: { indexed: "2026-12-22T00:00:00Z", account: { name: id }, price: { amount: 1 + i * 0.1, currency: "divine" } }, item: { ilvl: 80 } })) });
  };
  const client = new TradeClient({ league: "Conquerors of Wraeclast", fetch: (...a) => site.down ? Promise.reject(new Error("down")) : fetch(...a), now: () => now, sleep: async (ms) => { now += ms; } });
  const site = { calls, checker: new PriceChecker(client), down: false, later: (ms) => { now += ms; } };
  return site;
}
test("item text in, price out", async () => {
  const { calls, checker } = fakeSite();
  const r = await checker.checkText(sample("NewExplicitTypeDefinitions"));
  assert.deepEqual(r.price.likelyText, { amount: "1.2", currency: "divine" });
  assert.equal(r.price.confidence, "high");
  assert.match(r.url, /trade2\/search\/poe2\/Conquerors%20of%20Wraeclast\/q1$/);
  assert.equal(calls.filter((c) => c.url.includes("/search/")).length, 1);
});
test("too few matches lowers the search to the bottom of each tier first, and no further than it has to", async () => {
  const { calls, checker } = fakeSite({ totals: [1, 30] });
  const r = await checker.checkText(sample("NewExplicitTypeDefinitions"));
  assert.equal(calls.filter((c) => c.url.includes("/search/")).length, 2);
  assert.equal(r.plan.eased, "tier"); assert.equal(r.plan.loosened, undefined);
});
test("when nothing matches even then, only the strongest lines are kept", async () => {
  const { calls, checker } = fakeSite({ totals: [0, 0, 12] });
  const r = await checker.checkText(sample("NewExplicitTypeDefinitions"));
  assert.equal(calls.filter((c) => c.url.includes("/search/")).length, 3);
  assert.deepEqual([r.price.total, r.plan.filters.filter((f) => f.on).length], [12, 2]);
});
test("being told to slow down is reported, not retried", async () => {
  const { calls, checker } = fakeSite({ status: 429 });
  await assert.rejects(checker.checkText(sample("RareItem")), (e) => e.code === "rate_limited" && e.retryMs > 0);
  assert.equal(calls.length, 1);
});
test("the divine rate refreshes after half an hour and survives a failed refresh", async () => {
  const site = fakeSite();
  const asked = () => site.calls.filter((c) => c.body?.query.want?.[0] === "divine").length;
  assert.equal(site.checker.divineRate(), null);
  await site.checker.getRates();
  const first = site.checker.divineRate();
  assert.equal(first.exalted, 200);
  site.later(28 * 60_000); await site.checker.getRates(); assert.equal(asked(), 1);
  site.later(3 * 60_000); site.down = true;
  assert.equal((await site.checker.getRates()).divine, 200); assert.deepEqual(site.checker.divineRate(), first);
  site.down = false; await site.checker.getRates();
  assert.equal(asked(), 2); assert.ok(site.checker.divineRate().at > first.at);
  site.checker.client.league = "Standard"; assert.equal(site.checker.divineRate(), null);
});

test("a top tier roll outranks a weak roll of a usually dearer mod", () => {
  const mod = (ref, tier, id) => ({ ref, text: ref.replace("#", "20"), type: "explicit", value: 20, range: null, tier, head: { tier }, marks: [], better: 1, ids: { explicit: [id] } });
  const ring = (spellTier, rarityTier) => ({
    group: "jewellery", category: "accessory.ring", rarity: "Rare", name: "x", base: "Gold Ring", identified: true, props: {}, unknown: [], affixes: { prefix: 1, suffix: 1 },
    mods: [mod("#% increased Spell Damage", spellTier, "a"), mod("#% increased Rarity of Items found", rarityTier, "b")],
  });
  const first = (...tiers) => planSearch(ring(...tiers)).filters[0].stat[0];
  assert.equal(first(5, 1), "b");
  assert.equal(first(1, 1), "a");
});

test("waystones search by what they have a lot of, then by drop chance and modifier count", () => {
  const p = plan("Map8Mod");
  assert.deepEqual(on(p), ["Pack Size", "Waystone Drop Chance", "Modifiers"]);
  const { query } = toQuery(p);
  assert.deepEqual(query.filters.map_filters.filters, { map_packsize: { min: 29 }, map_bonus: { min: 100 } });
  assert.deepEqual(query.stats[0].filters, [{ id: "pseudo.pseudo_number_of_affix_mods", value: { min: 8 } }]);
  assert.equal(query.filters.misc_filters.filters.corrupted, undefined);
  assert.equal(on(plan("RareMap"))[0], "Item Rarity");
});
test("a waystone with a lot of monster rarity is searched for that, and it goes last when few match", () => {
  const p = planSearch(parseItem(sample("RareMap").replace("Monster Rarity: +23%", "Monster Rarity: +60%").replace("Item Rarity: +52%", "Item Rarity: +12%")));
  assert.deepEqual(toQuery(p).query.filters.map_filters.filters, { map_rare_monsters: { min: 60 }, map_bonus: { min: 95 } });
  let last = p;
  for (let next = p; next; next = loosen(next)) last = next;
  assert.deepEqual(on(last), ["Monster Rarity"]);
});
test("every number of a waystone can be ticked", () => {
  const p = plan("RareMapFakeAllProps");
  for (const f of p.filters) f.on = !f.stat;
  assert.deepEqual(toQuery(p).query.filters.map_filters.filters, { map_iir: { min: 17 }, map_packsize: { min: 20 }, map_rare_monsters: { min: 32 }, map_magic_monsters: { min: 45 }, map_bonus: { min: 90 } });
  const q = plan("RareMap");
  assert.equal(q.filters.find((f) => f.id === "revives").value, 2);
});
test("a waystone or tablet that can still be changed is only compared with others that can", () => {
  const text = sample("RareMap").replace("Rarity: Rare\nTwisted Vector", "Rarity: Magic");
  assert.equal(planSearch(parseItem(text)).flags.corrupted, false);
});
test("tablets search by their own mechanic first, then by what any tablet can have, and always by the uses left", () => {
  const p = plan("TwoLineOneImplicitItem");
  assert.deepEqual(on(p), ["6% increased Stack size of Simulacrum Splinters found in Map", "Delirium Encounters in Map are 5% more likely to spawn Unique Bosses", "7% increased Pack Size in Map", "Adds a Mirror of Delirium to a Map, 17 uses remaining"]);
  assert.deepEqual(toQuery(p).query.stats[0].filters.at(-1), { id: "pseudo.pseudo_number_of_uses_remaining", value: { min: 17 } });
  let last = p;
  for (let next = p; next; next = loosen(next)) last = next;
  assert.ok(on(last).some((l) => l.includes("uses remaining")));
});
test("an enchant counts only once the item can't be changed, on top of the four", () => {
  const item = parseItem(sample("NewExplicitTypeDefinitions"));
  const enchants = (o) => planSearch({ ...item, ...o }).filters.filter((f) => f.on && f.id.startsWith("enchant:")).length;
  assert.equal(enchants({ corrupted: false }), 0);
  assert.equal(enchants({ corrupted: true }), 1);
  assert.equal(on(planSearch({ ...item, corrupted: true })).length, 5);
});
test("exceptional bases search by quality and sockets", () => {
  const text = sample("NormalItem").replace(/(Rarity: Normal\n)(?:Superior )?/, "$1Exceptional ");
  const item = { ...parseItem(text), quality: 25, sockets: 3 };
  assert.deepEqual(on(planSearch(item)).filter((l) => !/Item level/.test(l)).sort(), ["Augment sockets", "Quality"]);
  assert.deepEqual(on(planSearch({ ...item, quality: 20, sockets: 1 })), ["Item level"], "anyone can bring a base to that");
  let plan = planSearch({ ...item, quality: 23 });
  for (let next; (next = loosen(plan)); plan = next) assert.ok(next.filters.some((f) => f.on && f.id === "quality" && f.min > 20));
});

test("a line knows every tier it could have rolled on that base", async () => {
  const { rollsOf } = await import("../src/core/ranges.js");
  const item = parseItem(sample("BowThreeAugments")), speed = item.mods.find((m) => m.ref.includes("Attack Speed") && m.tier === 2);
  const { tiers, own } = rollsOf(item, speed);
  assert.deepEqual(own, [14, 16]);
  assert.deepEqual(tiers.slice(0, 2).map((t) => [t.tier, t.min, t.max, t.yours]), [[1, 17, 19, false], [2, 14, 16, true]]); // bows stop at 19%, other weapons don't
});
test("the tier worked out from the data matches the one the game writes", async () => {
  const { rollsOf } = await import("../src/core/ranges.js");
  for (const name of ["FracturedItem", "SpectreIncSpirit", "TwoImplicitItem", "WandRareItem"]) {
    const item = parseItem(sample(name));
    for (const m of item.mods) {
      const mine = rollsOf(item, m)?.tiers.find((t) => t.yours);
      if (mine && m.tier) assert.equal(mine.tier, m.tier, m.text);
    }
  }
});

const jewel = (rarity, base) => parseItem(`Item Class: Jewels\nRarity: ${rarity}\n${base}\n--------\nItem Level: 80\n--------\nUnidentified\n`);
test("unidentified jewels are priced against unidentified ones, whatever their item level", () => {
  const { query } = toQuery(planSearch(jewel("Rare", "Emerald")));
  assert.equal(query.type, "Emerald");
  assert.deepEqual(query.filters.type_filters.filters, { rarity: { option: "rare" } });
  assert.deepEqual(query.filters.misc_filters.filters.identified, { option: "false" });
});
test("an unidentified unique falls back to identified ones only when none are sold unidentified", () => {
  const p = planSearch({ ...jewel("Unique", "Time-Lost Diamond"), guess: "Against the Darkness" });
  assert.equal(loosen(p, 3), null);
  const wider = loosen(p, 0);
  assert.equal(toQuery(wider).query.filters.misc_filters.filters.identified, undefined);
  assert.match(wider.notes[0], /identified ones/);
});
test("the unidentified tier counts from tier 5", () => {
  const tier = (n) => toQuery(planSearch(parseItem(sample("UnidentifiedTier").replace("Tier 4", `Tier ${n}`)))).query.filters.misc_filters.filters.unidentified_tier;
  assert.equal(tier(4), undefined);
  assert.deepEqual(tier(5), { min: 5 });
});

test("Quick Price starts at the rolls themselves, and the margin says how far it and Broad may go", () => {
  const min = (options) => planSearch(parseItem(sample("NewExplicitTypeDefinitions")), options).filters.find((f) => /Spell Damage/.test(f.label)).min;
  assert.deepEqual([0.05, 0.1, 0.2].map((tolerance) => [min({ tolerance }), min({ mode: "broad", tolerance })]), [[29, 27], [29, 26], [29, 23]]);
  assert.equal(min({ mode: "exact", tolerance: 0.05 }), min({ mode: "exact", tolerance: 0.2 }));
});

test("each kind of item opens on the search that suits it", () => {
  const mode = (name, change = (t) => t) => modeFor(parseItem(change(sample(name))));
  assert.equal(mode("ArmourGloves"), "quick");
  assert.equal(mode("UniqueItem"), "exact");
  assert.equal(mode("CharmQuality"), "exact");
  assert.equal(mode("ArmourGloves", (t) => `${t}\n--------\nMirrored`), "exact");
  assert.equal(mode("Map8Mod"), "quick");
  assert.equal(mode("HighDamageRareItem"), "quick");
  assert.equal(mode("HighDamageRareItem", (t) => `${t}\n--------\nCorrupted`), "quick");
});

test("a unique on Exact asks once for less when nobody sells one like it", () => {
  const exact = planSearch(parseItem(sample("UniqueItem")), { mode: "exact" }), on = (p) => p.filters.filter((f) => f.on).map((f) => [f.label, f.min]);
  assert.deepEqual(on(exact), [["+26% to Lightning Resistance", 26], ["56% increased Energy Shield", 56]]);
  const next = ease(exact);
  assert.deepEqual(on(next).map(([l]) => l), ["+26% to Lightning Resistance"]);
  assert.ok(on(next)[0][1] < 26);
  assert.equal(ease(next), null);
});

test("everything the game's exchange trades is priced from it, uncut and lineage gems included, without a search", async () => {
  const gem = parseItem(sample("UncutSpiritGem")), plan = planSearch(gem), asked = [];
  assert.deepEqual([plan.kind, plan.title, plan.search.kind], ["exchange", "Uncut Spirit Gem (Level 16)", "search"]);
  const lineage = (more = "") => planSearch(parseItem(`Item Class: Support Gems\nRarity: Gem\nAhn's Citadel\n--------\nSupport, Lineage${more}`)).kind;
  assert.deepEqual([lineage(), lineage("\n--------\nCorrupted")], ["exchange", "search"]);
  assert.equal(planSearch(parseItem(sample("MetaSkillGem"))).kind, "search");
  const fetch = async (url) => { asked.push(url); return { status: 200, ok: true, headers: new Headers(), json: async () => ({ id: "x", total: 0, result: url.includes("/exchange/") ? {} : [] }) }; };
  const priced = async (prices) => (await new PriceChecker(new TradeClient({ league: "L", fetch }), {}, async () => ({ at: 1, rates: { divine: 280, chaos: 10 }, prices })).run(plan));
  assert.equal((await priced(new Map([["Uncut Spirit Gem (Level 16)", { each: 31, rough: true }]]))).price.likely, 31);
  assert.ok(!asked.some((u) => u.includes("/search/")));
  assert.equal((await priced(new Map())).plan.kind, "search"); // nobody knows it, so it is searched for after all
  assert.ok(asked.some((u) => u.includes("/search/")));
});

test("a cheap listing is only skipped as bait if nobody has had hours to buy it", () => {
  const dagger = [2, 3, 5, 10, 10, 25, 25].map((amount, i) => ({ amount, currency: "chaos", seller: `s${i}` })), rates = { chaos: 11.3 };
  assert.equal(Math.round(estimate(dagger, rates).likely), 113);
  assert.equal(estimate(dagger.map((l) => ({ ...l, proven: true })), rates).likely, 56.5);
});
