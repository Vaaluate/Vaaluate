//! Finding, reading and focusing the game's window on Windows.
use crate::{hotkeys::{Button, Hotkey, Main}, Word};
use std::{mem::{size_of, zeroed}, ptr::{null, null_mut}, time::Duration};
use windows_sys::Win32::{
    Foundation::{CloseHandle, ERROR_FILE_NOT_FOUND, HANDLE, HWND, POINT, RECT},
    Graphics::Gdi::{BitBlt, ClientToScreen, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GdiFlush, GetDC, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY},
    Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY},
    System::{DataExchange::GetClipboardSequenceNumber, Registry::{RegDeleteKeyValueW, RegDeleteTreeW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ}, Threading::{GetCurrentProcess, GetCurrentProcessId, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION}},
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, GetKeyNameTextW, GetKeyboardLayout, MapVirtualKeyExW, MapVirtualKeyW, RegisterHotKey, SendInput, UnregisterHotKey, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
            KEYEVENTF_KEYUP, MAPVK_VK_TO_VSC, MAPVK_VSC_TO_VK_EX, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN, VK_C, VK_CONTROL, VK_LBUTTON, VK_LSHIFT, VK_LWIN, VK_MBUTTON,
            VK_MENU, VK_RBUTTON, VK_RSHIFT, VK_RWIN, VK_SHIFT, VK_XBUTTON1, VK_XBUTTON2,
        },
        WindowsAndMessaging::{FindWindowExW, GetClientRect, GetForegroundWindow, GetSystemMetrics, GetWindowTextW, GetWindowThreadProcessId, IsWindow, MessageBoxW, MsgWaitForMultipleObjects, PeekMessageW, SetForegroundWindow, MB_ICONINFORMATION, MSG, PM_REMOVE, QS_HOTKEY, QS_POSTMESSAGE, SM_SWAPBUTTON, WM_HOTKEY},
    },
};

#[derive(Clone, Copy)]
pub struct Window(isize);
impl Window {
    fn hwnd(self) -> HWND { self.0 as HWND }
}
#[derive(Debug)]
pub struct Area { pub x: i32, pub y: i32, pub w: u32, pub h: u32 }

fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }

pub fn find(title: &str) -> Option<Window> {
    let (title, mut h) = (wide(title), null_mut());
    loop {
        h = unsafe { FindWindowExW(null_mut(), h, null(), title.as_ptr()) };
        if h.is_null() { return None; }
        if is_game(&Window(h as isize)) { return Some(Window(h as isize)); }
    }
}

pub fn focused(title: &str) -> Option<Window> {
    let mut text = [0u16; 64];
    let h = unsafe { GetForegroundWindow() };
    if h.is_null() { return None; }
    let n = unsafe { GetWindowTextW(h, text.as_mut_ptr(), text.len() as i32) };
    (String::from_utf16_lossy(&text[..n as usize]) == title).then_some(Window(h as isize)).filter(is_game)
}

/// Other windows can have the game's title, such as its folder in File Explorer, where Ctrl+D deletes files. Every version of
/// the game's program is called PathOfExile something. If Windows won't say what program it is, the title has to do.
fn is_game(w: &Window) -> bool {
    program(w).is_none_or(|p| p.file_name().is_some_and(|n| n.to_string_lossy().to_lowercase().starts_with("pathofexile")))
}

pub fn we_have_focus() -> bool {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), &mut pid) != 0 && pid == GetCurrentProcessId() }
}

/// The part of the game's window it draws in, in real screen pixels.
pub fn client_area(w: &Window) -> Option<Area> {
    unsafe {
        let (mut r, mut p): (RECT, POINT) = (zeroed(), zeroed());
        if GetClientRect(w.hwnd(), &mut r) == 0 || ClientToScreen(w.hwnd(), &mut p) == 0 || r.right <= 0 || r.bottom <= 0 { return None; }
        Some(Area { x: p.x, y: p.y, w: r.right as u32, h: r.bottom as u32 })
    }
}

