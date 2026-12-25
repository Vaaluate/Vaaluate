const CROWDED_MS = 900_000; // for this long after others were seen using the same limits, only a check's own search goes out
const LATE_MS = 2000; // the site counts a request when it arrives, so its windows end a little after ours

/** Keeps to the limits GGG sends in its X-Rate-Limit-* headers, with room to spare, and never retries by itself. */
export class RateLimiter {
  /** `saved` is what `save()` returned before the app was closed, so that a restart doesn't forget a limit. */
  constructor(now = Date.now, saved = null) {
    this.now = now;
    const good = Array.isArray(saved?.rules) && saved.rules.length && saved.rules.every((r) => r.max > 0 && r.seconds > 0) && Array.isArray(saved.sent) && saved.sent.every(Number.isFinite);
    this.rules = good ? saved.rules : [{ max: 1, seconds: 3 }]; // careful until the first reply says what is allowed
    this.sent = good ? saved.sent.filter((s) => s <= now()) : [];
    this.blockedUntil = good && saved.blockedUntil > 0 ? Math.min(saved.blockedUntil, now() + 3600_000) : 0;
    this.known = good;
    this.own = good && Array.isArray(saved.own) ? saved.own.filter(Number.isFinite) : []; // what this app sent, while `sent` also holds what the site counted from elsewhere
    this.block = good ? saved.block ?? null : null; // the limit behind the last pause: { max, seconds, used, own }
    this.others = -Infinity; // when requests that weren't ours last turned up in the site's count
  }
  save() { return this.known ? { rules: this.rules, sent: this.sent, own: this.own, blockedUntil: this.blockedUntil, block: this.block } : null; }

  recent({ seconds }) { const t = this.now(); return this.sent.filter((s) => t - s < seconds * 1000 + LATE_MS); }
  /** Counts requests from elsewhere that another limiter has heard of. */
  notice(count) { for (let i = 0; i < count; i++) this.sent.push(this.now()); if (count) this.others = this.now(); }
  /** Milliseconds until another request is allowed, or this many of them. */
  wait(count = 1) {
    let until = this.blockedUntil;
    for (const rule of this.rules) {
      const recent = this.recent(rule), most = Math.max(1, allowed(rule) - count + 1);
      if (recent.length >= most) until = Math.max(until, recent[recent.length - most] + rule.seconds * 1000 + LATE_MS);
    }
    return Math.max(0, until - this.now());
  }
  /** How much of the tightest limit is left for extras, from 0 to 1. Others on this connection are only heard of with our next request, so then there is little to spare. */
  room() { return this.wait() ? 0 : Math.min(...this.rules.map((r) => 1 - this.recent(r).length / allowed(r))) * (this.crowded() ? 0.45 : 1); }
  crowded() { return this.now() - this.others < CROWDED_MS; }
  /** The site has told us to stop, which is more than waiting our turn. */
  blocked() { return this.blockedUntil > this.now(); }
  record() {
    this.sent.push(this.now());
    const longest = Math.max(...this.rules.map((r) => r.seconds)) * 1000 + LATE_MS;
    this.own.push(this.now());
    this.sent = this.sent.filter((s) => this.now() - s < longest);
    this.own = this.own.filter((s) => this.now() - s < longest);
  }
  /** Returns how many requests in the last few minutes weren't ours and are news to us. */
  update(status, headers) {
    const t = this.now(), rules = [];
    for (const name of headers.get("x-rate-limit-rules")?.split(",").map((s) => s.trim().toLowerCase()) ?? []) {
      const limits = headers.get(`x-rate-limit-${name}`)?.split(",") ?? [];
      const states = headers.get(`x-rate-limit-${name}-state`)?.split(",") ?? [];
      limits.forEach((l, i) => {
        const [max, seconds] = l.split(":").map(Number);
        const [used, , penalty] = (states[i] ?? "0:0:0").split(":").map(Number);
        if (!max || !seconds) return;
        rules.push({ max, seconds, used, penalty });
        if (penalty > 0) this.blockedUntil = Math.max(this.blockedUntil, t + penalty * 1000 + LATE_MS);
      });
    }
    // The server counts requests from the browser too. Catch up if it has seen more than we sent.
    // Those that only a longer window counts are older than the window before it.
    rules.sort((a, b) => a.seconds - b.seconds);
    const hit = rules.reduce((a, b) => ((b.penalty || 0) > (a?.penalty || 0) ? b : a), null) ?? (status === 429 ? rules.find((r) => r.used >= r.max) : null);
    if (hit) this.block = { max: hit.max, seconds: hit.seconds, used: hit.used, own: this.own.filter((s) => t - s < hit.seconds * 1000).length };
    else if (status === 429) this.block = null;
    let shorter = 0, unknown = 0;
    if (rules.some(({ max, seconds, used }) => max > 2 && used - this.recent({ seconds }).length >= 2)) this.others = t;
    for (const { seconds, used } of rules) {
      const mine = this.sent.filter((s) => t - s < seconds * 1000).length;
      if (seconds <= 300) unknown = Math.max(unknown, used - mine);
      for (let n = mine; n < used; n++) this.sent.push(t - (shorter ? shorter * 1000 + LATE_MS : 0));
      shorter = seconds;
    }
    if (rules.length) { this.rules = rules.map(({ max, seconds }) => ({ max, seconds })); this.known = true; }
    this.sent.sort((a, b) => a - b);
    const retry = Number(headers.get("retry-after"));
    if (retry > 0) this.blockedUntil = Math.max(this.blockedUntil, t + retry * 1000 + LATE_MS);
    else if (status === 429) this.blockedUntil = Math.max(this.blockedUntil, t + 60_000);
    return unknown;
  }
}
/** A fifth stays free: other price checkers and the trade site itself use the same limits from this computer, and we only hear of it afterwards. */
const allowed = ({ max }) => (max > 2 ? max - Math.ceil(max / 5) : max);

/**
 * Holds back everything sent to the trade site together. Besides the limits it names, the site has one it doesn't: too many requests of any
 * kind in a few minutes and it answers 429 to all of them for 10 minutes, without saying which limit that was. It happened at 24 requests in
 * 94 seconds and at 27 in 33 seconds, with room left in every named limit, and 19 in 78 seconds were fine. No pause came below 24 in any five
 * minutes, so 20 leaves four spare.
 */
export class TotalLimiter extends RateLimiter {
  constructor(now, saved) {
    super(now, saved);
    this.rules = [{ max: 20, seconds: 120 }, { max: 25, seconds: 300 }]; // a fifth of each stays free, so 16 and 20
    this.known = true;
  }
  /** Only a pause without a named limit is about all requests. */
  hear(status, headers) {
    if (status !== 429 || headers.get("x-rate-limit-rules")) return;
    this.blockedUntil = Math.max(this.blockedUntil, this.now() + (Number(headers.get("retry-after")) || 600) * 1000 + LATE_MS);
  }
}
