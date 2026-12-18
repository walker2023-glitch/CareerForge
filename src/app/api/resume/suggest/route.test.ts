import { describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { NextRequest } from 'next/server';

vi.mock('../../../../lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn(),
}));

import { createSupabaseServerClient } from '../../../../lib/supabase/server';

const mockJobId = '22222222-2222-4222-8222-222222222222';

function createPostRequest(body: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/resume/suggest', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    duplex: 'half',
    body,
  } as unknown as ConstructorParameters<typeof NextRequest>[1]);
}

describe('POST /api/resume/suggest', () => {
  it('returns 401 UNAUTHENTICATED when caller is signed out', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({ data: { user: null }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await POST(createPostRequest(JSON.stringify({ jobId: mockJobId })));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
    });
  });

  it('names the missing API key instead of a generic adapter failure', async () => {
    const previousKey = process.env.ANTHROPIC_API_KEY;
    const previousModel = process.env.CLAUDE_MODEL;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.CLAUDE_MODEL;
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({
          data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
          error: null,
        }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    try {
      const response = await POST(createPostRequest(JSON.stringify({ jobId: mockJobId })));
      expect(response.status).toBe(503);
      const json = await response.json();
      expect(json.error.code).toBe('AI_NOT_CONFIGURED');
      expect(json.error.message).toContain('ANTHROPIC_API_KEY');
      expect(json.data).toBeUndefined();
    } finally {
      if (previousKey === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = previousKey;
      if (previousModel === undefined) delete process.env.CLAUDE_MODEL;
      else process.env.CLAUDE_MODEL = previousModel;
    }
  });
});
