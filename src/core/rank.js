// How much buyers want each mod, from 0 to 100, by the kind of item it is on. Most of a score is the mod's grade, and its tier moves it up or down.

export const PICK = 45; // from this score a mod is worth searching for
const GRADES = { S: 85, A: 65, B: 45, C: 25, N: 0 }, UP = { N: "N", C: "B", B: "A", A: "S", S: "S" };
const TIERS = { 1: 15, 2: 10, 3: 4, 4: 0, 5: -8 };

const FLAT = /^Adds # to # .* Damage to Attacks$/i, CAST = /increased Cast Speed$/, SPELL = /(increased|more) Spell Damage$/;
const LIFE = /^# to maximum Life$/, MANA = /^# to maximum Mana$/, RARITY = /increased Rarity of Items found$/;
const RESIST = /^#% to (Fire|Cold|Lightning) Resistance$/, ALL_RESIST = /^#% to all Elemental Resistances$/, PAIR = /^#% to (Fire|Cold|Lightning) and Chaos Resistances$/;
const LEVELS = /^# to Level of all /, CRIT = /Critical (Spell )?(Hit Chance|Damage Bonus)/;
const NEVER = /Accuracy|Stun|Thorns|Light Radius|Leech|Life Regeneration|Regenerate|Attribute Requirements|(per|an) enemy killed|per Enemy Hit|on Kill$|(Poison|Ignite|Shock|Chill|Freeze) Duration on you|Duration of Bleeding on You|Freeze Threshold|Knockback|Movement Speed Penalty/i;

