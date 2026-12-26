// Reads GGG's public history of the game's Currency Exchange: what everyone paid, hour by hour.
import { load } from "./data.js";

const NAMES = await load("exchange.json");
const TRADED = new Set(Object.values(NAMES));
/** Whether the game's exchange deals in this. */
export const isTraded = (name) => TRADED.has(name);
const MONEY = { "Exalted Orb": "exalted", "Chaos Orb": "chaos", "Divine Orb": "divine" };
const HOUR = 3_600_000;
const FEW = 5; // one odd deal would set the price
const LITTLE = 10; // divine in an hour. Below this, one buyer in a hurry can still move the price a long way

/** The start of the last hour that has finished, in milliseconds. The hour that is running can't be asked for. */
export const lastHour = (now) => Math.floor(now / HOUR) * HOUR - HOUR;

/**
 * Prices from one hour of one league: { rates, prices }. A price is what was paid divided by how much was bought.
 * Most items are traded for exalted, chaos and divine at rates that don't quite agree, so an item goes by the currency that bought the
 * most of them, and is shown in it: `as` is { unit, each } in that currency, and `each` is the same in exalted.
 * It isn't the currency with the most value: nobody can pay less than one chaos, so cheap items look dearer there.
 * Chaos and Divine Orbs keep their rate in exalted as `each`, because everything else is converted with it.
 * `rough` is when too little was paid, or only a few were bought. `thin` is when an average over a longer time is a better guide.
 */
export function readHour({ markets }, league) {
  const sold = new Map(); // name -> { exalted: { paid, bought }, chaos, divine }
  for (const { league: l, market_pair: pair, volume_traded: volume } of markets) {
    if (l !== league) continue;
    for (const [id, other] of [pair, [...pair].reverse()]) {
      const name = nameOf(id), money = MONEY[nameOf(other)], bought = volume[id], paid = volume[other];
      if (!name || !money || !(bought > 0) || !(paid > 0)) continue;
      if (!sold.has(name)) sold.set(name, {});
      sold.get(name)[money] = { paid, bought };
    }
  }
  const each = (name, money) => { const s = sold.get(name)?.[money]; return s && s.paid / s.bought; };
  const divine = each("Divine Orb", "exalted"), chaos = each("Chaos Orb", "exalted");
  if (!divine || !chaos) return null; // nothing to measure the rest with
  const rates = { exalted: 1, chaos, divine }, prices = new Map();
  for (const [name, by] of sold) {
    const ways = Object.entries(by).map(([money, { paid, bought }]) => ({ money, bought, worth: paid * rates[money], each: (paid / bought) * rates[money] })).sort((a, b) => b.bought - a.bought);
    const [way] = ways, { paid, bought } = by[way.money], rate = rates[MONEY[name]];
    prices.set(name, { each: rate ?? way.each, as: { unit: way.money, each: paid / bought }, rough: !rate && (way.worth < divine || bought < FEW), thin: !rate && way.worth < LITTLE * divine });
  }
  return { rates, prices };
}
const nameOf = (id) => NAMES[id.replace("Metadata/Items/", "")];
