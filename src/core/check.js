import { parseItem } from "./parse.js";
import { anyState, anyVariant, planSearch, toQuery, ease, loosen, strip, tighten } from "./plan.js";
import { estimate, formatPrice } from "./estimate.js";

const FEW = 3;           // fewer matches than this and the search asks for less
const VAGUE = 500;       // with more than this, the cheapest say little, so a closer search is worth its cost, and the card says so if that finds nothing
const MAX_LOOSEN = 2;    // each step costs one search request, so it is only done with plenty of the site's limit left
const PROVEN_MS = 3 * 3600_000;
const RATE_AGE_MS = 30 * 60_000;

const modsOn = (plan) => plan.filters.filter((f) => f.on && f.stat);
/** The plan with only its strongest mods switched on. The item's own numbers, such as quality, weigh little and always stay. */
function strongest(plan, most) {
  const on = modsOn(plan);
  if (on.length <= most) return plan;
  const keep = new Set([...on].sort((a, b) => b.priority - a.priority).slice(0, most));
  return { ...plan, filters: plan.filters.map((f) => (f.on && f.stat ? { ...f, on: keep.has(f) } : f)) };
}

export class PriceChecker {
  /** `averages()` gives the market's `{ at, rates, prices }`, from the game's exchange and poe.ninja. It stands in for the trade site where that saves a request.
   * Asked with `true`, it may give the last ones at once and get newer ones for next time. */
  constructor(client, options = {}, averages = async () => null) { Object.assign(this, { client, options, averages, rates: null }); }

  /**
   * Exalted per unit of each currency, from the same prices as everything else on the card: what was paid on the game's exchange, then poe.ninja.
   * Offers on the trade site can be far off what the game shows, so it is only asked when neither has a rate. If all fail, the last known rate stands.
   * `newest` waits for the newest prices. Without it, ones from the last hour do.
   */
  async getRates(newest = false) {
    const { now, league } = this.client;
    if (this.rates?.league !== league) this.rates = { league, at: {}, asked: {}, values: { exalted: 1 } };
    const { at, asked, values } = this.rates;
    let problem;
    const book = await this.averages(!newest).catch(() => null);
    for (const tag of ["divine", "chaos"]) {
      if (book?.rates?.[tag]) { values[tag] = book.rates[tag]; at[tag] = book.at; continue; }
      if (now() - asked[tag] < RATE_AGE_MS) continue;
      try {
        const { offers } = await this.client.exchange(tag, ["exalted"]);
        asked[tag] = now(); // even without offers, there's no use asking again right away
        const each = offers.slice(0, 7).map((o) => o.each).sort((a, b) => a - b);
        if (each.length) { values[tag] = each[each.length >> 1]; at[tag] = now(); }
      } catch (e) { problem = e; }
    }
    if (!values.divine && problem) throw problem;
    return { ...book?.rates, ...values };
  }

  /** The last known Divine Orb rate in this league and when it was read, without asking the trade site. */
  divineRate() {
    const r = this.rates;
    return r?.league === this.client.league && r.values.divine ? { exalted: r.values.divine, at: r.at.divine } : null;
  }

  /** Item text in, price out. */
  async checkText(text) {
    const item = parseItem(text);
    const plan = planSearch(item, this.options);
    return { item, ...(await this.run(plan)) };
  }

  /**
   * Searches with fewer lines if the trade site says there are too many, dropping the ones that matter least.
   * What it refused is remembered, so the next item doesn't have to be refused as well. What the player ticked (`fit` is false) is always tried first.
   */
  async findWithin(plan, fit) {
    let tried = fit ? strongest(plan, this.mostLines ?? Infinity) : plan;
    for (let tries = 2; ; tries--) {
      try {
        const match = await this.client.find(toQuery(tried)), on = modsOn(tried).length;
        if (tries < 2) this.mostLines = (on + this.mostLines) >> 1; // halfway between what works and what doesn't, or the next items would be refused too
        const kept = new Set(modsOn(tried).map((f) => f.id)), left = modsOn(plan).filter((f) => !kept.has(f.id)).map((f) => f.label);
        return { plan: left.length ? { ...tried, left } : tried, match };
      } catch (e) {
        const on = modsOn(tried).length;
        if (e.code !== "too_complex" || on < 2) throw e;
        this.mostLines = on - 1;
        if (!tries) throw e;
        tried = strongest(plan, Math.min(on - 1, tries === 2 ? 4 : 2));
      }
    }
  }

