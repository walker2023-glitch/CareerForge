import { NextRequest } from 'next/server';
import { createAnthropicModelCaller } from '../../../../lib/claude/anthropic';
import { handleSuggestResume } from '../../../../lib/claude/resume-handlers';
import { createResumeVersion } from '../../../../lib/data/resume';
import { getAuthorizedJob } from '../../../../lib/data/jobs';
import { getStudentFacts } from '../../../../lib/data/profile';

/**
 * POST /api/resume/suggest
 *
 * Loads the caller's facts and an authorized job, asks Claude on the server,
 * checks citations and verbatim numbers, then stores the version.
 * Missing ANTHROPIC_API_KEY or CLAUDE_MODEL returns AI_NOT_CONFIGURED and
 * does not call Anthropic.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  const response = await handleSuggestResume(request, {
    apiKey: process.env.ANTHROPIC_API_KEY ?? '',
    modelCaller: createAnthropicModelCaller() ?? undefined,
    adapter: { getAuthorizedJob, getStudentFacts, createResumeVersion },
  });
  console.info(`[resume.suggest] id=${requestId} status=${response.status} ms=${Date.now() - started}`);
  return response;
}
