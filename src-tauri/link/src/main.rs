//! The browser starts this small program for the Vaaluate extension, and stops it when it closes. It carries trade searches from
//! Vaaluate to the extension and the answers back. It reads nothing in them, keeps nothing, and never goes online.
#[path = "../../src/pipe.rs"]
mod pipe;

use std::{io::{self, Read, Write}, process::exit, sync::mpsc, thread, time::Duration};

fn read(from: &mut impl Read) -> io::Result<Vec<u8>> {
    let mut size = [0; 4];
    from.read_exact(&mut size)?;
    let size = u32::from_ne_bytes(size) as usize;
    if size > pipe::LARGEST { return Err(io::ErrorKind::InvalidData.into()); }
    let mut message = vec![0; size];
    from.read_exact(&mut message)?;
    Ok(message)
}
fn write(to: &mut impl Write, message: &[u8]) -> io::Result<()> {
    to.write_all(&(message.len() as u32).to_ne_bytes())?;
    to.write_all(message)?;
    to.flush()
}

#[cfg(windows)]
fn open() -> io::Result<impl Read + Write> {
    use std::os::windows::fs::OpenOptionsExt;
    const SECURITY_IDENTIFICATION: u32 = 1 << 16; // whatever is at the other end can't act with the player's rights
    std::fs::OpenOptions::new().read(true).write(true).security_qos_flags(SECURITY_IDENTIFICATION).open(pipe::name())
}
#[cfg(not(windows))]
fn open() -> io::Result<impl Read + Write> { std::os::unix::net::UnixStream::connect(pipe::name()) }

fn main() {
    let (send, answers) = mpsc::channel();
    thread::spawn(move || {
        while let Ok(answer) = read(&mut io::stdin()) { if send.send(answer).is_err() { break; } }
        exit(0) // the browser has closed, or the extension was turned off
    });
    loop {
        // Vaaluate may not be running yet, or may be restarting.
        let Ok(mut app) = open() else { thread::sleep(Duration::from_secs(2)); continue };
        while let Ok(question) = read(&mut app) {
            if write(&mut io::stdout(), &question).is_err() { exit(0) }
            // Without an answer the two sides could get out of step, so start afresh.
            let Ok(answer) = answers.recv_timeout(Duration::from_secs(20)) else { exit(1) };
            if write(&mut app, &answer).is_err() { break; }
        }
    }
}
