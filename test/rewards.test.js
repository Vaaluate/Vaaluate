import { readHour } from "../src/core/exchange.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readBest, readReward, readPanel } from "../src/core/rewards.js";
import { Market, gemQuery } from "../src/core/market.js";
import { rewardTags } from "../src/app/view.js";

const words = (text, right, y) => { // seven pixels a letter, ending at `right`
  let x = right - text.length * 7;
  return text.split(" ").map((t) => { const w = { text: t, x, y, w: t.length * 7, h: 14 }; x += (t.length + 1) * 7; return w; });
};
const read = (t) => { const r = readReward(t); return r && [r.count, r.name, r.level]; };

test("reads names and amounts the way Windows misreads them", () => {
  assert.deepEqual(read("IX Sovereign Alloy"), [1, "Sovereign Alloy", null]);
  assert.deepEqual(read("IOX Divine Orb"), [10, "Divine Orb", null]);
  assert.deepEqual(read("3x Perfect Orb of Transnnutation"), [3, "Perfect Orb of Transmutation", null]);
  assert.deepEqual(read("Skill Level 20: Triskelion Cascade"), [1, "Triskelion Cascade", 20]);
  assert.deepEqual(read("Support: Healing Runes"), [1, "Healing Runes", null]);
  assert.deepEqual(read("Unique Two Hand Mace"), [1, "Unique Two Hand Mace", null]);
});
test("an amount it can't read is left open, and a level is never swapped for a near one", () => {
  assert.deepEqual(read("'x Regal Orb"), [null, "Regal Orb", null]);
  assert.deepEqual(read("DIX Divine Orb"), [null, "Divine Orb", null]);
  assert.deepEqual(read("1x Thaumaturgic Flux (Level 19)"), [1, "Thaumaturgic Flux (Level 19)", null]);
  assert.equal(read("1x Uncut Skill Gem (Level 99)"), null);
  assert.equal(read("Undiscovered"), null);
});
test("a long name doesn't swallow its number", () => {
  assert.deepEqual(read("IX Warding Rune of Disintegration"), [1, "Warding Rune of Disintegration", null]);
  assert.deepEqual(read("lx Farrul's Rune of the Hunt"), [1, "Farrul's Rune of the Hunt", null]);
});
test("an amount the game never gives is a misread one", () => {
  for (const misread of ["8x", "11x", "|1x", "IIX", "IOx", "DIX", "-LIX", "'x"]) assert.deepEqual(read(`${misread} Hedgewitch Assandra's Rune of Wisdom`), [1, "Hedgewitch Assandra's Rune of Wisdom", null], misread);
  assert.deepEqual(["8x Divine Orb", "11x Chaos Orb", "10x Divine Orb", "3x Perfect Exalted Orb", "2x Perfect Exalted Orb", "6x Armourer's Scrap", "7x Perfect Regal Orb"].map((t) => read(t)[0]), [null, null, 10, 3, null, 6, 3]);
  const [a, b] = ["1x Divine Orb", "3x Divine Orb"].map((t) => words(t, 410, 50));
  assert.equal(readBest([a, b])[0].count, null, "two readings that disagree");
  assert.deepEqual(readPanel([...words("2x Divine Orb", 400, 50), ...words("1x", 230, 100), ...words("Rune of the Hunt", 400, 100)]).map((r) => r.name), ["Divine Orb"], "a word lost from a name that only comes in ones");
});
test("of two readings of the picture, the one with more of the amounts counts", () => {
  const poor = [...words("DIX Divine Orb", 410, 50), ...words("2x Chaos Orb", 410, 90)], good = [...words("10x Divine Orb", 410, 50), ...words("2x Chaos Orb", 410, 90)];
  for (const both of [[poor, good], [good, poor], [[], good], [good, []]]) assert.deepEqual(readBest(both).map((r) => r.count), [10, 2]);
  assert.deepEqual(readBest([[], []]), []);
});
test("a gem's name can be badly misread, but never taken for another, and one that can't be read is still listed", () => {
  assert.deepEqual(read("Skill RP 20: Ea) March"), [1, "Eternal March", 20]);
  assert.deepEqual(read("Skill Level 2O: Etemal Mach"), [1, "Eternal March", 20]);
  assert.deepEqual([read("Skill Level 20: Fire Storm"), read("Skill Leve: Skyfall")], [[1, "", null], [1, "", null]]);
  const panel = readPanel([...words("Skill: Skyfall", 410, 50), ...words("Skill Level 20: Eeehs arch", 410, 90)]);
  assert.deepEqual(rewardTags(panel.map((r) => ({ ...r, price: r.kind === "unread" ? { none: "unread" } : undefined })), {}).map((t) => t.note), ["Checking", "Can't read"]);
  assert.deepEqual(readPanel(words("Grants Skill: Level 11 Chaos Bolt", 410, 50)), [], "an item in the stash");
});
test("a tooltip beside a row and loot on the ground are left out", () => {
  const rows = readPanel([
    ...words("Runeshape Combinations", 280, 80), ...words("1x Aldur's Legacy", 410, 135), ...words("1x Olroth's Boon", 410, 394),
    ...words("SUCCEED, THE KNIGHTS OF THE SUN", 860, 394), ...words("3x Chaos Orb", 900, 500),
  ]);
  assert.deepEqual(rows.map((r) => r.name), ["Aldur's Legacy", "Olroth's Boon"]);
  assert.deepEqual(readPanel(words("Undiscovered", 410, 500)), []);
});
test("nothing is priced unless the rune window is the one that is open", () => {
  const names = (...lines) => readPanel(lines.flatMap(([t, y]) => words(t, 400, y))).map((r) => r.name);
  assert.deepEqual(names(["Arcanist's Etcher", 50], ["Stack Size: 72/20", 80]), [], "hovering an item in the stash");
  assert.deepEqual(names(["Chaos Orb", 50], ["Divine Orb", 90], ["Regal Orb", 130]), [], "a list of names");
  assert.deepEqual(names(["1x Divine Orb", 50]), ["Divine Orb"], "a list of one, and the title can't be read");
  assert.deepEqual(names(["Runeshap iret", 10], ["Divine Orb", 50]), ["Divine Orb"], "a title that is half read");
  assert.deepEqual(names(["DIX Farrul's Rune of Grace", 50], ["Farrul's Rune of the Hunt", 90]), ["Farrul's Rune of Grace", "Farrul's Rune of the Hunt"]);
  assert.deepEqual(names(["Runeshape Cornbinations", 10], ["Chaos Orb", 50]), ["Chaos Orb"], "the title settles it");
  assert.deepEqual(names(["3x Chaos Orb", 50], ["Skill Level 20: Triskelion Cascade", 90], ["Regal Orb", 130]), ["Chaos Orb", "Triskelion Cascade", "Regal Orb"], "so do two rows, for a box without the title");
});
test("a word lost from the middle of a name drops the row instead of pricing a cheaper orb", () => {
  const rows = readPanel([...words("2x Divine Orb", 400, 50), ...words("3x", 230, 100), ...words("Orb of Augmentation", 400, 100), ...words("1x Chaos Orb", 400, 150)]);
  assert.deepEqual(rows.map((r) => r.name), ["Divine Orb", "Chaos Orb"]);
});