// Each list is read from the top, and the first match counts. A third value says which kind of player wants it. Whatever isn't listed is a C.
const COMMON = [
  [NEVER, "N"], [/^#% to all Maximum /i, "S"], [/^#% to Maximum .* Resistance$/, "A"], [PAIR, "A"], [RESIST, "A"], [ALL_RESIST, "A"], [LIFE, "A"],
  [/^#% to Chaos Resistance$/, "B"], [/of Armour also applies to Elemental/, "A"], [/^Gain Deflection Rating/, "A"], [/Energy Shield Recharge Rate$/, "B"],
];
const WEAPON = [
  [/Level of all (Melee|Projectile|Attack)/, "S"], [/^Hits with this Weapon Penetrate/, "A"], [/Critical Hit Chance$|Critical Damage Bonus$/, "A"], [/Magnitude of Damaging Ailments|Spirit Reservation|Cost Efficiency of Attacks/, "B"], ...COMMON,
];
const RANGED = [[/fire two additional Projectiles while moving/, "A"], [/Companions have .* Attack Speed|Attack Speed while your Companion/, "B"]];
const MELEE = [[/Summoned Totems/, "A"], [/Aftershock/, "A"], [/^Warcries Empower/, "B"]];
const SPELLS = [
  [/chance for Spell Skills to fire/, "S"], [SPELL, "S"], [CAST, "S"], [/^Gain .* of Damage as Extra/, "A"], [CRIT, "A"], [/^#% increased ((Fire|Cold|Lightning|Chaos|Physical|Elemental) Damage|Damage over Time)$/, "A"],
  [/^#% increased Curse Magnitudes|Exposure Effect|Elemental Infusion|Mana Cost Efficiency|^# to Spirit$/, "B"], [MANA, "B"], ...COMMON,
];
const SHIELD = [[/to maximum Block chance$/i, "A"], [/increased Block chance$/, "A"], [/Physical Damage Reduction$|Critical|applies to Chaos/, "B"], ...COMMON];
// A tablet's own league mechanic always comes before what any tablet can have, so nothing in OWN is under a B and nothing in the rest is over one.
const OWN = /Breach|Hiveblood|Wombgift|Abyss|Delirium|Simulacrum|Ritual|Expedition|Runic Monster|Verisium|Vaal Beacon|Map Boss/;
const TABLET = [
  [/Hiveblood found|Wombgifts found/, "S"], [/additional Rare Monsters? when Stabilised|Rare Breach Monsters|^Wombgifts have/, "A"],
  [/four additional Abysses|Desecrated Currency/, "S"], [/Abyssal Depths|^Abyss Pits|for each closed Pit|Rare Monsters are spawned from Abysses/, "A"],
  [/Simulacrum Splinters/, "S"], [/increased Deliriousness|Fog in Map dissipates|spawn Unique Bosses|Fracturing Mirrors|pauses the Delirium/, "A"],
  [/^Ritual Altars in Map allow rerolling|chance to be Omens/, "S"], [/^(Rerolling|Deferring) Favours|^Monsters Sacrificed/, "A"],
  [/additional Verisium Remnant|additional Runic Modifier|Expedition Logbooks/, "S"], [/increased Verisium$|Duplicate Runic Monsters|Additional Boss|Runic Monster Markers|Expedition Monster Rarity/, "A"],
  [/Quantity of (Items|Waystones) dropped by Map Bosses/, "S"], [/Rarity of Items dropped by Map Bosses/, "A"],
  [/additional Crystal from|Vaal Beacon Unique Monster/, "S"], [/Vaal Beacon Chests|^#% increased chance Vaal Beacons summon/, "A"], [OWN, "B"],
  [/^Monsters have .* Effectiveness$|Rarity of Items found|number of Rare Monsters|increased Monster Rarity|^#% increased Pack Size|Quantity of Waystones found|additional random Modifier/, "B"],
];
const LISTS = {
  Tablet: TABLET, Tablets: TABLET,
  Boots: [[/increased Movement Speed$/, "S"], [RARITY, "B"], [/^#% increased Slowing Potency/, "B"], [/Socketed Augment/, "B"], ...COMMON],
  Gloves: [
    [/increased Attack Speed$|Maximum Frenzy Charges$/, "S"], [/Level of all Melee/, "S"], [FLAT, "A"], [/Critical Damage Bonus$/, "A"],
    [/Critical Hit Chance$|Penetrates|Magnitude of Ailments|Socketed Augment/, "B"], [RARITY, "B"], [/^Break|Immobilisation/, "N"], ...COMMON,
  ],
  Helmets: [[/Level of all Minion|^# to Spirit$|Maximum Power Charges$/, "S"], [RARITY, "A"], [/Spirit Reservation/, "A"], [/^#% increased Critical|you Mark take|applies to Chaos/, "B"], ...COMMON],
  "Body Armours": [[/^# to Spirit$/, "S"], [/increased maximum Life$|Spirit Reservation|Physical Damage Reduction$/, "A"], [/taken from Mana before|Deflected Hits|Cooldown Recovery|Skill Speed$|against you$|^Hits against you|taken as Chaos/, "B"], ...COMMON],
  Rings: [
    [RARITY, "S"], [/Level of all Spell/, "S", "caster"], [FLAT, "S", "attacker"], [CAST, "S", "caster"], [SPELL, "S", "caster"], [/Critical (Hit Chance for Spells|Spell Damage)/, "A", "caster"],
    [/^#% increased (Fire|Cold|Lightning|Chaos) Damage$/, "A", "caster"], [MANA, "A", "caster"], [/increased maximum Mana$|^#% increased Curse Magnitudes|^Spell Skills have .* Area|Mana Cost Efficiency of Spells/, "B", "caster"],
    [/^#% increased Mana Regeneration/, "C", "caster"], [/^Minions (deal .* Damage$|have .* (Attack and Cast Speed)$)/, "A", "minion"], [/^Minions have .* Critical/, "B", "minion"],
    [/Skill Speed$/, "A"], [/to all Attributes$|Cooldown Recovery Rate$|Maximum Quality/, "B"], ...COMMON,
  ],
  Amulets: [
    [/Level of all (Trap )?Skills$/, "S"], [/Level of all (Melee|Projectile)/, "S", "attacker"], [/Level of all Spell/, "S", "caster"], [/Level of all Minion/, "S", "minion"], [/^# to Spirit$/, "S"],
    [RARITY, "A"], [/^#% to all Maximum/, "A"], [/increased maximum Life$/, "A"], [SPELL, "A", "caster"], [CAST, "A", "caster"], [/^#% increased Critical/, "A"],
    [MANA, "B", "caster"], [/increased maximum Mana$|taken from Mana before/, "B", "caster"], [/^Minions deal/, "B", "minion"],
    [/to all Attributes$|^# to maximum Energy Shield$|^#% increased (Armour|Evasion Rating|maximum Energy Shield|Global Armour)|from Equipped Body Armour|Quality of all Skills|Skill Speed$|^#% increased Cooldown Recovery|^Aura Skills/, "B"], ...COMMON,
  ],
  Belts: [
    [/Charm Slots?$/i, "S"], [/Level of all Minion/, "S", "minion"], [/^Minions|^Offering/, "B", "minion"], [/Spell|Cast Speed|taken from Mana before|Remnants/, "B", "caster"], [/Maximum Endurance/, "A"],
    [/Life Regeneration/, "N"], [/(Charges (gained|used)|charges? per Second|not consume Charges)$/i, "B"], [/^# to (Armour|maximum Energy Shield|Strength)$/, "B"], ...COMMON,
  ],
  Quivers: [
    [FLAT, "S"], [/chance to fire an additional Projectile$/, "S"], [/increased Attack Speed$|Damage with Bow Skills$|^#% increased Critical|Level of all Projectile|two additional Projectiles/, "A"],
    [/Pierce|Projectile Speed|(within 2m|further than 6m)$|Skill Speed$/, "B"], ...COMMON,
  ],
  Foci: [[/Level of all Spell/, "S"], [/Level of all Minion/, "A"], [/^Spell Skills have .* Area/, "B"], ...SPELLS],
  Wands: [[/Level of all /, "S"], ...SPELLS],
  Sceptres: [
    [/increased Spirit$|Level of all Minion/, "S"], [/^Allies in your Presence (deal #% increased Damage|have #% increased (Attack|Cast) Speed)$/, "A"], [/^Aura Skills/, "A"],
    [/^Allies in your Presence (deal|have)|^Minions have .* maximum Life$/, "B"], [MANA, "B"], ...COMMON,
  ],
  Jewels: [
    [/^#% to Maximum (Fire|Cold|Lightning) Resistance$|^Upgrades Radius|Effect of Notable Passive|(^|grant )#% increased maximum Life$/, "S"], [/maximum Mana on Kill$/, "B"], [NEVER, "N"],
    [/Effect of Small Passive/, "A"], [/bonuses gained from Equipped Quiver$/, "A", "attacker"], [/(^|grant )#% increased (Attack Speed|(Attack|Projectile|Melee) Damage)$/, "A", "attacker"],
    [/(^|grant )#% increased (Cast Speed|Spell Damage)$/, "A", "caster"], [/Minions (deal #% increased Damage|have #% increased Attack and Cast Speed)$/, "A", "minion"],
    [/(^|grant )#% increased (Critical (Damage Bonus|Hit Chance)|maximum Energy Shield|Area of Effect|Movement Speed|Cooldown Recovery Rate|Elemental Damage)$|Damage Penetrates/, "A"],
    [/Minions|Companions/, "B", "minion"], [/Curse Magnitudes|Spells? |Withered/, "B", "caster"], [/Damage with (?!Hits)|Bows|Attacks|Projectile (Damage|Attack)|Melee|Poison you|Bleeding you/, "B", "attacker"],
    [/Damage$|Magnitude|Damage (against|while|with|if)|taken from Mana before|^#% increased (Armour|Evasion Rating|Strength|Dexterity|Intelligence|Global Armour.*)$/, "B"],
  ],
  Bows: [[/fire(s #)? an? ?additional (Projectile|Arrow)/i, "S"], [/additional Arrows?$/i, "S"], [/Equipped Quiver$/, "A"], ...RANGED, ...WEAPON],
  Crossbows: [[/^Loads an additional bolt/i, "S"], [/^Grenade Skills Fire an additional|^Attacks Chain/, "A"], [/Reload speed$|Cooldown (Use|Recovery Rate for Grenade)/i, "B"], ...RANGED, ...WEAPON],
  Spears: [...RANGED, ...WEAPON],
};
const GRASPING = [...LISTS["Body Armours"].slice(0, -COMMON.length), ...LISTS.Rings]; // this body armour rolls what rings do as well
LISTS.Staves = LISTS.Wands;
for (const c of ["Shields", "Targes", "Crest Shields", "Tower Shields", "Bucklers"]) LISTS[c] = SHIELD;
for (const c of ["One Hand Maces", "Two Hand Maces", "Talismans"]) LISTS[c] = [...MELEE, ...WEAPON];
for (const c of ["Flails", "Quarterstaves", "One Hand Swords", "Two Hand Swords", "One Hand Axes", "Two Hand Axes", "Daggers", "Claws"]) LISTS[c] = WEAPON;

// What corruption adds is smaller than what rolls, so some of it is worth less than the mod with the same words.
const ENCHANTS = [
  [NEVER, "N"], [LIFE, "B"], [RESIST, "B"], [/^#% to Chaos Resistance$/, "B"], [RARITY, "A"], [/additional (Arrow|bolt)/i, "S"], [LEVELS, "A"], [/increased Damage$|Elemental Damage with Attacks$|Critical Damage Bonus$/, "B"], [/^#% increased Thorns/, "N"],
];
const ENCHANTS_ON = { Boots: [[/Slowing Potency/, "C"]], Gloves: [[LEVELS, "S"]], Helmets: [[LEVELS, "S"]], Amulets: [[LEVELS, "S"]], "Body Armours": [[/Skill Speed$/, "A"]], Rings: [[ALL_RESIST, "B"]], Shields: [[/to maximum Block chance$/i, "S"]] };

// These bases are made for one kind of player, whatever else rolled on them.
const MADE_FOR = [[/^(Iron|Kinetic|Emerald) Ring$/, "attacker"], [/^(Pearl|Lazuli|Mnemonic) Ring$/, "caster"], [/^Forking Belt$/, "attacker"], [/^Invoking Belt$/, "caster"]];
const FOR = { attacker: "attackers", caster: "spell casters", minion: "minion builds" };

// Both kinds of mod that go into an armour piece's own number, and what goes into a weapon's damage.
const DEFENCE = [/^# to (Armour|Evasion Rating|maximum Energy Shield)$/, /^#% increased (Armour|Evasion|Energy Shield)( Rating)?((,| and) .*(Energy Shield|Evasion( Rating)?))?$/];
const ELEMENTAL = /(Fire|Cold|Lightning) Damage$/i, DAMAGE = /^Adds # to # .* Damage$|^#% increased (Physical Damage|Attack Speed)$/i;
// Jewel mods that go together in one well known build.
const RECIPES = [{ base: /Sapphire|Diamond/, lead: /^#% increased maximum Energy Shield$/, from: 16, rest: /^#% increased (Chaos Damage|Spell Damage|Cast Speed|Mana Regeneration Rate)$/ }];
// A desecrated mod comes in one tier, which the game calls the first, so it says nothing about the roll.
const LICH = /^of (Amanamu|Kurgal|Ulaman)$|^(Amanamu|Kurgal|Ulaman)'s$|^Lightless$/;

/** The damage that a weapon sells for: "pdps", "edps", or "dps" when it is a mix. */
export const leadDps = (p) => (p.pdps >= p.dps * 0.7 ? "pdps" : p.edps >= p.dps * 0.7 ? "edps" : "dps");

const PHYSICAL = "This weapon sells for its physical damage.";
const isRolled = (m) => !["rune", "skill", "implicit", "enchant"].includes(m.type);
const high = (m) => m.tier !== null && m.tier <= 2;

/**
 * Grades an item's mods, given with the lines for the same stat added together. Returns a Map from each mod to { score, says },
 * where `says` is why in plain words, `own` marks a tablet's own mechanic, and `twin` is the base's own line for the same thing if that is worth searching for too.
 * Null for an item that has no list, such as a flask.
 */
export function rank(item, mods) {
  const list = item.base === "Grasping Mail" ? GRASPING : LISTS[item.itemClass];
  if (!list) return null;
  const jewel = item.group === "jewel", tablet = item.group === "tablet", armour = item.group === "armour", weapon = item.group === "weapon", lead = weapon && item.props.dps ? leadDps(item.props) : null;
  const rolled = mods.filter(isRolled), has = (re, ok = high) => rolled.some((m) => re.test(m.ref) && ok(m));
  const one = (m) => jewel || tablet || (m.heads ?? []).some((h) => LICH.test(h?.name ?? "")) || m.rolls?.tiers.length === 1;
  const points = (m, grade) => {
    if (grade === "N") return 0;
    if (!one(m) && m.tier > 5) return Math.max(0, Math.min(PICK - 5, GRADES[grade] - 30));
    return GRADES[grade] + (one(m) ? 0 : TIERS[m.tier] ?? 0);
  };

  // Who it is for: the base says so, or else whichever kind of player has the most on it.
  const side = MADE_FOR.find(([re]) => re.test(item.base))?.[1] ?? mostWanted(rolled.map((m) => { const [, grade, who] = list.find(([re]) => re.test(m.ref)) ?? []; return [who, grade && points(m, grade)]; }));
  const find = (m) => {
    const found = list.filter(([re]) => re.test(m.ref)), mine = found.find(([, , who]) => !who || !side || who === side);
    return mine ? { grade: mine[1] } : found.length ? { grade: "N", why: `It's for ${FOR[found[0][2]]}, and the rest of the item isn't.` } : { grade: "C" };
  };

  const graded = new Map(rolled.map((m) => [m, find(m)]));
  const raise = (re, why, ok = high) => { for (const [m, g] of graded) if (re.test(m.ref) && ok(m) && g.grade !== "N") Object.assign(g, { grade: UP[g.grade], why: UP[g.grade] === g.grade ? g.why : why }); };

  if (armour) {
    const both = DEFENCE.every((re) => has(re));
    for (const [m, g] of graded) if (DEFENCE.some((re) => re.test(m.ref))) Object.assign(g, high(m) ? { grade: both ? "S" : "A", why: both ? "Worth more because its flat and increased defences are both high." : "" } : { grade: "C" }, { part: true });
  }
  if (lead) for (const [m, g] of graded) if (DAMAGE.test(m.ref)) Object.assign(g, lead === "pdps" && ELEMENTAL.test(m.ref) ? { grade: "C", why: PHYSICAL } : lead === "edps" && /Physical Damage$/.test(m.ref) ? { grade: "C", why: "This weapon sells for its elemental damage." } : { grade: "S" }, { part: true });
  if (weapon) for (const [m, g] of graded) if (/Elemental Damage with Attacks$/.test(m.ref)) Object.assign(g, lead === "pdps" ? { grade: "C", why: PHYSICAL } : { grade: "A" });

  for (const [m, g] of graded) {
    if (LEVELS.test(m.ref) && g.grade === "S" && !/all Skills$/.test(m.ref)) {
      if (item.itemClass === "Amulets" && m.value < 2) g.grade = "B";
      if ((weapon || ["Wands", "Staves"].includes(item.itemClass)) && m.value < 3) g.grade = "A";
    }
    if (item.itemClass === "Belts" && m.tier === 1 && (LIFE.test(m.ref) || RESIST.test(m.ref))) g.grade = "S";
  }
  const chance = /Critical Hit Chance/, bonus = /Critical (Spell )?Damage Bonus/;
  if ((weapon || item.group === "caster") && has(chance) && has(bonus)) raise(/^#% (increased|to) Critical/, "Worth more with a high critical hit chance and damage bonus together.");
  for (const kind of ["Fire", "Cold", "Lightning", "Chaos", "Physical"]) {
    const extra = new RegExp(`as Extra ${kind} Damage$`), levels = new RegExp(`Level of all ${kind} Spell`);
    if (has(extra) && has(levels)) raise(extra, `Worth more with ${kind.toLowerCase()} skill levels on the same item.`);
  }
  if (jewel) {
    const recipe = RECIPES.find((r) => r.base.test(item.base) && has(r.lead, (m) => m.value >= r.from) && has(r.rest, () => true));
    const together = "Worth more with the other mods that suit the same build.";
    if (recipe) for (const [m, g] of graded) {
      if (recipe.lead.test(m.ref)) Object.assign(g, { grade: "S", why: together });
      else if (recipe.rest.test(m.ref)) Object.assign(g, { grade: g.grade === "N" ? "A" : UP[g.grade], why: together });
    }
    const good = [...graded.values()].filter((g) => g.grade === "A");
    if (good.length > 1) for (const g of good) Object.assign(g, { grade: "S", why: together });
  }

  const kind = KIND[item.itemClass] ?? item.itemClass.toLowerCase(), out = new Map();
  for (const [m, g] of graded) {
    // A base that gives the same thing makes a high roll of it rare. A tiny one, such as an Iron Ring's damage, says nothing.
    const twin = high(m) && !one(m) && g.grade !== "N" ? mods.find((x) => x.type === "implicit" && x.ref === m.ref && x.value >= m.value / 5) : null;
    if (twin) Object.assign(g, { grade: UP[g.grade], why: "Worth more because the base gives it too." });
    const score = points(m, g.grade);
    out.set(m, { score, says: `${SAYS[g.grade]} ${kind}${g.grade === "N" ? "" : rollSays(m, one(m))}.${g.why ? ` ${g.why}` : ""}${g.part && score >= PICK ? ` ${weapon ? "It's searched as part of the damage per second." : "It's searched as part of the item's own numbers."}` : ""}`, part: !!g.part, own: tablet && OWN.test(m.ref), ...(twin && score >= PICK && { twin }) });
  }
  // What corruption added can't be replaced, so it is part of the price. Anything else that is an enchant can be.
  if (item.corrupted || item.mirrored) for (const m of mods) {
    if (m.type !== "enchant" || !m.marks.includes("corrupted")) continue;
    const local = (armour && DEFENCE.some((re) => re.test(m.ref))) || (weapon && DAMAGE.test(m.ref));
    const mine = [...(ENCHANTS_ON[list === SHIELD ? "Shields" : item.itemClass] ?? []), ...ENCHANTS].find(([re]) => re.test(m.ref));
    const { grade, why } = local ? { grade: "C", why: "It's already counted in the item's own numbers." } : mine ? { grade: mine[1] } : find(m);
    out.set(m, { score: GRADES[grade], says: `${SAYS[grade]} ${kind}.${why ? ` ${why}` : ""}`, part: local });
  }
  return out;
}

/** Of [who, points] pairs, who has the most points. */
function mostWanted(pairs) {
  const sum = {};
  for (const [who, n] of pairs) if (who) sum[who] = (sum[who] ?? 0) + n;
  return Object.entries(sum).sort((a, b) => b[1] - a[1])[0]?.[0];
}

const KIND = { Tablet: "tablets", Foci: "foci", "One Hand Maces": "maces", "Two Hand Maces": "maces", "One Hand Swords": "swords", "Two Hand Swords": "swords", "One Hand Axes": "axes", "Two Hand Axes": "axes" };
const SAYS = { S: "One of the most wanted mods on", A: "A mod many buyers want on", B: "Nice to have on", C: "Few buyers look for this on", N: "Buyers hardly ever pay for this on" };
const ROLLS = { 1: ", with a top tier roll", 2: ", with a high tier roll", 3: ", with a good tier roll", 4: ", with a middling roll", 5: ", with a low roll" };
const rollSays = (m, one) => (one || m.tier === null ? "" : ROLLS[m.tier] ?? ", but this roll is too low to count");
