//! Optional: shows the player's class, level and zone in Discord. They come from the log the game writes, `logs/Client.txt`.
//! The log also holds chat, so only the few kinds of lines in `Tracker::line` are looked at. Nothing else is kept, and only Discord is told.
use crate::{game, App, TITLE};
use serde_json::{json, Value};
use std::{collections::HashSet, fs::File, io::{self, BufRead, BufReader, Seek, SeekFrom}, path::PathBuf, thread::sleep, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use tauri::{async_runtime::block_on, AppHandle, Manager};
use tokio::{io::{AsyncReadExt, AsyncWriteExt}, time::timeout};

/// Vaaluate's own number at Discord. It is public.
const DISCORD_APP: &str = "1585083667246616689";
/// Discord fetches the class pictures itself.
const PICTURES: &str = "https://cdn.poe2db.tw/image/Art/2DArt/UIImages/Common/Icon";
const CLASSES: [(&str, &str); 37] = [
    ("Ranger", "DexFour"), ("Deadeye", "DexFour_Ranger1"), ("Pathfinder", "DexFour_Ranger3"),
    ("Huntress", "DexFourb"), ("Amazon", "DexFourb_Huntress1"), ("Spirit Walker", "DexFourb_Huntress2"), ("Ritualist", "DexFourb_Huntress3"),
    ("Shadow", "DexIntFour"), ("Assassin", "DexIntFour_Shadow1"), ("Infiltrator", "DexIntFour_Shadow2"),
    ("Monk", "DexIntFourb"), ("Martial Artist", "DexIntFourb_Monk1"), ("Invoker", "DexIntFourb_Monk2"), ("Acolyte of Chayula", "DexIntFourb_Monk3"),
    ("Witch", "IntFour"), ("Infernalist", "IntFour_Witch1"), ("Blood Mage", "IntFour_Witch2"), ("Lich", "IntFour_Witch3"), ("Abyssal Lich", "IntFour_Witch3b"),
    ("Sorceress", "IntFourb"), ("Stormweaver", "IntFourb_Sorceress1"), ("Chronomancer", "IntFourb_Sorceress2"), ("Disciple of Varashta", "IntFourb_Sorceress3"),
    ("Warrior", "StrFourb"), ("Titan", "StrFourb_Warrior1"), ("Warbringer", "StrFourb_Warrior2"), ("Smith of Kitava", "StrFourb_Warrior3"),
    ("Duelist", "StrDexFour"), ("Master at Arms", "StrDexFour_Duelist1"), ("Knight", "StrDexFour_Duelist2"),
    ("Mercenary", "StrDexFourb"), ("Tactician", "StrDexFourb_Mercenary1"), ("Witchhunter", "StrDexFourb_Mercenary2"), ("Gemling Legionnaire", "StrDexFourb_Mercenary3"),
    ("Druid", "StrIntFourb"), ("Oracle", "StrIntFourb_Druid1"), ("Shaman", "StrIntFourb_Druid2"),
];

#[derive(Clone, Debug, PartialEq)]
struct Character { name: String, class: String, level: u32 }

#[derive(Clone, Debug, Default, PartialEq)]
enum Place {
    #[default]
    Unknown,
    /// Signed in, on the list of characters.
    Choosing,
    /// The game has named the area but not yet what players call it. Holds what was there before.
    Loading { code: String, level: u32, before: Box<Place> },
    In { name: String, level: Option<u32> },
}

/// Works out who is playing and where from the game's log, one line at a time.
#[derive(Default)]
struct Tracker {
    /// The player's own characters, the most recently played last.
    characters: Vec<Character>,
    playing: Option<String>,
    /// This character has shown itself since the last login. Another one can't be playing before the next login.
    sure: bool,
    first_area: bool,
    /// Players seen coming and going, who are never this player.
    others: HashSet<String>,
    place: Place,
}
impl Tracker {
    fn line(&mut self, line: &str) {
        let Some(text) = line.split_once(" Client ").and_then(|l| l.1.split_once("] ")).map(|l| l.1.trim_end()) else {
            if line.contains("LOG FILE OPENING") { self.place = Place::Unknown; self.sure = false; }
            return;
        };
        if let Some(rest) = text.strip_prefix("Generating level ") {
            let Some((level, code)) = rest.split_once(" area \"").and_then(|(l, r)| Some((l.parse().ok()?, r.split_once('"')?.0))) else { return };
            // A new character starts here, and the game names it only at level 2.
            if std::mem::take(&mut self.first_area) && code == "G1_1" { self.playing = None; }
            let before = match std::mem::take(&mut self.place) { Place::Loading { before, .. } => before, p => Box::new(p) };
            self.place = Place::Loading { code: code.into(), level, before };
        } else if let Some(name) = text.strip_prefix("[SCENE] Set Source [").and_then(|n| n.strip_suffix(']')) {
            // Only the first name after an area loads is the area's. Later ones come from opening the map.
            let Place::Loading { code, level, .. } = &self.place else { return };
            if name.starts_with('(') { return; }
            let code = code.to_lowercase();
            let home = ["hideout", "town", "hub"].iter().any(|h| code.contains(h)); // their level means nothing
            self.place = Place::In { name: name.into(), level: (!home).then_some(*level) };
        } else if text.starts_with("Async connecting to ") && text.contains(".login.") {
            (self.place, self.sure, self.first_area) = (Place::Choosing, false, true);
        } else if let Some(said) = text.strip_prefix(": ") { // the game itself speaking, never a player
            if let Some((who, level)) = said.rsplit_once(" is now level ") {
                let Some((name, class)) = who.strip_suffix(')').and_then(|w| w.rsplit_once(" (")) else { return };
                let Ok(level) = level.parse() else { return };
                if !self.mine(name) { return; }
                self.characters.retain(|c| c.name != name);
                self.characters.push(Character { name: name.into(), class: class.into(), level });
                self.playing = Some(name.into());
                self.sure = true;
            } else if let Some(name) = said.strip_suffix(" has been slain.") {
                if self.mine(name) && self.characters.iter().any(|c| c.name == name) { self.pick(name); self.sure = true; }
            } else if let Some(name) = said.strip_suffix(" has joined the area.").or(said.strip_suffix(" has left the area.")) {
                self.others.insert(name.into());
            }
        }
    }
    fn mine(&self, name: &str) -> bool { !self.others.contains(name) && (!self.sure || self.playing.as_deref() == Some(name)) }
    fn pick(&mut self, name: &str) {
        if let Some(i) = self.characters.iter().position(|c| c.name == name) {
            let c = self.characters.remove(i);
            self.playing = Some(c.name.clone());
            self.characters.push(c);
        }
    }
    fn character(&self) -> Option<&Character> { self.characters.iter().find(|c| Some(&c.name) == self.playing.as_ref()) }

    /// What Discord shows. The character's name is left out.
    fn activity(&self, since: u64) -> Value {
        let mut place = &self.place;
        while let Place::Loading { before, .. } = place { place = before; }
        let who = self.character().filter(|_| *place != Place::Choosing);
        // Without a name of its own, Discord would say "Playing Vaaluate".
        let mut shown = json!({ "type": 0, "name": TITLE, "timestamps": { "start": since }, "status_display_type": 0 });
        if let Some(c) = who { shown["details"] = json!(format!("{}, Level {}", c.class, c.level)); }
        match place {
            Place::In { name, level: Some(level) } => shown["state"] = json!(format!("{name} (Level {level})")),
            Place::In { name, level: None } => shown["state"] = json!(name),
            Place::Choosing => shown["state"] = json!("Choosing a character"),
            _ => {}
        }
        if let Some((class, picture)) = who.and_then(|c| CLASSES.iter().find(|p| p.0 == c.class)) {
            shown["assets"] = json!({ "large_image": format!("{PICTURES}{picture}.webp"), "large_text": class });
        }
        shown
    }
}

/// The log, read from where the last look ended.
struct Log { file: PathBuf, at: u64 }
impl Log {
    /// The first look goes through the whole log, or its last 512 MB, to learn the player's characters.
    fn read(&mut self, tracker: &mut Tracker) -> io::Result<()> {
        let mut file = File::open(&self.file)?;
        let size = file.metadata()?.len();
        if size == self.at { return Ok(()); }
        if size < self.at { self.at = 0; } // the game started a new one
        self.at = self.at.max(size.saturating_sub(512 << 20));
        file.seek(SeekFrom::Start(self.at))?;
        let (mut lines, mut line) = (BufReader::with_capacity(1 << 18, file), vec![]);
        while lines.read_until(b'\n', &mut line)? > 0 && line.ends_with(b"\n") { // a half-written line waits for the next look
            self.at += line.len() as u64;
            tracker.line(&String::from_utf8_lossy(&line));
            line.clear();
        }
        Ok(())
    }
}

#[cfg(windows)]
type Line = tokio::net::windows::named_pipe::NamedPipeClient;
#[cfg(not(windows))]
type Line = tokio::net::UnixStream;

/// The Discord program on this computer, if it is open.
struct Discord(Line);
impl Discord {
    async fn find(id: &str) -> Option<Self> {
        for n in 0..10 {
            #[cfg(windows)]
            let line = tokio::net::windows::named_pipe::ClientOptions::new().open(format!(r"\\.\pipe\discord-ipc-{n}"));
            #[cfg(not(windows))]
            let line = Line::connect(format!("{}/discord-ipc-{n}", std::env::var("XDG_RUNTIME_DIR").unwrap_or("/tmp".into()))).await;
            let Ok(line) = line else { continue };
            let mut found = Self(line);
            if found.ask(0, &json!({ "v": 1, "client_id": id })).await.is_ok() { return Some(found); }
        }
        None
    }
    async fn show(&mut self, activity: Option<&Value>) -> io::Result<()> {
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos()).to_string();
        self.ask(1, &json!({ "cmd": "SET_ACTIVITY", "args": { "pid": std::process::id(), "activity": activity }, "nonce": nonce })).await
    }
    /// Sends one message and waits for its answer. Each is a kind and a length, four bytes each, then JSON.
    async fn ask(&mut self, kind: u32, message: &Value) -> io::Result<()> {
        timeout(Duration::from_secs(5), async {
            self.send(kind, message.to_string().as_bytes()).await?;
            loop {
                let (kind, size) = (self.0.read_u32_le().await?, self.0.read_u32_le().await?);
                if size > 1 << 20 { return Err(io::ErrorKind::InvalidData.into()); }
                let mut answer = vec![0; size as usize];
                self.0.read_exact(&mut answer).await?;
                match kind { 1 => return Ok(()), 3 => self.send(4, &answer).await?, _ => return Err(io::ErrorKind::ConnectionAborted.into()) }
            }
        }).await?
    }
    async fn send(&mut self, kind: u32, text: &[u8]) -> io::Result<()> {
        self.0.write_all(&[&kind.to_le_bytes(), &(text.len() as u32).to_le_bytes(), text].concat()).await
    }
}

