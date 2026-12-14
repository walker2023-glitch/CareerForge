import { describe, expect, it, vi } from 'vitest';
import { GET, PATCH } from './route';
import { NextRequest } from 'next/server';
import { exampleResumeSuggestion } from '../../../../data/examples';
import { getOwnResumeVersion, updateOwnResumeEditedBullets } from '../../../../lib/data/resume';

vi.mock('../../../../lib/data/resume', () => ({
  getOwnResumeVersion: vi.fn(),
  updateOwnResumeEditedBullets: vi.fn(),
}));

vi.mock('../../../../lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn(),
}));

import { createSupabaseServerClient } from '../../../../lib/supabase/server';

const mockResumeId = '55555555-5555-4555-8555-555555555555';

function signedInClient() {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValueOnce({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      }),
    },
  } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>;
}

describe('GET/PATCH /api/resume/[id]', () => {
  it('GET returns 401 UNAUTHENTICATED when caller is signed out', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValueOnce({ data: { user: null }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(new NextRequest(`http://localhost:3000/api/resume/${mockResumeId}`), {
      params: Promise.resolve({ id: mockResumeId }),
    });
    expect(response.status).toBe(401);
  });

  it('GET returns 404 when the caller has no such resume', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce(signedInClient());
    vi.mocked(getOwnResumeVersion).mockResolvedValueOnce(null);

    const response = await GET(new NextRequest(`http://localhost:3000/api/resume/${mockResumeId}`), {
      params: Promise.resolve({ id: mockResumeId }),
    });
    expect(response.status).toBe(404);
  });

  it('PATCH returns the updated resume from the adapter', async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValueOnce(signedInClient());
    const updated = {
      ...exampleResumeSuggestion,
      editedBullets: [{ id: exampleResumeSuggestion.editedBullets[0]!.id, text: 'Student wording' }],
    };
    vi.mocked(updateOwnResumeEditedBullets).mockResolvedValueOnce(updated);

    const request = new NextRequest(`http://localhost:3000/api/resume/${mockResumeId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      duplex: 'half',
      body: JSON.stringify({ editedBullets: updated.editedBullets }),
    } as unknown as ConstructorParameters<typeof NextRequest>[1]);

    const response = await PATCH(request, {
      params: Promise.resolve({ id: mockResumeId }),
    });
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.data.editedBullets[0].text).toBe('Student wording');
  });
});
