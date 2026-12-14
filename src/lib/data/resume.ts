import {
  ResumeVersionSchema,
  type JobPosting,
  type ResumeVersion,
  type StudentFact,
} from '../../contracts';
import { createSupabaseServerClient } from '../supabase/server';
import { DataAccessError, mapPostgrestError } from './errors';
import { getAuthorizedJob } from './jobs';
import { getStudentFacts } from './profile';

type ResumeRow = {
  id: string;
  user_id: string;
  job_id: string | null;
  generated_payload: {
    generatedBullets?: ResumeVersion['generatedBullets'];
    match?: ResumeVersion['match'];
  };
  edited_bullets: ResumeVersion['editedBullets'];
  fact_snapshot: StudentFact[];
  created_at: string;
  updated_at: string;
};

function toResumeVersion(row: ResumeRow): ResumeVersion {
  return ResumeVersionSchema.parse({
    id: row.id,
    userId: row.user_id,
    jobId: row.job_id,
    generatedBullets: row.generated_payload?.generatedBullets ?? [],
    editedBullets: row.edited_bullets ?? [],
    match: row.generated_payload?.match,
    factSnapshot: (row.fact_snapshot ?? []).map(fact => ({
      ...fact,
      dates: fact.dates ?? null,
      org: fact.org ?? null,
    })),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  });
}

export { getAuthorizedJob, getStudentFacts };

export async function createResumeVersion(input: {
  jobId: string;
  generatedPayload: {
    generatedBullets: ResumeVersion['generatedBullets'];
    match: ResumeVersion['match'];
  };
  editedBullets: ResumeVersion['editedBullets'];
  factSnapshot: StudentFact[];
}): Promise<ResumeVersion> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new DataAccessError('UNAUTHENTICATED', 'Authentication required');
  }

  const { data, error } = await supabase.rpc('create_own_resume_version', {
    p_job_id: input.jobId,
    p_generated_payload: input.generatedPayload,
    p_edited_bullets: input.editedBullets,
    p_fact_snapshot: input.factSnapshot,
  });

  if (error || data == null) {
    throw mapPostgrestError(error ?? {}, 'Unable to save resume suggestions');
  }

  try {
    return toResumeVersion(data as ResumeRow);
  } catch {
    throw new DataAccessError('UNAVAILABLE', 'Server returned malformed resume data');
  }
}

export async function getOwnResumeVersion(id: string): Promise<ResumeVersion | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new DataAccessError('UNAUTHENTICATED', 'Authentication required');
  }

  const { data, error } = await supabase
    .from('resume_versions')
    .select('id, user_id, job_id, generated_payload, edited_bullets, fact_snapshot, created_at, updated_at')
    .eq('id', id)
    .maybeSingle();

  if (error) throw mapPostgrestError(error, 'Unable to load resume version');
  if (!data) return null;

  try {
    return toResumeVersion(data as ResumeRow);
  } catch {
    throw new DataAccessError('UNAVAILABLE', 'Server returned malformed resume data');
  }
}

export async function updateOwnResumeEditedBullets(
  id: string,
  editedBullets: ResumeVersion['editedBullets'],
): Promise<ResumeVersion | null> {
  const existing = await getOwnResumeVersion(id);
  if (!existing) return null;

  const allowed = new Set(existing.generatedBullets.map(bullet => bullet.id));
  if (editedBullets.some(bullet => !allowed.has(bullet.id))) {
    throw new DataAccessError('INVALID', 'Edits can only change text for the generated bullets');
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('resume_versions')
    .update({ edited_bullets: editedBullets })
    .eq('id', id)
    .select('id, user_id, job_id, generated_payload, edited_bullets, fact_snapshot, created_at, updated_at')
    .maybeSingle();

  if (error) throw mapPostgrestError(error, 'Unable to update resume version');
  if (!data) return null;

  const updated = toResumeVersion(data as ResumeRow);
  if (JSON.stringify(updated.generatedBullets) !== JSON.stringify(existing.generatedBullets)) {
    throw new DataAccessError('UNAVAILABLE', 'Generated resume text cannot be changed');
  }
  if (JSON.stringify(updated.factSnapshot) !== JSON.stringify(existing.factSnapshot)) {
    throw new DataAccessError('UNAVAILABLE', 'The fact snapshot cannot be changed');
  }
  return updated;
}
