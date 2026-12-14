import type { JobPosting } from '../../contracts';
import { createSupabaseServerClient } from '../supabase/server';
import { JOB_COLUMNS, toJobPosting, type JobRow } from '../data/map-job';

export async function listPublishedJobs(): Promise<JobPosting[]> {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Authentication required');
  }

  const { data, error } = await supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .eq('status', 'published')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error('Unable to load jobs');
  }

  return (data as JobRow[]).map(toJobPosting);
}

export async function getPublishedJob(id: string): Promise<JobPosting | null> {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Authentication required');
  }

  const { data, error } = await supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .eq('id', id)
    .eq('status', 'published')
    .maybeSingle();

  if (error) {
    throw new Error('Unable to load job');
  }

  return data ? toJobPosting(data as JobRow) : null;
}
