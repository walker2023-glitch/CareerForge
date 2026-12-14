import type { JobDraft, JobPosting } from '../../contracts';
import { createSupabaseServerClient } from '../supabase/server';
import { DataAccessError, mapPostgrestError } from './errors';
import { JOB_COLUMNS, toJobPosting, type JobRow } from './map-job';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Persists a pasted job for the signed-in user.
 * Source, owner, status, employer, and deadline verification are server-assigned.
 */
export async function createPrivateJobImport(draft: JobDraft): Promise<JobPosting> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new DataAccessError('UNAUTHENTICATED', 'Authentication required');
  }

  const { data, error } = await supabase
    .from('jobs')
    .insert({
      title: draft.title,
      company: draft.company,
      description: draft.description,
      location: draft.location,
      job_type: draft.jobType,
      work_mode: draft.workMode,
      source: 'pasted',
      provider_name: null,
      external_id: null,
      source_url: draft.sourceUrl,
      created_by_user_id: user.id,
      employer_id: null,
      status: 'private',
      retrieved_at: null,
      deadline: draft.deadline,
      deadline_verified: false,
      verification_status: 'unverified',
    })
    .select(JOB_COLUMNS)
    .single();

  if (error || !data) {
    throw mapPostgrestError(error ?? {}, 'Unable to import job');
  }

  return toJobPosting(data as JobRow);
}

/**
 * Returns a job the caller may read under RLS, or null when it is missing
 * or not visible. Hidden listings are withheld from everyone except the creator.
 */
export async function getAuthorizedJob(id: string): Promise<JobPosting | null> {
  if (!UUID_REGEX.test(id)) return null;

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new DataAccessError('UNAUTHENTICATED', 'Authentication required');
  }

  const { data, error } = await supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw mapPostgrestError(error, 'Unable to load job');
  }
  if (!data) return null;

  const row = data as JobRow;
  if (row.status === 'hidden' && row.created_by_user_id !== user.id) {
    return null;
  }

  return toJobPosting(row);
}
