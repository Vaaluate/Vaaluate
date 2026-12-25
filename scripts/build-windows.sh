#!/bin/sh
# Builds Vaaluate-Setup.exe and vaaluate-windows.zip into the folder given.
set -e
out=$(mkdir -p "${1:?usage: build-windows.sh OUT_FOLDER}" && cd "$1" && pwd)
cd "$(dirname "$0")/.."
target=x86_64-pc-windows-gnu
# The builder's own folder names stay out of the program.
export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo --remap-path-prefix=$PWD=vaaluate"
export VAALUATE_BUILD="$(date -u "+%-d %b %H:%M UTC")"
(cd src-tauri && cargo build --release --locked --target $target)
app="$out/Vaaluate"
mkdir -p "$app"
cp "src-tauri/target/$target/release/vaaluate.exe" "$app/Vaaluate.exe"
cp "src-tauri/target/$target/release/WebView2Loader.dll" LICENSE "$app/"
cp "src-tauri/target/$target/release/vaaluate-link.exe" scripts/installer/browser-link.json "$app/"
rm -rf "$app/browser-extension"
cp -r extension "$app/browser-extension"
# The pictures stay on GitHub, so the banner becomes a plain title.
sed -e '1s/.*/# Vaaluate/' -e '/<img /d' -e 's#(docs/THIRD_PARTY#(THIRD_PARTY#' -e 's#(docs/#(https://github.com/Vaaluate/Vaaluate/blob/main/docs/#' README.md > "$app/README.md"
{ cat docs/THIRD_PARTY_NOTICES.txt; echo; } > "$app/THIRD_PARTY_NOTICES.txt"
python3 scripts/rust-licences.py >> "$app/THIRD_PARTY_NOTICES.txt"
version=$(python3 -c 'import json; print(json.load(open("src-tauri/tauri.conf.json"))["version"])')
makensis -V2 -DVERSION="$version" -DFILES="$app" -DOUT="$out/Vaaluate-Setup.exe" scripts/installer/vaaluate.nsi
rm -f "$out/vaaluate-windows.zip"
cd "$out" && zip -qr9 vaaluate-windows.zip Vaaluate
