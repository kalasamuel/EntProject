import { createProviderHttpError } from "./provider-http-error.js";

const TRANSLATE_URL = "https://translation.googleapis.com/language/translate/v2";
const BATCH_SIZE = 100;

export function createGoogleTranslateProvider(config, fetchImpl = fetch) {
  return {
    name: "google-translate",
    async translateMany(texts, { targetLanguage = "lg", onProgress = () => {} } = {}) {
      if (targetLanguage !== "lg") {
        throw new Error("Google Translate fallback only supports Luganda; configure SUNBIRD_AI_TRANSLATION for other languages.");
      }
      if (!config.googleTranslateApiKey) {
        throw new Error("GOOGLE_TRANSLATE_API_KEY is not configured.");
      }

      const output = [];
      for (let offset = 0; offset < texts.length; offset += BATCH_SIZE) {
        const batch = texts.slice(offset, offset + BATCH_SIZE);
        const response = await fetchImpl(
          TRANSLATE_URL,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": config.googleTranslateApiKey,
            },
            body: JSON.stringify({
              q: batch,
              source: "en",
              target: "lg",
              format: "text",
            }),
            signal: AbortSignal.timeout(120_000),
          },
        );

        if (!response.ok) {
          throw await createProviderHttpError(response, {
            provider: "Google Translate",
            operation: "Luganda translation",
            apiKey: config.googleTranslateApiKey,
            sensitiveValues: batch,
          });
        }

        const payload = await response.json();
        const translations = payload.data?.translations;
        if (!Array.isArray(translations) || translations.length !== batch.length
            || translations.some((item) => typeof item.translatedText !== "string")) {
          throw new Error("Google Translation returned an incomplete response.");
        }

        output.push(...translations.map((item) => item.translatedText));
        onProgress({
          completed: output.length,
          total: texts.length,
          percent: Math.round((output.length / texts.length) * 100),
        });
      }
      return output;
    },
  };
}
