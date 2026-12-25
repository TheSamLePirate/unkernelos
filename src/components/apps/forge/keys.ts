import type { KeyField } from "../../../core/forge/agents.ts";

export const copyText = (text: string) => navigator.clipboard.writeText(text).then(() => true, () => false);

interface KeyCheck {
  /** Where a key is made. */
  readonly page: string;
  readonly request: (key: string) => [string, HeadersInit];
}
export const KEY_CHECKS: Readonly<Record<KeyField, KeyCheck>> = {
  anthropicApiKey: {
    page: "https://platform.claude.com/settings/keys",
    request: (k) => ["https://api.anthropic.com/v1/models?limit=1", { "x-api-key": k, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }],
  },
  openaiApiKey: { page: "https://platform.openai.com/api-keys", request: (k) => ["https://api.openai.com/v1/models", { Authorization: `Bearer ${k}` }] },
  geminiApiKey: { page: "https://aistudio.google.com/apikey", request: (k) => ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": k }] },
  xaiApiKey: { page: "https://console.x.ai", request: (k) => ["https://api.x.ai/v1/api-key", { Authorization: `Bearer ${k}` }] },
  openrouterApiKey: { page: "https://openrouter.ai/settings/keys", request: (k) => ["https://openrouter.ai/api/v1/key", { Authorization: `Bearer ${k}` }] },
};

/** false only when the provider refuses the key: no answer is not a refusal. */
export async function keyAccepted(field: KeyField, key: string): Promise<boolean> {
  try {
    const [url, headers] = KEY_CHECKS[field].request(key);
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    return ![400, 401, 403].includes(res.status);
  } catch {
    return true;
  }
}
