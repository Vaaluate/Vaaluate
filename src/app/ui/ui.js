import { wayOf } from "../view.js";
import { connectList, drawList, openAlone, placeList, showList } from "./currency.js";
export { drawList };

const $ = (id) => document.getElementById(id);
const card = $("card");
const ORBS = { divine: "Divine Orb", exalted: "Exalted Orb", chaos: "Chaos Orb" };
let view = null, listingsOpen = false, top = null, changed = false; // `changed` while the player has changed something that hasn't been searched yet

let waitUntil = 0, ticking = 0; // while the trade site wants no more searches
let demo = false, act = {}, size = 1;
const SIZES = { small: 0.85, normal: 1, large: 1.3 };
export function setSize(name) { size = SIZES[name] ?? 1; document.documentElement.style.setProperty("--size", size); }

/** A very small line at the bottom of the card while a newer version is out. */
export function setUpdate(version) {
  $("new").hidden = !version;
  $("new-text").textContent = `Version ${version} is out.`;
  if (!card.hidden) place();
}

/** `actions` is what the card asks for: search(indexes), openTrade(), close(). */
export function connect(actions) {
  act = actions; demo = actions.demo;
  connectList((wanted) => act.prices?.(wanted) ?? null, place);
  document.body.classList.toggle("demo", demo);
}

function draw() {
  card.hidden = false; endExplain();
  const onBase = document.activeElement?.classList.contains("base");
  nameOn($("name"), view.name, view.rarity, view.sub, view.base?.name);
  drawBase(onBase);
  card.dataset.plate = PLATES[view.rarity] ?? "white";
  drawPicture(view.picture ?? null);
  $("sub").textContent = view.sub ?? ""; $("sub").hidden = !view.sub || $("name").classList.contains("double");
  $("level").lastChild.textContent = view.level ?? ""; $("level").hidden = !view.level;
  $("kind").textContent = view.kind ?? ""; $("kind").hidden = !view.kind;
  $("flags").replaceChildren(...markTags(view.flags).map((m, i) => { m.classList.toggle("on", !!view.searched?.includes(view.flags[i])); return m; })); $("flags").hidden = !view.flags?.length;

  drawRate();

  $("modes").hidden = !view.modes?.length;
  $("modes").replaceChildren(...choices(view.modes, (mode) => { changed = false; act.setMode(mode); }));
  view.modes?.forEach((m, i) => { if (m.less) $("modes").children[i].append(" ", el("span", "less", m.less)); });
  const picks = view.leagues ?? (view.guesses?.length > 1 ? view.guesses : []);
  $("guesses").hidden = !picks.length;
  $("guesses").replaceChildren(...picks.map((g) => {
    const b = choice(g.name, !!g.on, () => (view.leagues ? act.setLeague(g.id) : act.guess(g.name)));
    if (g.picture) { const img = Object.assign(el("img"), { src: g.picture, alt: "" }); img.onerror = () => img.remove(); b.prepend(img); }
    return b;
  }));
  drawTrend();

  const active = document.activeElement, focused = active?.closest?.("[data-index]")?.dataset.index, end = active?.dataset?.end, caret = active?.selectionStart;
  const groups = Object.groupBy(view.lines, (l) => (l.block === "numbers" || l.block === "needs" ? "facts" : "mods"));
  const rows = (list = []) => list.map((l, i) => drawLine(l, i > 0 && l.block !== list[i - 1].block));
  const scrolled = $("lines").scrollTop;
  $("fact-lines").replaceChildren(...rows(groups.facts));
  $("mod-lines").replaceChildren(...rows(groups.mods));
  $("lines").scrollTop = scrolled;
  fitExtras();
  $("body").classList.toggle("with-boxes", view.lines.some((l) => l.range));
  if (focused) {
    const row = $("body").querySelector(`[data-index="${focused}"]`), input = end && row?.querySelector(`[data-end="${end}"]`);
    (input || row)?.focus({ preventScroll: true });
    if (input) input.setSelectionRange(caret, caret);
  }

  $("note").hidden = !view.note;
  $("note").textContent = view.note ?? "";

  const p = view.price;
  drawWorth();
  $("single").hidden = !!view.fixed || view.state === "ready";
  $("price").hidden = !p;
  if (p) { const src = `assets/${p.unit}.png`; if ($("icon").getAttribute("src") !== src) $("icon").src = src; $("icon").alt = ORBS[p.unit]; }
  if (p) amount($("amount"), p);
  $("detail").textContent = p && view.state === "loading" ? "" : view.detail; // the last price fades instead
  $("trade").hidden = !view.url;
  drawListings();
  $("tail").hidden = $("trade").hidden && $("listings-toggle").hidden && !view.pages;
  $("db").hidden = $("wiki").hidden = !view.pages;
  showChanged();
  card.classList.toggle("quiet", !p); card.classList.toggle("ready", view.state === "ready");
  place();
}

