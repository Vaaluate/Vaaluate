import { RateLimiter, TotalLimiter } from "./limiter.js";
import { readListedItem } from "./listing.js";

export class TradeError extends Error {
  constructor(code, message, retryMs = 0) { super(message); this.code = code; this.retryMs = retryMs; }
}
const MAX_QUEUE_MS = 6000; // longer than this, tell the player instead of hanging
const KEEP_MS = { data: 60_000, search: 600_000, fetch: 600_000, exchange: 600_000 }; // checking the same item again soon costs nothing
const ASKED_FOR = { data: "searches", search: "searches", fetch: "searches", exchange: "currency searches" };
const span = (seconds) => (seconds < 90 ? `${seconds} seconds` : `${Math.round(seconds / 60)} minutes`);

/** Says whether the site stopped us or we are only keeping under its limit. */
function paused(kind, limiter) {
  const wait = limiter.wait(), later = `Try again in ${span(Math.max(1, Math.ceil(wait / 1000)))}.`, what = ASKED_FOR[kind];
  if (!limiter.blocked()) return new TradeError("rate_limited", `That's all the ${what} the trade site allows for now. ${later}`, wait);
  return new TradeError("rate_limited", `The trade site has paused your searches for a while. ${later}`, wait);
}

/** The same, for everything sent to the site together. */
function pacing(total, wait = total.wait()) {
  const later = `Try again in ${span(Math.max(1, Math.ceil(wait / 1000)))}.`;
  return new TradeError("rate_limited", total.blocked() ? `The trade site has paused your searches for a while. ${later}`
    : `That's a lot of searches in a row. ${later.slice(0, -1)}, so the trade site doesn't pause you.`, wait);
}

/** The listed item is only for show, so one that can't be read doesn't cost the price. */
const itemOf = (raw) => { try { return readListedItem(raw); } catch { return null; } };

