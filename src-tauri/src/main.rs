#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! The part of Vaaluate that talks to the computer: finds the game, listens for the hotkey, copies the hovered item,
//! shows the overlay, and passes requests to the trade site. What to search for and what to show is decided in `src/`.

#[cfg_attr(windows, path = "game_windows.rs")]
#[cfg_attr(not(windows), path = "game_linux.rs")]
mod game;
mod clipboard;
mod hotkeys;
mod link;
mod pipe;
mod presence;
mod settings;

use hotkeys::Hotkey;
use serde::{Deserialize, Serialize};
use settings::{RuneArea, Settings};
use std::{collections::HashMap, fs, io::Write, path::PathBuf, sync::{atomic::{AtomicBool, Ordering::Relaxed}, Mutex}, thread::sleep, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_opener::OpenerExt;

const TITLE: &str = "Path of Exile 2";
/// How long the overlay stays hidden before its page gives memory back. Checks in a row never wait for it.
const REST_AFTER: Duration = Duration::from_secs(30);
/// How long it stays ready after the game has closed, in case it only restarts.
const CLOSE_AFTER: Duration = Duration::from_secs(60);
const SITE: &str = "https://www.pathofexile.com";

#[derive(Clone, Serialize, Deserialize)]
struct League {
    id: String,
    text: String,
}

#[derive(Default)]
struct Overlay {
    shown: bool,
    had_focus: bool,
    /// When it was hidden, until its page has been told to rest.
    hidden: Option<Instant>,
    game: Option<game::Window>,
}

struct App {
    settings: Mutex<Settings>,
    file: PathBuf,
    leagues: Mutex<Vec<League>>,
    overlay: Mutex<Overlay>,
    update: Mutex<Option<settings::Update>>,
    /// When updates were last looked for.
    looked: Mutex<Option<Instant>>,
    copying: Mutex<()>,
    deaf: AtomicBool,
    /// There were no settings yet when it started.
    first_run: bool,
    http: reqwest::Client,
    demo: Option<Demo>,
}

/// `--demo [item file] [--demo-price N]` opens an ordinary window with made-up prices.
#[derive(Clone, Serialize)]
struct Demo {
    text: Option<String>,
    price: Option<f64>,
}

fn demo_from_args() -> Option<Demo> {
    let args: Vec<String> = std::env::args().collect();
    let after = |name: &str| args.iter().position(|a| a == name).map(|i| args.get(i + 1).filter(|v| !v.starts_with("--")).cloned());
    after("--demo").map(|file| Demo { text: file.and_then(|f| fs::read_to_string(f).ok()), price: after("--demo-price").flatten().and_then(|p| p.parse().ok()) })
}

fn main() {
    if tauri::webview_version().is_err() {
        return game::alert("Vaaluate needs the Microsoft Edge WebView2 Runtime, which Windows 11 includes. Install it from Microsoft, then start Vaaluate again.");
    }
    let demo = demo_from_args();
    let mut builder = tauri::Builder::default();
    if demo.is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _| {
            // Starting Vaaluate while it is already in the tray opens Settings, unless it was Windows that started it.
            if !args.iter().any(|a| a == settings::STARTUP) { settings::open(app); }
        }));
    }
    builder
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![boot, trade_request, market_request, exchange_request, set_leagues, set_rune_area, open_trade, open_page, dismiss, show_settings,
            settings::settings_info, settings::change_settings, settings::check_updates, settings::install_update, settings::send_feedback, settings::show_extension])
        .setup(move |app| {
            let file = app.path().app_config_dir()?.join("settings.json");
            let first_run = !file.exists();
            let settings = settings::read(&file);
            let through_browser = settings.browser_search && demo.is_none();
            app.manage(link::Link::default());
            app.manage(App {
                settings: Mutex::new(settings), file, leagues: Mutex::default(), overlay: Mutex::new(Overlay { hidden: Some(Instant::now()), ..Overlay::default() }), update: Mutex::default(), looked: Mutex::default(), copying: Mutex::default(), deaf: AtomicBool::new(false), first_run,
                http: reqwest::Client::builder().timeout(Duration::from_secs(15)).https_only(!cfg!(debug_assertions)).build()?, demo: demo.clone(),
            });
            if demo.is_some() {
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("app/ui/index.html".into())).title("Vaaluate (made-up prices)").inner_size(840.0, 800.0).build()?;
                return Ok(());
            }
            if through_browser { settings::let_browsers_connect(true); app.state::<link::Link>().turn(app.handle(), true); }
            let menu = Menu::with_items(app, &[&MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?, &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?])?;
            TrayIconBuilder::with_id("tray").icon(tauri::include_image!("icons/tray.png")).tooltip("Vaaluate").menu(&menu).show_menu_on_left_click(false)
                .on_menu_event(|app, event| pick(app, event.id().as_ref()))
                .on_tray_icon_event(|tray, event| if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event { settings::open(tray.app_handle()) })
                .build(app)?;
            let handle = app.handle().clone();
            std::thread::spawn(move || watch(&handle));
            let handle = app.handle().clone();
            std::thread::spawn(move || presence::watch(&handle));
            settings::watch_updates(app.handle());
            if first_run { settings::save(&app.state::<App>(), |_| ()); }
            // Otherwise nothing would show that it started, or that the update worked.
            if first_run || std::env::args().any(|a| a == settings::UPDATED) { settings::open(app.handle()); }
            settings::keep_startup(&app.state::<App>());
            settings::clear_update();
            if !app.state::<App>().settings.lock().unwrap().trade_log { clear_log(); }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Vaaluate could not start")
        .run(|app, event| {
            // It stays in the tray without any window. Only Quit, which gives a code, ends it.
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = event { if app.state::<App>().demo.is_none() { api.prevent_exit(); } }
        });
}

