import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, PATCH } from './route';
import { DataAccessError } from '../../../lib/data/errors';
import { getOwnProfile, saveOwnProfile } from '../../../lib/data/profile';
import type { StudentProfile } from '../../../contracts';

vi.mock('../../../lib/data/profile', () => ({
  getOwnProfile: vi.fn(),
  saveOwnProfile: vi.fn(),
}));

const profile: StudentProfile = {
  userId: '11111111-1111-4111-8111-111111111111',
  displayName: 'Maya Chen',
  field: 'Computer Science',
  facts: [{
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'project',
    text: 'Built a typed application tracker',
    dates: null,
    org: null,
  }],
  updatedAt: '2026-12-14T00:00:00.000Z',
};

function patchRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/profile', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('profile route', () => {
  it('returns 401 when nobody is signed in', async () => {
    vi.mocked(getOwnProfile).mockResolvedValueOnce(null);
    const response = await GET();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
    });
  });

  it('returns the signed-in profile', async () => {
    vi.mocked(getOwnProfile).mockResolvedValueOnce(profile);
    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: profile });
  });

  it('returns 409 when the profile changed before save', async () => {
    vi.mocked(saveOwnProfile).mockRejectedValueOnce(
      new DataAccessError('CONFLICT', 'Profile changed; reload before saving'),
    );
    const response = await PATCH(patchRequest({
      expectedUpdatedAt: profile.updatedAt,
      displayName: profile.displayName,
      field: profile.field,
      facts: profile.facts,
    }));
    expect(response.status).toBe(409);
    const json = await response.json();
    expect(json.error.code).toBe('CONFLICT');
  });

  it('saves caller-owned facts and returns the profile', async () => {
    vi.mocked(saveOwnProfile).mockResolvedValueOnce(profile);
    const response = await PATCH(patchRequest({
      expectedUpdatedAt: '2026-12-14T00:00:00.000Z',
      displayName: 'Maya Chen',
      field: 'Computer Science',
      facts: profile.facts,
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: profile });
    expect(saveOwnProfile).toHaveBeenCalledWith(expect.objectContaining({
      displayName: 'Maya Chen',
      facts: profile.facts,
    }));
  });
});
