export type AiErrorKind =
  | "invalid_api_key"
  | "unsupported_model"
  | "model_unavailable"
  | "rate_limit"
  | "insufficient_credits"
  | "provider_unavailable"
  | "timeout"
  | "unknown";

export function classifyProviderHttpError(status: number, bodyText: string): { kind: AiErrorKind; message: string } {
  const text = bodyText.toLowerCase();
  if (status === 401 || status === 403 || /invalid api key|incorrect api key|unauthorized|authentication/i.test(text)) {
    return { kind: "invalid_api_key", message: "Invalid API key." };
  }
  if (status === 402 || /insufficient.?credit|quota|billing|payment required/i.test(text)) {
    return { kind: "insufficient_credits", message: "Insufficient credits." };
  }
  if (status === 429 || /rate limit|too many requests/i.test(text)) {
    return { kind: "rate_limit", message: "Rate limit reached." };
  }
  if (status === 404 || /model.?not.?found|does not exist|unsupported model/i.test(text)) {
    return { kind: "unsupported_model", message: "Unsupported or unknown model." };
  }
  if (/not available|no access|permission/i.test(text) && status >= 400) {
    return { kind: "model_unavailable", message: "Model unavailable to this account." };
  }
  if (status === 408 || status >= 500) {
    return { kind: "provider_unavailable", message: "Provider unavailable." };
  }
  return { kind: "unknown", message: `Provider request failed (${status}).` };
}

export async function readSafeErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.replace(/(api[_-]?key|secret|token|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]").slice(0, 280);
  } catch {
    return "";
  }
}
