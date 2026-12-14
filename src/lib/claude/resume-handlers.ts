import { z } from 'zod';
import {
  ResumeVersionSchema,
  type ResumeVersion,
  type JobPosting,
  type StudentFact,
} from '../../contracts';
import { DataAccessError } from '../data/errors';
import { readBoundedBody, MAX_RAW_BODY_BYTES } from '../jobs/read-bounded-body';
import { consumeResumeSuggestion } from './resume-rate-limit';
import { generateResumeSuggestions, type ModelCaller } from './resume-suggest';

/**
 * Interface for Keyan's upcoming user-scoped résumé adapters in `src/lib/data/`.
 *
 * Per AGENTS.md:
 * - `src/lib/data/**` is Keyan-owned; Dallas owns `src/app/api/resume/**` and `src/lib/claude/**`.
 * - Routes authenticate the caller, then delegate persistence under RLS.
 * - Generated payload / fact snapshot are immutable after insert; PATCH only updates editedBullets.
 */
export interface ResumeDataAdapter {
  getAuthorizedJob(id: string): Promise<JobPosting | null>;
  getStudentFacts(userId: string): Promise<StudentFact[]>;
  createResumeVersion(input: {
    jobId: string;
    generatedPayload: {
      generatedBullets: ResumeVersion['generatedBullets'];
      match: ResumeVersion['match'];
    };
    editedBullets: ResumeVersion['editedBullets'];
    factSnapshot: StudentFact[];
  }): Promise<ResumeVersion>;
  getOwnResumeVersion(id: string): Promise<ResumeVersion | null>;
  updateOwnResumeEditedBullets(
    id: string,
    editedBullets: ResumeVersion['editedBullets'],
  ): Promise<ResumeVersion | null>;
}

export interface AuthenticatedUser {
  id: string;
  email?: string;
}

export type GetUserFn = () => Promise<AuthenticatedUser | null>;

export interface ResumeHandlerDependencies {
  getUser?: GetUserFn;
  adapter?: Partial<ResumeDataAdapter>;
  modelCaller?: ModelCaller;
  apiKey?: string;
}

const SuggestBodySchema = z.object({
  jobId: z.string().uuid(),
});

