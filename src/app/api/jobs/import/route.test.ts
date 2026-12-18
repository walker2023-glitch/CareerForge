import { describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { NextRequest } from 'next/server';
import { MAX_RAW_BODY_BYTES } from '../../../../lib/jobs/read-bounded-body';
import { DataAccessError } from '../../../../lib/data/errors';
import { createPrivateJobImport } from '../../../../lib/data/jobs';
import type { JobPosting } from '../../../../contracts';

vi.mock('../../../../lib/data/jobs', () => ({
  createPrivateJobImport: vi.fn(),
  getAuthorizedJob: vi.fn(),
}));

// Mock Supabase server client so route tests can simulate both signed-out and signed-in states
vi.mock('../../../../lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn(),
}));

import { createSupabaseServerClient } from '../../../../lib/supabase/server';

function createPostRequest(
  body: string | Uint8Array,
  headers: Record<string, string> = {},
): NextRequest {
  const reqInit = {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    duplex: 'half',
    body,
  };

  return new NextRequest(
    'http://localhost:3000/api/jobs/import',
    reqInit as unknown as ConstructorParameters<typeof NextRequest>[1],
  );
}

const validPayload = JSON.stringify({
  title: 'Junior Web Developer',
  company: 'North Star Labs',
  description: 'Build accessible interfaces.',
  location: 'Rexburg, ID',
  jobType: 'full_time',
  workMode: 'on_site',
  sourceUrl: 'https://example.com/jobs/001',
  deadline: '2026-12-01',
});

describe('POST /api/jobs/import - inert route handler', () => {
  it('returns 401 UNAUTHENTICATED when caller is signed out', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({ data: { user: null }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const request = createPostRequest(validPayload);
    const response = await POST(request);

    expect(response.status).toBe(401);
    const json = await response.json();
    expect(json).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
    });
  });

  it('returns 413 PAYLOAD_TOO_LARGE when Content-Length exceeds raw byte limit', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({
          data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
          error: null,
        }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const request = createPostRequest(validPayload, {
      'content-length': String(MAX_RAW_BODY_BYTES + 1),
    });

    const response = await POST(request);
    expect(response.status).toBe(413);
    const json = await response.json();
    expect(json.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns 400 INVALID_INPUT for empty request body', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({
          data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
          error: null,
        }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const request = createPostRequest('   ');
    const response = await POST(request);
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error.code).toBe('INVALID_INPUT');
    expect(json.error.message).toContain('empty');
  });

  it('returns 400 INVALID_INPUT for malformed JSON body', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({
          data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
          error: null,
        }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const request = createPostRequest('{ broken json');
    const response = await POST(request);
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error.code).toBe('INVALID_INPUT');
    expect(json.error.message).toContain('valid JSON');
  });

  it('returns 400 INVALID_INPUT for schema violation (missing title)', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({
          data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
          error: null,
        }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const invalid = JSON.stringify({
      company: 'North Star Labs',
      description: 'Build accessible interfaces.',
    });

    const request = createPostRequest(invalid);
    const response = await POST(request);
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error.code).toBe('INVALID_INPUT');
  });

  it('returns the posting persisted by the user-scoped adapter', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({
          data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
          error: null,
        }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const posting = {
      title: 'Junior Web Developer',
      company: 'North Star Labs',
      description: 'Build accessible interfaces.',
      location: 'Rexburg, ID',
      jobType: 'full_time',
      workMode: 'on_site',
      sourceUrl: 'https://example.com/jobs/001',
      deadline: '2026-12-01',
      id: '22222222-2222-4222-8222-222222222222',
      source: 'pasted',
      providerName: null,
      externalId: null,
      createdByUserId: '11111111-1111-4111-8111-111111111111',
      employerId: null,
      status: 'private',
      retrievedAt: null,
      deadlineVerified: false,
      createdAt: '2026-11-14T00:00:00.000Z',
      updatedAt: '2026-11-14T00:00:00.000Z',
    } as JobPosting;
    vi.mocked(createPrivateJobImport).mockResolvedValueOnce(posting);

    const response = await POST(createPostRequest(validPayload));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: posting });
    expect(createPrivateJobImport).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Junior Web Developer',
      sourceUrl: 'https://example.com/jobs/001',
    }));
  });

  it('hides database errors from the client', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({
          data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
          error: null,
        }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);
    vi.mocked(createPrivateJobImport).mockRejectedValueOnce(
      new DataAccessError('UNAVAILABLE', 'secret constraint detail'),
    );

    const response = await POST(createPostRequest(validPayload));
    expect(response.status).toBe(503);
    const json = await response.json();
    expect(json.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(json.error.message).toBe('Unable to import job');
    expect(JSON.stringify(json)).not.toContain('secret');
    expect(json.data).toBeUndefined();
  });
});
