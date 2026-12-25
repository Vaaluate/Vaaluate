//! A stand-in for `game_windows.rs` built on xdotool, so the whole flow can be tested on Linux. Not meant for players.
use crate::hotkeys::{Hotkey, Main};
use std::process::Command;

#[derive(Clone)]
pub struct Window(String);
#[derive(Debug)]
pub struct Area { pub x: i32, pub y: i32, pub w: u32, pub h: u32 }

fn xdotool(args: &[&str]) -> Option<String> {
    let out = Command::new("xdotool").args(args).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (out.status.success() && !text.is_empty()).then_some(text)
}
fn value(text: &str, key: &str) -> Option<i32> {
    text.lines().find_map(|l| l.strip_prefix(key)?.strip_prefix('=')?.parse().ok())
}

pub fn find(title: &str) -> Option<Window> {
    xdotool(&["search", "--onlyvisible", "--name", &format!("^{title}$")]).and_then(|t| Some(Window(t.lines().next()?.into())))
}
pub fn focused(title: &str) -> Option<Window> {
    let id = xdotool(&["getactivewindow"])?;
    (xdotool(&["getwindowname", &id])? == title).then_some(Window(id))
}
pub fn we_have_focus() -> bool {
    xdotool(&["getactivewindow", "getwindowpid"]).is_some_and(|p| p == std::process::id().to_string())
}
pub fn client_area(w: &Window) -> Option<Area> {
    let g = xdotool(&["getwindowgeometry", "--shell", &w.0])?;
    Some(Area { x: value(&g, "X")?, y: value(&g, "Y")?, w: value(&g, "WIDTH")? as u32, h: value(&g, "HEIGHT")? as u32 })
}
pub fn focus(w: &Window) { let _ = Command::new("xdotool").args(["windowactivate", &w.0]).status(); }
pub fn tap_copy() { let _ = Command::new("xdotool").args(["key", "--clearmodifiers", "ctrl+c"]).status(); }
pub fn folder(_: &Window) -> Option<std::path::PathBuf> { std::env::var_os("VAALUATE_GAME").map(Into::into) }
pub fn is_elevated(_: &Window) -> bool { false }
pub fn alert(text: &str) { eprintln!("{text}"); }

pub fn picture(area: &Area) -> Option<Vec<u8>> {
    let shot = format!("import -silent -window root -crop {}x{}+{}+{} +repage -depth 8 bgra:-", area.w, area.h, area.x, area.y);
    Some(Command::new("sh").args(["-c", &shot]).output().ok()?.stdout)
}
/// Tesseract stands in for Windows' text reader. It needs the texture cleaned off and the picture enlarged first.
pub fn read_words(pixels: &[u8], area: &Area) -> Result<Vec<crate::Word>, String> {
    let file = std::env::temp_dir().join("vaaluate-test.bgra");
    std::fs::write(&file, pixels).map_err(|e| e.to_string())?;
    let read = format!("convert -size {}x{} -depth 8 {} -alpha off -resize 300% -colorspace Gray -threshold 30% png:- | tesseract - - --psm 11 tsv", area.w, area.h, file.display());
    let out = Command::new("sh").args(["-c", &read]).output().map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&out.stdout).lines().skip(1).filter_map(|l| {
        let c: Vec<&str> = l.split('\t').collect();
        let n = |i: usize| c.get(i)?.parse::<f32>().ok().map(|v| v / 3.0);
        let text = c.get(11)?.trim();
        (!text.is_empty()).then(|| Some(crate::Word { text: text.into(), x: n(6)?, y: n(7)?, w: n(8)?, h: n(9)? }))?
    }).collect())
}

pub fn run_at_sign_in(_id: &str, _arg: Option<&str>) -> Result<(), String> { Ok(()) }
pub fn register_browser_link(_id: &str, _file: Option<&std::path::Path>) -> bool { true }
pub fn system() -> String { "Linux (testing)".into() }
pub fn config_dir() -> Option<std::path::PathBuf> { Some(std::path::Path::new(&std::env::var_os("HOME")?).join(".config")) }

/// X11 has no such counter, so who owns the clipboard and what it holds stand in for it.
pub fn clipboard_changes() -> Changes {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut h = DefaultHasher::new();
    crate::clipboard::text().hash(&mut h);
    h.finish()
}
pub type Changes = u64;

/// Ordinary keys only, through X11.
#[derive(Default)]
pub struct Listener { manager: Option<global_hotkey::GlobalHotKeyManager>, keys: Vec<(usize, global_hotkey::hotkey::HotKey)>, on: bool }
impl Listener {
    pub fn on(&self) -> bool { self.on }
    pub fn wait(&self, most: std::time::Duration) { std::thread::sleep(most.min(std::time::Duration::from_millis(10))); }
    pub fn start(&mut self, hotkeys: &[Option<Hotkey>]) {
        self.stop();
        self.on = true;
        if self.manager.is_none() { self.manager = global_hotkey::GlobalHotKeyManager::new().ok(); }
        for (id, k) in hotkeys.iter().enumerate() {
            let Some(Hotkey { ctrl, alt, shift, win, main: Some(Main::Key(code)) }) = k else { continue };
            let text: String = [(ctrl, "Ctrl+"), (alt, "Alt+"), (shift, "Shift+"), (win, "Super+")].iter().filter(|h| *h.0).map(|h| h.1).collect();
            let Ok(key) = (text + code).parse::<global_hotkey::hotkey::HotKey>() else { continue };
            if self.manager.as_ref().is_some_and(|m| m.register(key).is_ok()) { self.keys.push((id, key)); }
        }
    }
    pub fn stop(&mut self) {
        for (_, k) in self.keys.drain(..) { let _ = self.manager.as_ref().map(|m| m.unregister(k)); }
        self.on = false;
    }
    pub fn pressed(&mut self) -> Option<usize> {
        let e = global_hotkey::GlobalHotKeyEvent::receiver().try_recv().ok().filter(|e| e.state == global_hotkey::HotKeyState::Pressed)?;
        self.keys.iter().find(|k| k.1.id() == e.id).map(|k| k.0)
    }
}
pub fn key_name(_code: &str) -> Option<String> { None }
