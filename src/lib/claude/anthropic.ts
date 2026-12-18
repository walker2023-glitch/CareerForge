import { MAX_MODEL_OUTPUT_CHARS, type ModelCaller } from './resume-suggest';

export const ANTHROPIC_MAX_OUTPUT_TOKENS = 2048;
const ANTHROPIC_TIMEOUT_MS = 20_000;
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

type AnthropicResponse = {
  content?: Array<{ type?: string; text?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
};

/**
 * Server-only Claude caller. Returns null when the API key or model id is missing
 * so the route can fail with a clear configuration error and send nothing.
 */
export function createAnthropicModelCaller(options?: {
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): ModelCaller | null {
  const apiKey = (options?.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();
  const model = (options?.model ?? process.env.CLAUDE_MODEL ?? '').trim();
  if (!apiKey || !model) return null;

  const fetchImpl = options?.fetchImpl ?? fetch;

  return async prompt => {
    const body = JSON.stringify({
      model,
      max_tokens: ANTHROPIC_MAX_OUTPUT_TOKENS,
      system: prompt.system,
      messages: [{ role: 'user', content: prompt.userMessage }],
    });

    let response: Response;
    try {
      response = await postAnthropic(fetchImpl, apiKey, body);
      if (response.status === 429 || response.status === 529) {
        await response.body?.cancel();
        response = await postAnthropic(fetchImpl, apiKey, body);
      }
    } catch {
      return { ok: false, error: 'unavailable' };
    }

    if (!response.ok) {
      await response.body?.cancel();
      console.info(`[anthropic] status=${response.status}`);
      return { ok: false, error: 'unavailable' };
    }

    let parsed: AnthropicResponse;
    try {
      const text = await response.text();
      if (text.length > MAX_MODEL_OUTPUT_CHARS) {
        return { ok: false, error: 'unavailable' };
      }
      parsed = JSON.parse(text) as AnthropicResponse;
    } catch {
      return { ok: false, error: 'unavailable' };
    }

    const content = (parsed.content ?? [])
      .filter(block => block.type === 'text' && typeof block.text === 'string')
      .map(block => block.text)
      .join('');

    if (!content) return { ok: false, error: 'unavailable' };

    const usage = parsed.usage
      ? {
          inputTokens: parsed.usage.input_tokens ?? 0,
          outputTokens: parsed.usage.output_tokens ?? 0,
        }
      : undefined;

    if (usage) {
      console.info(`[anthropic] status=200 input_tokens=${usage.inputTokens} output_tokens=${usage.outputTokens}`);
    }

    return { ok: true, content, usage };
  };
}

function postAnthropic(fetchImpl: typeof fetch, apiKey: string, body: string): Promise<Response> {
  return fetchImpl(ANTHROPIC_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body,
    signal: AbortSignal.timeout(ANTHROPIC_TIMEOUT_MS),
  });
}