pub fn focus(w: &Window) {
    unsafe { if IsWindow(w.hwnd()) != 0 { SetForegroundWindow(w.hwnd()); } }
}

fn is_down(vk: u16) -> bool { unsafe { GetAsyncKeyState(vk as i32) < 0 } }

/// One Ctrl+C, whatever the player is holding for the hotkey. A held Shift or Windows key would change its meaning,
/// so it is let go for that moment and pressed again in the same step. A held Ctrl or Alt can stay.
pub fn tap_copy() {
    let key = |vk: u16, flags: u32| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) } as u16, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
    };
    let held: Vec<u16> = [VK_LSHIFT, VK_RSHIFT, VK_LWIN, VK_RWIN].into_iter().filter(|k| is_down(*k)).collect();
    let ctrl = is_down(VK_CONTROL);
    let mut keys = vec![];
    if !ctrl { keys.push(key(VK_CONTROL, 0)); }
    keys.extend(held.iter().map(|k| key(*k, KEYEVENTF_KEYUP)));
    if is_down(VK_C) { keys.push(key(VK_C, KEYEVENTF_KEYUP)); }
    keys.extend([key(VK_C, 0), key(VK_C, KEYEVENTF_KEYUP)]);
    keys.extend(held.iter().map(|k| key(*k, 0)));
    if !ctrl { keys.push(key(VK_CONTROL, KEYEVENTF_KEYUP)); }
    unsafe { SendInput(keys.len() as u32, keys.as_ptr(), size_of::<INPUT>() as i32) };
}

/// Listens for the hotkeys. Windows reports ordinary keys and keeps them from the game. It can't do that for mouse buttons, for Ctrl, Alt,
/// Shift or Windows on their own, or for keys another program has taken, so those are watched instead, and the game sees them too.
/// `start`, `pressed` and `stop` must be called on one thread.
#[derive(Default)]
pub struct Listener { keys: Vec<Heard>, on: bool }
struct Heard { id: usize, hotkey: Hotkey, vk: Option<u16>, reported: bool, was_down: bool }

impl Listener {
    pub fn on(&self) -> bool { self.on }
    pub fn start(&mut self, hotkeys: &[Option<Hotkey>]) {
        self.stop();
        self.on = true;
        for (id, hotkey) in hotkeys.iter().enumerate() {
            let Some(hotkey) = hotkey.clone() else { continue };
            let vk = match &hotkey.main { Some(Main::Key(code)) => vk_of(code), Some(Main::Mouse(b)) => Some(button_vk(*b)), None => None };
            if hotkey.main.is_some() && vk.is_none() { continue; } // a key this keyboard layout doesn't have
            let mods = MOD_NOREPEAT | [(hotkey.ctrl, MOD_CONTROL), (hotkey.alt, MOD_ALT), (hotkey.shift, MOD_SHIFT), (hotkey.win, MOD_WIN)].iter().filter(|m| m.0).fold(0, |a, m| a | m.1);
            let reported = matches!(hotkey.main, Some(Main::Key(_))) && unsafe { RegisterHotKey(null_mut(), id as i32 + 1, mods, vk.unwrap_or(0) as u32) } != 0;
            // Keys already held when listening starts don't count until they have been let go.
            let mut heard = Heard { id, hotkey, vk, reported, was_down: false };
            heard.was_down = heard.down();
            self.keys.push(heard);
        }
    }
    pub fn stop(&mut self) {
        for k in self.keys.drain(..).filter(|k| k.reported) { unsafe { UnregisterHotKey(null_mut(), k.id as i32 + 1) }; }
        self.on = false;
    }
    /// Waits until there may be something to hear, at most this long. Keys that Windows reports wake it at once. The others have to be looked at often.
    pub fn wait(&self, most: Duration) {
        if self.keys.iter().any(|k| !k.reported || k.was_down || k.hotkey.echoes()) { return std::thread::sleep(most.min(Duration::from_millis(10))); }
        unsafe { MsgWaitForMultipleObjects(0, null(), 0, most.as_millis() as u32 + 1, QS_HOTKEY | QS_POSTMESSAGE) };
    }
    /// Which hotkey was pressed since the last call, if any.
    pub fn pressed(&mut self) -> Option<usize> {
        let mut found = None;
        let mut m: MSG = unsafe { zeroed() };
        while unsafe { PeekMessageW(&mut m, null_mut(), WM_HOTKEY, WM_HOTKEY, PM_REMOVE) } != 0 {
            if let Some(k) = self.keys.iter().find(|k| k.reported && k.id + 1 == m.wParam && !k.was_down) { found = Some(k.id); }
        }
        for k in &mut self.keys {
            let down = k.down();
            if k.reported { k.was_down &= down; continue; }
            if down && !k.was_down { found = Some(k.id); }
            k.was_down = down;
        }
        found
    }
}
impl Heard {
    fn down(&self) -> bool {
        let k = &self.hotkey;
        let main = self.vk.is_none_or(is_down);
        if self.reported { return main; }
        main && is_down(VK_CONTROL) == k.ctrl && is_down(VK_MENU) == k.alt && is_down(VK_SHIFT) == k.shift && (is_down(VK_LWIN) || is_down(VK_RWIN)) == k.win
    }
}

