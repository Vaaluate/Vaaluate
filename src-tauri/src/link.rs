//! Optional: runs trade searches in the player's own browser, where they are signed in. The login stays there. The extension
//! passes on only the trade site's answers, and `vaaluate-link` carries them here.
use crate::{pipe, Reply};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, io, sync::{atomic::{AtomicU64, Ordering::Relaxed}, Mutex}, time::Duration};
use tauri::{async_runtime::JoinHandle, AppHandle, Emitter, Manager};
use tokio::{io::{AsyncReadExt, AsyncWriteExt}, sync::Mutex as AsyncMutex, time::timeout};

#[cfg(windows)]
type Line = tokio::net::windows::named_pipe::NamedPipeServer;
#[cfg(not(windows))]
type Line = tokio::net::UnixStream;

#[derive(Default)]
pub struct Link {
    line: AsyncMutex<Option<Line>>,
    waiting: Mutex<Option<JoinHandle<()>>>,
    known: Mutex<Known>,
    last: AtomicU64,
}
/// What the last answers said, for the Settings window.
#[derive(Clone, Default, Serialize)]
pub struct Known {
    connected: bool,
    /// Whether the trade site knew the player's account. Nothing until the first search.
    account: Option<bool>,
    /// The trade site turned the browser away, so searches go out the usual way until it connects again.
    refused: bool,
}

#[derive(Serialize)]
struct Question<'a> { id: u64, path: &'a str, body: Option<&'a str> }
#[derive(Deserialize)]
struct Answer {
    id: u64,
    status: Option<u16>,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    body: String,
}

impl Link {
    /// Starts or stops listening for the extension.
    pub fn turn(&self, app: &AppHandle, on: bool) {
        if let Some(task) = self.waiting.lock().unwrap().take() { task.abort(); }
        *self.known.lock().unwrap() = Known::default();
        let handle = app.clone();
        *self.waiting.lock().unwrap() = Some(tauri::async_runtime::spawn(async move {
            *handle.state::<Link>().line.lock().await = None;
            if on { let _ = listen(&handle).await; }
        }));
    }

    pub async fn known(&self) -> Known {
        // A browser that has closed shows up as a line with nothing more to come.
        if let Ok(mut line) = self.line.try_lock() {
            if line.as_ref().is_some_and(|l| !matches!(l.try_read(&mut [0]), Err(e) if e.kind() == io::ErrorKind::WouldBlock)) { *line = None; *self.known.lock().unwrap() = Known::default(); }
        }
        self.known.lock().unwrap().clone()
    }

    /// Asks through the browser. Nothing means it isn't connected or couldn't answer, and the request should go out the usual way.
    pub async fn ask(&self, path: &str, body: Option<&str>) -> Option<Reply> {
        if !["/api/trade2/search/", "/api/trade2/fetch/", "/api/trade2/exchange/"].iter().any(|p| path.starts_with(p)) || self.known().await.refused { return None; }
        let mut line = self.line.lock().await;
        let id = self.last.fetch_add(1, Relaxed) + 1;
        let question = serde_json::to_vec(&Question { id, path, body }).ok()?;
        let answer = match timeout(Duration::from_secs(14), swap(line.as_mut()?, &question)).await {
            Ok(Ok(a)) => serde_json::from_slice::<Answer>(&a).ok().filter(|a| a.id == id),
            _ => None,
        };
        let Some(answer) = answer else { *line = None; *self.known.lock().unwrap() = Known::default(); return None };
        let status = answer.status?;
        let mut known = self.known.lock().unwrap();
        if status == 401 || status == 403 { known.refused = true; return None; }
        // The site names a limit per account only for someone who is signed in.
        if let Some(rules) = answer.headers.get("x-rate-limit-rules") { known.account = Some(rules.split(',').any(|r| r.trim().eq_ignore_ascii_case("account"))); }
        Some(Reply { status, headers: answer.headers, body: answer.body, account: known.account == Some(true) })
    }
}

async fn swap(line: &mut Line, question: &[u8]) -> io::Result<Vec<u8>> {
    line.write_all(&(question.len() as u32).to_ne_bytes()).await?;
    line.write_all(question).await?;
    let size = line.read_u32_le().await? as usize;
    if size > pipe::LARGEST { return Err(io::ErrorKind::InvalidData.into()); }
    let mut answer = vec![0; size];
    line.read_exact(&mut answer).await?;
    Ok(answer)
}

/// The newest browser to connect is the one that is used.
async fn listen(app: &AppHandle) -> io::Result<()> {
    let connected = |line| async {
        let link = app.state::<Link>();
        *link.line.lock().await = Some(line);
        *link.known.lock().unwrap() = Known { connected: true, ..Known::default() };
        let _ = app.emit("settings", ());
    };
    #[cfg(windows)]
    {
        use tokio::net::windows::named_pipe::ServerOptions;
        let open = |first| ServerOptions::new().first_pipe_instance(first).reject_remote_clients(true).create(pipe::name());
        let mut next = open(true)?;
        loop {
            next.connect().await?;
            let line = std::mem::replace(&mut next, open(false)?);
            connected(line).await;
        }
    }
    #[cfg(not(windows))]
    {
        let _ = std::fs::remove_file(pipe::name());
        let door = tokio::net::UnixListener::bind(pipe::name())?;
        loop { connected(door.accept().await?.0).await; }
    }
}
