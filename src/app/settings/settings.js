// The Settings window. Every change is saved straight away.
import { Recorder, plain } from "./hotkey.js";
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);
const SLOT = { hotkey: 0, rewards_hotkey: 1, waystone_hotkey: 2 };
const tabs = [...document.querySelectorAll('[role="tab"]')];
let info, recording = null, recorder = null, ended = 0;

function openTab(tab) {
  for (const t of tabs) { const on = t === tab; t.ariaSelected = String(on); t.tabIndex = on ? 0 : -1; $(t.getAttribute("aria-controls")).hidden = !on; }
  $("problem").hidden = true;
}
tabs.forEach((t, i) => {
  t.onclick = () => openTab(t);
  t.onkeydown = (e) => {
    const next = { ArrowDown: tabs[i + 1] ?? tabs[0], ArrowUp: tabs.at(i - 1), Home: tabs[0], End: tabs.at(-1) }[e.key];
    if (next && !recording) { e.preventDefault(); openTab(next); next.focus(); }
  };
});

async function draw() {
  info = await invoke("settings_info");
  const { settings: s, leagues, update } = info;
  $("version").textContent = `Version ${info.version}`;
  for (const b of document.querySelectorAll(".key")) if (b !== recording) b.firstElementChild.textContent = info.keys[SLOT[b.dataset.key]];
  for (const i of document.querySelectorAll("[data-switch]")) i.checked = s[i.dataset.switch];
  $("reset-keys").disabled = info.default_keys;
  const options = leagues.some((l) => l.id === s.league) ? leagues : [{ id: s.league, text: s.league }, ...leagues];
  $("league").replaceChildren(...options.map((l) => new Option(l.text, l.id, false, l.id === s.league)));
  $("margin").value = s.roll_margin; $("size").value = s.card_size;
  $("welcome").hidden = !info.first_run; $("welcome-key").textContent = info.keys[SLOT.hotkey];
  $("area").hidden = !!s.rune_area;
  $("forget").hidden = !s.rune_area;
  $("update").textContent = update ? `Version ${update.version} is out.` : info.just_updated ? `Updated to version ${info.version}.` : "";
  drawBrowser(info);
  $("check").textContent = !update ? "Check for updates" : info.installed ? `Update to ${update.version}` : "Open the download page";
  $("check").classList.toggle("go", !!update);
}
/** Two lines: whether the extension is there, and whether the trade site answered it as a signed-in player. */
function drawBrowser({ settings, browser: b }) {
  $("browser").hidden = !settings.browser_search; $("browser-steps").hidden = b.connected;
  const say = (id, state, text) => { $(id).className = state; if ($(id).textContent !== text) $(id).textContent = text; };
  say("browser-link", b.connected ? "yes" : "no", b.connected ? "Browser connected" : "Browser not connected yet");
  $("browser-account").hidden = !b.connected;
  if (b.refused) say("browser-account", "no", "The trade site turned the browser away, so searches go out the usual way.");
  else if (b.account == null) say("browser-account", "", "Price-check any item once to see whether you're signed in.");
  else say("browser-account", b.account ? "yes" : "no", b.account ? "Signed in to the trade site" : "Not signed in. Sign in at pathofexile.com in that browser.");
}
async function change(what) {
  $("problem").hidden = true;
  try { await invoke("change_settings", { change: what }); return true; } catch (e) { problem(e); return false; } finally { await draw(); }
}
function problem(text) { $("problem").textContent = text; $("problem").hidden = false; }

function stop(note = "", bad = false) {
  recording?.classList.remove("recording"); recording = recorder = null;
  $("key-note").textContent = note; $("key-note").classList.toggle("bad", bad);
}
for (const b of document.querySelectorAll(".key")) {
  b.onclick = (e) => {
    if (recording || (!e.detail && Date.now() - ended < 500)) return; // letting go of a newly chosen Space or Enter also clicks the button
    stop("Press any keys or mouse button. Click elsewhere to keep the old one.");
    recording = b; recorder = new Recorder(); b.classList.add("recording"); b.firstElementChild.textContent = "Press keys";
  };
}
async function use(keys) {
  if (!keys || !recording) return;
  ended = Date.now();
  const which = recording.dataset.key, before = info.settings;
  let note = plain(keys) ? "While you're in the game, this key goes to Vaaluate instead of the game." : "";
  stop(note);
  try { await invoke("change_settings", { change: { [which]: keys } }); } catch (error) { stop(error, true); }
  await draw();
  if (Object.keys(SLOT).some((k) => k !== which && info.settings[k] !== before[k])) stop("The other hotkey had those keys, so the two have swapped.");
}
const caught = (e) => { e.preventDefault(); e.stopPropagation(); };
addEventListener("keydown", (e) => { if (recording) { caught(e); if (!e.repeat) use(recorder.down(e)); } }, true);
addEventListener("keyup", (e) => { if (recording) { caught(e); use(recorder.up(e)); } }, true);
addEventListener("mousedown", (e) => {
  if (!recording) return;
  caught(e);
  const keys = recorder.mouse(e);
  if (keys) use(keys); else if (!recording.contains(e.target)) { stop(); draw(); }
}, true);
for (const type of ["mouseup", "auxclick"]) addEventListener(type, (e) => { if (e.button) e.preventDefault(); }, true); // the back button would leave this page
addEventListener("blur", () => { if (recording) { stop(); draw(); } });

$("league").onchange = (e) => change({ league: e.target.value });
$("margin").onchange = (e) => change({ roll_margin: Number(e.target.value) });
$("size").onchange = (e) => change({ card_size: e.target.value });
$("reset-keys").onclick = () => { stop(); change("reset_hotkeys"); };
$("forget").onclick = () => change("forget_rune_area");
for (const i of document.querySelectorAll("[data-switch]")) i.onchange = () => change({ [i.dataset.switch]: i.checked });
$("check").onclick = async () => {
  $("problem").hidden = true;
  if (info.update) {
    if (info.installed) { $("check").disabled = true; $("check").textContent = "Downloading"; }
    try { await invoke("install_update"); } catch (e) { problem(e); draw(); }
    $("check").disabled = false;
    return;
  }
  $("check").textContent = "Checking";
  try { const found = await invoke("check_updates"); await draw(); if (!found) $("update").textContent = "You have the newest version."; } catch (e) { problem(e); draw(); }
};
$("folder").onclick = async () => { try { await invoke("show_extension"); } catch (e) { problem(e); } };
$("report").onclick = () => invoke("send_feedback");
addEventListener("contextmenu", (e) => e.preventDefault());
await listen("settings", draw);
await draw();
openTab(tabs[0]);
addEventListener("focus", draw); // the browser may have opened or closed meanwhile
setInterval(async () => { if (info?.settings.browser_search) drawBrowser(await invoke("settings_info")); }, 2000); // or connect while this window is open
