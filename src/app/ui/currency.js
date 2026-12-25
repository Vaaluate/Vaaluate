// The list of prices to the left of the card. It folds away to a small arrow, and remembers that and the favourites.
import { wayOf } from "../view.js";

const $ = (id) => document.getElementById(id);
const WIDTH = 344, FOLDED = 28, LEAST = 420; // LEAST keeps the list useful beside a card as small as a currency's
const FIRST = ["Divine Orb", "Chaos Orb", "Orb of Annulment", "Vaal Orb"].map((id) => ({ id, kind: "Currency" })); // until the player picks their own

const saved = (() => { try { return JSON.parse(localStorage.getItem("currency")) ?? {}; } catch { return {}; } })();
let kind = "Currency", folded = !!saved.folded, favourites = Array.isArray(saved.favourites) ? saved.favourites : FIRST, read = () => null, wanted = false, alone = false, crowded = false, moved = () => {}; // `alone` while there is no card beside it, `crowded` while there is no room there
const save = () => { try { localStorage.setItem("currency", JSON.stringify({ folded, favourites })); } catch { /* it starts afresh next time */ } };

/** `rows({ query, kind, favourites })` gives what to list, or null while there are no prices. `place` puts the list beside the card again. */
export function connectList(rows, place) { read = rows; moved = place; }

function el(tag, className, ...children) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}
function svg(box, d) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  s.setAttribute("viewBox", box); s.setAttribute("aria-hidden", true); p.setAttribute("d", d); s.append(p);
  return s;
}
const STAR = "M12 2.5l2.9 6.2 6.7.8-5 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7-5-4.6 6.7-.8z";

/** An item's picture. One that can't be loaded leaves its space empty, so names stay in line. */
function pictureFrom(src) {
  const picture = Object.assign(el("img", "what"), { src: src ?? "", alt: "", hidden: !src, loading: "lazy" });
  picture.onerror = () => { picture.style.visibility = "hidden"; };
  return picture;
}

function drawRow(r) {
  const picture = pictureFrom(r.picture);
  const price = el("span", "cost", r.amount, Object.assign(el("img"), { src: `assets/${r.unit}.png`, alt: r.unit }));
  const graph = svg("0 0 100 56", r.line); graph.setAttribute("preserveAspectRatio", "none"); graph.classList.add(wayOf(r.change));
  const star = el("button", "star", svg("0 0 24 24", STAR));
  star.type = "button"; star.ariaLabel = `Favourite: ${r.name}`; star.setAttribute("aria-pressed", r.favourite);
  star.onclick = () => { favourites = r.favourite ? favourites.filter((f) => f.id !== r.id) : [...favourites, { id: r.id, kind: r.kind }]; save(); drawList(); };
  return el("li", r.rough ? "rough" : "", picture, Object.assign(el("span", "called", r.name.replace(/ (?=\d+\)$)/, "\u00a0"), ...(r.base ? [el("small", "", r.base)] : [])), { title: r.base ? `${r.name}, ${r.base}` : r.name }), price, graph, el("span", `week ${wayOf(r.change)}`, r.change), star);
}

export function drawList() {
  $("currency").hidden = !wanted || crowded;
  if (!wanted) return;
  $("currency").classList.toggle("folded", folded && !alone);
  $("currency").classList.toggle("alone", alone);
  $("how").hidden = !alone;
  $("fold").ariaExpanded = String(!folded);
  if (folded && !alone) return;
  const query = $("find").value.trim(), v = read({ query, kind, favourites }), at = $("currency-rows").scrollTop;
  $("currency-age").textContent = v?.age ?? "";
  const chosen = v?.kinds.flatMap((g) => g.kinds).find((k) => k.on);
  $("kind-now").replaceChildren(pictureFrom(chosen?.picture), el("span", "", chosen?.label ?? "Currency"));
  $("kinds").replaceChildren(...(v?.kinds ?? []).map((g) => el("div", "", ...(g.title ? [el("h3", "", g.title)] : []), ...g.kinds.map((k) => {
    const b = el("button", "", pictureFrom(k.picture), k.label);
    b.type = "button"; b.setAttribute("aria-pressed", k.on);
    b.onclick = () => { kind = k.id; $("find").value = ""; openKinds(false); drawList(); $("currency-rows").scrollTop = 0; };
    return b;
  }))));
  $("currency-rows").replaceChildren(...(v?.groups ?? []).flatMap((g) => [...(g.title ? [el("h3", "", g.title)] : []), el("ul", "", ...g.rows.map(drawRow))]),
    ...(v?.groups.some((g) => g.rows.length) ? [] : [el("p", "", query ? "Nothing by that name." : "No prices yet.")]));
  $("currency-rows").scrollTop = at;
}

/** `fresh` is for another item, where the last search has served its purpose. */
export function showList(on, fresh) {
  const same = wanted === on && !alone;
  wanted = on; alone = false;
  if (fresh || !on) { openKinds(false); $("find").value = ""; $("currency-rows").scrollTop = 0; }
  if (!same || fresh) drawList();
}

/** Opens it without a card, even if the player folds it away beside one. The cursor goes in the search box. */
export function openAlone() {
  showList(true, true);
  alone = true;
  drawList();
  $("find").focus();
}

/** Left of the card and as tall. Right of it, past the number boxes, where the left has no room, and not at all where neither has. */
export function placeList({ x, y, right, height }, size) {
  if (!wanted) return;
  const small = folded && !alone, gap = 8, width = (small ? FOLDED : WIDTH) * size, fits = ([at, open]) => open >= 0 && open + WIDTH * size <= innerWidth; // folded or not, so that opening it never makes it go
  const left = [[x - gap - width, x - gap - WIDTH * size], [right + gap, right + gap]].find(fits)?.[0] ?? (alone ? Math.max(0, Math.min(x, innerWidth - width)) : null);
  crowded = left === null;
  $("currency").hidden = crowded;
  $("currency").classList.toggle("right", left > x);
  $("currency").style.left = `${left}px`;
  $("currency").style.top = `${small ? y : Math.max(8, Math.min(y, innerHeight - 8 - LEAST * size))}px`;
  $("currency").style.height = small ? "" : `${Math.max(LEAST, Math.min(height, alone ? (innerHeight - y) / size - 8 : height))}px`;
}

function openKinds(on) { $("kinds").hidden = !on; $("kind-now").ariaExpanded = String(on); }
$("kind-now").onclick = () => openKinds($("kinds").hidden);
$("find").onfocus = () => openKinds(false);
$("fold").onclick = () => { folded = !folded; save(); drawList(); moved(); };
$("find").oninput = () => { drawList(); $("currency-rows").scrollTop = 0; };
$("find").onkeydown = (e) => { if (e.key === "Escape" && $("find").value) { e.stopPropagation(); $("find").value = ""; drawList(); } }; // the next one closes the card
