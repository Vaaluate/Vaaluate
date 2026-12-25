"""Writes a new version number everywhere it stands: python3 scripts/set-version.py 0.3.1"""
import pathlib, re, sys

new = sys.argv[1]
assert re.fullmatch(r"\d+\.\d+\.\d+", new)
home = pathlib.Path(__file__).parent.parent
for file, before in {"package.json": '"version": "', "src-tauri/tauri.conf.json": '"version": "', "src-tauri/Cargo.toml": '[workspace.package]\nversion = "', "src-tauri/Cargo.lock": 'name = "vaaluate"\nversion = "'}.items():
    text, count = re.subn(f"({re.escape(before)})[^\"]+", rf"\g<1>{new}", (home / file).read_text(), count=1)
    assert count == 1, file
    (home / file).write_text(text)
lock = home / "src-tauri/Cargo.lock"
text, count = re.subn('(name = "vaaluate-link"\nversion = ")[^"]+', rf"\g<1>{new}", lock.read_text())
assert count == 1
lock.write_text(text)
badge = home / "docs/pictures/badges/version.svg"
text, count = re.subn(r"\d+\.\d+\.\d+", new, badge.read_text())
assert count == 3, badge
badge.write_text(text)
