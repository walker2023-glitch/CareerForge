import { NextRequest } from 'next/server';
import { createPrivateJobImport } from '../../../lib/data/jobs';
import { handleImportJob } from '../../../lib/jobs/private-job-handlers';

/**
 * POST /api/jobs
 *
 * Same private pasted-job import as POST /api/jobs/import. Kept so older
 * clients hit the adapter instead of a second insert path.
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleImportJob(request, { adapter: { createPrivateJobImport } });
}
