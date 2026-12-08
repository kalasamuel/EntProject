import { useLanguage } from "../context/LanguageContext.jsx";
import { UI_LANGUAGES } from "../i18n/languages.js";

// The button keeps the quick English/Luganda switch (any other language
// switches back to English). The select lists every website language by its
// own name.
export default function LanguageToggle() {
  const { language, setLanguage, t, toggleLanguage } = useLanguage();
  const targetLanguage = language === "English" ? "Luganda" : "English";
  let accessibleLabel = `Switch language to ${targetLanguage}`;
  if (language === "Luganda") {
    accessibleLabel = "Kyusa olulimi okudda ku Lungereza";
  } else if (language !== "English") {
    accessibleLabel = `${t("Switch language to")} ${t("English")}`;
  }

  return (
    <div className="language-picker">
      <button
        className="language-toggle"
        type="button"
        data-language-toggle
        aria-label={accessibleLabel}
        aria-pressed={language === "Luganda"}
        onClick={toggleLanguage}
      >
        <i className="fas fa-language" aria-hidden="true" />
        <span data-language-label>{targetLanguage}</span>
      </button>
      <select
        className="language-select"
        data-language-select
        aria-label={t("Language")}
        value={language}
        onChange={(event) => setLanguage(event.target.value)}
      >
        {UI_LANGUAGES.map((option) => (
          <option key={option.code} value={option.name} lang={option.htmlLang}>
            {option.nativeName}
          </option>
        ))}
      </select>
    </div>
  );
}
