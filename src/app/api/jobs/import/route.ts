import { NextRequest } from 'next/server';
import { createPrivateJobImport } from '../../../../lib/data/jobs';
import { handleImportJob } from '../../../../lib/jobs/private-job-handlers';

/**
 * POST /api/jobs/import
 *
 * Authenticated private pasted-job import. Ownership, source, status, and
 * deadline verification are assigned by the user-scoped adapter under RLS.
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleImportJob(request, { adapter: { createPrivateJobImport } });
}
