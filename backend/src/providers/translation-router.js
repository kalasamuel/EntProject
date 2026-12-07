export function createTranslationRouter({ lugandaProvider, otherLanguageProvider }) {
  const providerName = (provider) => provider?.name || "custom";
  const name = lugandaProvider && otherLanguageProvider
    ? `${providerName(lugandaProvider)}+${providerName(otherLanguageProvider)}`
    : providerName(lugandaProvider || otherLanguageProvider);

  function providerFor(targetLanguage = "lg") {
    return targetLanguage === "lg" ? lugandaProvider : otherLanguageProvider;
  }

  return {
    name,
    nameForLanguage: (targetLanguage) => providerName(providerFor(targetLanguage)),
    translateMany(texts, options = {}) {
      const targetLanguage = options.targetLanguage || "lg";
      const provider = providerFor(targetLanguage);
      if (!provider) {
        throw new Error(`No translation provider is configured for "${targetLanguage}".`);
      }
      return provider.translateMany(texts, options);
    },
  };
}