fn button_vk(b: Button) -> u16 {
    let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0; // left-handed mice
    match b { Button::Left if !swapped => VK_LBUTTON, Button::Left => VK_RBUTTON, Button::Right if !swapped => VK_RBUTTON, Button::Right => VK_LBUTTON,
        Button::Middle => VK_MBUTTON, Button::Back => VK_XBUTTON1, Button::Forward => VK_XBUTTON2 }
}

/// Where the keys that differ between keyboards sit, by scan code. What each one types depends on the player's layout.
const PLACES: [(&str, u32); 51] = [
    ("Digit1", 0x02), ("Digit2", 0x03), ("Digit3", 0x04), ("Digit4", 0x05), ("Digit5", 0x06), ("Digit6", 0x07), ("Digit7", 0x08), ("Digit8", 0x09), ("Digit9", 0x0A), ("Digit0", 0x0B),
    ("Minus", 0x0C), ("Equal", 0x0D), ("KeyQ", 0x10), ("KeyW", 0x11), ("KeyE", 0x12), ("KeyR", 0x13), ("KeyT", 0x14), ("KeyY", 0x15), ("KeyU", 0x16), ("KeyI", 0x17), ("KeyO", 0x18), ("KeyP", 0x19),
    ("BracketLeft", 0x1A), ("BracketRight", 0x1B), ("KeyA", 0x1E), ("KeyS", 0x1F), ("KeyD", 0x20), ("KeyF", 0x21), ("KeyG", 0x22), ("KeyH", 0x23), ("KeyJ", 0x24), ("KeyK", 0x25), ("KeyL", 0x26),
    ("Semicolon", 0x27), ("Quote", 0x28), ("Backquote", 0x29), ("Backslash", 0x2B), ("KeyZ", 0x2C), ("KeyX", 0x2D), ("KeyC", 0x2E), ("KeyV", 0x2F), ("KeyB", 0x30), ("KeyN", 0x31), ("KeyM", 0x32),
    ("Comma", 0x33), ("Period", 0x34), ("Slash", 0x35), ("IntlBackslash", 0x56), ("IntlRo", 0x73), ("IntlYen", 0x7D), ("KanaMode", 0x70),
];
/// Keys that are the same everywhere, by Windows' own number for them.
const FIXED: [(&str, u16); 51] = [
    ("Escape", 0x1B), ("Backspace", 0x08), ("Tab", 0x09), ("Enter", 0x0D), ("Space", 0x20), ("CapsLock", 0x14), ("NumLock", 0x90), ("ScrollLock", 0x91), ("Pause", 0x13), ("PrintScreen", 0x2C),
    ("Insert", 0x2D), ("Delete", 0x2E), ("Home", 0x24), ("End", 0x23), ("PageUp", 0x21), ("PageDown", 0x22), ("ArrowLeft", 0x25), ("ArrowUp", 0x26), ("ArrowRight", 0x27), ("ArrowDown", 0x28), ("ContextMenu", 0x5D),
    ("NumpadMultiply", 0x6A), ("NumpadAdd", 0x6B), ("NumpadComma", 0x6C), ("NumpadSubtract", 0x6D), ("NumpadDecimal", 0x6E), ("NumpadDivide", 0x6F), ("NumpadEnter", 0x0D), ("NumpadEqual", 0x92),
    ("BrowserBack", 0xA6), ("BrowserForward", 0xA7), ("BrowserRefresh", 0xA8), ("BrowserStop", 0xA9), ("BrowserSearch", 0xAA), ("BrowserFavorites", 0xAB), ("BrowserHome", 0xAC),
    ("AudioVolumeMute", 0xAD), ("AudioVolumeDown", 0xAE), ("AudioVolumeUp", 0xAF), ("MediaTrackNext", 0xB0), ("MediaTrackPrevious", 0xB1), ("MediaStop", 0xB2), ("MediaPlayPause", 0xB3),
    ("LaunchMail", 0xB4), ("MediaSelect", 0xB5), ("LaunchApp2", 0xB7), ("LaunchApp1", 0xB6), ("Sleep", 0x5F), ("Convert", 0x1C), ("NonConvert", 0x1D), ("Help", 0x2F),
];
fn vk_of(code: &str) -> Option<u16> {
    if let Some((_, place)) = PLACES.iter().find(|p| p.0 == code) {
        let vk = unsafe { MapVirtualKeyExW(*place, MAPVK_VSC_TO_VK_EX, GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), null_mut()))) };
        return (vk != 0).then_some(vk as u16);
    }
    let number = |name: &str| code.strip_prefix(name)?.parse::<u16>().ok();
    match (number("F"), number("Numpad")) {
        (Some(n @ 1..=24), _) => Some(0x6F + n),
        (_, Some(n @ 0..=9)) => Some(0x60 + n),
        _ => FIXED.iter().find(|f| f.0 == code).map(|f| f.1),
    }
}
/// What is printed on the key, on the player's own keyboard.
pub fn key_name(code: &str) -> Option<String> {
    let place = PLACES.iter().find(|p| p.0 == code)?.1;
    let mut text = [0u16; 32];
    let n = unsafe { GetKeyNameTextW((place << 16) as i32, text.as_mut_ptr(), 32) };
    (n > 0).then(|| String::from_utf16_lossy(&text[..n as usize]))
}