export class TradeClient {
  constructor({ league, fetch = globalThis.fetch, host = "https://www.pathofexile.com", userAgent = "Vaaluate/0.3", now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), store = null }) {
    Object.assign(this, { league, fetch, host, userAgent, now, sleep, store });
    const saved = store?.load() ?? {};
    this.limits = Object.fromEntries(Object.keys(KEEP_MS).map((kind) => [kind, new RateLimiter(now, saved[kind])]));
    this.total = new TotalLimiter(now, saved.total);
    this.cache = new Map();
    this.asking = new Map();
  }

  /** Kinds of request that the site counts together, under one policy, have to be counted together here too. */
  share(kind, policy) {
    if (!policy) return;
    this.policies ??= {};
    this.policies[kind] = policy;
    const twin = Object.keys(this.policies).find((k) => k !== kind && this.policies[k] === policy && this.limits[k] !== this.limits[kind]);
    if (twin) this.limits[twin] = this.limits[kind]; // the one that has just heard from the site knows best
  }

  /** Refuses now if there isn't room for this many requests, so that a search isn't spent when its listings can't be read after it. */
  hold(count) {
    const wait = this.total.wait(count);
    if (wait > MAX_QUEUE_MS) throw pacing(this.total, wait);
  }

  /** Whether this many requests would have to wait. */
  busy(count) { return !!Math.max(this.total.wait(count), this.limits.search.wait(), this.limits.fetch.wait()); }

  saveLimits() { this.store?.save(Object.fromEntries(Object.entries(this.limits).concat([["total", this.total]]).map(([kind, l]) => [kind, l.save()]))); }

  /** How much is left for extras of one kind, from 0 to 1. */
  room(kind) { return Math.min(this.limits[kind].room(), this.total.room()); }

  kept(kind, key) { const hit = this.cache.get(key); return hit && this.now() - hit.at < KEEP_MS[kind] ? hit : null; }
  /** Whether a search was made a short while ago, so that making it again costs nothing. */
  knows(body) { return !!this.kept("search", `search|${this.searchPath()}|${JSON.stringify(body)}`); }
  searchPath() { return `/api/trade2/search/${encodeURIComponent(this.league)}`; }

  async request(kind, path, body) {
    const key = `${kind}|${path}|${body ? JSON.stringify(body) : ""}`;
    const hit = this.kept(kind, key);
    if (hit) return hit.data;
    // The same question twice at once is asked once.
    if (!this.asking.has(key)) this.asking.set(key, this.ask(kind, path, body, key).finally(() => this.asking.delete(key)));
    return this.asking.get(key);
  }

  async ask(kind, path, body, key) {
    const limiter = this.limits[kind];
    // Looked at again after every nap: another request may have gone first, or a reply may have changed the limits.
    for (let wait, slept = 0; (wait = Math.max(limiter.wait(), this.total.wait())); ) {
      if (slept + wait > MAX_QUEUE_MS) throw this.total.wait() > limiter.wait() ? pacing(this.total) : paused(kind, limiter);
      const nap = Math.min(wait, 250);
      await this.sleep(nap); slept += nap;
    }
    limiter.record(); this.total.record();
    this.saveLimits();

    let res;
    try {
      res = await this.fetch(this.host + path, {
        method: body ? "POST" : "GET",
        headers: { Accept: "application/json", "User-Agent": this.userAgent, ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body),
      });
    } catch { throw new TradeError("offline", "Can't reach the trade site. Check your internet connection."); }
    this.total.notice(limiter.update(res.status, res.headers));
    this.total.hear(res.status, res.headers);
    this.share(kind, res.headers.get("x-rate-limit-policy"));
    this.saveLimits();
    if (res.status === 429) throw this.total.blocked() ? pacing(this.total) : paused(kind, limiter);

    let data;
    try { data = await res.json(); } catch { throw new TradeError("bad_reply", "The trade site isn't working right now. Try again in a few minutes."); }
    if (/too complex/i.test(data?.error?.message ?? "")) throw new TradeError("too_complex", "That's too many lines for the trade site. Click one or two to leave them out.");
    if (!data || typeof data !== "object") throw new TradeError("bad_reply", "The trade site isn't working right now. Try again in a few minutes.");
    if (data.error || !res.ok) throw new TradeError("refused", data.error?.message ?? (res.status >= 500 ? "The trade site isn't working right now. Try again in a few minutes." : "The trade site turned this search down."));
    this.cache.set(key, { at: this.now(), data });
    for (const [k, v] of this.cache) if (this.now() - v.at > KEEP_MS.search) this.cache.delete(k);
    return data;
  }

  /** `fresh` skips the last minute's answer, for when a search has just been refused. */
  async leagues(fresh = false) {
    const path = "/api/trade2/data/leagues";
    if (fresh) this.cache.delete(`data|${path}|`);
    const { result } = await this.request("data", path);
    return result.filter((l) => !l.realm || l.realm === "poe2").map((l) => ({ id: l.id, text: l.text }));
  }

  /** Every mod the trade site can search for, as { id, text }. It is large, so it isn't kept here. */
  async mods() {
    const path = "/api/trade2/data/stats";
    const { result } = await this.request("data", path);
    this.cache.delete(`data|${path}|`);
    return result.flatMap(({ entries = [] }) => entries).flatMap(({ id, text, option }) => (option?.options ? option.options.map((o) => ({ id: `${id}|${o.id}`, text: String(text).replace("#", o.text) })) : [{ id, text }]));
  }

  /** Runs a search and reads the ten cheapest listings. */
  async search(body) { return this.read(await this.find(body)); }

  /** Runs a search without reading any listings, which is a separate request. */
  async find(body) {
    const league = encodeURIComponent(this.league);
    const found = await this.request("search", this.searchPath(), body);
    const url = `${this.host}/trade2/search/poe2/${league}/${found.id}`;
    const ids = found.result.slice(0, 10);
    return { total: ids.length ? found.total : 0, url, ids, query: found.id };
  }
  async read({ total, url, ids, query }) {
    if (!ids.length) return { total, url, listings: [] };
    const { result } = await this.request("fetch", `/api/trade2/fetch/${ids.join(",")}?query=${query}`);
    return { total, url, listings: result.filter((r) => r && !r.gone && r.listing?.price?.amount > 0 && r.listing.account).map((r) => ({
      id: r.id, amount: r.listing.price.amount, currency: r.listing.price.currency, seller: r.listing.account.name,
      listedAt: r.listing.indexed, instant: r.listing.fee != null, item: itemOf(r.item),
    })) };
  }

  /** Bulk exchange offers for one currency tag, priced per unit in each of `have`. */
  async exchange(want, have) {
    const league = encodeURIComponent(this.league);
    const data = await this.request("exchange", `/api/trade2/exchange/${league}`, {
      engine: "new", query: { status: { option: "online" }, have, want: [want] }, sort: { have: "asc" },
    });
    const offers = Object.values(data.result ?? {}).filter((r) => r?.listing?.offers?.length === 1 && r.listing.account && r.listing.offers[0].exchange?.amount > 0 && r.listing.offers[0].item?.amount > 0).map((r) => {
      const o = r.listing.offers[0];
      return { currency: o.exchange.currency, each: o.exchange.amount / o.item.amount, stock: o.item.stock, seller: r.listing.account.name };
    }).sort((a, b) => a.each - b.each);
    return { total: data.total, offers, url: `${this.host}/trade2/exchange/poe2/${league}/${data.id}` };
  }
}