function market({ search } = {}) {
  let t = 0; const asked = [], pages = [];
  const page = { core: { primary: "divine", rates: { exalted: 300, chaos: 25 } }, items: [{ id: "a", name: "Aldur's Legacy" }, { id: "c", name: "Chaos Orb" }, { id: "d", name: "Divine Orb" }],
    lines: [{ id: "a", primaryValue: 120, volumePrimaryValue: 900 }, { id: "c", primaryValue: 0.04, volumePrimaryValue: 0.2 }, { id: "d", primaryValue: 1, volumePrimaryValue: 9000 }] };
  const listings = [200, 210, 220, 230, 240].map((amount, i) => ({ amount, currency: "exalted", seller: `s${i}` }));
  const client = { league: "L", now: () => t, hold: () => {}, busy: () => false, sleep: async (ms) => { t += ms; }, search: async (q) => { asked.push(q); return search ? search(asked.length) : { total: 5, listings }; }, exchange: async () => ({ offers: [], total: 0 }) };
  return { m: new Market(client, async (l, type) => { pages.push(type); if (type === "Ritual") throw new Error("down"); return page; }), asked, pages, wait: (ms) => { t += ms; } };
}
const row = (name, count = 1, kind = null, level = null) => ({ name, count, kind, level, x: 100, y: 10, bottom: 30 });

