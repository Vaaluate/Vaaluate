/// Task Manager and the file's properties show these. The helper is a package of its own so that it doesn't get the app's.
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") { return; }
    let mut about = tauri_winres::WindowsResource::new();
    about.set("FileDescription", "Vaaluate Browser Link").set("ProductName", "Vaaluate").set_icon("../icons/icon.ico");
    about.compile().expect("the helper's name and icon");
}
