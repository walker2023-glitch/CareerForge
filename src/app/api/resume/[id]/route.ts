import { NextRequest } from 'next/server';
import { handleGetResume, handlePatchResume } from '../../../../lib/claude/resume-handlers';
import { getOwnResumeVersion, updateOwnResumeEditedBullets } from '../../../../lib/data/resume';

/**
 * GET /api/resume/[id]
 *
 * Authenticated read of the caller's resume version.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return handleGetResume(id, { adapter: { getOwnResumeVersion } });
}

/**
 * PATCH /api/resume/[id]
 *
 * Persists student-authored bullet text. Generated bullets and the fact
 * snapshot stay immutable.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return handlePatchResume(id, request, { adapter: { updateOwnResumeEditedBullets } });
}
