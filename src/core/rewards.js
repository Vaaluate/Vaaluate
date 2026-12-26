// Reads the rewards out of the Runeshape Combinations window. Input is the words a screen reader found, with their boxes.
import { load } from "./data.js";

// Small text gets misread in the same few ways ("Orb" as "01b", "m" as "nn", "G" as "C,"), so both sides are written the misread way.
const squash = (s) => s.toLowerCase().replace(/[’'`]/g, "").replace(/\b[o0][r1l]b\b/g, "orb").replace(/\bc,/g, "g").replace(/nn|rn/g, "m").replace(/[^a-z0-9]+/g, " ").trim();
/** What sort of reward each is, "gem", "random" (can't be priced), "quest" (can't be traded) or null, and the amounts the game gives it in. */
const REWARDS = (await load("rewards.json")).map(([name, kind = null, counts = [1]]) => ({ name, kind, counts, key: squash(name) }));

/** Joins words into lines, top to bottom. A wide gap starts a new line, so a tooltip beside the window stays apart from it. */
export function toLines(words) {
  const lines = [];
  for (const w of [...words].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const mid = w.y + w.h / 2;
    const line = lines.findLast((l) => Math.abs(l.mid - mid) < 0.45 * Math.max(l.h, w.h));
    if (line) { line.words.push(w); line.h = Math.max(line.h, w.h); } else lines.push({ mid, h: w.h, words: [w] });
  }
  return lines.flatMap(({ words: ws, h }) => {
    ws.sort((a, b) => a.x - b.x);
    const parts = [[ws[0]]];
    for (let i = 1; i < ws.length; i++) (ws[i].x - ws[i - 1].x - ws[i - 1].w > 1.5 * h ? parts[parts.push([]) - 1] : parts.at(-1)).push(ws[i]);
    return parts;
  }).map((ws) => {
    const x = ws[0].x, y = Math.min(...ws.map((w) => w.y));
    return { text: ws.map((w) => w.text).join(" "), words: ws, x, y, right: Math.max(...ws.map((w) => w.x + w.w)), bottom: Math.max(...ws.map((w) => w.y + w.h)) };
  });
}

/** The amount as it was read, if the game gives that many. If not it was misread, and only sure when there is just one it could be. */
const amount = ({ counts }, read) => (counts.includes(read) ? read : counts.length === 1 ? counts[0] : null);

/**
 * "3x Perfect Regal Orb", "Skill Level 20: Rain of Blades", "Support: Healing Runes" or "Unique Ring", else null.
 * `count` is null when the name is clear but the number in front of it isn't: a guess could be ten times out.
 */
export function readReward(text) {
  const gem = GEM.exec(text);
  if (gem) {
    const [, level, title] = gem, hit = nearestGem(title), number = /(?:^|\s)([\dOlI]{1,2})$/.exec(level);
    return hit && (!level || number) ? { name: hit.name, kind: "gem", count: 1, level: number && digits(number[1]) } : { name: "", kind: "unread", count: 1, level: null };
  }
  const other = (r) => r.kind !== "gem";
  // The number goes first, or a long name would take "IX" for a few misread letters of its own.
  const [, number, name] = NUMBERED.exec(text) ?? [], counted = name && closest(name, other);
  if (counted) return { name: counted.name, kind: counted.kind, count: amount(counted, digits(number)), level: null };
  const bare = closest(text, other);
  if (bare) return { name: bare.name, kind: bare.kind, count: amount(bare), level: null };
  // Bits of the rune icons can land in front of the number, so try each place the name could start.
  const words = text.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const hit = closest(words.slice(i).join(" "), other);
    if (!hit) continue;
    return { name: hit.name, kind: hit.kind, count: amount(hit), level: null };
  }
  return null;
}
// "Skill Level 20: Rain of Blades" or "Support: Healing Runes". What stands before the colon is only ever a level.
const GEM = /\b(?:Skill|Support|Spirit)\b\s*([^:;.]{0,12}?)\s*[:;.]\s*(.+)$/i;
/** There are few gems, and the window says which rows are one. So a badly misread name will do, if no other gem comes near it. */
function nearestGem(text) {
  const key = squash(text), [first, second] = REWARDS.filter((r) => r.kind === "gem").map((r) => ({ r, off: distance(key, r.key) })).sort((a, b) => a.off - b.off);
  return first.off <= 1 || (first.off <= first.r.key.length * 0.4 && second.off - first.off >= 3) ? first.r : null;
}
// "3x Chaos Orb", with bits of the rune icons in front or not. Screen readers often take 1 and 0 for letters.
const NUMBERED = /(?:^|\s)([\dIlO|]{1,3})\s?[xX×]\s+(.+)$/;
const digits = (s) => Number(s.replace(/[Il|]/g, "1").replace(/O/g, "0"));

/** The one reward this could be, allowing a misread letter or so. Numbers must match, because levels differ in price. */
function closest(text, allowed) {
  const key = squash(text), numbers = key.match(/\d+/g)?.join() ?? "";
  let best = null, bestAt = Infinity, tie = false;
  for (const r of REWARDS) {
    if (!allowed(r)) continue;
    if (r.key === key) return r;
    if ((r.key.match(/\d+/g)?.join() ?? "") !== numbers) continue;
    const limit = Math.max(1, Math.floor(r.key.length / 7));
    if (Math.abs(r.key.length - key.length) > limit) continue;
    const d = distance(key, r.key);
    if (d > limit) continue;
    if (d < bestAt) { best = r; bestAt = d; tie = false; } else if (d === bestAt) tie = true;
  }
  return tie ? null : best;
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

// How the window writes a reward: "3x Chaos Orb" or "Skill Level 20: Rain of Blades". "Unique Ring" has no number. "1x" can come out as "DIX" or "Ixo".
const LISTED = /(?:^|\s)[\dIilLO|D']{0,3}\s?[xX×]o?\s|\b(?:Skill|Support|Spirit)\b[^:;.]*[:;.]\s/;
// The title is in a handwritten font that is hard to read, so one of its two words will do.
const TITLE = [["runeshape", 2], ["combinations", 3]];

/**
 * Every reward in view, with where its text sits. Nothing at all unless the rune window is clearly the one that is open: its title is in
 * view, or a reward is written the way it writes them. It can list a single one. Another window in the same place, such as the stash, can show an item's name.
 */
export function readPanel(words) {
  const lines = toLines(words);
  const found = lines.flatMap((l) => {
    const reward = readReward(l.text);
    // "3x" on its own to the left means a word between was missed, so this could be the wrong kind of orb.
    if (reward && reward.kind !== "gem" && !NUMBERED.test(l.text) && lines.some((o) => o.right < l.x && Math.abs(o.y - l.y) < l.bottom - l.y && /^[\dIlO|]{1,3}[xX×]$/.test(o.text))) return [];
    return reward ? [{ ...reward, listed: reward.kind === "random" || (reward.kind !== "unread" && LISTED.test(l.text)), x: l.x, y: l.y, right: l.right, bottom: l.bottom }] : [];
  });
  // Rewards all end at the window's right edge. If the marked box is a little too big, loot beside the window doesn't.
  const near = (a, b) => Math.abs(a.right - b.right) < 2 * Math.max(a.bottom - a.y, b.bottom - b.y);
  const lined = found.map((r) => found.filter((o) => near(o, r)));
  const rows = lined.reduce((most, some) => (some.length > most.length ? some : most), []);
  const title = lines.some((l) => squash(l.text).split(" ").some((word) => TITLE.some(([t, off]) => distance(word, t) <= off)));
  return title || rows.some((r) => r.listed) ? rows.map(({ listed, ...r }) => r) : [];
}

/** Two readings of the same picture put together. Each row is taken from the one that made out more of it. */
export function readBest(readings) {
  const worth = (r) => (r.kind === "unread" ? 0 : r.count ? 2 : 1), rows = [];
  for (const r of readings.flatMap(readPanel)) {
    const i = rows.findIndex((o) => Math.abs((o.y + o.bottom) - (r.y + r.bottom)) < o.bottom - o.y);
    if (i < 0) rows.push(r);
    else if (worth(r) > worth(rows[i])) rows[i] = r;
    else if (r.count && rows[i].count && r.name === rows[i].name && r.count !== rows[i].count) rows[i] = { ...rows[i], count: null }; // one of them is wrong, and nothing says which
  }
  return rows.sort((a, b) => a.y - b.y);
}