function drawRate() {
  $("rate-text").hidden = !view.rate;
  $("rate-amount").textContent = view.rate?.exalted ?? "";
  $("rate-age").textContent = view.rate?.age ?? view.rateNote ?? "";
}
/** The divine rate can arrive after the card is drawn. */
export function setRate(rate) { if (view) { view = { ...view, ...rate }; drawRate(); } }

/** The base on the nameplate works like a line: with the grey bar, only that base is searched. */
function drawBase(focused) {
  const b = $("name").querySelector(".base");
  if (!b) return;
  b.role = "button"; b.tabIndex = 0; b.ariaLabel = `Search only ${view.base.name}`;
  b.setAttribute("aria-pressed", view.base.on);
  const flip = () => { view.base = { ...view.base, on: !view.base.on }; changed = true; draw(); };
  b.onclick = flip;
  b.onkeydown = (e) => { if (e.key === " ") { e.preventDefault(); flip(); } };
  if (focused) b.focus({ preventScroll: true });
}

const PLATES = { Rare: "rare", Unique: "unique", Magic: "magic", Gem: "gem", Currency: "currency" };
/**
 * An item's name on the game's own nameplate for its rarity, in the game's colour. As in the game, rare and unique items have
 * their base on the plate too, on a taller one. A long name is set smaller, down to where it has to take two lines.
 */
function nameOn(h, name, rarity, base, mark) {
  const plate = /(^| )Runemastered /.test(`${name} ${base ?? ""}`) ? "runic" : PLATES[rarity] ?? "white", both = base && (rarity === "Rare" || rarity === "Unique");
  const lines = [name, ...(both ? [base] : [])].map((t) => {
    const at = mark ? t.lastIndexOf(mark) : -1; // a magic item has its base in the middle of its name
    return at < 0 ? el("span", "", t) : el("span", "", t.slice(0, at), el("b", "base", mark), t.slice(at + mark.length));
  });
  h.replaceChildren(...lines);
  h.className = `on-${plate}${rarity ? ` r-${rarity.toLowerCase()}` : ""}${both ? " double" : ""}`;
  const fits = (line) => line.offsetWidth <= h.clientWidth - parseFloat(getComputedStyle(h).paddingLeft) * 2 + 1;
  for (const line of lines) {
    line.style.fontSize = "";
    let px = parseFloat(getComputedStyle(line).fontSize);
    while (!fits(line) && px > 17) line.style.fontSize = `${--px}px`;
  }
  h.classList.toggle("wrap", !lines.every(fits));
}

/** Currency has one row to itself: its picture, what the stack is worth, and a very small graph. Numbers and icons, no words. */
function drawWorth() {
  const w = view.worth, fixed = !!view.fixed;
  card.classList.toggle("fixed", fixed);
  $("worth").hidden = !fixed;
  if (fixed) $("worth").append($("trend")); else $("note").after($("trend"));
  if (!fixed) return;
  if (!w) return $("worth-text").replaceChildren(el("p", "says", view.detail));
  const sign = (id) => $(id).content.cloneNode(true);
  const big = el("p", "big", w.asks ? countBox(w.count) : el("em", "", w.count), sign("swap"), el("strong", "", ...(w.rough ? [sign("about")] : []), w.amount), orb(w.unit));
  const also = w.also ? [el("i", "", "="), w.also.amount, orb(w.also.unit)] : [];
  const small = w.many && w.each ? [`${w.count} × ${w.each}`] : also;
  const typing = document.activeElement?.id === "count", caret = document.activeElement?.selectionStart;
  $("worth-text").replaceChildren(big, ...(small.length ? [el("p", "small", ...small)] : []));
  for (let px = 38; px > 20 && big.scrollWidth > big.clientWidth; ) big.style.fontSize = `${--px}px`;
  if (typing) { $("count").focus({ preventScroll: true }); $("count").setSelectionRange(caret, caret); }
}
/** Some things pile up in the stash, but the game copies them as a single one. The player can type how many there are. */
function countBox(count) {
  const box = Object.assign(el("input"), { id: "count", type: "text", inputMode: "numeric", value: count.replace(/,/g, ""), maxLength: 5, ariaLabel: "How many you have", title: "Type how many you have", autocomplete: "off", spellcheck: false });
  const fit = () => { box.style.width = `calc(${Math.max(1, box.value.length)}ch + 14px)`; };
  box.oninput = () => { box.value = box.value.replace(/\D/g, ""); if (Number(box.value) > 0) act.setCount(Number(box.value)); else fit(); };
  box.onfocus = () => box.select();
  box.onpointerdown = box.onmousedown = (e) => { if (document.activeElement !== box) { e.preventDefault(); box.focus(); } };
  box.onblur = () => { if (!(Number(box.value) > 0) && box.isConnected) drawWorth(); };
  box.onkeydown = (e) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); box.blur(); } }; // the next Esc closes the card
  fit();
  return box;
}