/// Keeps the overlay's page only while it can be needed: with the game open, or Settings, which gets the leagues from it. That page and what
/// Windows runs for it take most of the memory, and players who start Vaaluate with Windows may not play for hours.
fn keep_overlay(app: &AppHandle, needed: bool, last: &mut Instant) {
    let win = app.get_webview_window("main");
    if needed || app.get_webview_window("settings").is_some() {
        *last = Instant::now();
        if win.is_some() { return; }
        app.state::<App>().overlay.lock().unwrap().hidden = Some(Instant::now());
        let _ = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("app/ui/index.html".into()))
            .title("Vaaluate").visible(false).focused(false).decorations(false).transparent(true).shadow(false).resizable(false).always_on_top(true).skip_taskbar(true).build();
    } else if let Some(win) = win.filter(|_| last.elapsed() > CLOSE_AFTER) { let _ = win.destroy(); }
}

/// Follows the game's window and listens for the hotkeys. They exist only while the game has focus, so they never interfere with other programs.
fn watch(app: &AppHandle) {
    let mut keys = game::Listener::default();
    let (mut found, mut listening, mut needed) = (false, false, Instant::now());
    loop {
        let playing = game::focused(TITLE);
        let here = playing.clone().or_else(|| game::find(TITLE));
        keep_overlay(app, here.is_some(), &mut needed);
        if here.is_some() != found {
            found = here.is_some();
            let blocked = here.as_ref().is_some_and(game::is_elevated);
            // The hotkeys can't work then, so no card could say this.
            if let Some(tray) = app.tray_by_id("tray") { let _ = tray.set_tooltip(Some(if blocked { "Vaaluate: Path of Exile 2 is running as administrator. Start Vaaluate the same way." } else { "Vaaluate" })); }
            if found { let _ = app.emit("game-found", ()); settings::look_for_update(app); }
        }
        if playing.is_some() != listening {
            listening = playing.is_some();
            if listening { keys.start(&hotkeys(app)); } else { keys.stop(); }
        }
        let shown = {
            let state = app.state::<App>();
            let mut o = state.overlay.lock().unwrap();
            if !o.shown && o.hidden.is_some_and(|t| t.elapsed() > REST_AFTER) { o.hidden = None; rest(app, true); }
            let ours = game::we_have_focus();
            o.had_focus |= o.shown && ours;
            if o.shown && o.had_focus && !ours { drop(o); hide(app); false } else { o.shown }
        };
        // Without the game there is nothing to be quick for.
        if !listening { sleep(Duration::from_millis(if found || shown { 100 } else { 500 })); continue; }
        let again = Instant::now() + Duration::from_millis(100);
        while Instant::now() < again {
            keys.wait(again - Instant::now());
            // Vaaluate's own Ctrl+C must not count as the player's, if that is the hotkey.
            let deaf = app.state::<App>().deaf.load(Relaxed);
            if deaf == keys.on() { if deaf { keys.stop(); } else { keys.start(&hotkeys(app)); } }
            match keys.pressed() {
                Some(0) => { let app = app.clone(); std::thread::spawn(move || item_check(&app, false)); }
                Some(1) => { let app = app.clone(); std::thread::spawn(move || reward_check(&app)); }
                Some(_) => { let app = app.clone(); std::thread::spawn(move || item_check(&app, true)); }
                None => {}
            }
        }
    }
}

