//! Borrowing the player's clipboard for one item copy, and giving it back.
use arboard::{Clipboard, ImageData};
use std::path::PathBuf;

/// What the player had copied. It stays in memory for the half second a price check takes.
pub enum Kept { Text(String), Formatted(String, String), Picture(ImageData<'static>), Files(Vec<PathBuf>), Nothing }

pub fn text() -> Option<String> { Clipboard::new().ok()?.get_text().ok() }

pub fn keep() -> Kept {
    let Ok(mut c) = Clipboard::new() else { return Kept::Nothing };
    if let Some(files) = c.get().file_list().ok().filter(|f| !f.is_empty()) { return Kept::Files(files); }
    if let Some(text) = c.get_text().ok().filter(|t| !t.is_empty()) {
        return match c.get().html().ok().filter(|h| !h.is_empty()) { Some(html) => Kept::Formatted(html, text), None => Kept::Text(text) }; // from a browser or Word
    }
    c.get_image().map_or(Kept::Nothing, Kept::Picture)
}

/// Windows is told to leave what is put back out of its clipboard history and cloud sync. It may be a password that was never in there.
pub fn give_back(kept: Kept) {
    #[cfg(windows)]
    put(kept, |c| { use arboard::SetExtWindows; c.set().exclude_from_monitoring().exclude_from_cloud().exclude_from_history() });
    // On Linux (tests only) the program that copied has to stay around to hand it over.
    #[cfg(not(windows))]
    std::thread::spawn(move || put(kept, |c| { use arboard::SetExtLinux; c.set().wait() }));
}
fn put(kept: Kept, set: impl Fn(&mut Clipboard) -> arboard::Set<'_>) {
    let Ok(mut c) = Clipboard::new() else { return };
    let _ = match kept { Kept::Text(t) => set(&mut c).text(t), Kept::Formatted(h, t) => set(&mut c).html(h, Some(t)), Kept::Picture(p) => set(&mut c).image(p), Kept::Files(f) => set(&mut c).file_list(&f), Kept::Nothing => Ok(()) };
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    #[ignore = "it uses the real clipboard"]
    fn what_was_copied_comes_back() {
        let set = || Clipboard::new().unwrap();
        set().set().html("<b>Bold</b> é", Some("Bold é")).unwrap();
        let kept = keep();
        set().set_text("Item Class: Rings").unwrap();
        give_back(kept);
        assert_eq!((set().get().html().unwrap().trim(), text().unwrap().as_str()), ("<b>Bold</b> é", "Bold é"));
        set().set_text("plain").unwrap();
        let kept = keep();
        set().set_text("Item Class: Rings").unwrap();
        give_back(kept);
        assert_eq!((set().get().html().is_err(), text().unwrap().as_str()), (true, "plain"));
    }
}
