export const SUNBIRD_TARGET_LANGUAGES = Object.freeze({
  lg: { name: "Luganda", sunbirdCode: "lug" },
  ach: { name: "Acholi", sunbirdCode: "ach" },
  teo: { name: "Ateso", sunbirdCode: "teo" },
  nyn: { name: "Runyankole", sunbirdCode: "nyn" },
  xog: { name: "Lusoga", sunbirdCode: "xog" },
  lgg: { name: "Lugbara", sunbirdCode: "lgg" },
});

const TRANSLATE_URL = "https://api.sunbird.ai/tasks/translate";
const MAX_TEXT_CHARACTERS = 12_000;
const REQUEST_INTERVAL_MS = 10_000;

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function translationError(message, code, details = {}) {
  return Object.assign(new Error(message), { code, ...details });
}

export function createSunbirdTranslateProvider(
  config,
  fetchImpl = fetch,
  {
    wait = sleep,
    now = Date.now,
    requestIntervalMs = REQUEST_INTERVAL_MS,
  } = {},
) {
  let nextRequestAt = 0;
  let requestQueue = Promise.resolve();

  async function withRequestInterval(request) {
    const previousRequest = requestQueue;
    let releaseRequest;
    requestQueue = new Promise((resolve) => {
      releaseRequest = resolve;
    });
    await previousRequest;
    try {
      const delay = Math.max(0, nextRequestAt - now());
      if (delay) await wait(delay);
      try {
        return await request();
      } finally {
        nextRequestAt = now() + requestIntervalMs;
      }
    } finally {
      releaseRequest();
    }
  }

  return {
    name: "sunbird",
    async translateMany(texts, { targetLanguage = "lg", onProgress = () => {} } = {}) {
      if (!config.sunbirdApiKey) {
        throw new Error("SUNBIRD_AI_TRANSLATION (or SUNBIRD_API_KEY) is not configured.");
      }
      const language = Object.hasOwn(SUNBIRD_TARGET_LANGUAGES, targetLanguage)
        ? SUNBIRD_TARGET_LANGUAGES[targetLanguage]
        : null;
      if (!language) {
        throw new Error(`Sunbird translation does not support target language "${targetLanguage}".`);
      }
      if (!Array.isArray(texts)
          || texts.some((text) => typeof text !== "string" || !text.trim())) {
        throw new Error("Translation input must contain non-empty strings.");
      }
      if (texts.some((text) => text.length > MAX_TEXT_CHARACTERS)) {
        throw translationError(
          `A Sunbird translation item exceeds the ${MAX_TEXT_CHARACTERS}-character limit.`,
          "SUNBIRD_TEXT_TOO_LONG",
        );
      }

      const translations = [];
      for (const [index, text] of texts.entries()) {
        const translatedText = await withRequestInterval(async () => {
          const response = await fetchImpl(TRANSLATE_URL, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.sunbirdApiKey}`,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              source_language: "eng",
              target_language: language.sunbirdCode,
              text,
            }),
            signal: AbortSignal.timeout(300_000),
          });
          if (!response.ok) {
            const detail = await response.text();
            throw translationError(
              `Sunbird ${language.name} translation failed (${response.status}): ${detail.slice(0, 500)}`,
              "SUNBIRD_HTTP_ERROR",
              {
                httpStatus: response.status,
                ...(response.headers.get("retry-after")
                  ? { retryAfter: response.headers.get("retry-after") }
                  : {}),
              },
            );
          }

          let payload;
          try {
            payload = await response.json();
          } catch {
            throw translationError(
              `Sunbird returned an invalid ${language.name} translation response.`,
              "SUNBIRD_RESPONSE_INVALID",
            );
          }
          const output = payload.output?.translated_text;
          if (typeof output !== "string" || !output.trim()) {
            throw translationError(
              `Sunbird returned no ${language.name} translation.`,
              "SUNBIRD_TRANSLATION_EMPTY",
            );
          }
          return output.trim();
        });
        translations.push(translatedText);
        const completed = index + 1;
        onProgress({
          completed,
          total: texts.length,
          percent: Math.round((completed / texts.length) * 100),
          requestIndex: completed,
          requestCount: texts.length,
        });
      }

      return translations;
    },
  };
}