/// In the order of `Settings::keys`.
fn hotkeys(app: &AppHandle) -> [Option<Hotkey>; 3] {
    app.state::<App>().settings.lock().unwrap().keys().map(Hotkey::read)
}

/// Prices the item under the cursor, or shows the waystone screen for it.
fn item_check(app: &AppHandle, waystone: bool) {
    let state = app.state::<App>();
    let Ok(_busy) = state.copying.try_lock() else { return };
    let Some(target) = game::focused(TITLE) else { return };
    wake(app); // before copying, so that the page is ready by the time there is an item
    let (text, kept) = copy_item(app);
    std::thread::scope(|s| {
        s.spawn(|| if let Some(kept) = kept { clipboard::give_back(kept) }); // a large picture takes a moment, and the card needn't wait for it
        let (Some(area), Some(win)) = (game::client_area(&target), app.get_webview_window("main")) else { return };
        let keys = app.state::<App>().settings.lock().unwrap().keys().map(shown);
        let _ = match text {
            text if waystone => app.emit("waystone", serde_json::json!({ "text": text, "key": keys[2] })),
            Some(text) => app.emit("item", serde_json::json!({ "text": text })),
            None => app.emit("list", &keys[0]), // nothing under the cursor, so only the price list
        };
        show_over(app, &win, target, &area);
    });
}

/// Reads the Runeshape Combinations window: one look inside the marked box for this key press, never on its own.
fn reward_check(app: &AppHandle) {
    let state = app.state::<App>();
    let Ok(_busy) = state.copying.try_lock() else { return };
    let Some(target) = game::focused(TITLE) else { return };
    wake(app);
    let (Some(area), Some(win)) = (game::client_area(&target), app.get_webview_window("main")) else { return };
    let marked = state.settings.lock().unwrap().rune_area.clone().filter(|m| (m.game_w, m.game_h) == (area.w, area.h));
    let Some(m) = marked else { // nothing is read until the player has marked the window, or again if the game changes size
        let _ = app.emit("mark-area", ());
        return show_over(app, &win, target, &area);
    };
    let part = game::Area { x: area.x + m.x as i32, y: area.y + m.y as i32, w: m.w, h: m.h };
    let read = game::picture(&part).ok_or("Windows wouldn't give a picture of the rune window.".to_string())
        .and_then(|pixels| {
            // Small text comes out better enlarged, and some of it worse, so the same picture is read both ways.
            let (large, size) = doubled(&pixels, &part);
            let (plain, large) = std::thread::scope(|s| {
                let large = s.spawn(|| game::read_words(&large, &size));
                (game::read_words(&pixels, &part), large.join())
            });
            let large = large.ok().and_then(Result::ok).unwrap_or_default().into_iter().map(|w| Word { x: w.x / 2.0, y: w.y / 2.0, w: w.w / 2.0, h: w.h / 2.0, ..w }).collect();
            Ok([plain?, large])
        });
    let (readings, error) = match read { Ok(r) => (r, None), Err(e) => (Default::default(), Some(e)) };
    let readings = readings.map(|words: Vec<Word>| words.into_iter().map(|w| Word { x: w.x + m.x as f32, y: w.y + m.y as f32, ..w }).collect::<Vec<_>>());
    let _ = app.emit("rewards", serde_json::json!({ "readings": readings, "error": error }));
    show_over(app, &win, target, &area);
}

/// The picture at twice its size, with the new pixels blended from their neighbours. Four bytes a pixel.
fn doubled(pixels: &[u8], area: &game::Area) -> (Vec<u8>, game::Area) {
    let (w, h) = (area.w as usize, area.h as usize);
    let mut out = vec![0; pixels.len() * 4];
    if pixels.len() == w * h * 4 {
        for (i, to) in out.iter_mut().enumerate() {
            let (at, channel) = (i / 4, i % 4);
            let (x, y) = (at % (w * 2), at / (w * 2));
            let near = |x: usize, y: usize| pixels[(y.min(h - 1) * w + x.min(w - 1)) * 4 + channel] as u16;
            let (a, b, c, d) = (x / 2, y / 2, x.div_ceil(2), y.div_ceil(2));
            *to = ((near(a, b) + near(c, b) + near(a, d) + near(c, d)) / 4) as u8;
        }
    }
    (out, game::Area { w: area.w * 2, h: area.h * 2, ..*area })
}

