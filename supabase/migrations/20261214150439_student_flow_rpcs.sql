-- Student profile save and resume-version insert for the signed-in user.
-- Apply after 20261114091500_security_integrity_fixes.sql.
--
-- resume_versions INSERT stays revoked for authenticated. Suggestions are
-- written only through create_own_resume_version, which runs as the function
-- owner so it can insert, then forces user_id from auth.uid() and checks the
-- student role, job visibility, and fact snapshot.
--
-- Both functions live in public so the user-scoped Data API can call them.
-- Execute is revoked from PUBLIC and anon. They are not service-role clients.

begin;

create or replace function public.save_own_profile(
  p_expected_updated_at timestamptz,
  p_display_name text,
  p_field text,
  p_facts jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_updated timestamptz;
  v_display_name text := btrim(coalesce(p_display_name, ''));
  v_field text := nullif(btrim(coalesce(p_field, '')), '');
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if not public.has_role('student') then
    raise exception 'student role required' using errcode = '42501';
  end if;

  if length(v_display_name) < 1 or length(v_display_name) > 120 then
    raise exception 'invalid display name' using errcode = '22023';
  end if;

  if v_field is not null and length(v_field) > 160 then
    raise exception 'invalid field' using errcode = '22023';
  end if;

  if p_facts is null or jsonb_typeof(p_facts) <> 'array' or jsonb_array_length(p_facts) > 100 then
    raise exception 'invalid facts' using errcode = '22023';
  end if;

  if (
    select count(*) from jsonb_array_elements(p_facts)
  ) is distinct from (
    select count(distinct item->>'id') from jsonb_array_elements(p_facts) as fact_item(item)
  ) then
    raise exception 'duplicate fact id' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_facts) as fact_item(item)
    where jsonb_typeof(item) <> 'object'
      or coalesce(item->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(item->>'kind', '') not in ('skill', 'education', 'project', 'experience', 'interest')
      or length(btrim(coalesce(item->>'text', ''))) < 1
      or length(item->>'text') > 2000
      or length(coalesce(item->>'dates', '')) > 100
      or length(coalesce(item->>'org', '')) > 200
  ) then
    raise exception 'invalid facts' using errcode = '22023';
  end if;

  if (
    select coalesce(sum(length(btrim(coalesce(item->>'text', '')))), 0)
    from jsonb_array_elements(p_facts) as fact_item(item)
  ) > 30000 then
    raise exception 'facts too long' using errcode = '22023';
  end if;

  update public.profiles
    set display_name = v_display_name,
        field = v_field
    where id = v_uid
      and date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', p_expected_updated_at)
    returning updated_at into v_updated;

  if v_updated is null then
    if not exists (select 1 from public.profiles where id = v_uid) then
      raise exception 'profile not found' using errcode = 'P0002';
    end if;
    raise exception 'profile conflict' using errcode = '40001';
  end if;

  delete from public.student_facts where user_id = v_uid;

  insert into public.student_facts (id, user_id, kind, text, dates, org, created_at)
  select
    (fact_row.value->>'id')::uuid,
    v_uid,
    (fact_row.value->>'kind')::public.student_fact_kind,
    btrim(fact_row.value->>'text'),
    nullif(btrim(coalesce(fact_row.value->>'dates', '')), ''),
    nullif(btrim(coalesce(fact_row.value->>'org', '')), ''),
    pg_catalog.timezone('utc', pg_catalog.clock_timestamp()) + (fact_row.ordinality * interval '1 millisecond')
  from jsonb_array_elements(p_facts) with ordinality as fact_row(value, ordinality);

  return jsonb_build_object(
    'userId', v_uid,
    'displayName', v_display_name,
    'field', (select profile.field from public.profiles as profile where profile.id = v_uid),
    'facts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', fact.id,
        'kind', fact.kind,
        'text', fact.text,
        'dates', fact.dates,
        'org', fact.org
      ) order by fact.created_at)
      from public.student_facts as fact
      where fact.user_id = v_uid
    ), '[]'::jsonb),
    'updatedAt', v_updated
  );
end;
$$;