/**
 * Keeps every line in the middle of the card, by leaving as much room on both sides as the wider of its tier and its tag needs.
 * A line with a score leaves each side only what it needs, or it would often take two rows.
 */
function centre(rows) {
  const wide = (row, what) => row.querySelector(what)?.offsetWidth ?? 0;
  const sides = rows.map((row) => { // read them all first, then write
    const left = Math.max(wide(row, ".tiers"), row.querySelector(".range") ? 22 : 0), tag = wide(row, ".marks"), score = wide(row, ".score"), right = tag && score ? tag + 40 : tag + score, both = Math.max(left, right);
    return row.querySelector(".score") ? [left, right] : [both, both];
  });
  rows.forEach((row, i) => { row.style.setProperty("--left", `${sides[i][0]}px`); row.style.setProperty("--right", `${sides[i][1]}px`); });
}
/** A line's range and mod name show beside its text while it is pointed at. Where there is no room for both, they take the place of its tier and its tag. */
function fitExtras() {
  const rows = [...$("mod-lines").children];
  for (const row of rows) row.classList.remove("tight-range", "tight-name", "no-name");
  centre(rows);
  const at = (row, what) => row.querySelector(what)?.getBoundingClientRect();
  const found = rows.map((row) => {
    const text = at(row, ".text > span"), range = at(row, ".range"), name = at(row, ".mod-name");
    return { row, room: (text.left - row.getBoundingClientRect().left) / size, range: range && range.right > text.left, name: name && name.left < text.right };
  });
  for (const { row, room, range, name } of found) {
    row.style.setProperty("--room", `${room - 8}px`);
    row.classList.toggle("tight-range", !!range); row.classList.toggle("tight-name", !!name);
  }
  // A name with a word that is too long even then is left to the tooltip.
  const names = found.filter((f) => f.name).map(({ row }) => [row, row.querySelector(".mod-name")]);
  for (const [row, name] of names.filter(([, n]) => n.scrollWidth > n.clientWidth + 1 || n.offsetHeight > 26)) { row.classList.add("no-name"); row.title = name.textContent; }
}

/** What a list hides past its edges fades out, so that it shows there is more. */
function fade(box) {
  box.classList.toggle("above", box.scrollTop > 1);
  box.classList.toggle("below", box.scrollTop + box.clientHeight < box.scrollHeight - 1);
}
for (const id of ["lines", "way-mods"]) $(id).addEventListener("scroll", () => { fade($(id)); endExplain(); }, { passive: true });

/** "27-36 (fire), 9-13 (cold)" with each kind of damage in its own colour instead of a word. */
const valueOf = (text) => text.split(/(, )/).map((part) => { const [, n, kind] = /^(.+) \((fire|cold|lightning|chaos)\)$/.exec(part) ?? []; return n ? Object.assign(el("span", kind, n), { title: `${kind[0].toUpperCase()}${kind.slice(1)}` }) : part; });

document.fonts.addEventListener("loadingdone", () => { fitExtras(); if (view?.fixed) drawWorth(); }); // the font may arrive after the first price is drawn, and is narrower
const orb = (unit) => Object.assign(el("img"), { src: `assets/${unit}.png`, alt: ORBS[unit] });
/** "≈ 2 divine". The sign is drawn, because the font has none that fits. */
function amount(into, { amount: n, unit }) {
  const sign = $("about").content.cloneNode(true);
  into.replaceChildren(sign, ` ${n} `, el("span", "unit", unit));
  return into;
}

/** One line of the item, with its number boxes in the panel on the right. Pointing at it shows its tier's range and the mod's name. */
function drawLine(l, first) {
  const words = el("span", "", l.text), row = el("div", first ? "line block" : "line", el("span", "text", words, ...(l.from ? [el("span", "from", l.from)] : [])));
  const [label, value] = /^(.+?): (.+)$/.exec(l.text)?.slice(1) ?? [];
  if (value && (l.block === "numbers" || l.block === "needs")) words.replaceChildren(`${label}: `, el("b", "", ...valueOf(value)));
  row.dataset.block = l.block;
  if (l.dps) row.classList.add("dps");
  if (l.index === undefined) { // nothing to search for
    row.classList.add("plain"); row.classList.toggle("off", !!l.off);
    if (l.marks?.length) row.append(el("span", "marks", ...markTags(l.marks)));
    return row;
  }
  row.role = "button"; row.tabIndex = 0; row.dataset.index = l.index;
  row.setAttribute("aria-pressed", l.on);
  if (l.tiers.length || l.rolls) row.prepend(el("span", "tiers", ...(l.tiers.length ? [tierTags(l.tiers)] : []), ...(l.roll ? [el("span", "roll", l.roll)] : []), ...(l.rolls ? [el("span", "range", l.rolls)] : [])));
  const marks = l.marks.filter((m) => m !== "rune" || !l.from); // the rune's name under the text says it already, and a tag would push a long line off centre
  if (marks.length) row.append(el("span", "marks", ...markTags(marks)));
  if (l.mod) row.append(el("span", "mod-name", l.mod));
  if (l.score !== undefined) row.append(scoreOf(l, row));
  const flip = () => { l.on = !l.on; changed = true; draw(); };
  row.onclick = flip;
  row.onkeydown = (e) => { if (e.target === row && e.key === " ") { e.preventDefault(); flip(); } };
  if (l.range) row.append(numberBoxes(l, row));
  return row;
}

