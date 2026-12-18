import { StudentProfileSchema, type StudentFact, type StudentProfile } from '../../contracts';
import { createSupabaseServerClient } from '../supabase/server';
import { DataAccessError, mapPostgrestError } from './errors';

type ProfileRow = {
  id: string;
  display_name: string | null;
  field: string | null;
  updated_at: string;
};

type FactRow = {
  id: string;
  kind: StudentFact['kind'];
  text: string;
  dates: string | null;
  org: string | null;
};

function toProfile(profile: ProfileRow, facts: FactRow[]): StudentProfile {
  return StudentProfileSchema.parse({
    userId: profile.id,
    displayName: profile.display_name?.trim() || 'Student',
    field: profile.field,
    facts: facts.map(fact => ({
      id: fact.id,
      kind: fact.kind,
      text: fact.text,
      dates: fact.dates ?? null,
      org: fact.org ?? null,
    })),
    updatedAt: new Date(profile.updated_at).toISOString(),
  });
}

export async function getOwnProfile(): Promise<StudentProfile | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: profile, error: profileError }, { data: facts, error: factsError }] = await Promise.all([
    supabase.from('profiles').select('id, display_name, field, updated_at').eq('id', user.id).maybeSingle(),
    supabase.from('student_facts').select('id, kind, text, dates, org').eq('user_id', user.id).order('created_at'),
  ]);

  if (profileError) throw mapPostgrestError(profileError, 'Unable to load profile');
  if (factsError) throw mapPostgrestError(factsError, 'Unable to load profile');
  if (!profile) throw new DataAccessError('NOT_FOUND', 'Profile not found');

  return toProfile(profile as ProfileRow, (facts ?? []) as FactRow[]);
}

export async function getStudentFacts(userId: string): Promise<StudentFact[]> {
  const profile = await getOwnProfile();
  if (!profile) {
    throw new DataAccessError('UNAUTHENTICATED', 'Authentication required');
  }
  if (profile.userId !== userId) {
    return [];
  }
  return profile.facts;
}

export type ProfileSaveInput = {
  expectedUpdatedAt: string;
  displayName: string;
  field: string | null;
  facts: StudentFact[];
};

export async function saveOwnProfile(input: ProfileSaveInput): Promise<StudentProfile> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new DataAccessError('UNAUTHENTICATED', 'Authentication required');
  }

  const { data, error } = await supabase.rpc('save_own_profile', {
    p_expected_updated_at: input.expectedUpdatedAt,
    p_display_name: input.displayName,
    p_field: input.field,
    p_facts: input.facts,
  });

  if (error || data == null) {
    throw mapPostgrestError(error ?? {}, 'Unable to save profile');
  }

  const record = data as {
    userId?: string;
    displayName?: string;
    field?: string | null;
    facts?: FactRow[];
    updatedAt?: string;
  };

  return StudentProfileSchema.parse({
    userId: record.userId,
    displayName: record.displayName?.trim() || 'Student',
    field: record.field ?? null,
    facts: (record.facts ?? []).map(fact => ({
      id: fact.id,
      kind: fact.kind,
      text: fact.text,
      dates: fact.dates ?? null,
      org: fact.org ?? null,
    })),
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : new Date().toISOString(),
  });
}