/// The folder the game runs from.
pub fn folder(w: &Window) -> Option<std::path::PathBuf> { Some(program(w)?.parent()?.into()) }
/// The program a window belongs to.
fn program(w: &Window) -> Option<std::path::PathBuf> {
    let (mut text, mut size) = ([0u16; 1024], 1024);
    let found = unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(w.hwnd(), &mut pid);
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return None; }
        let found = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, text.as_mut_ptr(), &mut size);
        CloseHandle(process);
        found
    };
    if found == 0 { return None; }
    Some(String::from_utf16_lossy(&text[..size as usize]).into())
}

/// Windows ignores key presses sent to a program with higher rights than the sender.
pub fn is_elevated(w: &Window) -> bool {
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(w.hwnd(), &mut pid);
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return false; }
        let game = elevated(process);
        CloseHandle(process);
        game != Some(false) && elevated(GetCurrentProcess()) != Some(true)
    }
}
/// None when Windows won't say, which it does for programs with higher rights.
unsafe fn elevated(process: HANDLE) -> Option<bool> {
    let mut token = null_mut();
    if OpenProcessToken(process, TOKEN_QUERY, &mut token) == 0 { return None; }
    let (mut info, mut size): (TOKEN_ELEVATION, u32) = (zeroed(), 0);
    let ok = GetTokenInformation(token, TokenElevation, (&raw mut info).cast(), size_of::<TOKEN_ELEVATION>() as u32, &mut size);
    CloseHandle(token);
    (ok != 0).then_some(info.TokenIsElevated != 0)
}

