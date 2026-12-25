import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TradeClient } from "../src/core/trade.js";
import { PriceChecker } from "../src/core/check.js";
import { Market } from "../src/core/market.js";
import { parseItem } from "../src/core/parse.js";
import { planSearch, toQuery } from "../src/core/plan.js";
import { resultView } from "../src/app/view.js";

const text = (n) => readFileSync(new URL(`./items/${n}.txt`, import.meta.url), "utf8");
const RULES = [[5, 10, 60], [15, 60, 300], [30, 300, 1800]];

/** Counts requests the way the trade site does, on arrival, and bans whoever goes over. */
function strictSite({ total = 40 } = {}) {
  let now = 5_000_000, lag = 0;
  const seen = {}, banned = {}, calls = { search: 0, fetch: 0, exchange: 0 };
  let bans = 0;
  const fetch = async (url) => {
    const kind = url.match(/trade2\/(\w+)/)[1];
    calls[kind]++;
    now += 40 + (lag = (lag * 7 + 131) % 400); // requests take uneven times to arrive
    const hits = (seen[kind] ??= []);
    hits.push(now);
    const states = RULES.map(([max, seconds, ban]) => {
      const used = hits.filter((t) => now - t < seconds * 1000).length;
      if (used > max) { banned[kind] = Math.max(banned[kind] ?? 0, now + ban * 1000); bans++; }
      return [used, seconds, Math.max(0, Math.ceil(((banned[kind] ?? 0) - now) / 1000))].join(":");
    });
    const over = banned[kind] > now;
    const headers = new Headers({ "x-rate-limit-rules": "Ip", "x-rate-limit-ip": RULES.map((r) => r.join(":")).join(","), "x-rate-limit-ip-state": states.join(","), ...(over && { "retry-after": String(Math.ceil((banned[kind] - now) / 1000)) }) });
    const data = kind === "search" ? { id: `q${calls.search}`, total, result: Array.from({ length: total }, (_, i) => `i${i}`) }
      : kind === "exchange" ? { id: "x", total: 1, result: { a: { listing: { account: { name: "a" }, offers: [{ exchange: { currency: "exalted", amount: 180 }, item: { amount: 1, stock: 1 } }] } } } }
      : { result: url.split("/fetch/")[1].split("?")[0].split(",").map((id) => ({ id, listing: { account: { name: id }, price: { amount: 1, currency: "divine" } }, item: {} })) };
    now += 100;
    return { status: over ? 429 : 200, ok: !over, headers, json: async () => (over ? { error: { message: "Rate limit exceeded" } } : data) };
  };
  return { fetch, calls, now: () => now, sleep: async (ms) => { now += ms; }, bans: () => bans, wait: (ms) => { now += ms; } };
}
const averages = async () => ({ at: 1, rates: { exalted: 1, divine: 170, chaos: 5 }, prices: new Map([["Chaos Orb", { each: 5, rough: false }]]) });
/** A bow that hits harder each time, so nothing is answered from memory. */
const rare = (i) => text("RareItem").replace("5-82 (lightning)", `5-${82 + i * 9} (lightning)`);

test("checking item after item never goes over the trade site's limits", async () => {
  for (const total of [40, 3, 0]) {
    const site = strictSite({ total }), checker = new PriceChecker(new TradeClient({ league: "L", ...site }), {}, averages);
    let priced = 0, told = 0;
    for (let i = 0; i < 40; i++) {
      try { await checker.checkText(rare(i)); priced++; } catch (e) { assert.equal(e.code, "rate_limited"); told++; }
      site.wait(4000);
    }
    assert.equal(site.bans(), 0, `${total} matches`);
    assert.ok(priced >= 5, `priced ${priced}, asked to wait ${told}, ${total} matches`);
  }
});
test("checks at the same moment share the limit", async () => {
  const site = strictSite(), client = new TradeClient({ league: "L", ...site });
  await Promise.allSettled(Array.from({ length: 12 }, (_, i) => client.find({ n: i })));
  assert.equal(site.bans(), 0);
  await Promise.all([1, 2, 3].map(() => client.exchange("divine", ["exalted"])));
  assert.equal(site.calls.exchange, 1);
});
test("only a thin search widens, listings are read once, and the rates cost no request", async () => {
  const site = strictSite({ total: 2 }), checker = new PriceChecker(new TradeClient({ league: "L", ...site }), {}, averages);
  await checker.checkText(rare(0));
  assert.deepEqual(site.calls, { search: 2, fetch: 1, exchange: 0 });
});
test("with exchange paused, currency and items still get a price from poe.ninja's averages", async () => {
  const site = strictSite(), client = new TradeClient({ league: "L", ...site });
  client.limits.exchange.blockedUntil = site.now() + 600_000;
  const checker = new PriceChecker(client, {}, averages);
  const chaos = await checker.checkText("Item Class: Stackable Currency\nRarity: Currency\nVaal Orb\n--------\nStack Size: 1/20\n").catch((e) => e);
  assert.equal(chaos.code, "rate_limited"); // not in the averages here
  assert.match(chaos.message, /^The trade site has paused your searches for a while\. Try again in 10 minutes\./);
  assert.ok((await checker.checkText(rare(0))).price.likely > 0);
  assert.equal(site.calls.exchange, 0);
  assert.equal(checker.divineRate().exalted, 170);
});

