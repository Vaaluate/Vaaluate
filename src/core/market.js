// Prices currency and rewards: what was paid on the game's own Currency Exchange first, then poe.ninja's averages, then the trade site for what
// neither has, such as finished gems.
import { ITEMS } from "./data.js";
import { estimate } from "./estimate.js";
import { lastHour, readHour } from "./exchange.js";

const TYPES = ["Currency", "Runes", "Expedition", "Verisium", "UncutGems", "Ritual"];
// Only needed for price trends and for browsing, so these are fetched the first time one of their items is checked or their part of the list is opened.
const MORE_TYPES = ["Essences", "Fragments", "SoulCores", "Idols", "Abyss", "Breach", "Delirium", "LineageSupportGems"];
const UNIQUE_TYPES = ["UniqueArmours", "UniqueWeapons", "UniqueAccessories", "UniqueJewels", "UniqueFlasks", "UniqueCharms", "UniqueTablets", "UniqueSanctumRelics"];
export const KINDS = [...TYPES, ...MORE_TYPES, ...UNIQUE_TYPES];
const KEEP_MS = 30 * 60_000;
const GEM_MS = 3 * 3600_000; // a gem costs two requests, and its price is a rough one anyway
const LONGEST_MS = 5 * 60_000; // a pause longer than this isn't waited for
const RETRY_MS = 5 * 60_000; // an hour that has just finished can take a while to appear
const THIN = 1; // less than a divine traded recently makes the average a rough one

export class Market {
  /** `overview(league, type)` fetches one page of poe.ninja's prices, and `history(hour)` one hour of the game's exchange. `client` is the trade site. */
  constructor(client, overview, history = null) { Object.assign(this, { client, overview, history, averages: null, hour: null, tried: -Infinity, book: null, pages: new Map(), asked: new Map() }); }

  /** Every price known without asking the trade site, in exalted: { at, prices, trends, rates }. */
  async getBook() {
    const { league, now } = this.client;
    if (this.book?.league === league && now() - this.averages.asked < KEEP_MS && !this.hourDue()) return this.book;
    this.loading ??= this.loadBook(league).finally(() => { this.loading = null; });
    return this.loading;
  }
  /** The book at once if there is one from the last hour, while a newer one is fetched for next time. Good enough to convert listings with. */
  recentBook() {
    const { league, now } = this.client, last = this.book?.league === league && now() - this.averages?.asked < 2 * KEEP_MS ? this.book : null;
    const newest = this.getBook();
    if (!last) return newest;
    newest.catch(() => {});
    return Promise.resolve(last);
  }
  hourDue() {
    const now = this.client.now();
    return !!this.history && (this.hour?.start !== lastHour(now) || this.hour.league !== this.client.league) && now - this.tried >= RETRY_MS;
  }

  async loadBook(league) {
    const now = this.client.now(), old = this.averages?.league === league ? this.averages : null;
    const [averages] = await Promise.all([old && now - old.asked < KEEP_MS ? old : this.loadAverages(league), this.hourDue() && this.loadHour(now, league)]);
    this.averages = averages ? { ...averages, league, asked: averages === old ? old.asked : now } : { ...old, league, asked: now };
    const paid = this.hour?.league === league ? this.hour.paid : null;
    if (!paid && !this.averages.prices) { this.averages = null; throw new Error("Can't get prices right now. Try again in a few minutes."); }
    const prices = new Map(this.averages.prices), rates = {};
    // An item that was traded little in that hour keeps poe.ninja's average, which covers more trades.
    for (const [name, { thin, ...p }] of paid?.prices ?? []) if (!(p.rough || thin) || !prices.has(name)) prices.set(name, p);
    prices.set("Exalted Orb", { ...prices.get("Exalted Orb"), each: 1, rough: false });
    // Sellers can ask for any currency, such as one Regal Orb for a cheap unique.
    for (const [key, { tradeTag }] of ITEMS) { const p = tradeTag && prices.get(key.slice(key.indexOf("|") + 1)); if (p) rates[tradeTag] = p.each; }
    this.book = { league, at: paid ? this.hour.start + 3_600_000 : this.averages.at, prices, trends: this.averages.trends ?? new Map(), kinds: new Map(this.averages.kinds), rates: { ...rates, ...this.averages.rates, ...paid?.rates }, more: this.book?.league === league && averages === old ? this.book.more : undefined };
    return this.book;
  }

