// A stand-in trade site with made-up prices, so the window can be tried without the game or a connection.
const NAMES = ["Doom Pendant", "Vortex Beads", "Kraken Locket", "Gale Charm", "Rift Noose"];
function demoItem(i) {
  const tier = (n) => ({ tier: n, magnitudes: [] });
  const cold = { description: `+${19 + (i % 3)}% to [Resistances|Cold Resistance]`, hash: "", mods: [tier("S5")] };
  return {
    name: NAMES[i % 5], rarity: "Rare", typeLine: "Gold Amulet", ilvl: 84 - (i % 4), identified: true, ...(i % 3 === 1 && { corrupted: true }), ...(i === 0 && { sanctified: true }),
    properties: i % 2 ? [{ name: "[Quality]", values: [["+20%", 1]] }] : [],
    enchantMods: i % 2 ? [] : ["Allocates [Cooked]"],
    implicitMods: [`${20 - i}% increased [ItemRarity|Rarity of Items] found`],
    fracturedMods: i % 4 ? [] : [cold],
    desecratedMods: i % 4 === 2 ? [cold] : [],
    explicitMods: [
      { description: `+${27 + ((i * 5) % 7)} to [Spirit|Spirit]`, hash: "", mods: [tier("P5")] },
      { description: `${33 + (i % 5)}% increased [Spell] Damage`, hash: "", mods: [tier("P2")] },
      { description: `+${40 + i} to maximum Life`, hash: "", mods: [tier("P9")] },
      { description: "+3 to Level of all [Spell] Skills", hash: "", mods: [tier("S1")] },
      { description: `+${31 + (i % 5)}% to [Resistances|Lightning Resistance]`, hash: "", mods: [tier("S3")] },
      ...(i % 2 ? [cold] : []),
    ],
  };
}

export function demoFetch({ divine = 3 } = {}) {
  const headers = new Headers({ "x-rate-limit-rules": "Ip", "x-rate-limit-ip": "60:10:10", "x-rate-limit-ip-state": "1:10:0" });
  const reply = (data) => ({ status: 200, ok: true, headers, json: async () => data });
  return async (url, init) => {
    await new Promise((r) => setTimeout(r, 250));
    const body = init.body && JSON.parse(init.body);
    if (url.includes("/data/leagues")) return reply({ result: [{ id: "Demo", realm: "poe2", text: "Demo" }] });
    if (url.includes("/exchange/")) {
      const each = body.query.want[0] === "divine" ? 180 : 4;
      return reply({ id: "demo", total: 5, result: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [i, { listing: { account: { name: `s${i}` }, offers: [{ exchange: { currency: "exalted", amount: each + i }, item: { amount: 1, stock: 9 } }] } }])) });
    }
    if (url.includes("/search/")) {
      const wanted = body.query.stats.reduce((n, s) => n + (s.type === "count" ? 1 : s.filters.length), 0) + Object.keys(body.query.filters.equipment_filters?.filters ?? {}).length;
      const total = Math.max(6, Math.round(200 / 1.7 ** wanted));
      return reply({ id: `demo${wanted}`, total, result: Array.from({ length: Math.min(total, 100) }, (_, i) => `${wanted}-${i}`) });
    }
    const ids = url.split("/fetch/")[1].split("?")[0].split(",");
    return reply({ result: ids.map((id) => {
      const [wanted, i] = id.split("-").map(Number);
      return { id, item: demoItem(i), listing: { indexed: new Date(Date.now() - (3 + i * i * 47) * 60_000).toISOString(), account: { name: id }, price: { amount: Math.round(divine * 180 * 0.45 ** (4 - wanted) * (0.9 + i * 0.08)), currency: "exalted" } } };
    }) });
  };
}
