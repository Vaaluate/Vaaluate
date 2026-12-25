// Reads GGG's public history of the game's Currency Exchange: what everyone paid, hour by hour.
import { load } from "./data.js";

const NAMES = await load("exchange.json");
const TRADED = new Set(Object.values(NAMES));
/** Whether the game's exchange deals in this. */
export const isTraded = (name) => TRADED.has(name);
const MONEY = { "Exalted Orb": "exalted", "Chaos Orb": "chaos", "Divine Orb": "divine" };
const HOUR = 3_600_000;
const FEW = 5; // one odd deal would set the price

/** The start of the last hour that has finished, in milliseconds. The hour that is running can't be asked for. */
export const lastHour = (now) => Math.floor(now / HOUR) * HOUR - HOUR;

/**
 * Prices from one hour of one league: { rates, prices }, in exalted. A price is what was paid divided by how much was bought.
 * Most items are traded for exalted, chaos and divine at rates that don't quite agree, so an item is priced in the currency
 * it is shown in: divine if it is worth at least one, exalted if not. When hardly anyone paid with that, it goes by the currency that bought the
 * most of them, not the one with the most value: nobody can pay less than one chaos, so cheap items look dearer there.
 * `inDivine` is what one cost when paid for in divine, if that is how most were bought, because that is what a stack worth divines really fetches.
 * `rough` is when too little was paid in the currency it is shown in, or only a few were bought.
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
  const rates = { exalted: 1, chaos, divine }, prices = new Map([["Exalted Orb", { each: 1, rough: false }]]);
  for (const [name, by] of sold) {
    if (name === "Exalted Orb") continue;
    const ways = Object.entries(by).map(([money, { paid, bought }]) => ({ money, bought, worth: paid * rates[money], each: (paid / bought) * rates[money] })).sort((a, b) => b.bought - a.bought);
    const shownIn = ways[0].each >= divine && name !== "Divine Orb" ? "divine" : "exalted";
    const way = ways.find((w) => w.money === shownIn && w.worth >= divine) ?? ways[0];
    const { divine: d } = by, soldForDivine = d && ways[0].money === "divine" && d.paid >= FEW && d.bought >= FEW; // when few are, it's a handful of players overpaying
    prices.set(name, { each: way.each, ...(soldForDivine && { inDivine: d.paid / d.bought }), rough: way.money !== shownIn || way.worth < divine || way.bought < FEW });
  }
  return { rates, prices };
}
const nameOf = (id) => NAMES[id.replace("Metadata/Items/", "")];
