//! Where Vaaluate and `vaaluate-link` meet. Shared by both programs. Only programs on this computer can reach it.

/// One message at a time, as the browser sends them: four bytes with its length, then JSON.
pub const LARGEST: usize = 16 << 20;

#[cfg(windows)]
pub fn name() -> String { format!(r"\\.\pipe\app.vaaluate.{}", std::env::var("USERNAME").unwrap_or_default()) }
#[cfg(not(windows))]
pub fn name() -> String { format!("{}/.config/app.vaaluate/link", std::env::var("HOME").unwrap_or_default()) }