test("prices rewards from poe.ninja and level 20 gems from listings, and says why the rest have none", async () => {
  const { m, asked } = market();
  const rows = [row("Aldur's Legacy"), row("Chaos Orb", 2), row("Divine Orb", null), row("Medved's Boon", 1, "quest"), row("Random Currency", 5, "random"), row("Skyfall", 1, "gem", 20)];
  const seen = [];
  const out = await m.priceRows(rows, (r, rates) => { seen.push(rewardTags(r, rates)); });
  assert.equal(seen[0][5].note, "Checking");
  const tags = rewardTags(out, (await m.getBook()).rates).map(({ x, y, ...t }) => t);
  assert.deepEqual(tags, [
    { unit: "divine", amount: "120", about: false, each: false, best: true }, { unit: "exalted", amount: "24", about: true, each: false, best: false },
    { unit: "divine", amount: "1", about: false, each: true, best: false }, { note: "Can't be traded" }, { note: "Random" },
    { unit: "exalted", amount: "220", about: true, each: false, best: false },
  ]);
  assert.deepEqual(asked, [gemQuery({ name: "Skyfall", level: 20 })]);
  assert.deepEqual(asked[0].query.filters.misc_filters.filters, { corrupted: { option: "false" }, gem_level: { min: 20, max: 20 } });
});
test("gems past the limit come in by themselves while the tags are up", async () => {
  let turns = 0, looking = true;
  const wait = () => { throw Object.assign(new Error("wait"), { code: "rate_limited", retryMs: 60_000 }); }, found = { total: 5, listings: [3, 3, 3, 3, 3].map((amount, i) => ({ amount, currency: "exalted", seller: `s${i}` })) };
  const { m } = market({ search: () => (++turns === 2 ? wait() : found) }), seen = [];
  const out = await m.priceRows([row("Skyfall", 1, "gem", 20), row("Leylines", 1, "gem", 20)], (r) => { seen.push(r.map((x) => x.price?.each ?? x.price?.none ?? "-").join()); });
  assert.deepEqual([out.map((r) => r.price.each), seen.includes("3,-"), seen.includes("3,later")], [[3, 3], true, false]);
  const stop = market({ search: wait });
  stop.m.client.sleep = async () => { looking = false; };
  await stop.m.priceRows([row("Skyfall", 1, "gem", 20)], () => looking);
  assert.equal(stop.asked.length, 1, "closing the tags ends the waiting");
});
test("a plain gem isn't looked up when one of level 20 is worth an exalted or less, and prices outlive a restart", async () => {
  const cheap = () => ({ total: 5, listings: [1, 1, 1, 1, 1].map((amount, i) => ({ amount, currency: "exalted", seller: `s${i}` })) }), a = market({ search: cheap }), rows = [row("Skyfall", 1, "gem"), row("Skyfall", 1, "gem", 20)];
  let kept;
  a.m.loadAsked({ load: () => null, save: (gems) => { kept = JSON.parse(JSON.stringify(gems)); } });
  assert.deepEqual((await a.m.priceRows(rows, () => {})).map((r) => r.price.each), [1, 1]);
  assert.equal(a.asked.length, 1);
  const b = market({ search: cheap });
  b.m.loadAsked({ load: () => [...kept, "odd", ["x", null]], save: () => {} });
  await b.m.priceRows(rows, () => {});
  assert.equal(b.asked.length, 0);
});
test("rewards are compared in exalted and divine, whatever they are traded for", () => {
  const priced = (each, count, as) => ({ ...row("X", count), price: { each, total: each * count, as } });
  const tags = rewardTags([priced(1, 2, { unit: "divine", each: 0.0029 }), priced(2.44, 3, { unit: "chaos", each: 0.177 }), priced(223, 2, { unit: "chaos", each: 16.2 })], { exalted: 1, chaos: 14, divine: 344 });
  assert.deepEqual(tags.map((t) => `${t.amount} ${t.unit}`), ["2 exalted", "7.3 exalted", "1.3 divine"]);
});
test("remembers gem prices for three hours, and stops asking when the trade site wants a long pause", async () => {
  const a = market();
  for (const ms of [0, 60_000, 181 * 60_000]) { a.wait(ms); await a.m.priceRows([row("Skyfall", 1, "gem", 20)], () => {}); }
  assert.equal(a.asked.length, 2);
  assert.equal(a.pages.length, 12);
  const b = market({ search: () => { throw Object.assign(new Error("wait"), { code: "rate_limited", retryMs: 600_000 }); } });
  const out = await b.m.priceRows([row("Skyfall", 1, "gem", 20), row("Leylines", 1, "gem", 20)], () => {});
  assert.deepEqual(out.map((r) => r.price.none), ["later", "later"]);
  assert.equal(b.asked.length, 1);
});
test("closing the prices stops the lookups", async () => {
  const { m, asked } = market();
  await m.priceRows([row("Skyfall", 1, "gem", 20)], () => false);
  assert.equal(asked.length, 0);
});

