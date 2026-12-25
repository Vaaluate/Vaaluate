#!/usr/bin/env python3
"""Prints the licence texts of everything built into the Windows program. Stops if one is missing."""
import json, pathlib, subprocess, sys
root = pathlib.Path(__file__).resolve().parent.parent / "src-tauri"
meta = json.loads(subprocess.check_output(["cargo", "metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-pc-windows-gnu"], cwd=root))
packages = {p["id"]: p for p in meta["packages"]}
nodes = {n["id"]: n for n in meta["resolve"]["nodes"]}
seen, todo = set(), [meta["resolve"]["root"]]
while todo:
    i = todo.pop()
    if i in seen: continue
    seen.add(i)
    todo += [d["pkg"] for d in nodes[i]["deps"] if any(k["kind"] is None for k in d["dep_kinds"])]
# Packages that name a licence but ship no text. The texts in scripts/licences come from their repositories.
MISSING = {"alloc-stdlib": "alloc-stdlib", "clipboard-win": "clipboard-win", "selectors": "selectors", "webview2-com": "webview2-com", "webview2-com-macros": "webview2-com", "webview2-com-sys": "webview2-com"}
SAVED = pathlib.Path(__file__).resolve().parent / "licences"
texts, bare = {}, []
def add(text, label): texts.setdefault(text.strip(), []).append(label)
add((SAVED / "rust.txt").read_text(), "Rust standard library (MIT OR Apache-2.0)")
add((SAVED / "webview2-loader.txt").read_text(), "WebView2Loader.dll, from the Microsoft Edge WebView2 SDK")
for p in sorted((packages[i] for i in seen if i != meta["resolve"]["root"]), key=lambda p: p["name"]):
    label = f'{p["name"]} {p["version"]} ({p["license"] or "see its files"})'
    folder = pathlib.Path(p["manifest_path"]).parent
    files = sorted(f for f in folder.iterdir() if f.is_file() and f.name.upper().startswith(("LICENSE", "LICENCE", "COPYING", "NOTICE", "UNLICENSE")))
    if not files and p["name"] in MISSING: files = [SAVED / f'{MISSING[p["name"]]}.txt']
    if not files: bare.append(label)
    if "MPL" in (p["license"] or ""): label += f', source code: {p["repository"]}'
    for f in files: add(f.read_text(errors="replace"), label)
if bare: sys.exit("No licence text for: " + ", ".join(bare) + ". Add it to scripts/licences.")
print("Software in Vaaluate.exe\n========================\n")
for text, users in texts.items(): print("----\n" + "\n".join(dict.fromkeys(users)) + "\n\n" + text + "\n")
