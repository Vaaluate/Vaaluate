//! The player's choices: the Settings window, the file they are kept in, starting with Windows, and looking for updates.
use crate::{game, hotkeys::Hotkey, link::{Known, Link}, shown, App, League};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, path::Path, process::Command, thread, time::{Duration, Instant}};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

/// Windows starts Vaaluate this way at sign-in, so it goes to the tray without opening Settings.
pub const STARTUP: &str = "--startup";
/// When this copy was built, to tell two builds of one version apart.
pub const BUILD: &str = match option_env!("VAALUATE_BUILD") { Some(b) => b, None => "development build" };
/// The installer starts the new version this way after an update.
pub const UPDATED: &str = "--updated";
/// The GitHub repository whose releases are the updates, and the file in each release that installs it.
const RELEASES: &str = "Vaaluate/Vaaluate";
const INSTALLER: &str = "Vaaluate-Setup.exe";
pub const ID: &str = "app.vaaluate";

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub league: String,
    pub hotkey: String,
    pub rewards_hotkey: String,
    pub waystone_hotkey: String,
    /// How far below the item's rolls a Quick search starts, in percent.
    pub roll_margin: u8,
    /// "small", "normal" or "large".
    pub card_size: String,
    pub rune_area: Option<RuneArea>,
    pub open_on_startup: bool,
    pub check_updates: bool,
    /// Runs searches in the player's browser, where they may be signed in. Needs the extension.
    pub browser_search: bool,
    /// Shows the class, level and zone in Discord, from the game's log.
    pub discord: bool,
    /// Writes a line about each trade request, to find out why the site paused one. Off unless it is being looked into.
    pub trade_log: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            league: "Conquerors of Wraeclast".into(), hotkey: "Ctrl+D".into(), rewards_hotkey: "Ctrl+Shift+D".into(), waystone_hotkey: "Ctrl+Shift+W".into(), roll_margin: 10, card_size: "normal".into(), rune_area: None,
            open_on_startup: false, check_updates: true, browser_search: false, discord: false, trade_log: false,
        }
    }
}
/// Where the player marked the Runeshape Combinations window, inside a game window of this size.
#[derive(Clone, Serialize, Deserialize)]
pub struct RuneArea { pub x: u32, pub y: u32, pub w: u32, pub h: u32, pub game_w: u32, pub game_h: u32 }

