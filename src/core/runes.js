// Works out which runes and other augments are in an item. The game only copies what they add up to, not their names.
import { load } from "./data.js";

const RUNES = await load("runes.json");
/** What the game adds to some lines when it copies them. */
export const UNSCALABLE = / — Unscalable Value(?=\n|$)/g;
/** On one line. The game also breaks some lines halfway through a sentence. */
export const oneLine = (text) => text.replace(UNSCALABLE, "").replace(/\n(?=[a-z])/g, " ").replace(/\n/g, ", ");
const NUMBER = /[+-]?\d+(?:\.\d+)?/g;
const PLACE = { "Quarterstaves": "quarterstaff", "Staves": "staff", "Foci": "focus" };

/** The line without its numbers, so the same mod with another roll reads the same. */
export const patternOf = (text) => oneLine(text).replace(NUMBER, "#");
export const numbersOf = (text) => (text.match(NUMBER) ?? []).map(Number);

/** Whether this is something that goes in a socket. The trade site lists an item's own skill in the same place. */
export const isRune = (name) => names.has(name);
const names = new Set(RUNES.map(([name]) => name));

function fitting(item) {
  const own = PLACE[item.itemClass] ?? (item.itemClass ?? "").toLowerCase().replace(/s$/, "");
  const fits = (p) => p === item.group || p === own || (own === "shield" && /shield|targe/.test(p));
  return RUNES.flatMap(([name, places]) => Object.entries(places).filter(([p, lines]) => lines.length && fits(p)).map(([, lines]) => ({ name, lines })));
}

/**
 * The names behind each rune line: { line: [{ name, count }] }, or null when they can't be told apart.
 * Where several sets add up to the same numbers, the one with the fewest different runes is by far the most common.
 */
export function runesIn(item, lines) {
  if (!item.sockets || !lines.length) return null;
  const left = new Map(lines.map((l) => [patternOf(l), numbersOf(l)]));
  const seen = new Set();
  const options = fitting(item).filter((r) => {
    const key = `${r.name}|${r.lines}`;
    return !seen.has(key) && seen.add(key) && r.lines.every((l) => left.has(patternOf(l)));
  });
  const found = [];
  const take = (from, picked) => {
    if (picked.length && [...left].every(([p, ns]) => ns.every((n) => Math.abs(n) < 1e-6) && picked.some((r) => r.lines.some((l) => patternOf(l) === p)))) found.push([...picked]);
    if (picked.length === item.sockets) return;
    for (let i = from; i < options.length; i++) {
      const parts = options[i].lines.map((l) => [patternOf(l), numbersOf(l)]);
      if (parts.some(([p, ns]) => ns.some((n, k) => n * (left.get(p)[k] - n) < -1e-6))) continue; // it would overshoot
      for (const [p, ns] of parts) left.set(p, left.get(p).map((n, k) => n - ns[k]));
      take(i, [...picked, options[i]]);
      for (const [p, ns] of parts) left.set(p, left.get(p).map((n, k) => n + ns[k]));
    }
  };
  take(0, []);
  if (!found.length) return null;
  const kinds = (set) => new Set(set.map((r) => r.name)).size;
  const full = found.filter((s) => s.length === item.sockets), pool = full.length ? full : found;
  const fewest = Math.min(...pool.map(kinds)), best = pool.filter((s) => kinds(s) === fewest);
  if (best.length > 1) return null;
  return Object.fromEntries(lines.map((l) => {
    const names = best[0].filter((r) => r.lines.some((x) => patternOf(x) === patternOf(l))).map((r) => r.name);
    return [l, [...new Set(names)].map((name) => ({ name, count: names.filter((n) => n === name).length }))];
  }));
}