/// One word on the screen and where it is, in pixels from the corner of the part that was read.
#[derive(Serialize)]
pub struct Word { text: String, x: f32, y: f32, w: f32, h: f32 }

fn show_over(app: &AppHandle, win: &WebviewWindow, target: game::Window, area: &game::Area) {
    *app.state::<App>().overlay.lock().unwrap() = Overlay { shown: true, had_focus: false, hidden: None, game: Some(target) };
    let _ = win.set_ignore_cursor_events(false);
    cover(win, area);
    let _ = win.show();
    for _ in 0..10 { // a window that has only just appeared can miss the first request
        let _ = win.set_focus();
        sleep(Duration::from_millis(50));
        if game::we_have_focus() { break; }
    }
}

fn wake(app: &AppHandle) {
    app.state::<App>().overlay.lock().unwrap().hidden = None; // or its rest could start just as it opens
    rest(app, false);
}

/// Tells WebView2 that nobody sees the overlay, which it doesn't notice by itself, so that it lets go of its pictures of the screen and of the
/// memory its page isn't using. Or takes that back. The page keeps running either way. Older versions can't do the second part, which does no harm.
#[cfg(windows)]
fn rest(app: &AppHandle, on: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW as LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL as NORMAL};
    use windows_core::Interface;
    let Some(win) = app.get_webview_window("main") else { return };
    let _ = win.with_webview(move |page| unsafe {
        let _ = page.controller().SetIsVisible(!on);
        let _ = page.controller().CoreWebView2().and_then(|w| w.cast::<ICoreWebView2_19>()).and_then(|w| w.SetMemoryUsageTargetLevel(if on { LOW } else { NORMAL }));
    });
}
#[cfg(not(windows))]
fn rest(_: &AppHandle, _: bool) {}

fn cover(win: &WebviewWindow, area: &game::Area) {
    let _ = win.set_position(PhysicalPosition::new(area.x, area.y));
    let _ = win.set_size(PhysicalSize::new(area.w, area.h));
}

fn is_item(text: &str) -> bool {
    text.starts_with("Item Class: ") || text.starts_with("Rarity: ")
}

/// Asks the game to copy the hovered item, once. Also returns what has to go back on the player's own clipboard. With no item there, the clipboard isn't touched.
fn copy_item(app: &AppHandle) -> (Option<String>, Option<clipboard::Kept>) {
    let kept = clipboard::keep();
    let before = game::clipboard_changes();
    let deaf = hotkeys(app).iter().flatten().any(Hotkey::echoes);
    if deaf {
        app.state::<App>().deaf.store(true, Relaxed);
        sleep(Duration::from_millis(30));
    }
    game::tap_copy();
    let item = copied(before);
    app.state::<App>().deaf.store(false, Relaxed);
    let borrowed = item.is_some() && !matches!(&kept, clipboard::Kept::Text(t) if is_item(t));
    (item, borrowed.then_some(kept))
}
/// Waits up to half a second for the game to put an item on the clipboard.
fn copied(before: game::Changes) -> Option<String> {
    let end = Instant::now() + Duration::from_millis(480);
    while Instant::now() < end {
        sleep(Duration::from_millis(10));
        if game::clipboard_changes() == before { continue; }
        let item = clipboard::text().filter(|t| is_item(t));
        if item.is_some() { return item; }
    }
    None
}

fn hide(app: &AppHandle) {
    { let state = app.state::<App>(); let mut o = state.overlay.lock().unwrap(); o.shown = false; o.hidden = Some(Instant::now()); }
    let _ = app.emit("hide", ());
    if let Some(win) = app.get_webview_window("main") { let _ = win.hide(); }
}

#[derive(Serialize)]
struct Boot {
    settings: Settings,
    demo: Option<Demo>,
    rewards_key: String,
    /// The version that is newer than this one, if there is one.
    update: Option<String>,
    /// The game is open already.
    playing: bool,
}
#[tauri::command]
fn boot(state: State<App>) -> Boot {
    let settings = state.settings.lock().unwrap().clone();
    Boot { playing: state.demo.is_none() && game::find(TITLE).is_some(), rewards_key: shown(&settings.rewards_hotkey), settings, demo: state.demo.clone(), update: state.update.lock().unwrap().as_ref().map(|u| u.version.clone()) }
}

#[tauri::command]
fn show_settings(app: AppHandle) { hide(&app); settings::open(&app); }