pub fn read(file: &Path) -> Settings {
    let mut s: Settings = fs::read_to_string(file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    s.part_keys();
    s
}
impl Settings {
    /// The price check key, the Runeshape key and the waystone key.
    pub fn keys(&self) -> [&str; 3] { [&self.hotkey, &self.rewards_hotkey, &self.waystone_hotkey] }
    fn keys_mut(&mut self) -> [&mut String; 3] { [&mut self.hotkey, &mut self.rewards_hotkey, &mut self.waystone_hotkey] }
    /// Any keys the player likes. If another hotkey already has them, the two trade places.
    fn set_key(&mut self, which: usize, keys: String) -> Result<(), String> {
        let new = Hotkey::read(&keys).ok_or("That isn't a key.")?;
        let old = std::mem::replace(self.keys_mut()[which], keys);
        for (i, k) in self.keys_mut().into_iter().enumerate() { if i != which && Hotkey::read(k).as_ref() == Some(&new) { *k = old.clone(); } }
        Ok(())
    }
    fn reset_keys(&mut self) {
        let usual = Settings::default();
        (self.hotkey, self.rewards_hotkey, self.waystone_hotkey) = (usual.hotkey, usual.rewards_hotkey, usual.waystone_hotkey);
    }
    /// The waystone key came later, so an older settings file may have given its usual keys to another hotkey already. That one keeps them.
    fn part_keys(&mut self) {
        let taken = [Hotkey::read(&self.hotkey), Hotkey::read(&self.rewards_hotkey)];
        if !taken.contains(&Hotkey::read(&self.waystone_hotkey)) { return; }
        if let Some(free) = ["Ctrl+Shift+W", "Ctrl+Alt+W", "Ctrl+Shift+E"].into_iter().find(|k| !taken.contains(&Hotkey::read(k))) { self.waystone_hotkey = free.into(); }
    }
}

/// Changes the settings and writes them to disk.
pub fn save(state: &App, change: impl FnOnce(&mut Settings)) {
    let mut s = state.settings.lock().unwrap(); // held until it is written, so that two changes can't pass each other
    change(&mut s);
    let Ok(json) = serde_json::to_string_pretty(&*s) else { return };
    if let Some(dir) = state.file.parent() { let _ = fs::create_dir_all(dir); }
    // Written beside it first, so that a crash or a full disk can't leave half a file and lose every choice.
    let new = state.file.with_extension("new");
    if fs::write(&new, json).and_then(|()| fs::rename(&new, &state.file)).is_err() { let _ = fs::remove_file(&new); }
}

/// Opens the Settings window, or brings it forward. It is an ordinary window and is gone once closed.
pub fn open(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || { // Windows can't create a window from inside a menu click
        if let Some(w) = app.get_webview_window("settings") { let _ = w.unminimize(); let _ = w.set_focus(); return; }
        // Short screens get a shorter window, which scrolls.
        let room = app.primary_monitor().ok().flatten().map_or(f64::MAX, |m| f64::from(m.size().height) / m.scale_factor() - 100.0);
        let _ = WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("app/settings/index.html".into()))
            .title("Vaaluate settings").inner_size(600.0, room.min(if app.state::<App>().first_run { 542.0 } else { 500.0 })).resizable(false).maximizable(false).center().build();
    });
}

#[derive(Serialize)]
pub struct Info {
    settings: Settings,
    /// The two hotkeys as the player reads them.
    keys: [String; 3],
    default_keys: bool,
    leagues: Vec<League>,
    version: String,
    update: Option<Update>,
    /// This copy came from the installer, so it can update itself.
    installed: bool,
    just_updated: bool,
    /// Vaaluate has only just been put on this computer, so the player may not know what to press.
    first_run: bool,
    browser: Known,
}
#[tauri::command]
pub async fn settings_info(app: AppHandle, state: State<'_, App>, link: State<'_, Link>) -> Result<Info, ()> {
    let browser = link.known().await;
    let now = state.settings.lock().unwrap().clone();
    Ok(Info {
        browser, keys: now.keys().map(shown), default_keys: now.keys() == Settings::default().keys(),
        settings: now, leagues: state.leagues.lock().unwrap().clone(), version: app.package_info().version.to_string(),
        update: state.update.lock().unwrap().clone(), installed: installed(), just_updated: std::env::args().any(|a| a == UPDATED), first_run: state.first_run,
    })
}

/// One changed setting. The reply says in plain words why a value was refused.
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Change { League(String), Hotkey(String), RewardsHotkey(String), WaystoneHotkey(String), OpenOnStartup(bool), CheckUpdates(bool), BrowserSearch(bool), Discord(bool), TradeLog(bool), RollMargin(u8), CardSize(String), ForgetRuneArea, ResetHotkeys }

