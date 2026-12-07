import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/config.js";
import { createSunbirdTranslateProvider } from "../src/providers/sunbird-translate.js";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(scriptDir, "..");
const envFile = path.join(backendDir, ".env");

if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const config = loadConfig();
if (!config.sunbirdApiKey) {
  console.error("Missing SUNBIRD_AI_TRANSLATION (or SUNBIRD_API_KEY) in the backend environment.");
  process.exitCode = 1;
} else {
  const provider = createSunbirdTranslateProvider(config);

  try {
    const syntheticSectionFields = [
      "Safe browsing",
      "Learners should inspect links before opening them and avoid sharing personal information.",
    ];
    const progress = [];
    const translatedTexts = await provider.translateMany(syntheticSectionFields, {
      targetLanguage: "ach",
      onProgress: (item) => progress.push(item),
    });

    console.log("Sunbird one-section probe passed.", {
      translatedFieldCount: translatedTexts.length,
      requestCount: progress.at(-1)?.requestCount || 0,
      targetLanguage: "ach",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = Number(error?.httpStatus)
      || Number(/\((\d{3})\)/.exec(message)?.[1])
      || undefined;
    const code = typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(error.code)
      ? error.code
      : undefined;
    const causeCode = typeof error?.cause?.code === "string"
        && /^[A-Za-z0-9_-]{1,60}$/.test(error.cause.code)
      ? error.cause.code
      : undefined;
    const retryAfter = typeof error?.retryAfter === "string"
      && /^[A-Za-z0-9 ,:-]{1,60}$/.test(error.retryAfter)
      ? error.retryAfter
      : undefined;
    const providerErrorCode = Number.isSafeInteger(error?.providerErrorCode)
      ? error.providerErrorCode
      : typeof error?.providerErrorCode === "string"
          && /^[A-Za-z0-9_-]{1,60}$/.test(error.providerErrorCode)
        ? error.providerErrorCode
        : undefined;
    const providerErrorStatus = typeof error?.providerErrorStatus === "string"
        && /^[A-Za-z0-9_-]{1,60}$/.test(error.providerErrorStatus)
      ? error.providerErrorStatus
      : undefined;
    const providerErrorMessage = typeof error?.providerErrorMessage === "string"
        && /^(SUNBIRD|GEMINI|GOOGLE_TRANSLATE)_HTTP_ERROR$/.test(code || "")
      ? error.providerErrorMessage.slice(0, 300)
      : undefined;

    console.error("Sunbird live test failed.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      ...(code ? { errorCode: code } : {}),
      ...(status ? { httpStatus: status } : {}),
      ...(causeCode ? { errorCauseCode: causeCode } : {}),
      ...(retryAfter ? { retryAfter } : {}),
      ...(providerErrorCode !== undefined ? { providerErrorCode } : {}),
      ...(providerErrorStatus ? { providerErrorStatus } : {}),
      ...(providerErrorMessage ? { providerErrorMessage } : {}),
    });
    process.exitCode = 1;
  }
}