const PatchBodySchema = z.object({
  editedBullets: z
    .array(
      z.object({
        id: z.string().uuid(),
        text: z.string().max(2000),
      }),
    )
    .max(10),
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function successResponse<T>(data: T, status: number = 200): Response {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mapDataError(error: unknown, fallback: string): Response {
  if (error instanceof DataAccessError) {
    if (error.code === 'UNAUTHENTICATED') {
      return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
    }
    if (error.code === 'FORBIDDEN') return errorResponse(403, 'FORBIDDEN', error.message);
    if (error.code === 'NOT_FOUND') return errorResponse(404, 'NOT_FOUND', 'Job not found');
    if (error.code === 'CONFLICT') return errorResponse(409, 'CONFLICT', error.message);
    if (error.code === 'INVALID') return errorResponse(400, 'INVALID_INPUT', error.message);
  }
  return errorResponse(503, 'SERVICE_UNAVAILABLE', fallback);
}

async function requireUser(deps: ResumeHandlerDependencies): Promise<AuthenticatedUser | Response> {
  if (deps.getUser) {
    const user = await deps.getUser();
    if (!user) {
      return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
    }
    return user;
  }

  try {
    const { createSupabaseServerClient } = await import('../supabase/server');
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
    }
    return { id: user.id, email: user.email ?? undefined };
  } catch {
    return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
  }
}

/**
 * Handles `POST /api/resume/suggest`.
 *
 * Loads an authorized job and the caller's facts, calls the model, checks
 * grounding, and persists the version. Missing Anthropic configuration returns
 * AI_NOT_CONFIGURED. A missing adapter still fails closed with 503.
 */
export async function handleSuggestResume(
  request: Request,
  deps: ResumeHandlerDependencies = {},
): Promise<Response> {
  const auth = await requireUser(deps);
  if (auth instanceof Response) return auth;

  const bodyResult = await readBoundedBody(request, MAX_RAW_BODY_BYTES);
  if (!bodyResult.ok) {
    return errorResponse(bodyResult.status, bodyResult.code, bodyResult.message);
  }

  const rawText = bodyResult.text.trim();
  if (!rawText) {
    return errorResponse(400, 'INVALID_INPUT', 'Request body is empty');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return errorResponse(400, 'INVALID_INPUT', 'Request body must be valid JSON');
  }

  const body = SuggestBodySchema.safeParse(parsedJson);
  if (!body.success) {
    const firstIssue = body.error.issues[0];
    const message = firstIssue
      ? `${firstIssue.path.join('.') || 'field'}: ${firstIssue.message}`
      : 'Invalid suggest request';
    return errorResponse(400, 'INVALID_INPUT', message);
  }

  const apiKey = (deps.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();
  if (!apiKey && !deps.modelCaller) {
    return errorResponse(
      503,
      'AI_NOT_CONFIGURED',
      'Resume suggestions are unavailable because ANTHROPIC_API_KEY is not set on the server. Nothing was sent to Anthropic.',
    );
  }

  const adapter = deps.adapter;
  if (!adapter?.getAuthorizedJob || !adapter?.getStudentFacts || !adapter?.createResumeVersion) {
    return errorResponse(
      503,
      'SERVICE_UNAVAILABLE',
      'Resume persistence adapter is not available. Waiting for Keyan data adapter.',
    );
  }

  if (!deps.modelCaller) {
    return errorResponse(
      503,
      'AI_NOT_CONFIGURED',
      'Resume suggestions are unavailable because CLAUDE_MODEL is not set on the server. Nothing was sent to Anthropic.',
    );
  }

  const jobId = body.data.jobId;
  let job: JobPosting | null;
  let facts: StudentFact[];
  try {
    job = await adapter.getAuthorizedJob(jobId);
    if (!job) {
      return errorResponse(404, 'NOT_FOUND', 'Job not found');
    }
    facts = await adapter.getStudentFacts(auth.id);
  } catch (error: unknown) {
    return mapDataError(error, 'Unable to load the job or your saved facts');
  }

  if (facts.length === 0) {
    return errorResponse(
      400,
      'INVALID_INPUT',
      'Add at least one experience fact on your profile before generating suggestions.',
    );
  }

  const allowed = consumeResumeSuggestion(auth.id);
  if (!allowed.ok) {
    return errorResponse(
      429,
      'RATE_LIMITED',
      'Resume suggestion limit reached (10 per hour on this server). Try again later.',
    );
  }

  const generated = await generateResumeSuggestions({
    userId: auth.id,
    job,
    facts,
    modelCaller: deps.modelCaller,
  });
  if (!generated.ok) {
    const status = generated.code === 'INVALID_INPUT' ? 400 : 502;
    return errorResponse(status, generated.code, generated.message);
  }

  try {
    const saved = await adapter.createResumeVersion({
      jobId: job.id,
      generatedPayload: {
        generatedBullets: generated.version.generatedBullets,
        match: generated.version.match,
      },
      editedBullets: generated.version.editedBullets,
      factSnapshot: generated.version.factSnapshot,
    });
    const validated = ResumeVersionSchema.safeParse(saved);
    if (!validated.success) {
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Server returned malformed resume data');
    }
    return successResponse(validated.data, 200);
  } catch (error: unknown) {
    return mapDataError(error, 'Unable to save resume suggestions');
  }
}

/**
 * Handles `GET /api/resume/[id]`.
 *
 * Fail-closed without Keyan's getOwnResumeVersion adapter.
 */
export async function handleGetResume(
  id: string,
  deps: ResumeHandlerDependencies = {},
): Promise<Response> {
  const auth = await requireUser(deps);
  if (auth instanceof Response) return auth;

  if (!id || !UUID_REGEX.test(id)) {
    return errorResponse(404, 'NOT_FOUND', 'Resume version not found');
  }

  const getFn = deps.adapter?.getOwnResumeVersion;
  if (!getFn) {
    return errorResponse(
      503,
      'SERVICE_UNAVAILABLE',
      'Resume read adapter is not available. Waiting for Keyan data adapter.',
    );
  }

  try {
    const version = await getFn(id);
    if (!version) {
      return errorResponse(404, 'NOT_FOUND', 'Resume version not found');
    }

    const validated = ResumeVersionSchema.safeParse(version);
    if (!validated.success) {
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Server returned malformed resume data');
    }

    return successResponse(validated.data, 200);
  } catch (error: unknown) {
    return mapDataError(error, 'Unable to load resume version');
  }
}

/**
 * Handles `PATCH /api/resume/[id]`.
 *
 * Validates `{ editedBullets }` then fails closed without Keyan's update adapter.
 * Generated bullets / factSnapshot remain immutable through this endpoint.
 */
export async function handlePatchResume(
  id: string,
  request: Request,
  deps: ResumeHandlerDependencies = {},
): Promise<Response> {
  const auth = await requireUser(deps);
  if (auth instanceof Response) return auth;

  if (!id || !UUID_REGEX.test(id)) {
    return errorResponse(404, 'NOT_FOUND', 'Resume version not found');
  }

  const bodyResult = await readBoundedBody(request, MAX_RAW_BODY_BYTES);
  if (!bodyResult.ok) {
    return errorResponse(bodyResult.status, bodyResult.code, bodyResult.message);
  }

  const rawText = bodyResult.text.trim();
  if (!rawText) {
    return errorResponse(400, 'INVALID_INPUT', 'Request body is empty');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return errorResponse(400, 'INVALID_INPUT', 'Request body must be valid JSON');
  }

  const body = PatchBodySchema.safeParse(parsedJson);
  if (!body.success) {
    const firstIssue = body.error.issues[0];
    const message = firstIssue
      ? `${firstIssue.path.join('.') || 'field'}: ${firstIssue.message}`
      : 'Invalid edited bullets';
    return errorResponse(400, 'INVALID_INPUT', message);
  }

  const updateFn = deps.adapter?.updateOwnResumeEditedBullets;
  if (!updateFn) {
    return errorResponse(
      503,
      'SERVICE_UNAVAILABLE',
      'Resume edit adapter is not available. Waiting for Keyan data adapter.',
    );
  }

  try {
    const updated = await updateFn(id, body.data.editedBullets);
    if (!updated) {
      return errorResponse(404, 'NOT_FOUND', 'Resume version not found');
    }

    const validated = ResumeVersionSchema.safeParse(updated);
    if (!validated.success) {
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Server returned malformed resume data');
    }

    return successResponse(validated.data, 200);
  } catch (error: unknown) {
    return mapDataError(error, 'Unable to update resume version');
  }
}