#[tauri::command]
pub fn change_settings(app: AppHandle, state: State<App>, change: Change) -> Result<(), String> {
    let set_key = |which, keys| { let mut done = Ok(()); save(&state, |s| done = s.set_key(which, keys)); done };
    match change {
        Change::League(l) => { save(&state, |s| s.league = l.clone()); let _ = app.emit("league", l); }
        Change::Hotkey(k) => set_key(0, k)?,
        Change::RewardsHotkey(k) => set_key(1, k)?,
        Change::WaystoneHotkey(k) => set_key(2, k)?,
        Change::OpenOnStartup(on) => {
            game::run_at_sign_in(ID, on.then_some(STARTUP))?;
            save(&state, |s| s.open_on_startup = on);
        }
        Change::CheckUpdates(on) => {
            save(&state, |s| s.check_updates = on);
            if on { tauri::async_runtime::spawn(check_updates(app.clone())); } else { *state.update.lock().unwrap() = None; }
        }
        Change::BrowserSearch(on) => {
            if !let_browsers_connect(on) && on { return Err("Windows didn't allow connecting the browser.".into()); }
            save(&state, |s| s.browser_search = on);
            app.state::<Link>().turn(&app, on);
        }
        Change::TradeLog(on) => { save(&state, |s| s.trade_log = on); if !on { crate::clear_log(); } }
        Change::Discord(on) => save(&state, |s| s.discord = on),
        Change::RollMargin(m) => save(&state, |s| s.roll_margin = m),
        Change::CardSize(c) => save(&state, |s| s.card_size = c),
        Change::ResetHotkeys => save(&state, Settings::reset_keys),
        Change::ForgetRuneArea => save(&state, |s| s.rune_area = None),
    }
    let _ = app.emit("settings", ());
    Ok(())
}

/// Lets the extension, and no other, start `vaaluate-link`, or takes that away again.
pub fn let_browsers_connect(on: bool) -> bool {
    let file = std::env::current_exe().ok().map(|exe| exe.with_file_name("browser-link.json"));
    game::register_browser_link(ID, file.filter(|_| on).as_deref())
}
/// Opens the folder the player loads into their browser.
#[tauri::command]
pub fn show_extension(app: AppHandle) -> Result<(), String> {
    let folder = std::env::current_exe().ok().map(|exe| exe.with_file_name("browser-extension")).filter(|f| f.is_dir()).ok_or("The extension's folder is missing. Install Vaaluate again.")?;
    app.opener().open_path(folder.to_string_lossy(), None::<&str>).map_err(|_| "Couldn't open the folder.".into())
}

/// The startup entry holds the program's full path, so it is written again in case the folder has moved. With the setting off,
/// this also clears the entry of older versions, which waited in the background for the game.
pub fn keep_startup(state: &App) {
    let on = state.settings.lock().unwrap().open_on_startup;
    let _ = game::run_at_sign_in(ID, on.then_some(STARTUP));
}

#[derive(Clone, Serialize)]
pub struct Update {
    pub version: String,
    page: String,
    #[serde(skip)]
    installer: Option<Installer>,
}
#[derive(Clone)]
struct Installer { url: String, sha256: String }

/// Where to look for releases. Test builds can point at a stand-in.
fn releases() -> String {
    if cfg!(debug_assertions) { if let Ok(url) = std::env::var("VAALUATE_RELEASES") { return url; } }
    format!("https://api.github.com/repos/{RELEASES}/releases/latest")
}

/// Whether an address is on our page. GitHub doesn't tell capitals apart, and answers with the name as it was last written there.
fn ours(url: &str, below: &str) -> bool {
    let page = format!("https://github.com/{RELEASES}/{below}");
    url.get(..page.len()).is_some_and(|start| start.eq_ignore_ascii_case(&page))
}

/// What GitHub says about the newest release, if it is newer than this one.
fn read_release(latest: &serde_json::Value, current: &str) -> Option<Update> {
    let version = latest["tag_name"].as_str()?.trim_start_matches('v').to_string();
    let page = latest["html_url"].as_str().filter(|p| ours(p, ""))?.to_string();
    let installer = latest["assets"].as_array().and_then(|files| files.iter().find(|f| f["name"] == INSTALLER)).and_then(|f| Some(Installer {
        url: f["browser_download_url"].as_str().filter(|u| cfg!(debug_assertions) || ours(u, "releases/download/"))?.into(),
        sha256: f["digest"].as_str()?.strip_prefix("sha256:")?.to_lowercase(),
    }));
    newer(&version, current).then_some(Update { version, page, installer })
}