  /** The newest hour there is. The one before it stands in until it appears. Only this league's prices are kept, as the whole answer takes several megabytes. */
  async loadHour(now, league) {
    this.tried = now;
    for (const start of [lastHour(now), lastHour(now) - 3_600_000]) {
      if (this.hour?.start === start && this.hour.league === league) return;
      const reply = await this.history(start / 1000).catch(() => null);
      let paid = null;
      try { paid = reply?.markets?.length ? readHour(reply, league) : null; } catch { return; } // not in the shape it used to be, so poe.ninja has to do
      if (paid) { this.hour = { start, league, paid }; return; }
    }
    if (this.hour && this.hour.start < lastHour(now) - 3 * 3_600_000) this.hour = null; // too old to go by
  }

  /** poe.ninja's averages and trends, or null if it can't be reached. */
  async loadAverages(league) {
    const replies = await Promise.allSettled(TYPES.map(async (type) => sound(await this.overview(league, type))));
    const pages = replies.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const core = pages[0]?.core;
    if (!core?.rates) return null;
    // poe.ninja values everything in one main currency and says what that is worth in the others.
    const worth = { [core.primary]: 1, ...core.rates };
    const ex = worth.exalted, prices = new Map(), trends = new Map();
    for (const page of pages) {
      if (page.core?.primary === "divine") readTrends(page, trends);
      const names = new Map(page.items.map((i) => [i.id, i.name]));
      for (const l of page.lines) if (l.primaryValue > 0 && names.has(l.id)) prices.set(names.get(l.id), { each: l.primaryValue * ex, as: mostTraded(l), rough: !(l.volumePrimaryValue >= THIN * worth.divine) });
    }
    const kinds = new Map(TYPES.flatMap((type, i) => (replies[i].status === "fulfilled" ? [[type, itemsOf(replies[i].value, type)]] : [])));
    return { at: this.client.now(), prices, trends, kinds, rates: { exalted: 1, divine: ex / worth.divine, ...(worth.chaos && { chaos: ex / worth.chaos }) } };
  }

  /**
   * How an item's price moved over the last seven days, or fewer in a new league: { points: [{ ago, change }] } in days and percent, against divine.
   * Null if poe.ninja doesn't say, or knows of only one day.
   * A Divine Orb is measured against exalted.
   */
  async getTrend(name) {
    const book = await this.getBook();
    if (name !== "Divine Orb" && !book.trends.has(name)) await this.loadMore(book);
    return trendOf(book, name);
  }
  /** The trends of rarer kinds, once per book. */
  loadMore(book) { return book.more ??= Promise.all(MORE_TYPES.map((type) => this.open(book, type))); }

  /** Everything there is, for a search through the whole list. */
  openAll(book) { return Promise.all(KINDS.map((type) => this.open(book, type))); }

  /** Adds one kind of item to the book, and says whether that worked. */
  async open(book, type) {
    if (book.kinds.has(type)) return true;
    const page = await this.page(book.league, type).catch(() => null);
    if (!page?.core?.rates) return false;
    const items = itemsOf(page, type);
    if (page.core.primary === "divine" && !UNIQUE_TYPES.includes(type)) readTrends(page, book.trends);
    for (const { name, base, each, as } of items) if (base === undefined && each && !book.prices.has(name)) book.prices.set(name, { each, as, rough: true });
    book.kinds.set(type, items);
    return true;
  }