  /** Runs a plan. `auto` allows it to loosen when there is too little to compare, and `fit` to leave out lines the trade site refused before. */
  async run(plan, { auto = true, fit = true } = {}) {
    const asked = this.getRates(plan.kind === "exchange");
    asked.catch(() => {}); // looked at further down
    if (!this.divineRate()) await asked; // without a rate a search is no use, and it would be one request too many if the site is refusing them
    if (plan.kind === "exchange") {
      const rates = await asked;
      const known = (await this.averages().catch(() => null))?.prices.get(plan.title);
      const priced = (each, confidence) => this.result(plan, rates, { likely: each, low: each, high: each, as: known?.as, confidence }, [], null), average = (confidence) => priced(known.each, confidence);
      if (this.rates.values[plan.tag]) return priced(rates[plan.tag], "high");
      // The market's prices cost no request. The trade site is only asked about what they don't cover or what is barely traded.
      if (known && !known.rough) return average("medium");
      if (!plan.tag) return known ? average("low") : this.run(plan.search, { auto, fit });
      let found;
      try { found = await this.client.exchange(plan.tag, ["exalted", "chaos", "divine"]); } catch (e) {
        if (e.code !== "rate_limited" || !known) throw e;
        return average("low");
      }
      const { offers, url, total } = found;
      const listings = offers.map((o) => ({ amount: o.each, currency: o.currency, seller: o.seller, stock: o.stock }))
        .sort((a, b) => a.amount * (rates[a.currency] ?? Infinity) - b.amount * (rates[b.currency] ?? Infinity)).slice(0, 10);
      const price = estimate(listings, rates, total), unit = known?.as?.unit;
      return this.result(plan, rates, price.likely != null && rates[unit] ? { ...price, as: { unit, each: price.likely / rates[unit] } } : price, listings, url);
    }
    const query = toQuery(fit ? strongest(plan, this.mostLines ?? Infinity) : plan);
    if (!this.client.knows(query)) this.client.hold(2);
    let match;
    ({ plan, match } = await this.findWithin(plan, fit));
    for (let i = 0; auto && i < MAX_LOOSEN; i++) {
      if (match.total >= FEW) break;
      if (this.client.room("search") < (!match.total ? (i ? 0.4 : 0.25) : i ? 0.7 : 0.5)) break; // having no price at all is worth more of the limit
      const none = !match.total;
      const wider = (none && (anyState(plan) ?? (i ? anyVariant(plan) : null)) || null) ?? (i && none && plan.mode === "quick" && !plan.name ? strip(plan) : null) ?? (plan.loosened ? null : ease(plan)) ?? (none ? anyVariant(plan) : null) ?? (plan.mode === "exact" ? null : loosen(plan, match.total));
      if (!wider) break;
      let more;
      try { this.client.hold(2); more = await this.client.find(toQuery(wider)); } catch (e) { if (e.code === "rate_limited") break; throw e; }
      plan = wider; match = more;
    }
    // Only an improvement, so the wider search stands if this one finds too little or is refused.
    const narrower = auto && plan.mode === "quick" && !plan.name && !plan.eased && match.total > VAGUE && this.client.room("search") >= 0.6 && tighten(plan);
    if (narrower) {
      const closer = await this.client.find(toQuery(narrower)).catch(() => null);
      if (closer?.total >= FEW) { plan = narrower; match = closer; }
    }
    const [found, rates] = await Promise.all([this.client.read(match), asked]); // the rates only turn listings into one price, so the search doesn't wait for them
    // Copies of a plain base or a unique are alike, so a cheap one that anyone could have bought for hours is the going price.
    const proven = (l) => (plan.rarity === "normal" || plan.name) && l.instant && this.client.now() - Date.parse(l.listedAt) > PROVEN_MS;
    const price = estimate(found.listings.map((l) => ({ ...l, proven: proven(l) })), rates, found.total);
    if ((plan.loosened || plan.eased === "margin" || plan.left || plan.apart) && price.confidence === "high") price.confidence = "medium";
    if (plan.mode === "quick" && !plan.name && found.total > VAGUE && plan.filters.length) { price.confidence = "low"; plan = { ...plan, vague: true }; }
    return this.result(plan, rates, price, found.listings, found.url);
  }

  result(plan, rates, price, listings, url) {
    const show = (v) => (v == null ? null : formatPrice(v, rates));
    return { plan, rates, listings, url, price: { ...price, likelyText: show(price.likely), lowText: show(price.low), highText: show(price.high) } };
  }
}
