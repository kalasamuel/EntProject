// Reports, for each language added after Luganda, how many phrase book keys
// are missing or extra compared with the Luganda phrase book (phraseBook.js
// plus the home page extras in pageTranslations.js). It only reports; it does
// not fail the build. "Empty" values are allowed (Luganda uses them to drop
// "the" and "a") and are counted only for information. Pass --list to print the keys themselves.
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pageTranslations } from "../src/i18n/pageTranslations.js";
import { UI_LANGUAGES } from "../src/i18n/languages.js";

const here = dirname(fileURLToPath(import.meta.url));
const phrasebookDir = resolve(here, "../src/i18n/phrasebooks");
const listKeys = process.argv.includes("--list");

const expectedKeys = Object.keys(pageTranslations["/"]);
const expected = new Set(expectedKeys);

console.log(`Reference keys (phraseBook.js plus home page extras): ${expectedKeys.length}`);

for (const language of UI_LANGUAGES) {
  if (language.code === "en" || language.code === "lg") continue;
  const file = resolve(phrasebookDir, `${language.code}.js`);
  if (!existsSync(file)) {
    console.log(`${language.name} (${language.code}): no phrase book file yet`);
    continue;
  }

  let book;
  try {
    book = (await import(pathToFileURL(file).href)).phraseBook ?? {};
  } catch (error) {
    console.log(`${language.name} (${language.code}): phrase book could not be read (${error.message})`);
    continue;
  }
  const keys = Object.keys(book);
  const missing = expectedKeys.filter((key) => !(key in book));
  const empty = keys.filter((key) => expected.has(key) && String(book[key]).trim() === "");
  const extra = keys.filter((key) => !expected.has(key));

  console.log(
    `${language.name} (${language.code}): ${keys.length} keys, ${missing.length} missing, ${extra.length} extra, ${empty.length} empty`,
  );
  if (listKeys) {
    for (const key of missing) console.log(`  missing: ${JSON.stringify(key)}`);
    for (const key of extra) console.log(`  extra: ${JSON.stringify(key)}`);
    for (const key of empty) console.log(`  empty: ${JSON.stringify(key)}`);
  }
}
