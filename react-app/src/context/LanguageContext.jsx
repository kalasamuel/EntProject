import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { translateTree, translateText } from "../i18n/translations.js";
import {
  DEFAULT_UI_LANGUAGE,
  UI_LANGUAGES,
  normaliseLanguageName,
  uiLanguageByName,
} from "../i18n/languages.js";

const storageKey = "edtech-language";
const LanguageContext = createContext(null);

function getInitialLanguage() {
  if (typeof window === "undefined") {
    return DEFAULT_UI_LANGUAGE.name;
  }

  try {
    return normaliseLanguageName(window.localStorage.getItem(storageKey));
  } catch {
    return DEFAULT_UI_LANGUAGE.name;
  }
}

export function LanguageProvider({ children }) {
  const [language, setStoredLanguage] = useState(getInitialLanguage);
  const activeLanguage = uiLanguageByName(language) ?? DEFAULT_UI_LANGUAGE;

  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") {
      return;
    }

    document.documentElement.lang = activeLanguage.htmlLang;

    try {
      window.localStorage.setItem(storageKey, language);
    } catch {
      // Ignore storage failures from privacy-restricted browsers.
    }
  }, [language, activeLanguage]);

  const value = useMemo(
    () => ({
      language,
      languageCode: activeLanguage.code,
      languages: UI_LANGUAGES,
      t:
        language === DEFAULT_UI_LANGUAGE.name
          ? (text) => text
          : (text) => translateText(text, language),
      setLanguage: (name) => setStoredLanguage(normaliseLanguageName(name)),
      // English switches to Luganda; any other language switches back to English.
      toggleLanguage: () =>
        setStoredLanguage((current) =>
          current === "English" ? "Luganda" : "English",
        ),
    }),
    [language, activeLanguage],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);

  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider.");
  }

  return context;
}

export function LocalizedContent({ children, page }) {
  const { language } = useLanguage();
  return <>{translateTree(children, language, page)}</>;
}
