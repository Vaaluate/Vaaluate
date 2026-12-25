// Where GGG's own image server keeps the picture of each unique and base item.
import { load } from "./data.js";
const HOST = "https://web.poecdn.com/gen/image/";
const PATHS = await load("pictures.json");

/** The address of an item's picture, or null. A unique without its own shows as its base. */
export function pictureOf(base, unique = null) {
  const path = PATHS[`UNIQUE|${unique}`] ?? PATHS[`ITEM|${base}`] ?? PATHS[`GEM|${base}`];
  return path ? HOST + path : null;
}
