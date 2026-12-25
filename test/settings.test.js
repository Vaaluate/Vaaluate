import { test } from "node:test";
import assert from "node:assert/strict";
import { Recorder, plain } from "../src/app/settings/hotkey.js";
const event = (key, code, mods = "", button) => ({ key, code, button, ctrlKey: mods.includes("c"), altKey: mods.includes("a"), shiftKey: mods.includes("s"), metaKey: mods.includes("w") });
test("records any keys, in the way the app reads them", () => {
  const r = new Recorder();
  assert.equal(r.down(event("Control", "ControlLeft", "c")), null);
  assert.equal(r.down(event("D", "KeyD", "cs")), "Ctrl+Shift+D");
  for (const [key, code, mods, want] of [["d", "KeyD", "", "D"], ["!", "Digit1", "s", "Shift+1"], ["Escape", "Escape", "", "Escape"], ["c", "KeyC", "c", "Ctrl+C"], ["F4", "F4", "a", "Alt+F4"], ["\\", "IntlBackslash", "w", "Win+IntlBackslash"]])
    assert.equal(new Recorder().down(event(key, code, mods)), want);
  assert.equal(new Recorder().up(event("PrintScreen", "PrintScreen")), "PrintScreen");
});
test("records Ctrl, Alt or Shift by themselves once they are let go", () => {
  const r = new Recorder();
  r.down(event("Control", "ControlLeft", "c")); r.down(event("Alt", "AltLeft", "ca"));
  assert.equal(r.up(event("Alt", "AltLeft", "c")), "Ctrl+Alt");
});
test("records mouse buttons, and a plain left click cancels", () => {
  const r = new Recorder();
  assert.equal(r.mouse(event("", "", "", 3)), "MouseBack");
  assert.equal(r.mouse(event("", "", "c", 0)), "Ctrl+MouseLeft");
  assert.equal(r.mouse(event("", "", "", 0)), null);
});
test("points out keys the game would miss", () => {
  assert.deepEqual(["D", "Shift+D", "F5", "Ctrl+D", "MouseBack", "Alt"].map(plain), [true, true, true, false, false, false]);
});