/** How much buyers want the mod, at the right edge. Pointing at the number says what it means. */
function scoreOf(l, row) {
  const score = el("span", "score", String(l.score));
  score.title = ""; // or the line's own tooltip would cover the box
  score.role = "img"; score.ariaLabel = `Score: ${l.score} out of 100. ${l.says}`;
  score.onmouseenter = () => explain(l, row);
  score.onmouseleave = endExplain;
  row.classList.add("scored");
  return score;
}
function explain(l, row) {
  const box = $("why"), at = row.getBoundingClientRect(), c = card.getBoundingClientRect();
  box.querySelector("b").textContent = `Score: ${l.score} out of 100`;
  box.querySelector("p").textContent = l.says;
  box.hidden = false;
  const h = box.offsetHeight * size, below = at.bottom + 2 + h <= innerHeight - EDGE;
  box.style.top = `${((below ? at.bottom + 2 : at.top - 2 - h) - c.top) / size}px`;
}
function endExplain() { $("why").hidden = true; }

/** The least and the most to search for. An empty box means no limit. Changing a number also adds its line to the search. */
function numberBoxes(l, row) {
  const field = (end) => Object.assign(el("input"), { type: "text", inputMode: "decimal", value: l.range[end] ?? "", placeholder: end, ariaLabel: `${end === "min" ? "At least" : "At most"}, for ${l.text}`, autocomplete: "off", spellcheck: false });
  const min = field("min"), max = field("max");
  min.dataset.end = "min"; max.dataset.end = "max";
  const read = (f) => { const t = f.value.trim().replace(",", "."), n = Number(t); f.setAttribute("aria-invalid", !!t && !Number.isFinite(n)); return t === "" ? null : n; };
  const change = () => {
    const next = { min: read(min), max: read(max) };
    if (![next.min, next.max].every((n) => n === null || Number.isFinite(n)) || (next.min === l.range.min && next.max === l.range.max)) return;
    l.range = next; l.edited = l.on = changed = true;
    row.setAttribute("aria-pressed", true);
    showChanged(); place();
  };
  const boxes = el("span", "boxes", min, max);
  boxes.onclick = (e) => e.stopPropagation();
  for (const f of [min, max]) {
    f.oninput = change;
    f.onfocus = () => f.select();
    f.onpointerdown = f.onmousedown = (e) => { if (document.activeElement !== f) { e.preventDefault(); f.focus(); } }; // or the click would put the cursor in the middle of the number
    f.onkeydown = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); row.focus(); } // Esc leaves the box first, then closes the card
    };
  }
  return boxes;
}

/** The prices on the card fade once they no longer belong to the lines on it. */
function showChanged() {
  const left = Math.ceil((waitUntil - Date.now()) / 1000);
  const first = view.state === "ready";
  $("again").hidden = !first && !changed && !waitUntil && !view.failed;
  $("again").disabled = left > 0;
  $("again").textContent = left > 0 ? `Search again in ${left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : `${left} s`}` : first ? "Search" : "Search again";
  clearTimeout(ticking);
  if (left > 0) ticking = setTimeout(showChanged, 1000);
  card.classList.toggle("busy", (changed && !first) || view.state === "loading");
}

function choice(label, on, pick) {
  const b = el("button", "", el("span", "", label));
  b.type = "button"; b.setAttribute("aria-pressed", on);
  b.onclick = () => { if (!on) pick(); };
  return b;
}
const choices = (list = [], pick) => list.map((c) => choice(c.label, c.on, () => pick(c.id)));