/// Only looks. Nothing is downloaded until the player asks for it.
#[tauri::command]
pub async fn check_updates(app: AppHandle) -> Result<Option<Update>, String> {
    const FAILED: &str = "Couldn't check for updates. Try again later.";
    let state = app.state::<App>();
    let current = app.package_info().version.to_string();
    let reply = state.http.get(releases()).header("User-Agent", format!("Vaaluate/{current}")).send().await.map_err(|_| FAILED)?;
    let update = if reply.status() == 404 { None } else { // no release yet
        let text = reply.error_for_status().map_err(|_| FAILED)?.text().await.map_err(|_| FAILED)?;
        read_release(&serde_json::from_str(&text).map_err(|_| FAILED)?, &current)
    };
    *state.update.lock().unwrap() = update.clone();
    let _ = app.emit("settings", ());
    Ok(update)
}

/// Where an update is downloaded to. Whatever the last one left there goes.
pub fn clear_update() -> std::path::PathBuf {
    let folder = std::env::temp_dir().join("vaaluate-update");
    let _ = fs::remove_dir_all(&folder);
    folder
}
/// The installer leaves its uninstaller beside the program. The zip has none.
fn installed() -> bool { std::env::current_exe().is_ok_and(|exe| exe.with_file_name("Uninstall.exe").exists()) }

/// Downloads the installer, checks it arrived whole, then hands over to it. It closes Vaaluate, replaces it and starts it again.
/// Runs only when the player presses the update button. Copies from the zip get the download page instead.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    const FAILED: &str = "Couldn't download the update. Try again later.";
    let state = app.state::<App>();
    let Some(update) = state.update.lock().unwrap().clone() else { return Ok(()) };
    let Some(file) = update.installer.filter(|_| installed()) else {
        return app.opener().open_url(&update.page, None::<&str>).map_err(|_| "Couldn't open the download page.".into());
    };
    let reply = state.http.get(file.url).header("User-Agent", "Vaaluate").timeout(Duration::from_secs(300)).send().await.and_then(|r| r.error_for_status()).map_err(|_| FAILED)?;
    let bytes = reply.bytes().await.map_err(|_| FAILED)?;
    if Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect::<String>() != file.sha256 { return Err("The download was damaged, so nothing was changed. Try again.".into()); }
    // Its own empty folder, so nothing else in the temporary folder can be loaded with it.
    let folder = clear_update();
    let program = folder.join(INSTALLER);
    fs::create_dir_all(&folder).and_then(|()| fs::write(&program, &bytes)).map_err(|_| "Couldn't save the update.")?;
    #[cfg(unix)] // for testing
    let _ = fs::set_permissions(&program, std::os::unix::fs::PermissionsExt::from_mode(0o755));
    Command::new(&program).args(["/S", "/UPDATE"]).spawn().map_err(|_| "Couldn't start the update.")?;
    app.exit(0);
    Ok(())
}
/// Opens the feedback form on GitHub with the two versions filled in. Nothing is sent until the player posts it there.
#[tauri::command]
pub fn send_feedback(app: AppHandle) {
    let page = format!("https://github.com/{RELEASES}/issues/new?template=feedback.yml&version={}&windows={}", app.package_info().version, game::system().replace(' ', "+"));
    let _ = app.opener().open_url(page, None::<&str>);
}

