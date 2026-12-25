// Draws the nameplate for currency, which none of our sources has, after how it looks in the game.
// Usage: node scripts/draw-currency-plate.cjs OUT_FOLDER   (needs Playwright; makes currency-left, -middle and -right.png, 94 by 110)
const { chromium } = require("playwright");
const { writeFileSync } = require("node:fs"), { join } = require("node:path");
const W = 632, H = 740;

/** A smooth line through every point. */
function through(points) {
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
  let d = `M${points[0]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6} ${c[0]} ${c[1]}`;
  }
  return d;
}
const curl = through([[660, 68], [560, 68], [455, 71], [335, 106], [205, 182], [127, 282], [110, 372], [135, 460], [195, 522], [275, 546], [352, 530], [402, 470], [409, 392], [380, 334], [320, 311], [266, 333], [248, 381], [274, 420], [313, 415], [318, 380], [296, 374]]);
const tail = through([[245, 556], [335, 625], [455, 659], [560, 662], [660, 662]]);
const outer = through([[290, 10], [195, 40], [95, 120], [30, 225], [22, 300], [22, 430], [40, 530], [115, 632], [195, 702], [270, 730]]);
// The metal is lit from above: bright on top, dim along the bottom.
const metal = (id, top, bottom) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="${H}"><stop stop-color="${top}"/><stop offset=".72" stop-color="${top}"/><stop offset=".9" stop-color="${bottom}"/></linearGradient>`;
const defs = `<defs>${metal("edge", "#4c4331", "#2a251a")}${metal("body", "#8b7c5c", "#463f30")}${metal("shine", "#c2b088", "#574d39")}
<linearGradient id="thin" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="${H}"><stop stop-color="#94845f"/><stop offset="1" stop-color="#3a3325"/></linearGradient>
<pattern id="weave" width="${W / 4}" height="190" patternUnits="userSpaceOnUse"><path d="M0 0L${W / 4} 190M${W / 4} 0L0 190" stroke="#1d1a14" stroke-width="7" fill="none"/></pattern></defs>`;
const stroke = (d) => [["#050403", 58], ["url(#edge)", 44], ["url(#body)", 34], ["url(#shine)", 17]].map(([c, w]) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
const lines = `<path d="M0 10H${W}M0 730H${W}" stroke="url(#thin)" stroke-width="17" fill="none"/>`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="94" height="110" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${defs}<rect width="${W}" height="${H}" fill="#100f0c"/>${body}</svg>`;
const end = `<path d="M0 0H${W}V${H}H0Z" fill="#191409"/><path d="M660 68L455 71 335 106 205 182 127 282 110 372 135 460 195 522 335 625 455 659 660 662Z" fill="#0f0e0b"/><path d="M430 100H${W}V640H430Z" fill="url(#weave)" opacity=".8"/>
${lines}<path d="M12 0V${H}" stroke="url(#thin)" stroke-width="15"/><path d="${outer}" fill="none" stroke="#050403" stroke-width="30"/><path d="${outer}" fill="none" stroke="url(#body)" stroke-width="17"/>${stroke(tail)}${stroke(curl)}`;
const middle = `<rect y="80" width="${W}" height="570" fill="url(#weave)" opacity=".8"/>${lines}${stroke(`M-40 68H${W + 40}`)}${stroke(`M-40 662H${W + 40}`)}`;

(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 94, height: 110 } });
  for (const [name, body] of [["left", end], ["middle", middle], ["right", `<g transform="translate(${W} 0) scale(-1 1)">${end}</g>`]]) {
    await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg(body)}`);
    writeFileSync(join(process.argv[2], `currency-${name}.png`), await page.screenshot());
  }
  await browser.close();
})();