  /** One page of poe.ninja, kept for half an hour. */
  page(league, type) {
    const key = `${league}|${type}`, now = this.client.now(), kept = this.pages.get(key);
    if (kept && now - kept.at < KEEP_MS) return kept.page;
    const page = Promise.resolve(this.overview(league, type)).then(sound);
    this.pages.set(key, { at: now, page });
    page.catch(() => this.pages.delete(key)); // so that it can be asked for again
    return page;
  }

  /**
   * Prices each row and calls `update(rows, rates)` as answers arrive. A row's `price` is undefined while it is looked up,
   * then { each, total, rough } in exalted, or { none: reason }. If `update` returns false, nothing more is looked up.
   */
  async priceRows(rows, update) {
    const book = await this.getBook();
    const out = rows.map((r) => ({ ...r, price: this.known(r, book) }));
    if (update(out, book.rates) === false) return out;
    const waiting = out.filter((r) => !r.price).sort((a, b) => (b.level ?? 0) - (a.level ?? 0)); // level 20 gems are worth most, so they go first
    for (let i = 0, paused = false; i < waiting.length; i++) {
      const r = waiting[i];
      try {
        if (paused) throw paused;
        r.price = withTotal(r, await this.ask(r, book));
      } catch (e) {
        if (e.code === "rate_limited" && e.retryMs <= LONGEST_MS) { // the tags stay up, so the rest come in as the limit allows
          if (!(await this.waitForRoom(() => update(out, book.rates) !== false))) return out;
          i--; continue;
        }
        if (e.code === "rate_limited" || e.code === "offline") paused = e;
        r.price = { none: paused ? "later" : "unknown" };
      }
      if (update(out, book.rates) === false) return out;
    }
    return out;
  }
  /** Until one more gem can be looked up with room left for a price check. False if nobody is looking any more. */
  async waitForRoom(looking) {
    do { if (!looking()) return false; await this.client.sleep(2000); } while (this.client.busy(4));
    return looking();
  }

  /** Gem prices outlive a restart. */
  saveAsked() {
    for (const [key, { at }] of this.asked) if (this.client.now() - at >= GEM_MS) this.asked.delete(key);
    this.store?.save([...this.asked]);
  }
  loadAsked(store) {
    this.store = store;
    try { for (const [key, hit] of store.load() ?? []) if (typeof key === "string" && Number.isFinite(hit?.at) && hit.at <= this.client.now() && hit.price && (hit.price.none || hit.price.each > 0)) this.asked.set(key, hit); } catch { /* it asks again */ }
  }

  known(r, book) {
    if (r.kind === "quest" || r.kind === "random" || r.kind === "unread") return { none: r.kind };
    const p = book.prices.get(r.name);
    if (p) return withTotal(r, p);
    return r.kind === "gem" || ITEMS.get(`ITEM|${r.name}`)?.tradeTag ? undefined : { none: "unknown" };
  }

  /** One lookup on the trade site, remembered for a while because the site limits how often it may be asked. */
  async ask(r, book) {
    const key = `${book.league}|${r.name}|${r.level}`, now = this.client.now(), hit = this.asked.get(key);
    if (hit && now - hit.at < (r.kind === "gem" && !hit.price.none ? GEM_MS : KEEP_MS)) return hit.price;
    // Any level will do for a plain gem, so it can't be worth more than one of level 20.
    const best = r.kind === "gem" && !r.level && this.asked.get(`${book.league}|${r.name}|20`);
    if (best && now - best.at < GEM_MS && best.price.each <= 1) return best.price;
    let found;
    if (r.kind === "gem") {
      this.client.hold(2);
      const { listings, total } = await this.client.search(gemQuery(r));
      found = estimate(listings, book.rates, total);
    } else {
      const { offers, total } = await this.client.exchange(ITEMS.get(`ITEM|${r.name}`).tradeTag, ["exalted", "chaos", "divine"]);
      found = estimate(offers.map((o) => ({ amount: o.each, currency: o.currency, seller: o.seller })), book.rates, total);
    }
    const price = found.likely == null ? { none: "unlisted" } : { each: found.likely, rough: r.kind === "gem" || found.confidence !== "high" };
    this.asked.set(key, { at: this.client.now(), price });
    this.saveAsked();
    return price;
  }
}

