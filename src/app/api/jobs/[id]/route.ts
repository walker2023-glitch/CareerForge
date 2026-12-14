import { NextRequest } from 'next/server';
import { getAuthorizedJob } from '../../../../lib/data/jobs';
import { handleGetJob } from '../../../../lib/jobs/private-job-handlers';

/**
 * GET /api/jobs/[id]
 *
 * Authenticated read of a job the caller may see: their private import,
 * a published employer listing, or a paused listing they saved.
 * Missing and inaccessible jobs both return 404.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return handleGetJob(id, { adapter: { getAuthorizedJob } });
}
