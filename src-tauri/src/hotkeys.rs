//! Hotkeys as they are kept in the settings: held keys first, then one key or mouse button, such as "Ctrl+Shift+D",
//! "MouseBack" or just "Alt". Keys go by their place on the keyboard, with the names browsers use for them.
use crate::game;

#[derive(Clone, Debug, PartialEq, Default)]
pub struct Hotkey { pub ctrl: bool, pub alt: bool, pub shift: bool, pub win: bool, pub main: Option<Main> }
#[derive(Clone, Debug, PartialEq)]
pub enum Main { Key(String), Mouse(Button) }
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Button { Left, Right, Middle, Back, Forward }

const BUTTONS: [(&str, Button, &str); 5] = [
    ("MouseLeft", Button::Left, "Left click"), ("MouseRight", Button::Right, "Right click"), ("MouseMiddle", Button::Middle, "Middle click"),
    ("MouseBack", Button::Back, "Mouse back"), ("MouseForward", Button::Forward, "Mouse forward"),
];

impl Hotkey {
    pub fn read(text: &str) -> Option<Self> {
        let mut k = Self::default();
        for part in text.split('+').map(str::trim) {
            if k.main.is_some() { return None; } // nothing comes after the main key
            match part {
                "Ctrl" | "CommandOrControl" => k.ctrl = true,
                "Alt" => k.alt = true,
                "Shift" => k.shift = true,
                "Win" => k.win = true,
                "" => return None,
                _ => k.main = Some(match BUTTONS.iter().find(|b| b.0 == part) { Some(b) => Main::Mouse(b.1), None => Main::Key(full_name(part)) }),
            }
        }
        Some(k)
    }
    /// How it is written for the player, with the key's name on their own keyboard.
    pub fn shown(&self) -> String {
        let held = [(self.ctrl, "Ctrl"), (self.alt, "Alt"), (self.shift, "Shift"), (self.win, "Win")];
        let main = self.main.as_ref().map(|m| match m {
            Main::Mouse(b) => BUTTONS.iter().find(|x| x.1 == *b).map_or("", |x| x.2).to_string(),
            Main::Key(code) => game::key_name(code).unwrap_or_else(|| code.trim_start_matches("Key").trim_start_matches("Digit").to_string()),
        });
        held.iter().filter(|h| h.0).map(|h| h.1.to_string()).chain(main).collect::<Vec<_>>().join(" + ")
    }
    /// Whether Vaaluate's own Ctrl+C would set this hotkey off again.
    pub fn echoes(&self) -> bool {
        self.main.is_none() || (self.ctrl && !self.alt && !self.shift && !self.win && self.main == Some(Main::Key("KeyC".into())))
    }
}
/// "D" and "5" are short for "KeyD" and "Digit5".
fn full_name(part: &str) -> String {
    match part.as_bytes() { [c @ b'A'..=b'Z'] => format!("Key{}", *c as char), [c @ b'0'..=b'9'] => format!("Digit{}", *c as char), _ => part.into() }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_any_combination() {
        let k = |ctrl, alt, shift, win, main: Option<Main>| Some(Hotkey { ctrl, alt, shift, win, main });
        assert_eq!(Hotkey::read("CommandOrControl+Shift+D"), k(true, false, true, false, Some(Main::Key("KeyD".into()))));
        assert_eq!(Hotkey::read("5"), k(false, false, false, false, Some(Main::Key("Digit5".into()))));
        assert_eq!(Hotkey::read("Alt+Win+IntlBackslash"), k(false, true, false, true, Some(Main::Key("IntlBackslash".into()))));
        assert_eq!(Hotkey::read("Shift+MouseBack"), k(false, false, true, false, Some(Main::Mouse(Button::Back))));
        assert_eq!(Hotkey::read("Ctrl+Alt"), k(true, true, false, false, None));
        for bad in ["", "D+Ctrl", "Ctrl+"] { assert_eq!(Hotkey::read(bad), None, "{bad}"); }
    }
    #[test]
    fn knows_which_ones_its_own_copy_would_set_off() {
        for (key, echoes) in [("Ctrl+C", true), ("Ctrl", true), ("Shift", true), ("C", false), ("Ctrl+D", false), ("Ctrl+Shift+C", false)] {
            assert_eq!(Hotkey::read(key).unwrap().echoes(), echoes, "{key}");
        }
    }
}
