// OpenRouter client. All AI calls go through this module; keys stay server-side.
const BASE_URL = 'https://openrouter.ai/api/v1';

export class AiError extends Error {
  constructor(message, { status = 502, code = 'provider_error', configMissing = false } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.configMissing = configMissing;
  }
}

export function openRouterKey() {
  return (process.env.OPENROUTER_API_KEY || '').trim();
}

export function isConfigured() {
  return !!openRouterKey();
}

export function defaultModel() {
  return (process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini').trim();
}

export function defaultVisionModel() {
  return (process.env.OPENROUTER_VISION_MODEL || process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini').trim();
}

export function resolveModel(profile, { vision = false } = {}) {
  if (vision) return profile?.aiVisionModel || defaultVisionModel();
  return profile?.aiModel || defaultModel();
}

function normalizeContent(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('\n')
      .trim();
  }
  return '';
}

/**
 * Raw chat completion through OpenRouter. Throws AiError with actionable messages.
 */
export async function chatCompletion({
  messages,
  model,
  temperature = 0.4,
  maxTokens = 1600,
  json = false,
  timeoutMs = 90000,
  extra = {},
}) {
  const key = openRouterKey();
  if (!key) {
    throw new AiError(
      'OpenRouter is not configured. Add OPENROUTER_API_KEY in Settings → Environment variables to enable AI features.',
      { status: 503, code: 'config_missing', configMissing: true },
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const body = {
    model: model || defaultModel(),
    messages,
    temperature,
    max_tokens: maxTokens,
    ...extra,
  };
  if (json) body.response_format = { type: 'json_object' };

  let res;
  try {
    res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_ORIGIN || 'https://studysprint.app',
        'X-Title': 'StudySprint',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') {
      throw new AiError('The AI request timed out. Please try again with a shorter prompt.', { status: 504, code: 'timeout' });
    }
    throw new AiError(`Could not reach OpenRouter: ${err.message}`, { status: 502, code: 'network_error' });
  }
  clearTimeout(timer);

  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const providerMsg = data?.error?.message || raw.slice(0, 300) || res.statusText;
    if (res.status === 401 || res.status === 403) {
      throw new AiError(`OpenRouter rejected the API key: ${providerMsg}`, { status: 502, code: 'invalid_api_key' });
    }
    if (res.status === 402) {
      throw new AiError(`OpenRouter credits exhausted or insufficient: ${providerMsg}`, { status: 502, code: 'insufficient_credits' });
    }
    if (res.status === 429) {
      throw new AiError(`OpenRouter rate limit reached. Wait a moment and retry. (${providerMsg})`, { status: 502, code: 'rate_limited' });
    }
    if (res.status === 404) {
      throw new AiError(`The selected model is unavailable on OpenRouter: ${providerMsg}`, { status: 502, code: 'model_unavailable' });
    }
    throw new AiError(`OpenRouter provider error (${res.status}): ${providerMsg}`, { status: 502, code: 'provider_error' });
  }

  const choice = data?.choices?.[0];
  const content = normalizeContent(choice?.message);
  if (!content) {
    throw new AiError('OpenRouter returned an empty response. Try again or pick a different model in Settings.', { status: 502, code: 'empty_response' });
  }
  return {
    content,
    model: data?.model || body.model,
    usage: data?.usage || null,
    finishReason: choice?.finish_reason || null,
  };
}

export function extractJson(content) {
  if (!content) return null;
  let text = content.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const tryParse = (s) => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  const direct = tryParse(text);
  if (direct) return direct;
  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const start = text.indexOf(open);
    if (start === -1) continue;
    const end = text.lastIndexOf(close);
    if (end > start) {
      const parsed = tryParse(text.slice(start, end + 1));
      if (parsed) return parsed;
    }
  }
  return null;
}

export async function chatJson(opts) {
  const res = await chatCompletion({ ...opts, json: true });
  const parsed = extractJson(res.content);
  if (!parsed) {
    throw new AiError('The AI response was not valid JSON. Please retry.', { status: 502, code: 'bad_json' });
  }
  return { ...res, data: parsed };
}

export async function listModels() {
  // Model catalogue is public on OpenRouter; usable even before a key is added.
  const res = await fetch(`${BASE_URL}/models`);
  if (!res.ok) throw new AiError(`Could not load OpenRouter models (${res.status})`, { status: 502, code: 'models_unavailable' });
  const data = await res.json();
  return (data?.data || []).map((m) => ({
    id: m.id,
    name: m.name || m.id,
    context: m.context_length || null,
    inputModalities: m.architecture?.input_modalities || [],
    promptPrice: m.pricing?.prompt ? Number(m.pricing.prompt) : null,
    completionPrice: m.pricing?.completion ? Number(m.pricing.completion) : null,
  }));
}

export function errorPayload(err) {
  if (err instanceof AiError) {
    return { status: err.status, body: { error: { message: err.message, code: err.code, configMissing: err.configMissing } } };
  }
  console.error('[ai] unexpected error', err);
  return { status: 500, body: { error: { message: 'Unexpected server error while talking to the AI provider.', code: 'server_error', configMissing: false } } };
}