function drawTrend() {
  const t = view.trend;
  $("trend").hidden = !t;
  if (!t) return;
  const line = `M${t.points.map((p) => `${p.x} ${p.y}`).join("L")}`;
  $("graph").className = wayOf(t.total);
  $("trend-line").setAttribute("d", line);
  $("trend-area").setAttribute("d", `${line}V56H0Z`);
  $("trend-start").setAttribute("d", `M0 ${t.start}H100`);
  showDay(t.points.length - 1);
}
function showDay(i) {
  const { points } = view.trend, p = points[i];
  const small = view.fixed && i === points.length - 1; // no room for words, so only how much it moved in all
  $("trend-when").textContent = small ? "" : p.when;
  $("trend-text").textContent = small ? view.trend.total : view.fixed && i === 0 ? "0%" : p.text;
  $("trend-text").className = wayOf($("trend-text").textContent);
  Object.assign($("trend-dot").style, { left: `${p.x}%`, top: `${(p.y / 56) * 100}%` });
  $("trend-day").style.left = `${p.x}%`;
}
// Pointing at the graph shows the nearest day.
$("trend").addEventListener("mousemove", (e) => {
  const box = $("graph").getBoundingClientRect(), last = view.trend.points.length - 1;
  $("trend").classList.add("pointing");
  showDay(Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * last));
});
$("trend").addEventListener("mouseleave", () => { $("trend").classList.remove("pointing"); if (view.trend) showDay(view.trend.points.length - 1); });
/** The trend can arrive before or after the price. */
export function addTrend(trend) { view = { ...view, trend }; drawTrend(); place(); }

/** The picture on the currency card. */
function drawPicture(src) {
  const img = $("picture"), show = (on) => { img.hidden = !on; };
  if (img.dataset.src === String(src)) return;
  img.dataset.src = String(src);
  show(!!src);
  img.onerror = () => { show(false); place(); };
  if (src) img.src = src; else img.removeAttribute("src");
}

function el(tag, className, ...children) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}

/** "P1" is a prefix of the best tier and "S3" a suffix of the third best. */
function tierTags(tiers) {
  const tags = el("span", "tags", ...tiers.map((t) => el("b", `${t[0].toLowerCase()}${t.slice(1) === "1" ? " top" : ""}`, t)));
  tags.role = "img"; tags.ariaLabel = tiers.map((t) => `${{ P: "Prefix, tier", S: "Suffix, tier" }[t[0]] ?? "Tier"} ${t.replace(/^\D/, "")}`).join(", ");
  return tags;
}

/** Worded as well as coloured, so nobody has to learn a colour key. */
function markTags(marks = []) {
  return marks.map((m) => el("span", `mark m-${m.toLowerCase()}`, m[0].toUpperCase() + m.slice(1)));
}

function drawListings() {
  const rows = view.listings ?? [];
  endPeek();
  $("listings-toggle").hidden = !rows.length;
  $("listings-toggle").ariaExpanded = String(listingsOpen);
  $("listings-toggle").firstElementChild.replaceChildren("Listings", el("em", "", view.total > rows.length ? `${rows.length} of ${view.total.toLocaleString("en-GB")}` : rows.length === 1 ? "only 1" : `all ${rows.length}`));
  $("listings-box").hidden = $("listings-toggle").hidden || !listingsOpen;
  // A column that no listing has anything for is left out, such as DPS on a ring.
  const columns = [["level", "Level", 44], ["dps", "DPS", 50], ["stock", "Stock", 58]].filter(([id]) => rows.some((l) => l[id]) && (id !== "dps" || view.lines.some((l) => l.dps)));
  $("listings").style.setProperty("--columns", `36px minmax(78px, max-content) ${columns.map((c) => `${c[2]}px`).join(" ")} 1fr max-content`);
  $("listings").replaceChildren(...(rows.length ? [el("div", "listing heads", ...["", "Price", ...columns.map((c) => c[1]), "Seller", rows.some((l) => l.age) ? "Listed" : ""].map((t) => el("span", "", t)))] : []), ...rows.map((l) => {
    const price = el("span", "ask", el("b", "", l.amount)), picture = Object.assign(el("img"), { src: l.icon ?? "", alt: l.currency, title: l.currency });
    if (l.icon) { picture.onerror = () => picture.replaceWith(` ${l.currency}`); price.append(picture); } else price.append(` ${l.currency}`);
    const row = el("div", "listing", price, ...columns.map(([id]) => el("span", "", l[id])), el("span", "seller", l.seller), el("span", "age", l.age));
    if (l.item) {
      const eye = el("button", "eye");
      eye.type = "button"; eye.ariaLabel = `See ${l.item.name}, ${l.amount} ${l.currency}`;
      eye.setAttribute("aria-describedby", "peek");
      eye.onmouseenter = eye.onfocus = () => peek(l.item);
      eye.onmouseleave = eye.onblur = endPeek;
      row.prepend(eye);
    } else row.prepend(el("span"));
    return row;
  }));
}

function endPeek() { $("peek").hidden = true; card.classList.remove("peeking"); $("currency").classList.remove("behind"); }