/// Follows the log while the player has this on and the game is open. Otherwise the log isn't touched and Discord shows nothing.
pub fn watch(app: &AppHandle) {
    let id = if cfg!(debug_assertions) { std::env::var("VAALUATE_DISCORD").unwrap_or(DISCORD_APP.into()) } else { DISCORD_APP.into() };
    let mut tracker = Tracker::default();
    let (mut log, mut discord, mut shown): (Option<Log>, Option<Discord>, Option<Value>) = (None, None, None);
    let (mut since, mut sent, mut tried): (u64, Option<Instant>, Option<Instant>) = (0, None, None);
    let waited = |t: Option<Instant>, seconds| t.is_none_or(|t| t.elapsed() >= Duration::from_secs(seconds));
    loop {
        let on = app.state::<App>().settings.lock().unwrap().discord;
        let game = if on { game::find(TITLE) } else { None };
        if let Some(game) = game {
            if log.is_none() {
                log = game::folder(&game).map(|f| Log { file: f.join("logs").join("Client.txt"), at: 0 });
                since = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
            }
            if let Some(l) = &mut log { let _ = l.read(&mut tracker); }
            if discord.is_none() && waited(tried, 15) { tried = Some(Instant::now()); discord = block_on(Discord::find(&id)); shown = None; }
            let now = tracker.activity(since);
            // Discord takes only a few changes at a time.
            if shown.as_ref() != Some(&now) && waited(sent, 5) {
                if let Some(d) = &mut discord {
                    sent = Some(Instant::now());
                    if block_on(d.show(Some(&now))).is_ok() { shown = Some(now); } else { discord = None; }
                }
            }
        } else if log.is_some() || discord.is_some() {
            if let Some(mut d) = discord.take() { let _ = block_on(d.show(None)); }
            (log, shown, tried) = (None, None, None);
            tracker = Tracker::default();
        }
        sleep(Duration::from_secs(2));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn after(t: &mut Tracker, lines: &[&str]) -> (String, String) {
        for l in lines { t.line(&format!("2026/12/20 18:21:12 657272484 3ef23181 [INFO Client 28632] {l}\r\n")); }
        let a = t.activity(0);
        (a["details"].as_str().unwrap_or("").into(), a["state"].as_str().unwrap_or("").into())
    }
    fn is(who: &str, place: &str) -> (String, String) { (who.into(), place.into()) }
    const LOGIN: &str = "Async connecting to lon.login.pathofexile2.com:21266";

    #[test]
    fn it_follows_the_zone_and_ignores_the_map_screen() {
        let mut t = Tracker::default();
        assert_eq!(after(&mut t, &[LOGIN]), is("", "Choosing a character"));
        assert_eq!(after(&mut t, &["Generating level 80 area \"MapSuburb\" with seed 27", "[SCENE] Set Source [(null)]"]).1, "Choosing a character");
        assert_eq!(after(&mut t, &["[SCENE] Set Source [Necropolis]", ": Ash (Ritualist) is now level 92"]), is("Ritualist, Level 92", "Necropolis (Level 80)"));
        assert_eq!(after(&mut t, &["Generating level 65 area \"HideoutEstate\" with seed 1", "[SCENE] Set Source [Estate Hideout]", "[SCENE] Set Source [Atlas]", "[SCENE] Set Source [(null)]"]).1, "Estate Hideout");
        assert_eq!(t.activity(0)["name"], "Path of Exile 2");
        assert!(t.activity(0)["assets"]["large_image"].as_str().unwrap().ends_with("IconDexFourb_Huntress3.webp"));
    }
    #[test]
    fn it_follows_a_swap_only_after_a_login() {
        let mut t = Tracker::default();
        after(&mut t, &[LOGIN, "Generating level 80 area \"MapSuburb\" with seed 27", "[SCENE] Set Source [Necropolis]", ": Ash (Ritualist) is now level 92"]);
        assert_eq!(after(&mut t, &[": Friend (Titan) is now level 40"]).0, "Ritualist, Level 92", "someone nearby");
        assert_eq!(after(&mut t, &[LOGIN, "Generating level 1 area \"G1_1\" with seed 1", "[SCENE] Set Source [The Riverbank]"]), is("", "The Riverbank (Level 1)"));
        assert_eq!(after(&mut t, &[": Fern (Druid) is now level 2"]).0, "Druid, Level 2");
        after(&mut t, &[LOGIN, "Generating level 65 area \"HideoutEstate\" with seed 1", "[SCENE] Set Source [Estate Hideout]"]);
        assert_eq!(after(&mut t, &[": Ash has been slain."]).0, "Ritualist, Level 92");
        after(&mut t, &[LOGIN, "Generating level 65 area \"HideoutEstate\" with seed 1", "[SCENE] Set Source [Estate Hideout]", ": Friend has joined the area.", ": Friend (Titan) is now level 41"]);
        assert_eq!(t.character().unwrap().name, "Ash");
    }
    #[test]
    fn players_cannot_fake_it_in_chat() {
        let mut t = Tracker::default();
        for l in ["#Ash: : Ash (Titan) is now level 9", "Ash: : Ash (Titan) is now level 9", "@From Ash: Generating level 9 area \"X\" with", "$Ash: [SCENE] Set Source [X]", "%Ash: x Client 1] : Ash (Titan) is now level 9"] { after(&mut t, &[l]); }
        assert_eq!((t.characters.len(), t.place), (0, Place::Unknown));
    }
    /// `VAALUATE_LOG=Client.txt cargo test real_log -- --nocapture` shows what a real log leads to.
    #[test]
    fn real_log() {
        let Some(file) = std::env::var_os("VAALUATE_LOG") else { return };
        let (mut t, start) = (Tracker::default(), Instant::now());
        let mut log = Log { file: file.into(), at: 0 };
        log.read(&mut t).unwrap();
        println!("{:?}, {} characters\n{:#}", start.elapsed(), t.characters.len(), t.activity(0));
    }
}