pub fn alert(text: &str) {
    unsafe { MessageBoxW(null_mut(), wide(text).as_ptr(), wide("Vaaluate").as_ptr(), MB_ICONINFORMATION) };
}

/// Has Windows' own text reader find the words in a picture of this size.
pub fn read_words(pixels: &[u8], area: &Area) -> Result<Vec<Word>, String> {
    find_words(pixels, area).map_err(|e| if e.code().is_ok() { NO_READER.into() } else { e.message() })
}
const NO_READER: &str = "Windows has no English text reader installed. Add English under Settings, Time & language, Language.";

fn find_words(pixels: &[u8], area: &Area) -> windows::core::Result<Vec<Word>> {
    use windows::{
        core::{Error, HSTRING},
        Globalization::Language,
        Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap},
        Media::Ocr::OcrEngine,
        Storage::Streams::DataWriter,
    };
    let english = Language::CreateLanguage(&HSTRING::from("en-US"))?;
    let reader = OcrEngine::TryCreateFromLanguage(&english).or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages()).map_err(|_| Error::empty())?;
    let writer = DataWriter::new()?;
    writer.WriteBytes(pixels)?;
    let image = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(&writer.DetachBuffer()?, BitmapPixelFormat::Bgra8, area.w as i32, area.h as i32, BitmapAlphaMode::Ignore)?;
    let mut words = vec![];
    for line in reader.RecognizeAsync(&image)?.join()?.Lines()? {
        for word in line.Words()? {
            let r = word.BoundingRect()?;
            words.push(Word { text: word.Text()?.to_string(), x: r.X, y: r.Y, w: r.Width, h: r.Height });
        }
    }
    Ok(words)
}

/// One picture of this part of the screen, kept in memory only. Rows from the top, four bytes a pixel: blue, green, red, unused.
pub fn picture(area: &Area) -> Option<Vec<u8>> {
    unsafe {
        let screen = GetDC(null_mut());
        if screen.is_null() { return None; }
        let memory = CreateCompatibleDC(screen);
        let mut info: BITMAPINFO = zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: area.w as i32, biHeight: -(area.h as i32), biPlanes: 1, biBitCount: 32, biCompression: BI_RGB, ..zeroed()
        };
        let mut bits = null_mut();
        let bitmap = CreateDIBSection(screen, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        let mut pixels = None;
        if !bitmap.is_null() {
            let old = SelectObject(memory, bitmap);
            if BitBlt(memory, 0, 0, area.w as i32, area.h as i32, screen, area.x, area.y, SRCCOPY) != 0 {
                GdiFlush();
                pixels = Some(std::slice::from_raw_parts(bits as *const u8, area.w as usize * area.h as usize * 4).to_vec());
            }
            SelectObject(memory, old);
            DeleteObject(bitmap);
        }
        DeleteDC(memory);
        ReleaseDC(null_mut(), screen);
        pixels
    }
}

/// Adds or removes this program in the list Windows starts at sign-in (Task Manager shows it under Startup apps).
pub fn run_at_sign_in(id: &str, arg: Option<&str>) -> Result<(), String> {
    let list = wide(r"Software\Microsoft\Windows\CurrentVersion\Run");
    let code = match arg {
        Some(arg) => {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let command = wide(&format!("\"{}\" {arg}", exe.display()));
            unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, list.as_ptr(), wide(id).as_ptr(), REG_SZ, command.as_ptr().cast(), command.len() as u32 * 2) }
        }
        None => match unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, list.as_ptr(), wide(id).as_ptr()) } { ERROR_FILE_NOT_FOUND => 0, code => code },
    };
    if code == 0 { Ok(()) } else { Err("Windows didn't allow changing the startup list.".into()) }
}

