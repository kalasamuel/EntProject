export const LESSON_LANGUAGES = Object.freeze([
  { code: "en", name: "English" },
  { code: "lg", name: "Luganda" },
  { code: "ach", name: "Acholi" },
  { code: "teo", name: "Ateso" },
  { code: "nyn", name: "Runyankole" },
  { code: "xog", name: "Lusoga" },
  { code: "lgg", name: "Lugbara" },
]);

export function lessonLanguageName(code) {
  return LESSON_LANGUAGES.find((language) => language.code === code)?.name || code;
}
