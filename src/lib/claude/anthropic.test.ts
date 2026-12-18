import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANTHROPIC_MAX_OUTPUT_TOKENS, createAnthropicModelCaller } from './anthropic';

const originalKey = process.env.ANTHROPIC_API_KEY;
const originalModel = process.env.CLAUDE_MODEL;

afterEach(() => {
  if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = originalKey;
  if (originalModel === undefined) delete process.env.CLAUDE_MODEL;
  else process.env.CLAUDE_MODEL = originalModel;
});

describe('createAnthropicModelCaller', () => {
  it('returns null and does not call fetch when the API key is missing', () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.CLAUDE_MODEL;
    const fetchImpl = vi.fn();
    expect(createAnthropicModelCaller({ fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends the key only as a header and caps output tokens', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        content: [{ type: 'text', text: '{"bullets":[]}' }],
        usage: { input_tokens: 11, output_tokens: 7 },
      }),
    });
    const caller = createAnthropicModelCaller({
      apiKey: 'sk-ant-test-secret',
      model: 'claude-test',
      fetchImpl,
    });
    const result = await caller!({ system: 'rules', userMessage: 'facts' });
    expect(result).toMatchObject({
      ok: true,
      content: '{"bullets":[]}',
      usage: { inputTokens: 11, outputTokens: 7 },
    });
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('sk-ant-test-secret');
    expect(String(init.body)).not.toContain('sk-ant-test-secret');
    expect(String(init.body)).toContain(`"max_tokens":${ANTHROPIC_MAX_OUTPUT_TOKENS}`);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('https://api.anthropic.com/v1/messages');
  });

  it('does not return provider error text', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      body: { cancel: async () => undefined },
    });
    const caller = createAnthropicModelCaller({
      apiKey: 'sk-ant-test-secret',
      model: 'claude-test',
      fetchImpl,
    });
    await expect(caller!({ system: 'rules', userMessage: 'facts' })).resolves.toEqual({
      ok: false,
      error: 'unavailable',
    });
  });

  it('retries once when Anthropic asks to back off', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        body: { cancel: async () => undefined },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }),
      });
    const caller = createAnthropicModelCaller({
      apiKey: 'sk-ant-test-secret',
      model: 'claude-test',
      fetchImpl,
    });
    await expect(caller!({ system: 'rules', userMessage: 'facts' })).resolves.toMatchObject({ ok: true, content: 'ok' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