/// Tells each browser which file describes `vaaluate-link`, for this player only, or removes that when there is none.
pub fn register_browser_link(id: &str, file: Option<&std::path::Path>) -> bool {
    [r"Google\Chrome", r"Microsoft\Edge", r"BraveSoftware\Brave-Browser", "Vivaldi", "Chromium"].iter().all(|browser| {
        let key = wide(&format!(r"Software\{browser}\NativeMessagingHosts\{id}"));
        let code = match file {
            Some(file) => { let path = wide(&file.display().to_string()); unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), null(), REG_SZ, path.as_ptr().cast(), path.len() as u32 * 2) } }
            None => match unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, key.as_ptr()) } { ERROR_FILE_NOT_FOUND => 0, code => code },
        };
        code == 0
    })
}

/// Such as "Windows 11 (26100)". Windows 11 still calls itself version 10, so the build number tells them apart.
pub fn system() -> String {
    let build = windows_version::OsVersion::current().build;
    format!("Windows {} ({build})", if build >= 22000 { 11 } else { 10 })
}
pub fn config_dir() -> Option<std::path::PathBuf> { std::env::var_os("APPDATA").map(Into::into) }

/// Goes up each time any program changes the clipboard.
pub fn clipboard_changes() -> Changes { unsafe { GetClipboardSequenceNumber() } }
pub type Changes = u32;

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;
    use windows_sys::Win32::{System::Threading::GetCurrentThreadId, UI::WindowsAndMessaging::PostThreadMessageW};
    #[test]
    fn browsers_are_told_about_the_link_and_it_can_be_taken_back() {
        let id = "app.vaaluate.test";
        assert!(register_browser_link(id, Some(std::path::Path::new(r"C:\Vaaluate\browser-link.json"))));
        assert!(register_browser_link(id, None));
        assert!(register_browser_link(id, None), "removing it twice is fine");
    }
    /// Run under the name PathOfExileSteam.exe, the same test checks that the game is found.
    #[test]
    fn other_windows_with_the_games_title_are_left_alone() {
        const TITLE: &str = "Path of Exile 2 (test)";
        std::thread::spawn(|| unsafe { MessageBoxW(null_mut(), wide("test").as_ptr(), wide(TITLE).as_ptr(), 0) });
        std::thread::sleep(std::time::Duration::from_secs(2));
        assert!(!unsafe { FindWindowExW(null_mut(), null_mut(), null(), wide(TITLE).as_ptr()) }.is_null(), "the window is there");
        let game = std::env::current_exe().unwrap().file_name().unwrap().to_string_lossy().starts_with("PathOfExile");
        assert_eq!((find(TITLE).is_some(), focused(TITLE).is_some()), (game, game));
    }
    #[test]
    fn a_reported_hotkey_wakes_the_wait_and_nothing_else_does() {
        let mut keys = Listener::default();
        keys.start(&[Hotkey::read("Ctrl+F9"), None]);
        if !keys.keys[0].reported { return; } // another program has it
        let me = unsafe { GetCurrentThreadId() };
        let start = Instant::now();
        keys.wait(Duration::from_millis(100));
        assert!(start.elapsed() >= Duration::from_millis(90), "quiet until something happens");
        assert_eq!(keys.pressed(), None);
        // What Windows does when the keys are pressed, without pressing any.
        std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(200)); unsafe { PostThreadMessageW(me, WM_HOTKEY, 1, 0) } });
        let start = Instant::now();
        keys.wait(Duration::from_millis(2000));
        assert!(start.elapsed() < Duration::from_millis(300), "woken at once");
        assert_eq!(keys.pressed(), Some(0));
    }
}