/** The whole listed item, against the card's edge with the nameplates level, for as long as the eye is hovered. It takes the place of the number boxes. */
function peek(item) {
  const mod = (m) => el("p", `mod ${m.shared?.match ?? ""} b-${m.marks[0] ?? ""}`, ...(m.tiers.length ? [el("span", "tiers", tierTags(m.tiers))] : []), el("span", "text", el("span", "", m.text), ...(m.shared?.own ? [el("span", "from", m.shared.own)] : [])), ...(m.marks.length ? [el("span", "marks", ...markTags(m.marks))] : []));
  const fact = ({ text, match = "" }) => { const [, label, value] = /^(.+?): (.+)$/.exec(text) ?? []; return el("p", `level ${match}`, el("span", "text", el("span", "", ...(value ? [`${label}: `, el("b", "", ...valueOf(value))] : [text])))); };
  const block = (lines) => (lines.length ? [el("section", "", ...lines)] : []);
  const name = el("h2");
  const box = $("peek");
  const group = (m) => (m.skill ? "skill" : m.marks[0] ?? "");
  box.replaceChildren(
    el("header", "", name, ...(item.base && item.rarity !== "Rare" && item.rarity !== "Unique" ? [el("p", "", item.base)] : []), ...item.properties.map(fact), ...(item.itemLevel ? [fact({ text: `Item Level: ${item.itemLevel}` })] : [])),
    ...Object.values(Object.groupBy(item.before, group)).flatMap((ms) => block(ms.map(mod))), ...block(item.mods.map(mod)),
    ...(item.flags.length ? [el("section", "", el("p", "marks", ...markTags(item.flags)))] : []),
  );
  box.hidden = false;
  nameOn(name, item.name, item.rarity, item.base, item.sameBase);
  centre([...box.querySelectorAll(".mod")]);
  box.dataset.plate = PLATES[item.rarity] ?? "white";
  const c = card.getBoundingClientRect(), w = box.offsetWidth * size, h = box.offsetHeight * size, edge = size; // the two share a border
  const left = c.right - edge + w > innerWidth && c.left + edge - w >= 0;
  // With no room on either side it covers the end of the listings, but never the eyes.
  box.style.left = `${left ? c.left + edge - w : Math.min(c.right - edge, innerWidth - w)}px`;
  card.classList.toggle("peeking", !left);
  const list = $("currency").getBoundingClientRect(), at = parseFloat(box.style.left);
  $("currency").classList.toggle("behind", at < list.right && at + w > list.left); // it makes way for the item, and comes back after
  const level = $("name").getBoundingClientRect().top - (name.getBoundingClientRect().top - box.getBoundingClientRect().top);
  box.style.top = `${Math.max(8, Math.min(level, innerHeight - h - 8))}px`;
}

const LISTINGS = 262; // how tall the listings are when they open
const WIDTH = 420, BOXES = 146, EDGE = 8;
/**
 * Where the player left the card: the middle of its top edge, as a part of the game window, so that it still fits after a change of resolution or card size.
 * Null is its usual place. `locked` is the pin, which only keeps it from being dragged.
 */
let { spot, locked } = readPlace();
function readPlace() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem("place")); } catch { /* the usual place */ }
  return { spot: [p?.x, p?.y].every((n) => n >= 0 && n <= 1) ? { x: p.x, y: p.y } : null, locked: !!p?.locked };
}
function keepPlace() { try { localStorage.setItem("place", JSON.stringify({ ...spot, locked })); } catch { /* it lasts until Vaaluate closes */ } }
const within = (n, least, most) => Math.round(Math.max(least, Math.min(n, most)));

/** Near the top of the game window, at the same height for every item, or where the player put it. A tall card starts higher, so opening its listings doesn't move it. */
function place() {
  const boxes = !card.hidden && $("body").classList.contains("with-boxes") ? BOXES * size : 0, w = WIDTH * size, h = card.hidden ? 0 : card.offsetHeight * size;
  if (!card.hidden && !spot) top ??= Math.min(innerHeight * 0.14, innerHeight - EDGE - h - (view.fixed || listingsOpen ? 0 : LISTINGS * size));
  const middle = demo && !spot ? 32 + w / 2 : innerWidth * (spot?.x ?? 0.5), high = spot ? spot.y * innerHeight : card.hidden ? innerHeight * 0.14 : top; // the demo window needs the room on the right for a listed item
  const x = within(middle - w / 2, EDGE, innerWidth - EDGE - w - boxes), y = within(high, EDGE, innerHeight - EDGE - h);
  if (!card.hidden) { card.style.left = `${x}px`; card.style.top = `${y}px`; }
  $("pin").ariaPressed = String(locked);
  $("pin").title = $("pin").ariaLabel = locked ? "Unpin it, to move it again" : "Pin it here";
  $("rate").classList.toggle("locked", locked);
  $("unmove").hidden = !spot;
  fade($("lines"));
  placeList({ x, y, right: x + w + boxes, height: card.hidden ? 640 : card.offsetHeight }, size);
}

