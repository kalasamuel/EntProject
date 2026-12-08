import { useLanguage } from "../context/LanguageContext.jsx";
import { UI_LANGUAGES } from "../i18n/languages.js";

// One language control: a select that lists every website language by its
// own name, Luganda included.
export default function LanguageToggle() {
  const { language, setLanguage, t } = useLanguage();

  return (
    <label className="language-toggle" data-language-toggle>
      <i className="fas fa-language" aria-hidden="true" />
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
    </label>
  );
}
