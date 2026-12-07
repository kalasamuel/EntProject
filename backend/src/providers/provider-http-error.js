function sanitizeMessage(value, apiKey, sensitiveValues) {
  let message = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (apiKey) message = message.split(apiKey).join("[REDACTED]");
  message = message
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]");
  for (const valueToRedact of sensitiveValues) {
    if (typeof valueToRedact === "string" && valueToRedact.length >= 8) {
      message = message.split(valueToRedact).join("[REDACTED_INPUT]");
    }
  }

  return message.slice(0, 300);
}

function providerCode(provider) {
  return `${provider.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_HTTP_ERROR`;
}

export async function createProviderHttpError(response, {
  provider,
  operation,
  apiKey,
  sensitiveValues = [],
}) {
  const body = await response.text();
  let providerError = null;
  let parsedBody = false;
  try {
    const payload = JSON.parse(body);
    providerError = payload?.error || payload;
    parsedBody = true;
  } catch {
    providerError = null;
  }

  const error = Object.assign(
    new Error(`${provider} ${operation} failed (${response.status}).`),
    {
      code: providerCode(provider),
      httpStatus: response.status,
    },
  );
  if (Number.isSafeInteger(providerError?.code)
      || (typeof providerError?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(providerError.code))) {
    error.providerErrorCode = providerError.code;
  }
  if (typeof providerError?.status === "string"
      && /^[A-Za-z0-9_-]{1,60}$/.test(providerError.status)) {
    error.providerErrorStatus = providerError.status;
  }
  const providerMessage = typeof providerError?.message === "string"
    ? providerError.message
    : typeof providerError === "string"
      ? providerError
      : !parsedBody && body.trim()
        ? `Non-JSON error response: ${body}`
        : "";
  if (providerMessage.trim()) {
    error.providerErrorMessage = sanitizeMessage(
      providerMessage,
      apiKey,
      sensitiveValues,
    );
  }
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter && /^[A-Za-z0-9 ,:-]{1,60}$/.test(retryAfter)) {
    error.retryAfter = retryAfter;
  }
  return error;
}