// The top bar moves the card, unless it is pinned.
let held = null;
$("rate").onpointerdown = (e) => {
  if (e.button || locked || e.target.closest("button")) return;
  $("rate").setPointerCapture(e.pointerId);
  held = { x: e.clientX - card.offsetLeft, y: e.clientY - card.offsetTop, from: e, far: false };
};
$("rate").onpointermove = (e) => {
  if (!held) return;
  held.far ||= Math.hypot(e.clientX - held.from.clientX, e.clientY - held.from.clientY) > 3; // a click isn't a move
  if (!held.far) return;
  $("rate").classList.add("moving");
  spot = { x: (e.clientX - held.x + (WIDTH * size) / 2) / innerWidth, y: (e.clientY - held.y) / innerHeight };
  endPeek(); place();
};
$("rate").onpointerup = $("rate").onpointercancel = () => {
  if (held?.far) { spot = { x: (card.offsetLeft + (WIDTH * size) / 2) / innerWidth, y: card.offsetTop / innerHeight }; keepPlace(); } // where it ended up, which is always on the screen
  held = null;
  $("rate").classList.remove("moving");
};
$("pin").onclick = () => { locked = !locked; keepPlace(); place(); };
$("unmove").onclick = () => { spot = top = null; locked = false; keepPlace(); place(); };

const picked = () => view.lines.filter((l) => l.index !== undefined).map((l) => ({ index: l.index, on: l.on, range: l.edited ? l.range : null }));
/** Waits for a press, so that several changes cost one search. After a pause it asks the same again. */
function search() {
  if (waitUntil > Date.now()) return;
  waitUntil = 0;
  if (!changed) return act.retry();
  changed = false;
  view = { ...view, state: "loading", failed: false, detail: "Checking listings" };
  draw();
  act.search(picked(), view.base?.on);
}

export function show(v) {
  waitUntil = v.waitMs ? Date.now() + v.waitMs : 0;
  $("tags").hidden = $("mark").hidden = true; closeWay();
  if (v.fresh) { changed = false; top = null; listingsOpen = false; }
  showList(!!v.list, v.fresh);
  // What the player has changed since this was asked for stays, for the next search.
  view = { lines: [], price: null, ...v, ...(changed && { lines: view.lines, base: view.base }) };
  draw();
}
/** Changes part of the card and leaves the rest, such as the last price, until the new one arrives. */
export function update(v) {
  if (v.state) view.failed = false;
  view = { ...view, ...v };
  draw();
}
export function hide() { changed = false; showList(false); clearTimeout(ticking); endPeek(); closeWay(); for (const id of ["card", "tags", "mark"]) $(id).hidden = true; }

/** The price list on its own, for when there was no item to price. `key` is the one that prices an item. */
export function showPrices(key) {
  hide();
  $("how-key").textContent = key;
  openAlone();
  place();
}

/** The waystone screen: whether it is dangerous, then its mods, with the marked ones first. `hint` is the player's key, when there was no waystone under the cursor. */
let way = null, wayOut = 0;
export function showWaystone(w, hint) {
  hide();
  way = w;
  $("way").hidden = false;
  $("way").classList.toggle("hint", !w);
  for (const id of ["way-head", "way-mods", "way-flags", "way-facts"]) $(id).hidden = !w;
  if (!w) {
    $("way-says").className = "";
    $("way-says").replaceChildren("Hover over a waystone, then press ", el("b", "", hint));
    wayOut = setTimeout(() => act.close(), 2500);
    return placeWay();
  }
  nameOn($("way-name"), w.name, w.rarity, w.sub);
  $("way").dataset.plate = PLATES[w.rarity] ?? "white";
  $("way-flags").replaceChildren(...markTags(w.flags)); $("way-flags").hidden = !w.flags.length;
  $("way-facts").replaceChildren(...w.facts.map((f) => el("p", "", f.label, el("b", "", f.value)))); $("way-facts").hidden = !w.facts.length;
  $("way-facts").style.setProperty("--rows", Math.ceil(w.facts.length / 2));
  // The order is settled when it opens, so that a mod never moves away from the cursor as it is marked.
  const marked = w.mods.filter((m) => act.dangers.has(m.danger)), rest = w.mods.filter((m) => !marked.includes(m));
  $("way-mods").replaceChildren(...marked.map(wayMod), ...(marked.length && rest.length ? [el("i", "divider")] : []), ...rest.map(wayMod));
  $("way-mods").hidden = !w.mods.length;
  $("way-mods").scrollTop = 0;
  drawDangers();
  placeWay();
}
function closeWay() { $("way").hidden = true; way = null; clearTimeout(wayOut); }

