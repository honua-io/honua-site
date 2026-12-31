// Commercial GIS vendor and product names stay off public pages. The list holds digests, so the
// repository does not print the names it refuses. GeoServer and other open-source projects are allowed.

import { createHash } from "node:crypto";

export const digest = (phrase) => createHash("sha256").update(phrase).digest("hex").slice(0, 16);

/** Digests of lower-case words and word pairs. Add one with `node scripts/vendor-names.mjs "<name>"`. */
export const refusedNames = new Set([
  "04667e5c20204506", "0d6e070f2adb3027", "0e6582c691e4dcfe", "1b89d004dc8d8396",
  "1fce444e3681c50e", "2db043924f610636", "3481f5b672cd4c28", "365307dd8e48dd11",
  "3c684c16d1d68db8", "401a1dfd48ac3f48", "4b905f7603ede033", "4dfba60169936036",
  "51143396bfc38e8a", "55749ec5819cbe22", "5bced4a49149b587", "5f7a9a609d4d1dee",
  "653eac173e66849f", "776c6760172d9e97", "789bd3b0ba15db15", "84938591713c0559",
  "86be06dbf8aeb1ba", "90326528a893685a", "958bb0ec236d4450", "9d9c16cc433760e0",
  "9e07999a38ee121f", "a4d1927cf9733f61", "a75c0838e8467bc0", "a81e123f5281769c",
  "b6551d554a88c381", "bf4d0eeb65d57f44", "bffd2d6d97e56b98", "c94665182cc3adf2",
  "c950a2f51d55a541", "d9cb993b187a52bd", "dd398e83d6b8525d", "dead16ef6a1a7d8d",
  "e4a281627ea54467", "e7a3568aa87f50bf", "ebde553c48df2e08", "edffad0ccb6cc7cb",
  "ee4c4c82b3ca9d7a", "f424cfc174bdd9a2", "f577060eba024252", "f751b6ed45b779e0",
  "f785da63b041eae5",
]);

const NON_PROSE = /<(script|style|code|pre)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi;
const SPOKEN_ATTRIBUTES = /\b(?:content|alt|title|placeholder|aria-label|data-label)="([^"]*)"/gi;
const URLS_AND_MEDIA_TYPES = /https?:\/\/\S+|\bapplication\/[\w.+-]+/gi;

/** Everything a visitor, a screen reader or a search result shows, without code samples, URLs and media types. */
export function shownText(html) {
  const prose = html.replace(NON_PROSE, " ");
  const attributes = [...prose.matchAll(SPOKEN_ATTRIBUTES)].map((match) => match[1]);
  return [prose.replace(/<[^>]+>/g, " "), ...attributes].join("\n").replace(URLS_AND_MEDIA_TYPES, " ");
}

function words(text) {
  return text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function vendorNames(text, refused = refusedNames) {
  const list = words(text);
  const phrases = list.flatMap((word, index) => [word, `${word} ${list[index + 1] ?? ""}`.trim()]);
  return [...new Set(phrases.filter((phrase) => refused.has(digest(phrase))))];
}

if (process.argv[1]?.endsWith("vendor-names.mjs")) {
  for (const name of process.argv.slice(2)) console.log(digest(words(name).join(" ")), "from", words(name).length, "word(s)");
}
