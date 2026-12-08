export const LESSON_LANGUAGES = Object.freeze([
  { code: "en", name: "English" },
  { code: "lg", name: "Luganda" },
  { code: "ach", name: "Acholi" },
  { code: "teo", name: "Ateso" },
  { code: "nyn", name: "Runyankole/Rukiga" },
  { code: "xog", name: "Lusoga" },
  { code: "lgg", name: "Lugbara" },
  { code: "sw", name: "Swahili" },
  { code: "nyo", name: "Runyoro" },
]);

export function lessonLanguageName(code) {
  return LESSON_LANGUAGES.find((language) => language.code === code)?.name || code;
}