#[tauri::command]
fn dismiss(app: AppHandle, state: State<App>) {
    if state.demo.is_some() { return app.exit(0); }
    if let Some(g) = &state.overlay.lock().unwrap().game { game::focus(g); } // before hiding, while Windows still lets this app hand focus over
    hide(&app);
}

#[derive(Serialize)]
struct Reply {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
    /// Answered in the browser, for the player's own account.
    account: bool,
}
/// The card can reach the trade site's own API and nothing else.
#[tauri::command]
async fn trade_request(state: State<'_, App>, link: State<'_, link::Link>, path: String, body: Option<String>, agent: String) -> Result<Reply, String> {
    let url = trade_url(&site(), &path).ok_or("not a trade site address")?;
    let (through_browser, log) = { let s = state.settings.lock().unwrap(); (s.browser_search, s.trade_log) };
    let note = |by: &str, reply: Option<&Reply>| if log { note(&path, by, reply) };
    if through_browser {
        let reply = link.ask(&path, body.as_deref()).await;
        note("browser", reply.as_ref());
        if let Some(reply) = reply { return Ok(reply); }
    }
    let request = match body {
        Some(b) => state.http.post(url).header("Content-Type", "application/json").body(b),
        None => state.http.get(url),
    };
    let reply = request.header("Accept", "application/json").header("User-Agent", agent).send().await.map_err(|e| { note("app", None); e.to_string() })?;
    let reply = into_reply(reply).await;
    note("app", reply.as_ref().ok());
    reply
}
/// Keeps a line about each trade request, only with that switched on in Settings. It names the kind of request and what the site said
/// about its limits, and never the item or the player.
fn note(path: &str, by: &str, reply: Option<&Reply>) {
    let Some(file) = log_file() else { return };
    if fs::metadata(&file).is_ok_and(|m| m.len() > 200_000) { let _ = fs::rename(&file, file.with_file_name(OLDER_LOG)); }
    static STARTED: std::sync::Once = std::sync::Once::new();
    let mut started = String::new();
    STARTED.call_once(|| started = format!("Vaaluate started, {}\n", settings::BUILD));
    let kind = path.split('/').nth(3).unwrap_or("");
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let mut line = format!("{:02}:{:02}:{:02} UTC {kind} by {by}: {}", seconds / 3600 % 24, seconds / 60 % 60, seconds % 60, reply.map_or("no answer".into(), |r| r.status.to_string()));
    let mut limits: Vec<_> = reply.iter().flat_map(|r| &r.headers).collect();
    limits.sort();
    for (name, value) in limits { line += &format!(", {} {value}", name.trim_start_matches("x-rate-limit-")); }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(file) { let _ = writeln!(f, "{started}{line}"); }
}
const OLDER_LOG: &str = "trade-log-older.txt";
/// Versions before 0.4.7 always kept one.
pub fn clear_log() {
    if let Some(file) = log_file() { let _ = fs::remove_file(file.with_file_name(OLDER_LOG)); let _ = fs::remove_file(file); }
}
fn log_file() -> Option<PathBuf> { Some(game::config_dir()?.join(settings::ID).join("trade-log.txt")) }
async fn into_reply(reply: reqwest::Response) -> Result<Reply, String> {
    let status = reply.status().as_u16();
    let headers = reply.headers().iter()
        .filter(|(k, _)| k.as_str().starts_with("x-rate-limit") || ["retry-after", "server", "cf-mitigated"].contains(&k.as_str()))
        .filter_map(|(k, v)| Some((k.to_string(), v.to_str().ok()?.to_string()))).collect();
    Ok(Reply { status, headers, body: reply.text().await.map_err(|e| e.to_string())?, account: false })
}
/// Market averages for one kind of item, from poe.ninja.
#[tauri::command]
async fn market_request(state: State<'_, App>, league: String, kind: String, agent: String) -> Result<Reply, String> {
    let base = if cfg!(debug_assertions) { std::env::var("VAALUATE_NINJA").ok() } else { None }.unwrap_or_else(|| "https://poe.ninja".into());
    let page = if kind.starts_with("Unique") { "stash/current/item" } else { "exchange/current" };
    let url = format!("{base}/poe2/api/economy/{page}/overview");
    let reply = state.http.get(url).query(&[("league", &league), ("type", &kind)]).header("User-Agent", agent).send().await.map_err(|e| e.to_string())?;
    into_reply(reply).await
}
/// One finished hour of the game's own Currency Exchange, for every league, from GGG's public history. `hour` is when it started.
#[tauri::command]
async fn exchange_request(state: State<'_, App>, hour: u32, agent: String) -> Result<Reply, String> {
    let base = if cfg!(debug_assertions) { std::env::var("VAALUATE_EXCHANGE").ok() } else { None }.unwrap_or_else(|| "https://web.poecdn.com".into());
    let reply = state.http.get(format!("{base}/api/currency-exchange/poe2/{hour}")).header("User-Agent", agent).send().await.map_err(|e| e.to_string())?;
    into_reply(reply).await
}
/// Checked after the address is fully worked out, so tricks such as "/../" in any spelling can't lead elsewhere.
fn trade_url(site: &str, path: &str) -> Option<reqwest::Url> {
    let (home, url) = (reqwest::Url::parse(site).ok()?, reqwest::Url::parse(&format!("{site}{path}")).ok()?);
    (url.origin() == home.origin() && url.username().is_empty() && url.path().starts_with("/api/trade2/")).then_some(url)
}
/// Test builds can point at a stand-in trade site. Release builds can't.
fn site() -> String {
    if cfg!(debug_assertions) { std::env::var("VAALUATE_SITE").unwrap_or_else(|_| SITE.into()) } else { SITE.into() }
}

