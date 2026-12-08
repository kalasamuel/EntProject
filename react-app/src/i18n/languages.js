// Website (UI) languages. `name` is the English name the language context
// stores; `nativeName` is the label shown in the language picker.
export const UI_LANGUAGES = Object.freeze([
  { code: "en", name: "English", nativeName: "English", htmlLang: "en" },
  { code: "lg", name: "Luganda", nativeName: "Luganda", htmlLang: "lg" },
  { code: "sw", name: "Swahili", nativeName: "Kiswahili", htmlLang: "sw" },
  { code: "nyn", name: "Runyankole/Rukiga", nativeName: "Runyankore/Rukiga", htmlLang: "nyn" },
  { code: "xog", name: "Lusoga", nativeName: "Lusoga", htmlLang: "xog" },
  { code: "nyo", name: "Runyoro", nativeName: "Runyoro", htmlLang: "nyo" },
]);

export const DEFAULT_UI_LANGUAGE = UI_LANGUAGES[0];

export const UI_LANGUAGE_CODES = Object.freeze(UI_LANGUAGES.map((language) => language.code));

export function uiLanguageByName(name) {
  return UI_LANGUAGES.find((language) => language.name === name);
}

export function uiLanguageByCode(code) {
  return UI_LANGUAGES.find((language) => language.code === code);
}

// Any unknown name falls back to English.
export function normaliseLanguageName(name) {
  return uiLanguageByName(name)?.name ?? DEFAULT_UI_LANGUAGE.name;
}

export function languageCodeForName(name) {
  return uiLanguageByName(name)?.code ?? DEFAULT_UI_LANGUAGE.code;
}

export function languageNameForCode(code) {
  return uiLanguageByCode(code)?.name ?? DEFAULT_UI_LANGUAGE.name;
}

// Value used by the organisation "Default language" setting. Luganda keeps
// the existing "english-luganda" value.
export function organisationLanguageValue(language) {
  return `english-${language.name.toLowerCase().replace(/[^a-z]+/g, "-")}`;
}