create or replace function public.create_own_resume_version(
  p_job_id uuid,
  p_generated_payload jsonb,
  p_edited_bullets jsonb,
  p_fact_snapshot jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.resume_versions;
  v_snapshot_ids uuid[];
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if not public.has_role('student') then
    raise exception 'student role required' using errcode = '42501';
  end if;

  if p_job_id is null or not public.can_read_job(p_job_id) then
    raise exception 'job not accessible' using errcode = 'P0002';
  end if;

  if p_generated_payload is null
     or jsonb_typeof(p_generated_payload) <> 'object'
     or jsonb_typeof(p_generated_payload->'generatedBullets') <> 'array'
     or jsonb_typeof(p_generated_payload->'match') <> 'object'
     or p_edited_bullets is null
     or jsonb_typeof(p_edited_bullets) <> 'array'
     or p_fact_snapshot is null
     or jsonb_typeof(p_fact_snapshot) <> 'array' then
    raise exception 'invalid resume payload' using errcode = '22023';
  end if;

  if octet_length(p_generated_payload::text) > 100000
     or octet_length(p_edited_bullets::text) > 50000
     or octet_length(p_fact_snapshot::text) > 100000
     or jsonb_array_length(p_edited_bullets) > 10
     or jsonb_array_length(p_generated_payload->'generatedBullets') > 10
     or jsonb_array_length(p_fact_snapshot) > 100 then
    raise exception 'resume payload too large' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_fact_snapshot) as snap_item(item)
    where jsonb_typeof(item) <> 'object'
      or coalesce(item->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists (
        select 1
        from public.student_facts as fact
        where fact.user_id = v_uid
          and fact.id = (item->>'id')::uuid
          and fact.kind::text = item->>'kind'
          and fact.text = item->>'text'
          and coalesce(fact.dates, '') = coalesce(nullif(item->>'dates', ''), '')
          and coalesce(fact.org, '') = coalesce(nullif(item->>'org', ''), '')
      )
  ) then
    raise exception 'fact snapshot does not match saved facts' using errcode = '22023';
  end if;

  select coalesce(array_agg((item->>'id')::uuid), array[]::uuid[])
    into v_snapshot_ids
  from jsonb_array_elements(p_fact_snapshot) as snap_item(item);

  if exists (
    select 1
    from jsonb_array_elements(p_generated_payload->'generatedBullets') as bullet_item(item)
    where jsonb_typeof(item) <> 'object'
      or length(btrim(coalesce(item->>'text', ''))) < 1
      or length(coalesce(item->>'text', '')) > 2000
      or length(btrim(coalesce(item->>'targetsRequirement', ''))) < 1
      or jsonb_typeof(item->'evidence') <> 'array'
      or jsonb_array_length(item->'evidence') < 1
      or exists (
        select 1
        from jsonb_array_elements_text(item->'evidence') as evidence_item(evidence_id)
        where evidence_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or evidence_id::uuid <> all (v_snapshot_ids)
      )
  ) then
    raise exception 'bullet evidence is not in the fact snapshot' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edited_bullets) as edited_item(item)
    where jsonb_typeof(item) <> 'object'
      or coalesce(item->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or item->>'text' is null
      or length(item->>'text') > 2000
  ) then
    raise exception 'invalid edited bullets' using errcode = '22023';
  end if;

  insert into public.resume_versions (
    user_id, job_id, generated_payload, edited_bullets, fact_snapshot
  ) values (
    v_uid, p_job_id, p_generated_payload, p_edited_bullets, p_fact_snapshot
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'user_id', v_row.user_id,
    'job_id', v_row.job_id,
    'generated_payload', v_row.generated_payload,
    'edited_bullets', v_row.edited_bullets,
    'fact_snapshot', v_row.fact_snapshot,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
end;
$$;

revoke all on function public.save_own_profile(timestamptz, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.create_own_resume_version(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_own_profile(timestamptz, text, text, jsonb) to authenticated;
grant execute on function public.create_own_resume_version(uuid, jsonb, jsonb, jsonb) to authenticated;

comment on function public.save_own_profile(timestamptz, text, text, jsonb) is
  'Atomically replaces the signed-in student profile and facts. user id comes from auth.uid().';
comment on function public.create_own_resume_version(uuid, jsonb, jsonb, jsonb) is
  'Inserts one resume version for auth.uid() after role, job, and fact-snapshot checks. Direct insert stays revoked.';

commit;
