// Price-checks item text from a file, so the core can be tried without the game.
// Usage: npm run check -- <file> ["League name"]        add --dry to print the search without sending it
import { readFileSync } from "node:fs";
import { parseItem } from "../src/core/parse.js";
import { planSearch, toQuery } from "../src/core/plan.js";
import { TradeClient } from "../src/core/trade.js";
import { PriceChecker } from "../src/core/check.js";

const args = process.argv.slice(2).filter((a) => a !== "--dry");
const text = readFileSync(args[0], "utf8");
const show = (plan) => (plan.filters ?? []).forEach((f) => console.log(`  [${f.on ? "x" : " "}] ${f.label}${f.min !== undefined ? `  (${f.min}+)` : ""}`));
if (process.argv.includes("--dry")) {
  const plan = planSearch(parseItem(text));
  console.log(plan.title); show(plan);
  if (plan.kind === "search") console.log(JSON.stringify(toQuery(plan), null, 2));
} else {
  const client = new TradeClient({ league: args[1] ?? "Conquerors of Wraeclast" });
  const r = await new PriceChecker(client).checkText(text);
  const p = r.price;
  console.log(`${r.plan.title}: ${p.likelyText ? `${p.likelyText.amount} ${p.likelyText.currency}` : "no comparable listings"} (${p.confidence} confidence, ${p.total ?? "-"} matches)`);
  show(r.plan); console.log(r.url ?? "");
}
