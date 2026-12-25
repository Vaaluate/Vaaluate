// How a mod got onto an item, for the kinds worth telling apart. Ordinary prefixes and suffixes carry no mark.
// Mods made with a Forgemark have none of their own: the game turns them into Fractured mods.
export const MARKS = ["fractured", "desecrated", "crafted", "mutated", "corrupted", "enchant", "rune", "implicit"];

/** Each mark once, most telling first. */
export const marksOf = (kinds) => MARKS.filter((m) => kinds.includes(m));