#[tauri::command]
fn open_trade(app: AppHandle, url: String) {
    if url.starts_with("https://www.pathofexile.com/trade2/") { let _ = app.opener().open_url(url, None::<&str>); }
}

/// The item's page on PoE2DB or the wiki, in the player's browser. `None` for any other site.
fn page_url(site: &str, name: &str, part: Option<&str>) -> Option<reqwest::Url> {
    let home = match site { "db" => "https://poe2db.tw/us", "wiki" => "https://www.poe2wiki.net/wiki", _ => return None };
    let mut url = reqwest::Url::parse(home).ok()?;
    url.path_segments_mut().ok()?.push(&name.replace(' ', "_"));
    url.set_fragment(part);
    Some(url)
}
#[tauri::command]
fn open_page(app: AppHandle, site: String, name: String, part: Option<String>) {
    if let Some(url) = page_url(&site, &name, part.as_deref()) { let _ = app.opener().open_url(url.as_str(), None::<&str>); }
}

#[tauri::command]
fn set_leagues(app: AppHandle, state: State<App>, leagues: Vec<League>) {
    *state.leagues.lock().unwrap() = leagues;
    let _ = app.emit("settings", ());
}
fn shown(hotkey: &str) -> String { Hotkey::read(hotkey).map_or("not set".into(), |k| k.shown()) }

/// The box the player drew, in pixels of the game window. Closing the overlay afterwards hands the keyboard back.
#[tauri::command]
fn set_rune_area(app: AppHandle, state: State<App>, x: f64, y: f64, w: f64, h: f64) {
    let size = state.overlay.lock().unwrap().game.as_ref().and_then(game::client_area);
    if let Some(g) = size {
        let (x, y) = ((x.max(0.0) as u32).min(g.w), (y.max(0.0) as u32).min(g.h));
        let area = RuneArea { x, y, w: (w as u32).min(g.w - x), h: (h as u32).min(g.h - y), game_w: g.w, game_h: g.h };
        settings::save(&state, |s| s.rune_area = Some(area));
        let _ = app.emit("settings", ());
    }
    dismiss(app.clone(), state);
}

fn pick(app: &AppHandle, id: &str) {
    match id {
        "settings" => settings::open(app),
        "quit" => app.exit(0),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn item_pages_stay_on_their_own_site() {
        assert_eq!(page_url("wiki", "Runeseeker's Call", None).unwrap().as_str(), "https://www.poe2wiki.net/wiki/Runeseeker's_Call");
        assert_eq!(page_url("db", "../../x?y#z", None).unwrap().as_str(), "https://poe2db.tw/us/..%2F..%2Fx%3Fy%23z");
        assert!(page_url("https://example.com", "x", None).is_none());
        assert_eq!(page_url("db", "Gloves_str", Some("ModifiersCalc")).unwrap().as_str(), "https://poe2db.tw/us/Gloves_str#ModifiersCalc");
    }

    #[test]
    fn requests_stay_on_the_trade_api() {
        assert!(trade_url(SITE, "/api/trade2/search/Conquerors%20of%20Wraeclast").is_some());
        for bad in ["/api/trade2/../../my-account", "/api/trade2/%2e%2e/profile", "/my-account", ".evil.example/api/trade2/", "@evil.example/api/trade2/", ""] {
            assert!(trade_url(SITE, bad).is_none(), "{bad}");
        }
    }
}