/** Clicking anywhere on it marks it as dangerous, on this waystone and every later one. */
function wayMod(m) {
  const b = el("button", "way-mod", m.text);
  b.type = "button"; b.dataset.danger = m.danger;
  b.onclick = () => { act.markDanger(m.danger); drawDangers(); };
  return b;
}
function drawDangers() {
  let n = 0;
  for (const b of $("way-mods").querySelectorAll("button")) { const on = act.dangers.has(b.dataset.danger); b.setAttribute("aria-pressed", on); n += on; }
  $("way-says").className = n ? "bad" : "";
  $("way-says").textContent = !way.identified ? "Not identified yet" : !way.mods.length ? "No mods" : n ? `${n} dangerous mod${n === 1 ? "" : "s"}` : act.dangers.size ? "No dangerous mods" : "Click the mods you find dangerous";
}
/** Where the price card opens, or where the player put that. */
function placeWay() {
  if ($("way").hidden) return;
  const w = $("way").offsetWidth * size, h = $("way").offsetHeight * size;
  $("way").style.left = `${within(innerWidth * (spot?.x ?? 0.5) - w / 2, EDGE, innerWidth - EDGE - w)}px`;
  $("way").style.top = `${within(innerHeight * (spot?.y ?? 0.14), EDGE, innerHeight - EDGE - h)}px`;
  fade($("way-mods"));
}

/** One price tag to the left of each reward's name. */
export function showTags(tags) {
  hide();
  $("tags").replaceChildren(...tags.map((t) => {
    const e = el("p", t.best ? "best" : "");
    if (t.amount) {
      const orb = Object.assign(el("img"), { src: `assets/${t.unit}.png`, alt: ORBS[t.unit] });
      e.append(el("b", "", `${t.about ? "~" : ""}${t.amount}`), orb, ...(t.each ? [el("span", "", "each")] : []));
    } else e.append(el("span", "", t.note));
    e.style.right = `${innerWidth - t.x + 8}px`;
    e.style.top = `${t.y}px`;
    return e;
  }));
  $("tags").hidden = false;
}
// The window can reach its full size only after something is already drawn in it.
addEventListener("resize", () => { top = null; place(); placeWay(); });
// The tags belong to the rows as they were read, so scrolling the list puts them away.
addEventListener("wheel", () => { if (!$("tags").hidden) act.close(); }, { passive: true });
$("listings-toggle").onclick = () => { listingsOpen = !listingsOpen; draw(); };
$("again").onclick = search;
for (const site of ["db", "wiki"]) $(site).onclick = () => act.openPage(site);
$("trade").onclick = () => act.openTrade();
$("new").onclick = () => act.openSettings();
addEventListener("keydown", (e) => {
  if (e.key === "Escape") act.close();
  // Enter searches, unless it is being used on a button. A line that was just clicked has the focus, so only Space switches those.
  if (e.key === "Enter" && !e.repeat && !e.defaultPrevented && !card.hidden && !$("again").hidden && !e.target.closest?.("button, #currency")) { e.preventDefault(); search(); }
});
addEventListener("pointerdown", (e) => { if (!demo && $("mark").hidden && ![card, $("way"), $("currency")].some((c) => c.contains(e.target))) act.close(); });

/** Asks the player to drag a box around the rune window. Nothing on screen is read while they do. */
export function markArea(key) {
  hide();
  $("mark-key").textContent = key;
  $("mark-next").textContent = "You only do this once.";
  $("box").hidden = $("mark-save").hidden = true;
  $("mark").classList.remove("drawn");
  $("mark").hidden = false;
}
let start = null, box = null;
function drawBox(e) {
  const x = Math.max(0, Math.min(start.x, e.clientX)), y = Math.max(0, Math.min(start.y, e.clientY));
  box = { x, y, w: Math.min(innerWidth, Math.max(start.x, e.clientX)) - x, h: Math.min(innerHeight, Math.max(start.y, e.clientY)) - y };
  Object.assign($("box").style, { left: `${x}px`, top: `${y}px`, width: `${box.w}px`, height: `${box.h}px` });
}
$("mark").onpointerdown = (e) => {
  if ($("mark-help").contains(e.target)) return;
  $("mark").setPointerCapture(e.pointerId);
  start = { x: e.clientX, y: e.clientY };
  $("mark").classList.add("drawn");
  $("box").hidden = false; $("mark-save").hidden = true;
  drawBox(e);
};
$("mark").onpointermove = (e) => { if (start) drawBox(e); };
$("mark").onpointerup = (e) => {
  if (!start) return;
  drawBox(e); start = null;
  const fits = box.w > 150 && box.h > 80;
  $("mark-save").hidden = !fits;
  $("mark-next").replaceChildren(...(fits ? ["Not right? Drag again. Once it's saved, press ", el("b", "", $("mark-key").textContent), " for prices."] : ["That box is too small. Drag again."]));
};
$("mark-save").onclick = () => act.saveArea(box);