test("price trends come from poe.ninja, and rarer kinds only when asked for", async () => {
  const asked = [], line = (id, change) => ({ id, primaryValue: 1, volumePrimaryValue: 9, sparkline: { totalChange: change, data: [0, change] } });
  const page = (items) => ({ core: { primary: "divine", rates: { exalted: 200, chaos: 20 } }, items, lines: items.map((i) => line(i.id, i.change)) });
  const m = new Market({ league: "L", now: () => 0 }, async (_, type) => {
    asked.push(type);
    return page(type === "Currency" ? [{ id: "exalted", name: "Exalted Orb", change: -50 }] : type === "Essences" ? [{ id: "e", name: "Essence of Battle", change: 12 }] : []);
  });
  const divine = await m.getTrend("Divine Orb");
  assert.equal(divine.points.at(-1).change, 100);
  assert.ok(!asked.includes("Essences"));
  assert.equal((await m.getTrend("Essence of Battle")).points.at(-1).change, 12);
  const n = asked.length;
  assert.equal(await m.getTrend("Nothing"), null);
  assert.equal(asked.length, n);
});
test("a trend starts on the first day poe.ninja has a price for", async () => {
  const days = async (data) => {
    const page = { core: { primary: "divine", rates: { exalted: 200, chaos: 20 } }, items: [{ id: "x", name: "X" }], lines: [{ id: "x", primaryValue: 1, volumePrimaryValue: 9, sparkline: { totalChange: 0, data } }] };
    const t = await new Market({ league: "L", now: () => 0 }, async () => page).getTrend("X");
    return t && t.points.map((p) => `${p.ago}:${p.change}`).join(" ");
  };
  assert.equal(await days([5, 1, 2, 3, 4, 6, 7]), "7:0 6:5 5:1 4:2 3:3 2:4 1:6 0:7");
  assert.equal(await days([null, null, null, 0, -72, -84, -23]), "3:0 2:-72 1:-84 0:-23");
  assert.equal(await days([0, 8, 9, 9, 9, 9, 9]), "6:0 5:8 4:9 3:9 2:9 1:9 0:9");
  assert.equal(await days([5, null, 2, 3, 4, 6, 7]), "7:0 6:5 4:2 3:3 2:4 1:6 0:7");
  assert.equal(await days([null, null, null, null, null, null, 0]), null);
  assert.equal(await days([]), null);
});
test("currency is priced from the game's own exchange, in the currency most were bought with, and poe.ninja fills the gaps", async () => {
  const id = { ex: "Currency/CurrencyAddModToRare", ch: "Currency/CurrencyRerollRare", div: "Currency/CurrencyModValues", gcp: "Currency/CurrencyGemQuality", perfect: "Currency/CurrencyRerollRare3", scrap: "Currency/CurrencyArmourQuality", trans: "Currency/CurrencyUpgradeToMagic" };
  const market = (a, x, b, y, league = "L") => { const [p, q] = [a, b].map((k) => `Metadata/Items/${id[k]}`); return { league, market_pair: [p, q], volume_traded: { [p]: x, [q]: y } }; };
  const markets = [market("div", 100, "ex", 30000), market("ex", 110000, "ch", 10000), market("gcp", 48000, "ch", 11000), market("ex", 60000, "gcp", 20000), market("gcp", 1, "ex", 99, "Standard"),
    market("perfect", 100, "div", 300), market("perfect", 1, "ex", 1), market("scrap", 1, "ex", 5000), market("trans", 1000, "ex", 200), market("trans", 100, "ch", 100)];
  const page = { core: { primary: "divine", rates: { exalted: 290, chaos: 28 } }, items: [["a", "Gemcutter's Prism"], ["b", "Armourer's Scrap"]].map(([i, name]) => ({ id: i, name })), lines: [{ id: "a", primaryValue: 0.0085, volumePrimaryValue: 400 }, { id: "b", primaryValue: 0.01, volumePrimaryValue: 400, maxVolumeCurrency: "chaos", maxVolumeRate: 4 }] };
  let now = 100 * 3_600_000 + 60_000, up = true;
  const asked = [];
  const m = new Market({ league: "L", now: () => now }, async (l, type) => { if (type !== "Currency" || !up) throw new Error("no"); return page; }, async (hour) => { asked.push(hour / 3600); if (hour / 3600 === 99 && now < 100.1 * 3_600_000) throw new Error("not there yet"); return { markets }; });
  let book = await m.getBook();
  assert.deepEqual(asked, [99, 98], "the hour before stands in until the last one appears");
  const gcp = book.prices.get("Gemcutter's Prism"); // 48,000 bought with chaos, 20,000 with exalted
  assert.deepEqual([gcp.as, gcp.each.toFixed(2)], [{ unit: "chaos", each: 11 / 48 }, "2.52"], "what most were bought with, though exalted fetches another price");
  assert.deepEqual(["Divine Orb", "Chaos Orb", "Exalted Orb"].map((n) => [book.prices.get(n).each, book.prices.get(n).as.unit]), [[300, "exalted"], [11, "exalted"], [1, "chaos"]], "the rates themselves stay in exalted");
  assert.equal(book.prices.get("Perfect Chaos Orb").each, 900, "an item worth over a divine goes by what was paid in divine");
  assert.deepEqual(book.prices.get("Armourer's Scrap").as, { unit: "chaos", each: 0.25 });
  assert.equal(book.prices.get("Armourer's Scrap").each, 2.9, "one odd trade doesn't replace poe.ninja's average");
  assert.deepEqual(book.prices.get("Orb of Transmutation"), { each: 0.2, as: { unit: "exalted", each: 0.2 }, rough: true }, "a cheap item that a few paid a whole chaos for");
  assert.deepEqual([book.rates.divine, book.rates.chaos], [300, 11]);
  const both = (ex, div) => readHour({ markets: [...markets, market("scrap", ex * 2, "ex", ex), market("scrap", div * 100, "div", div)] }, "L").prices.get("Armourer's Scrap").as;
  const guide = async (paid) => { const thin = new Market({ league: "L", now: () => now }, async (l, type) => { if (type !== "Currency") throw new Error("no"); return page; }, async () => ({ markets: [...markets, market("scrap", 20, "div", paid)] })); return (await thin.getBook()).prices.get("Armourer's Scrap"); };
  assert.deepEqual([(await guide(2)).each, (await guide(20)).each], [2.9, 300], "a couple of divine in an hour doesn't outweigh poe.ninja's average, twenty does");
  assert.ok(!("thin" in (await guide(20))));
  assert.deepEqual([both(9000, 200), both(30000, 200)], [{ unit: "divine", each: 0.01 }, { unit: "exalted", each: 0.5 }]);
  await m.getBook(); assert.equal(asked.length, 2);
  now += 6 * 60_000; await m.getBook(); await m.getBook();
  assert.deepEqual(asked, [99, 98, 99]);
  up = false; now += 40 * 60_000; book = await m.getBook();
  assert.ok(book.prices.get("Armourer's Scrap") && book.prices.get("Gemcutter's Prism").as.unit === "chaos", "what is known stays when poe.ninja is down");
  const alone = await new Market({ league: "L", now: () => now }, async () => { throw new Error("no"); }, async () => ({ markets })).getBook();
  assert.equal(alone.prices.get("Gemcutter's Prism").as.unit, "chaos");
});

test("only this league's hour is kept, and another league asks for its own", async () => {
  const name = { div: "Currency/CurrencyModValues", ex: "Currency/CurrencyAddModToRare", ch: "Currency/CurrencyRerollRare" };
  const pair = (league, a, x, b, y) => { const [p, q] = [a, b].map((k) => `Metadata/Items/${name[k]}`); return { league, market_pair: [p, q], volume_traded: { [p]: x, [q]: y } }; };
  const markets = [["A", 300], ["B", 40]].flatMap(([l, rate]) => [pair(l, "div", 10, "ex", 10 * rate), pair(l, "ch", 10, "ex", 50)]);
  let asked = 0;
  const client = { league: "A", now: () => 100 * 3_600_000 }, m = new Market(client, async () => { throw new Error("no"); }, async () => { asked++; return { markets }; });
  assert.equal((await m.getBook()).rates.divine, 300);
  await m.getBook(); assert.equal(asked, 1);
  client.league = "B"; m.tried = -Infinity;
  assert.equal((await m.getBook()).rates.divine, 40);
  assert.equal(m.hour.markets, undefined);
});