fn newer(a: &str, b: &str) -> bool {
    let parts = |v: &str| v.split('.').map(|n| n.parse().ok()).collect::<Option<Vec<u32>>>();
    matches!((parts(a), parts(b)), (Some(a), Some(b)) if a > b)
}
/// Looks quietly, while the player has it turned on. The game can open right after Vaaluate, so not twice within ten minutes.
pub fn look_for_update(app: &AppHandle) {
    let state = app.state::<App>();
    if !state.settings.lock().unwrap().check_updates { return; }
    let mut looked = state.looked.lock().unwrap();
    if looked.is_some_and(|t| t.elapsed() < Duration::from_secs(600)) { return; }
    *looked = Some(Instant::now());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if check_updates(app.clone()).await.is_err() { *app.state::<App>().looked.lock().unwrap() = None; }
    });
}
/// At the start and then every four hours. The game opening also looks.
pub fn watch_updates(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || loop {
        look_for_update(&app);
        thread::sleep(Duration::from_secs(4 * 3600));
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_higher_version_is_an_update() {
        assert!(newer("0.10.0", "0.9.3"));
        assert!(!newer("0.3.0", "0.3.0"));
        assert!(!newer("0.2.9", "0.3.0"));
        assert!(!newer("beta", "0.3.0"));
    }
    #[test]
    fn a_release_needs_our_page_and_a_checksum() {
        let release = |page: &str, digest: Option<&str>| serde_json::json!({ "tag_name": "v9.0.0", "html_url": page, "assets": [
            { "name": "vaaluate-windows.zip", "browser_download_url": "https://github.com/Vaaluate/vaaluate/releases/download/v9.0.0/vaaluate-windows.zip", "digest": "sha256:00" },
            { "name": "Vaaluate-Setup.exe", "browser_download_url": "https://github.com/Vaaluate/vaaluate/releases/download/v9.0.0/Vaaluate-Setup.exe", "digest": digest },
        ] });
        let ours = "https://github.com/Vaaluate/vaaluate/releases/tag/v9.0.0"; // the test's name is in small letters, GitHub's isn't
        let found = read_release(&release(ours, Some("sha256:AB12")), "0.3.0").unwrap();
        assert_eq!((found.version.as_str(), found.installer.unwrap().sha256.as_str()), ("9.0.0", "ab12"));
        assert!(read_release(&release(ours, None), "0.3.0").unwrap().installer.is_none());
        assert!(read_release(&release("https://github.com/someone/else/releases", Some("sha256:ab")), "0.3.0").is_none());
        assert!(read_release(&release(ours, Some("sha256:ab")), "9.0.0").is_none());
    }
    #[test]
    fn no_two_hotkeys_have_the_same_keys() {
        let mut s = Settings::default();
        s.set_key(2, "Ctrl+D".into()).unwrap();
        assert_eq!(s.keys(), ["Ctrl+Shift+W", "Ctrl+Shift+D", "Ctrl+D"]);
        s.set_key(1, "Ctrl+Shift+W".into()).unwrap();
        assert_eq!(s.keys(), ["Ctrl+Shift+D", "Ctrl+Shift+W", "Ctrl+D"]);
        s.set_key(0, "F5".into()).unwrap();
        assert_eq!(s.keys(), ["F5", "Ctrl+Shift+W", "Ctrl+D"]);
        assert!(s.set_key(0, "".into()).is_err());
        assert_eq!(s.keys()[0], "F5");
        s.league = "Standard".into();
        s.reset_keys();
        assert_eq!((s.keys(), s.league.as_str()), (["Ctrl+D", "Ctrl+Shift+D", "Ctrl+Shift+W"], "Standard"));
        let mut old: Settings = serde_json::from_str(r#"{"hotkey":"Ctrl+Shift+W"}"#).unwrap();
        old.part_keys();
        assert_eq!(old.keys(), ["Ctrl+Shift+W", "Ctrl+Shift+D", "Ctrl+Alt+W"]);
    }
    #[test]
    fn an_older_settings_file_keeps_its_choices() {
        let s: Settings = serde_json::from_str(r#"{"league":"Standard","hotkey":"CommandOrControl+D","open_with_game":true,"close_with_game":true}"#).unwrap();
        assert_eq!((s.league.as_str(), s.open_on_startup, s.hotkey.as_str()), ("Standard", false, "CommandOrControl+D"));
        assert_eq!((s.roll_margin, s.card_size.as_str()), (10, "normal"));
        assert!(!s.trade_log, "nothing is written until it is switched on");
    }
}
