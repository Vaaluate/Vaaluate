export const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Turns the cheapest listings into one likely price, in exalted.
 * `rates` says how many exalted one unit of each currency is worth. A listing that is `proven` could have been bought for hours, so it isn't bait.
 */
export function estimate(listings, rates, total = listings.length) {
  const cheapest = new Map(); // one seller listing five copies is one opinion
  let unpriced = 0;
  for (const l of listings) {
    const rate = rates[l.currency];
    if (!rate) { unpriced++; continue; }
    const ex = l.amount * rate;
    if (!cheapest.has(l.seller) || ex < cheapest.get(l.seller).ex) cheapest.set(l.seller, { ex, proven: !!l.proven });
  }
  const sellers = [...cheapest.values()].sort((a, b) => a.ex - b.ex);
  let prices = sellers.map((s) => s.ex);
  if (!prices.length) return { likely: null, low: null, high: null, confidence: "none", used: 0, ignored: 0, unpriced, total };

  // A lone listing far under the rest is usually a mistake or bait.
  let ignored = 0;
  while (prices.length >= 4 && !sellers[ignored].proven && prices[0] < 0.5 * median(prices.slice(1, 5))) { prices = prices.slice(1); ignored++; if (ignored === 2) break; }

  const sample = prices.slice(0, 5);
  const likely = median(sample), low = sample[0], high = sample.at(-1);
  const spread = high / low;
  const confidence = sample.length >= 5 && spread <= 1.5 ? "high" : sample.length >= 3 && spread <= 3 ? "medium" : "low";
  return { likely, low, high, confidence, used: sample.length, ignored, unpriced, total };
}

/** Exalted for small prices, divine once it is worth at least one. */
export function formatPrice(ex, rates) {
  const div = rates.divine;
  const nice = (n) => n >= 100 ? String(Math.round(n)) : n >= 10 ? String(Math.round(n * 2) / 2) : String(Math.round(n * 10) / 10);
  if (div && ex >= div) return { amount: nice(ex / div), currency: "divine" };
  return ex < 0.1 ? { amount: String(Number(ex.toPrecision(1))), currency: "exalted" } : { amount: nice(ex), currency: "exalted" };
}
