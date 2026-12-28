// Runs in the overlay window: takes an item, prices it, and draws the card. The Rust side does everything outside the window.
import { essentials, parseItem } from "../core/parse.js";
import { marketName, modeFor, planSearch } from "../core/plan.js";
import { TradeClient, TradeError } from "../core/trade.js";
import { addMods } from "../core/data.js";
import { PriceChecker } from "../core/check.js";
import { Market } from "../core/market.js";
import { readBest } from "../core/rewards.js";
import { guessesView, kindsView, leagueView, pageOf, pagesOf, pricesView, readyView, waitsForSearch, rateView, resultView, rewardTags, searchView, trendView, waystoneView, withChoices } from "./view.js";
import { demoFetch } from "./demo.js";
import * as ui from "./ui/ui.js";

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const boot = () => invoke("boot");
const { settings, demo, update: newer, playing } = await boot();
// What the trade site last said about its limits, so that closing and opening the app doesn't forget it.
const store = {
  load() { try { return JSON.parse(localStorage.getItem("limits")); } catch { return null; } },
  save(limits) { try { localStorage.setItem("limits", JSON.stringify(limits)); } catch { /* the limits are learned again next time */ } },
};
const client = new TradeClient(demo ? { league: "Demo", fetch: demoFetch({ divine: demo.price || 3 }) } : { league: settings.league, fetch: throughApp, store });
const market = new Market(client, async (league, type) => {
  const r = await invoke("market_request", { league, kind: type, agent: client.userAgent });
  if (r.status !== 200) throw new Error(`poe.ninja answered ${r.status}`);
  return JSON.parse(r.body);
}, async (hour) => {
  const r = await invoke("exchange_request", { hour, agent: client.userAgent });
  if (r.status !== 200) throw new Error(`The exchange history answered ${r.status}`);
  return JSON.parse(r.body);
});
const checker = new PriceChecker(client, {}, demo ? undefined : (recent) => (recent ? market.recentBook() : market.getBook()));
// The divine rate and the leagues outlive a restart, which saves a request each.
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* it is asked for again next time */ } };
const saved = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
if (!demo) checker.rates = saved("rates");
if (!demo) market.loadAsked({ load: () => saved("gems"), save: (gems) => keep("gems", gems) });
// How long a search may be is learned from a refusal, which costs a request. It is asked again after a day.
let learned = saved("mostLines"); // "mostMods" was learned when each mod took four times the room
if (Date.now() - learned?.at < 86_400_000) checker.mostLines = learned.lines;
const dangers = new Set([saved("dangers") ?? []].flat().map((k) => k.replace(/\(-?#--?#\)/g, ""))); // waystone mods the player marked, without their numbers. 0.4.4 kept the range of a negative one
let current = null, job = 0, leagues = [], afterLeague = null, tolerance;
function apply(s) { tolerance = s.roll_margin / 100; ui.setSize(s.card_size); }
apply(settings);
ui.setUpdate(newer);

/** The trade site doesn't answer web pages from elsewhere, so requests go through the app. */
async function throughApp(url, { body, headers }) {
  const r = await invoke("trade_request", { path: url.slice(client.host.length), body: body ?? null, agent: headers["User-Agent"] });
  return { status: r.status, ok: r.status >= 200 && r.status < 300, headers: new Headers(r.headers), json: async () => JSON.parse(r.body) };
}

async function loadLeagues(fresh) {
  const last = !fresh && !demo && saved("leagues");
  if (Date.now() - last?.at < 43_200_000) leagues = last.leagues;
  else { leagues = await client.leagues(fresh); if (!demo) keep("leagues", { at: Date.now(), leagues }); }
  await invoke("set_leagues", { leagues });
}
// The trade site's own list of mods, so that ones from a patch can be searched before there is a new version. Only what the app's own list lacks is kept.
const MODS_AGE = 6 * 3600_000, IDLE = 15_000;
let mods = saved("mods"), modsDue = 0, modsTimer = null;
try { if (!demo && mods) addMods(mods.list, true); } catch { mods = null; }
/** Asks for a new one if it is old, once nothing has been searched for a while and there is plenty of the site's limit left. Until then the list it has will do. */
function freshMods() {
  if (demo) return;
  clearTimeout(modsTimer);
  if (Date.now() - Math.max(mods?.at ?? 0, 0) < MODS_AGE || Date.now() < modsDue) return;
  modsTimer = setTimeout(async () => {
    if (client.busy(3) || client.room("data") < 0.6) return;
    modsDue = Date.now() + 3600_000; // one that fails isn't asked for over and over
    try {
      const all = await client.mods(), added = addMods(all);
      if (!added) return;
      const live = new Set(all.map((m) => m.id));
      keep("mods", mods = { at: Date.now(), list: [...(mods?.list ?? []).filter((m) => live.has(m.id)), ...added] });
    } catch { /* the list it has stays */ }
  }, IDLE);
}
/** Asks for a league if the chosen one has ended, then carries on with `next`. */
function askLeague(next) {
  if (demo || !leagues.length || leagues.some((l) => l.id === client.league)) return false;
  current = null; afterLeague = next;
  ui.show(leagueView(client.league, leagues));
  return true;
}

/** Whatever goes wrong with an item, the player is told, because the overlay is already in front of the game. */
async function check(text) {
  const id = ++job;
  const least = essentials(text);
  for (const part of [text, least !== text && least]) if (part) try { return await checkItem(id, part); } catch { if (id !== job) return; } // a line that trips it up shouldn't cost the price of something sold by name
  if (id === job) { current = null; send({ state: "done", name: "Can't read this item", detail: "Something on this item is new to Vaaluate.", fresh: true }); }
}
async function checkItem(id, text) {
  if (askLeague(() => check(text))) return;
  let item;
  try { item = parseItem(text); } catch (e) { current = null; return send({ state: "done", name: "Can't read this item", detail: e.message, fresh: true }); }
  const guesses = guessesView(item);
  if (guesses.length === 1) item.guess = guesses[0].name;
  showCurrency();
  if (guesses.length > 1) {
    current = { item, plan: planSearch(item, { tolerance }), url: null };
    return send({ state: "done", ...searchView(item, current.plan), note: null, lines: [], detail: "Pick the unique you think it is", fresh: true });
  }
  await start(id, item, modeFor(item), true);
}

/** The currency list beside the card. Its prices arrive whenever they do, and the price check never waits for them. */
let book = null, tries = new Set(); // what has been asked for since the player last checked an item, so that a page that fails isn't asked for over and over
async function showCurrency() {
  if (demo) return;
  tries.clear();
  try { book = await market.getBook(); ui.drawList(); } catch { /* the list keeps the prices it has */ }
}

/** With no item under the cursor, the price list opens by itself, ready to search. */
function openList(key) {
  job++;
  if (askLeague(() => openList(key))) return;
  current = null;
  ui.showPrices(key);
  showCurrency();
}

/** `asked` is whether the player pressed Search. A rare item waits for that, so that looking one over costs no request. */
async function start(id, item, mode, fresh, asked = false) {
  const plan = planSearch(item, { mode, tolerance });
  const priced = !fresh && current?.item === item ? current.priced : new Map(); // the tabs of this item that have a price already
  current = { item, plan, url: null, trend: null, priced };
  if (waitsForSearch(item) && !asked) {
    const result = priced.get(tabOf(plan));
    if (!result) { if (!checker.divineRate() && !warming) warmUp(); return send({ ...readyView(item, plan), fresh }); }
    current = { ...current, plan: result.plan, url: result.url, result };
    return send(resultView({ item, ...result }));
  }
  const view = { state: "loading", ...searchView(item, plan), detail: "Checking listings" };
  if (fresh) send({ ...view, fresh }); else ui.update({ ...view, ...rateNow("loading") });
  if (!demo) showTrend(id, item);
  await run(id, plan, true);
}

const tabOf = (plan) => plan.mode;

/** Extra, so the price never waits for it and nothing is said if it fails. */
async function showTrend(id, item) {
  if (item.group !== "gem" && current.plan.kind !== "exchange") return;
  try {
    const trend = trendView(await market.getTrend(marketName(item)));
    if (id !== job || !trend) return;
    current.trend = trend;
    ui.addTrend(trend);
  } catch { /* no trend to show */ }
}

async function run(id, plan, auto, fit = true) {
  clearTimeout(modsTimer);
  try {
    const result = await checker.run(plan, { auto, fit });
    if (!demo) keep("rates", checker.rates);
    if (id !== job) return;
    current = { ...current, plan: result.plan, url: result.url, result };
    if (!plan.edited) current.priced.set(tabOf(plan), result);
    if (checker.mostLines && checker.mostLines !== learned?.lines) localStorage.setItem("mostLines", JSON.stringify(learned = { lines: checker.mostLines, at: Date.now() }));
    send({ ...resultView({ item: current.item, ...result }), trend: current.trend });
    freshMods();
  } catch (e) {
    if (e.code === "refused") await loadLeagues(true).catch(() => {}); // a league that has just ended is refused
    if (id !== job) return;
    const { item } = current;
    if (e.code === "refused" && askLeague(() => start(++job, item, modeFor(item), true, true))) return;
    current = { ...current, plan };
    send({ state: "done", ...searchView(current.item, plan), trend: current.trend, detail: e instanceof TradeError ? e.message : "The trade site's answer couldn't be read. Try again in a moment.", failed: true, waitMs: e.code === "rate_limited" ? e.retryMs : 0 });
  }
}

/** The waystone key only looks at the item's own text, so it never asks the trade site anything. */
function checkWaystone({ text, key }) {
  job++; current = null;
  let waystone = null;
  try { waystone = text && waystoneView(parseItem(text)); } catch { /* not one it can read */ }
  ui.showWaystone(waystone || null, key);
}

/** `readings` is what Windows made out inside the marked box for this one key press: once as it is, and once with the same picture enlarged. */
async function checkRewards({ readings, error }) {
  const id = ++job;
  if (askLeague(() => checkRewards({ readings, error }))) return;
  current = null;
  const say = (name, detail) => ui.show({ state: "done", name, detail, fresh: true });
  if (error) return say("Can't read the screen", error);
  const rows = readBest(readings);
  if (!rows.length) return say("No rewards found", "Open Runeshape Combinations, then press again. If it is open, mark it again in Settings, with its title inside the box.");
  const scaled = rows.map((r) => ({ ...r, x: r.x / devicePixelRatio, y: r.y / devicePixelRatio, bottom: r.bottom / devicePixelRatio }));
  const update = (priced, rates) => id === job && (ui.showTags(rewardTags(priced, rates)), true);
  update(scaled, {});
  try { await market.priceRows(scaled, update); } catch (e) { if (id === job) say("No prices right now", e instanceof TypeError ? "The prices couldn't be read. Try again in a moment." : e.message); }
}

/** The divine rate at the top of the card. What it says without one depends on whether it is on its way. A message has none. */
let warming = 0;
const rateNow = (state) => ({ rate: rateView(checker.divineRate(), Date.now()), rateNote: !current ? "" : warming || state === "loading" ? "Checking the divine rate" : "Divine rate unavailable" });
/** Asks for the divine rate ahead of a search, which costs the trade site nothing. */
function warmUp() {
  if (demo) return;
  warming++;
  checker.getRates().then(() => keep("rates", checker.rates), () => {}).finally(() => { warming--; if (current) ui.setRate(rateNow()); });
}
const send = (view) => { ui.show({ ...view, list: !demo && !!current, ...rateNow(view.state) }); if (!demo && view.state === "done") ui.drawList(); }; // the divine rate may be new

ui.connect({
  demo: !!demo,
  search(lines, base) { if (current) run(++job, withChoices(current.plan, lines, base), false, false); }, // the player's own ticks are never changed
  retry() {
    if (!current) return;
    if (!current.plan.edited) return start(++job, current.item, current.plan.mode ?? "quick", false, true);
    ui.update({ state: "loading", detail: "Checking listings" });
    run(++job, current.plan, false, false);
  },
  setMode(mode) { if (current) start(++job, current.item, mode, false); },
  guess(name) { if (current) start(++job, { ...current.item, guess: name }, "quick", false); },
  setLeague(league) {
    client.league = league; book = null;
    invoke("change_settings", { change: { league } });
    afterLeague?.(); afterLeague = null;
  },
  /** How many the player has, for what the game doesn't say it of. */
  setCount(count) {
    if (!current?.result) return;
    current.result.plan = current.plan = { ...current.plan, stack: count };
    ui.update({ worth: resultView({ item: current.item, ...current.result }).worth });
  },
  openTrade() { if (current?.url) invoke("open_trade", { url: current.url }); },
  /** Fetches what the list needs and doesn't have yet, then draws it again. */
  prices(wanted) {
    const asked = book;
    if (!asked) return null;
    const kinds = [...pagesOf(wanted.kind), ...wanted.favourites.map((f) => f.kind)].filter((k) => !asked.kinds.has(k)), key = wanted.query ? "all" : kinds.join();
    if (key && !tries.has(key)) {
      tries.add(key);
      (wanted.query ? market.openAll(asked) : Promise.all(kinds.map((k) => market.open(asked, k)))).then(() => { if (book === asked) ui.drawList(); });
    }
    return { ...pricesView(asked, checker.divineRate(), Date.now(), wanted), kinds: kindsView(wanted.kind) };
  },
  openPage(site) {
    if (!current) return;
    const [name, part] = pageOf(current.item, site).split("#");
    invoke("open_page", { site, name, part });
  },
  dangers,
  markDanger(key) {
    if (!dangers.delete(key)) dangers.add(key);
    localStorage.setItem("dangers", JSON.stringify([...dangers]));
  },
  openSettings() { invoke("show_settings"); },
  openNotes() { invoke("open_notes"); },
  close() { invoke("dismiss"); },
  saveArea(box) { invoke("set_rune_area", Object.fromEntries(Object.entries(box).map(([k, v]) => [k, v * devicePixelRatio]))); },
});
addEventListener("contextmenu", (e) => e.preventDefault());

if (demo) {
  await check(demo.text ?? await (await fetch(new URL("./demo-item.txt", import.meta.url))).text());
} else {
  await listen("item", ({ payload: p }) => check(p.text));
  await listen("waystone", ({ payload: p }) => checkWaystone(p));
  await listen("rewards", ({ payload: p }) => checkRewards(p));
  await listen("mark-area", () => { job++; current = null; boot().then((b) => ui.markArea(b.rewards_key)); });
  await listen("list", ({ payload: key }) => openList(key));
  await listen("hide", () => { job++; current = null; ui.hide(); });
  await listen("league", ({ payload }) => { client.league = payload; book = null; });
  await listen("settings", () => boot().then((b) => { apply(b.settings); ui.setUpdate(b.update); }));
  await listen("game-found", () => { warmUp(); loadLeagues().catch(() => {}); freshMods(); });
  if (playing) { warmUp(); freshMods(); } // the game was there before this page
  loadLeagues().catch(() => {});
}