/** The page with only what can be read, so that one odd line doesn't cost all the prices. */
function sound(page) {
  if (!Array.isArray(page?.lines)) throw new Error("poe.ninja isn't sending prices right now.");
  const named = (list) => (Array.isArray(list) ? list : []).filter((i) => typeof i?.name === "string");
  return { ...page, lines: page.lines.filter((l) => l && (l.name === undefined || typeof l.name === "string")), items: named(page.items) };
}

/** What one page lists, as { id, name, kind, each }, with a base, a picture and its own trend if they are uniques. A unique can be listed on two bases. */
function itemsOf(page, kind) {
  const ex = page.core?.rates?.exalted ?? 0;
  if (UNIQUE_TYPES.includes(kind)) return page.lines.filter((l) => l.primaryValue > 0).map((l) => ({
    id: `${l.name}|${l.baseType}`, name: l.name, base: l.baseType, kind, each: l.primaryValue * ex, picture: l.icon, trend: trendFrom(l.sparkLine), rough: l.listingCount < 5,
  }));
  const lines = new Map(page.lines.map((l) => [l.id, l]));
  return page.items.map((i) => ({ id: i.name, name: i.name, kind, each: (lines.get(i.id)?.primaryValue ?? 0) * ex, as: mostTraded(lines.get(i.id)) }));
}
/** The currency poe.ninja saw an item traded for most, as { unit, each }. It says how many of the item one of that currency buys. */
const mostTraded = (l) => (["exalted", "chaos", "divine"].includes(l?.maxVolumeCurrency) && l.maxVolumeRate > 0 ? { unit: l.maxVolumeCurrency, each: 1 / l.maxVolumeRate } : undefined);
const trendFrom = (sparkline) => { const points = readDays(Array.isArray(sparkline?.data) ? sparkline.data : []); return points.length > 1 ? { points } : null; };

/** What the book knows of a trend so far. */
export function trendOf(book, name) {
  if (name !== "Divine Orb") return book.trends.get(name) ?? null;
  const ex = book.trends.get("Exalted Orb"), flip = (p) => (100 / (100 + p) - 1) * 100;
  return ex ? { points: ex.points.map((p) => ({ ...p, change: flip(p.change) })) } : null;
}

function readTrends(page, into) {
  const names = new Map(page.items.map((i) => [i.id, i.name]));
  for (const { id, sparkline: s } of page.lines) {
    const trend = names.has(id) && trendFrom(s);
    if (trend) into.set(names.get(id), trend);
  }
}

/**
 * poe.ninja gives one number a day, ending today, each the change since the day before the list. Days without a price are null.
 * An item newer than that has nulls first, then 0 for its first known day.
 */
function readDays(data) {
  if (!Number.isFinite(data.at(-1))) return [];
  const points = data.map((change, i) => ({ ago: data.length - 1 - i, change })).filter((p) => Number.isFinite(p.change));
  return data[0] === null || points[0].change === 0 ? points : [{ ago: data.length, change: 0 }, ...points];
}

const withTotal = (r, p) => (p.none ? p : { ...p, total: p.each * (r.count ?? 1) });

/** The same gem at the same level, uncorrupted. Rewards without a level are the plain gem, so any level will do and the cheapest sets the price. */
export function gemQuery({ name, level }) {
  const misc = { corrupted: { option: "false" }, ...(level && { gem_level: { min: level, max: level } }) };
  return { query: { status: { option: "securable" }, type: name, stats: [{ type: "and", filters: [] }], filters: { misc_filters: { filters: misc } } }, sort: { price: "asc" } };
}
