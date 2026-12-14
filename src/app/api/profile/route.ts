import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { StudentProfileSchema } from '../../../contracts';
import { DataAccessError } from '../../../lib/data/errors';
import { getOwnProfile, saveOwnProfile } from '../../../lib/data/profile';
import { readBoundedBody } from '../../../lib/jobs/read-bounded-body';

const PROFILE_BODY_BYTES = 400_000;

const ProfileUpdateSchema = z.object({
  expectedUpdatedAt: z.string().datetime(),
  displayName: z.string().trim().min(1).max(120),
  field: z.string().trim().max(160).nullable(),
  facts: z.array(
    z.object({
      id: z.string().uuid(),
      kind: z.enum(['skill', 'education', 'project', 'experience', 'interest']),
      text: z.string().trim().min(1).max(2000),
      dates: z.string().trim().max(100).nullable(),
      org: z.string().trim().max(200).nullable(),
    }),
  ).max(100),
});

function errorResponse(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

function fromDataError(error: DataAccessError): NextResponse {
  if (error.code === 'UNAUTHENTICATED') return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
  if (error.code === 'FORBIDDEN') return errorResponse(403, 'FORBIDDEN', error.message);
  if (error.code === 'NOT_FOUND') return errorResponse(404, 'NOT_FOUND', error.message);
  if (error.code === 'CONFLICT') return errorResponse(409, 'CONFLICT', error.message);
  if (error.code === 'INVALID') return errorResponse(400, 'INVALID_INPUT', error.message);
  return errorResponse(503, 'SERVICE_UNAVAILABLE', error.message);
}

export async function GET() {
  try {
    const profile = await getOwnProfile();
    if (!profile) return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
    return NextResponse.json({ data: StudentProfileSchema.parse(profile) });
  } catch (error: unknown) {
    if (error instanceof DataAccessError) return fromDataError(error);
    return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Unable to load profile');
  }
}

export async function PATCH(request: NextRequest) {
  const bodyResult = await readBoundedBody(request, PROFILE_BODY_BYTES);
  if (!bodyResult.ok) {
    return errorResponse(bodyResult.status, bodyResult.code, bodyResult.message);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse(400, 'INVALID_INPUT', 'Request body must be valid JSON');
  }

  const parsed = ProfileUpdateSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse(400, 'INVALID_INPUT', 'Invalid profile data');
  }

  try {
    const saved = await saveOwnProfile({
      expectedUpdatedAt: parsed.data.expectedUpdatedAt,
      displayName: parsed.data.displayName,
      field: parsed.data.field,
      facts: parsed.data.facts,
    });
    return NextResponse.json({ data: saved });
  } catch (error: unknown) {
    if (error instanceof DataAccessError) return fromDataError(error);
    return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Unable to save profile');
  }
}