/** Refuses more lines than it has room for, as the real site does to visitors who aren't signed in. */
function smallSite(room) {
  const site = strictSite(), asked = [];
  const fetch = async (url, init) => {
    const body = init.body && JSON.parse(init.body);
    if (!url.includes("/search/")) return site.fetch(url, init);
    const lines = body.query.stats.reduce((n, s) => n + (s.type === "count" ? 1 : s.filters.length), 0) + Object.keys(body.query.filters?.equipment_filters?.filters ?? {}).length;
    asked.push(lines);
    const reply = await site.fetch(url, init);
    return lines <= room ? reply : { ...reply, ok: false, status: 400, json: async () => ({ error: { code: 2, message: "Query is too complex. Please reduce the amount of filters used. Logging in will increase this limit." } }) };
  };
  return { site: { ...site, fetch }, asked };
}
test("lines the trade site has no room for are left out, and it is only refused once", async () => {
  const { site, asked } = smallSite(3), checker = new PriceChecker(new TradeClient({ league: "L", ...site }), {}, averages);
  const all = (i) => { const plan = planSearch(parseItem(rare(i)), { mode: "exact" }); plan.filters.forEach((f) => (f.on = !!f.stat)); return plan; };
  const first = await checker.run(all(0), { auto: false });
  assert.ok(first.price.likely > 0);
  const refused = asked.length - 1, on = first.plan.filters.filter((f) => f.on).length;
  assert.ok(refused >= 1 && on >= 2);
  await checker.run(all(1), { auto: false });
  assert.ok(asked.length <= refused + 2);
  site.wait(60_000);
  const ticked = all(2), third = await checker.run(ticked, { auto: false, fit: false });
  assert.ok(third.price.likely > 0, "what the player ticked is cut down as well, instead of being handed back");
  const ons = (p) => p.filters.filter((f) => f.on);
  assert.ok(ons(third.plan).length < ons(ticked).length);
  assert.deepEqual([...third.plan.left, ...ons(third.plan).map((f) => f.label)].sort(), ons(ticked).map((f) => f.label).sort());
  assert.match(resultView({ item: parseItem(rare(2)), ...third }).note, /leaves out .+ Yours may be worth more/);
});
test("a base's quality stays in the search, however few mods the site has room for", async () => {
  const checker = new PriceChecker(new TradeClient({ league: "L", ...strictSite() }), {}, averages);
  checker.mostLines = 1;
  const base = { ...parseItem(text("NormalItem")), quality: 24, sockets: 2 }, { plan } = await checker.run(planSearch(base), { auto: false });
  assert.deepEqual(plan.filters.filter((f) => f.on).map((f) => f.id).sort(), ["ilvl", "quality", "sockets"]);
});
test("a good line outside the usual ones is searched, and nobody's favourites aren't", () => {
  const ticked = (text) => planSearch(parseItem(text)).filters.filter((f) => f.on).map((f) => f.label);
  assert.deepEqual(ticked(text("ArmourGloves")), ["+42% of Armour also applies to Elemental Damage", "+148 to maximum Life", "Armour"]);
  assert.ok(!ticked(text("BowThreeAugments")).some((l) => /Leech/.test(l)));
});
test("a search with too many matches that says nothing useful is narrowed once, and the card says so when that isn't enough", async () => {
  const totals = [501, 30], bodies = [];
  const site = strictSite(), fetch = async (url, init) => {
    const reply = await site.fetch(url, init);
    if (!url.includes("/search/")) return reply;
    bodies.push(JSON.parse(init.body));
    const total = totals.shift();
    return { ...reply, json: async () => ({ id: "q", total, result: Array.from({ length: Math.min(total, 100) }, (_, i) => `i${i}`) }) };
  };
  const checker = new PriceChecker(new TradeClient({ league: "L", ...site, fetch }), {}, averages);
  const bow = await checker.checkText(text("NewExplicitTypeDefinitions"));
  assert.equal(bow.price.total, 30);
  assert.equal(site.calls.fetch, 1, "only the listings that count are read");
  assert.deepEqual(bow.plan.notes, []);
  const lines = bodies.map((b) => b.query.stats.length + b.query.stats[0].filters.length);
  assert.ok(lines[1] > lines[0]);

  totals.push(5000, 2);
  site.wait(600_000);
  const vague = await checker.checkText(rare(1));
  assert.equal(vague.price.total, 5000);
  assert.equal(vague.price.confidence, "low");
  assert.ok(vague.plan.vague);
});
test("the limit the site doesn't name is kept to, and a pause from it stops every kind of request", async () => {
  // As in the trade log of 2026-12-22: 24 requests in 94 seconds brought a 10 minute pause, with nothing about limits in the reply.
  const site = strictSite({ total: 40 }), seen = []; let bans = 0;
  const fetch = async (url, init) => {
    seen.push(site.now());
    if (seen.filter((t) => site.now() - t < 300_000).length >= 24) bans++;
    return site.fetch(url, init);
  };
  const checker = new PriceChecker(new TradeClient({ league: "L", ...site, fetch }), {}, averages);
  let priced = 0;
  for (let i = 0; i < 60; i++) { await checker.checkText(rare(i)).then(() => priced++, (e) => assert.match(e.message, /^That's a lot of searches in a row/)); site.wait(6000); }
  assert.equal(bans, 0);
  assert.ok(priced >= 12, `priced ${priced}`);

  let t = 1e6, calls = 0;
  const client = new TradeClient({ league: "L", now: () => t, fetch: async () => { calls++; return { status: 429, ok: false, headers: new Headers({ "retry-after": "600" }), json: async () => ({}) }; } });
  await assert.rejects(client.read({ total: 1, url: "", ids: ["a"], query: "q" }), { message: "The trade site has paused your searches for a while. Try again in 10 minutes." });
  await assert.rejects(client.find({ n: 1 }), { code: "rate_limited" });
  await assert.rejects(client.leagues(), { code: "rate_limited" });
  assert.equal(calls, 1);
});
test("requests the site counts together are counted together, and others on the same connection are noticed", async () => {
  let t = 0, used = 1;
  const headers = () => new Headers({ "x-rate-limit-policy": "trade", "x-rate-limit-rules": "Ip", "x-rate-limit-ip": "30:300:600", "x-rate-limit-ip-state": `${used}:300:0` });
  const client = new TradeClient({ league: "L", now: () => t, sleep: async (ms) => { t += ms; }, fetch: async () => ({ status: 200, ok: true, headers: headers(), json: async () => ({ id: "q", total: 0, result: [] }) }) });
  await client.find({ n: 1 }); t += 5000; used = 2;
  await client.exchange("divine", ["exalted"]); t += 5000;
  assert.equal(client.limits.search, client.limits.exchange);
  assert.ok(client.limits.search.room() > 0.9);
  used = 24;
  await client.find({ n: 2 });
  await assert.rejects(client.find({ n: 3 }), { code: "rate_limited", message: /^(That's all the searches the trade site allows for now|That's a lot of searches in a row)/ });
  assert.ok(client.limits.search.crowded());
});
test("a search isn't spent when there is no room to read its listings", async () => {
  const site = strictSite(), client = new TradeClient({ league: "L", ...site }), checker = new PriceChecker(client, {}, averages);
  await checker.checkText(rare(0));
  while (client.total.wait(2) === 0) { client.total.record(); }
  assert.equal(client.total.wait(), 0, "one is left");
  await assert.rejects(checker.checkText(rare(1)), { code: "rate_limited", message: /^That's a lot of searches in a row/ });
  assert.equal(site.calls.search, 1);
  assert.ok((await checker.checkText(rare(0))).price.likely > 0, "the same item again costs nothing");
});
test("currency that poe.ninja lists costs no request, and one it barely sees traded is looked up", async () => {
  const site = strictSite(), prices = new Map([["Vaal Orb", { each: 3, rough: false }], ["Regal Orb", { each: 0.7, rough: true }]]);
  const checker = new PriceChecker(new TradeClient({ league: "L", ...site }), {}, async () => ({ at: 1, rates: { exalted: 1, divine: 170, chaos: 5 }, prices }));
  const orb = (name) => checker.checkText(`Item Class: Stackable Currency\nRarity: Currency\n${name}\n--------\nStack Size: 1/20\n`);
  assert.equal((await orb("Vaal Orb")).price.likely, 3);
  assert.deepEqual(site.calls, { search: 0, fetch: 0, exchange: 0 });
  await orb("Regal Orb");
  assert.equal(site.calls.exchange, 1);
});
test("the divine rate is what the game's exchange says, and the trade site's offers only stand in for it", async () => {
  const rateFrom = async (averages) => { const site = strictSite(), checker = new PriceChecker(new TradeClient({ league: "L", ...site }), {}, averages); await checker.getRates(); await checker.getRates(); return [checker.divineRate().exalted, site.calls.exchange]; };
  assert.deepEqual(await rateFrom(averages), [170, 0]); // the site here says 180
  assert.deepEqual(await rateFrom(async () => { throw new Error("offline"); }), [180, 2]); // divine and chaos, once each
});
test("sellers who ask for another currency still give a price", async () => {
  const market = new Market({ league: "L", now: () => 1 }, async () => ({ core: { primary: "divine", rates: { exalted: 300, chaos: 28 } }, items: [{ id: "regal", name: "Regal Orb" }], lines: [{ id: "regal", primaryValue: 0.0025 }] }));
  const headers = new Headers(), reply = (data) => ({ status: 200, ok: true, headers, json: async () => data });
  const fetch = async (url) => (url.includes("/search/") ? reply({ id: "q", total: 3, result: ["a", "b", "c"] }) : url.includes("/fetch/") ? reply({ result: ["a", "b", "c"].map((id) => ({ id, listing: { account: { name: id }, price: { amount: 1, currency: "regal" } }, item: {} })) }) : reply({ total: 0, result: {} }));
  let t = 0;
  const { price } = await new PriceChecker(new TradeClient({ league: "L", fetch, now: () => t, sleep: async (ms) => { t += ms; } }), {}, () => market.getBook()).checkText(text("UniqueItem"));
  assert.equal(price.likely, 0.75);
});
test("a pause says how long it lasts", async () => {
  const headers = new Headers({ "x-rate-limit-rules": "Ip", "x-rate-limit-ip": "5:10:60,30:300:600", "x-rate-limit-ip-state": "1:10:0,31:300:600", "retry-after": "600" });
  const client = new TradeClient({ league: "L", now: () => 1e6, fetch: async () => ({ status: 429, ok: false, headers, json: async () => ({}) }) });
  await assert.rejects(client.find({ n: 1 }), { message: "The trade site has paused your searches for a while. Try again in 10 minutes." });
});

test("a cheap unique that has been up for hours with instant buyout counts, as a unique's copies are alike", async () => {
  const belt = "Item Class: Belts\nRarity: Unique\nSolerai's Radiance\nPlate Belt\n--------\nItem Level: 79\n--------\n{ Unique Modifier }\n+40(30-50)% to Fire Resistance\n--------\nCorrupted";
  const hours = [120, 1, 24, 10, 1, 5, 0.1, 1, 11], divines = [3, 3, 5, 9, 10, 11, 20, 35, 40]; // as listed on 2026-12-22
  const likely = async (item, { cheapest = 120, fee = 1 } = {}) => {
    const site = strictSite({ total: 9 });
    const fetch = async (url) => {
      const r = await site.fetch(url);
      if (!url.includes("/fetch/")) return r;
      const data = await r.json();
      data.result.forEach((x) => {
        const i = Number(x.id.slice(1));
        x.listing = { ...x.listing, price: { amount: divines[i], currency: "divine" }, indexed: new Date(site.now() - (i ? hours[i] : cheapest) * 3600_000).toISOString(), ...(fee && { fee }) };
      });
      return { ...r, json: async () => data };
    };
    const { price } = await new PriceChecker(new TradeClient({ league: "L", ...site, fetch }), {}, averages).checkText(item, { mode: "exact" });
    return price.likely / 170;
  };
  assert.equal(await likely(belt), 5);
  assert.equal(await likely(belt, { cheapest: 1 }), 10); // new, so it may be bait
  assert.equal(await likely(belt, { fee: 0 }), 10); // in person, so the seller may just never answer
  assert.equal(await likely(text("RareItem")), 10); // no two rares are alike
});

test("a listing or a price page that can't be read costs only itself", async () => {
  const good = { id: "a", listing: { price: { amount: 5, currency: "exalted" }, account: { name: "Ash" }, indexed: "2026-12-01T00:00:00Z" }, item: { typeLine: "Ring", explicitMods: "not a list" } };
  const answers = { search: { id: "q", total: 4, result: ["a", "b", "c", "d"] }, fetch: { result: [good, null, { id: "b", listing: null }, { id: "c", listing: { price: { amount: null }, account: null } }] } };
  const site = new TradeClient({ league: "L", fetch: async (url) => ({ status: 200, ok: true, headers: new Headers(), json: async () => answers[url.includes("/fetch/") ? "fetch" : "search"] }), sleep: async () => {} });
  site.limits.search.rules = site.limits.fetch.rules = [{ max: 50, seconds: 1 }];
  const { listings } = await site.search({});
  assert.deepEqual(listings.map((l) => [l.seller, l.amount, l.item]), [["Ash", 5, null]]);

  const page = { core: { primary: "divine", rates: { exalted: 300 } }, lines: [null, { id: "x", primaryValue: 0.01, volumePrimaryValue: 9, sparkline: { data: "?" } }], items: [null, { id: "x", name: "Vaal Orb" }, { id: "y" }] };
  const market = new Market({ league: "L", now: () => 7.2e6 }, async (league, type) => (type === "Runes" ? "<html>" : page), async () => ({ markets: [null] }));
  assert.equal((await market.getBook()).prices.get("Vaal Orb").each, 3);
});

test("a search doesn't wait for newer rates, and older market prices stand in while new ones are fetched", async () => {
  let now = 1e9, open, sent = [];
  const site = async (url) => { sent.push(url.split("/")[5]); return { status: 200, ok: true, headers: new Headers(), json: async () => (url.includes("/exchange/") ? { result: {}, total: 0 } : { id: "q", total: 0, result: [] }) }; };
  const checker = new PriceChecker(new TradeClient({ league: "L", now: () => now, sleep: async (ms) => { now += ms; }, fetch: site }), {}, async () => { await new Promise((r) => { open = r; }); return averages(); });
  checker.rates = { league: "L", at: { divine: 1 }, asked: { divine: 1, chaos: 1 }, values: { exalted: 1, divine: 170, chaos: 5 } };
  const running = checker.checkText(text("RareItem"));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent[0], "search");
  open(); await running;
  assert.ok(!sent.includes("exchange"));

  let pages = 0;
  const market = new Market({ league: "L", now: () => now }, async () => { pages++; return { core: { primary: "divine", rates: { exalted: 300 } }, lines: [], items: [] }; });
  const first = await market.recentBook(), asked = pages;
  now += 40 * 60_000;
  assert.equal(await market.recentBook(), first); assert.ok(pages > asked, "newer ones are on their way");
  await market.getBook(); assert.notEqual(await market.recentBook(), first);
  now += 61 * 60_000;
  const old = market.book; assert.notEqual(await market.recentBook(), old);
});

test("four mods on a ring are searched with four filters, whatever kind each of them is", () => {
  const { stats } = toQuery(planSearch(parseItem(`Item Class: Rings
Rarity: Rare
Viper Turn
Amethyst Ring
--------
Item Level: 81
--------
{ Implicit Modifier }
+11(7-13)% to Chaos Resistance
--------
{ Prefix Modifier "Frigid" (Tier: 2) }
Adds 18(16-19) to 30(27-32) Cold damage to Attacks
{ Fractured Prefix Modifier "Buzzing" (Tier: 3) }
Adds 2(1-3) to 46(40-52) Lightning damage to Attacks (fractured)
{ Prefix Modifier "Smiting" (Tier: 1) }
40(35-40)% increased Lightning Damage
{ Desecrated Suffix Modifier "of Legerdemain" (Tier: 1) }
20(17-20)% increased Cast Speed (desecrated)`))).query;
  assert.equal(stats.length, 1);
  assert.deepEqual(stats[0].filters.map((f) => [f.id.split(".")[0], f.value.min]), [["explicit", 20], ["explicit", 40], ["explicit", 24], ["explicit", 24]]);
});
