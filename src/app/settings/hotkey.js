const HOLD = new Set(["Control", "Shift", "Alt", "AltGraph", "Meta"]);
const BUTTONS = ["MouseLeft", "MouseMiddle", "MouseRight", "MouseBack", "MouseForward"];
const held = (e) => [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win"].filter(Boolean);
const short = (code) => code.replace(/^Key(?=[A-Z]$)|^Digit(?=\d$)/, "");

/** Follows key and mouse events until they make up a hotkey, such as "Ctrl+Shift+D", "MouseBack" or just "Alt". Returns it once complete, else null. */
export class Recorder {
  #alone = null; // the most of Ctrl, Alt, Shift and Windows held so far, in case nothing else joins them
  down(e) {
    if (!HOLD.has(e.key)) return e.code ? [...held(e), short(e.code)].join("+") : null;
    const now = held(e);
    if (now.length >= (this.#alone?.length ?? 0)) this.#alone = now;
    return null;
  }
  up(e) {
    if (e.code === "PrintScreen") return [...held(e), "PrintScreen"].join("+"); // Windows only reports it being let go
    return HOLD.has(e.key) && this.#alone?.length ? this.#alone.join("+") : null;
  }
  /** A plain left click is the one thing left out: it is how the player leaves without choosing. */
  mouse(e) { return e.button === 0 && !held(e).length ? null : BUTTONS[e.button] ? [...held(e), BUTTONS[e.button]].join("+") : null; }
}
/** Whether pressing it takes something away from the game: a key with no Ctrl, Alt or Windows. */
export const plain = (keys) => !/Mouse|Ctrl|CommandOrControl|Alt|Win/.test(keys) && keys !== "Shift";
