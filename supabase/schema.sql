-- ============================================================================
-- ClassPoll — Multi-Classroom Isolated-Table Architecture (Supabase PostgreSQL)
-- Paste into: Supabase Dashboard -> SQL Editor -> New query -> Run
--
-- Architecture:
--   GLOBAL REGISTRY TABLES:
--     - public.classrooms        (classroom metadata, approval status, join_token, table_prefix)
--     - public.auth_directory    (maps reg_no / alias -> classroom_id + user_id for fast login)
--     - public.sessions          (30-day HttpOnly session token hashes)
--
--   DEDICATED PHYSICAL TABLES PER CLASSROOM (auto-created on approval!):
--     For AIML 2025-2029:
--       - public.aiml_2025_2029_students
--       - public.aiml_2025_2029_polls
--       - public.aiml_2025_2029_poll_options
--       - public.aiml_2025_2029_poll_responses
--
--     When SURYA V M (BAM057) approves a new classroom (e.g. CSE 2025-2029 A),
--     the Worker automatically calls provision_classroom_tables('cse_2025_2029_a')
--     and creates its own 4 completely separate tables + reloads PostgREST!
--     One classroom can NEVER read or overwrite another classroom's tables.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. DROP PREVIOUS TABLES & FUNCTIONS (clean rebuild)
-- ----------------------------------------------------------------------------

drop function if exists public.submit_poll_response(text, text, text[]);
drop function if exists public.submit_classroom_poll_response(text, text, text, text[]);
drop function if exists public.provision_classroom_tables(text);

drop table if exists public.aiml_2025_2029_poll_responses cascade;
drop table if exists public.aiml_2025_2029_poll_options cascade;
drop table if exists public.aiml_2025_2029_polls cascade;
drop table if exists public.aiml_2025_2029_students cascade;

drop table if exists public.poll_responses cascade;
drop table if exists public.poll_options cascade;
drop table if exists public.polls cascade;
drop table if exists public.sessions cascade;
drop table if exists public.auth_directory cascade;
drop table if exists public.class_users cascade;
drop table if exists public.classrooms cascade;

-- ----------------------------------------------------------------------------
-- 2. GLOBAL REGISTRY TABLES
-- ----------------------------------------------------------------------------

create table public.classrooms (
  id text primary key,
  name text not null,
  section text not null default '',
  code text not null unique,
  join_token text not null unique,
  table_prefix text not null unique check (table_prefix ~ '^[a-z][a-z0-9_]{2,34}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by_name text not null default '',
  requested_by_reg_no text not null default '',
  pending_admin_password_hash text,
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_classrooms_status on public.classrooms (status);
create index idx_classrooms_join_token on public.classrooms (join_token);

create table public.auth_directory (
  login_id text primary key,
  classroom_id text not null references public.classrooms(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now()
);

create index idx_auth_directory_classroom_user on public.auth_directory (classroom_id, user_id);

create table public.sessions (
  token_hash text primary key,
  classroom_id text not null references public.classrooms(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index idx_sessions_user on public.sessions (classroom_id, user_id);
create index idx_sessions_expires_at on public.sessions (expires_at);

alter table public.classrooms enable row level security;
alter table public.auth_directory enable row level security;
alter table public.sessions enable row level security;

revoke all on table public.classrooms from anon, authenticated;
revoke all on table public.auth_directory from anon, authenticated;
revoke all on table public.sessions from anon, authenticated;

grant all on table public.classrooms to service_role;
grant all on table public.auth_directory to service_role;
grant all on table public.sessions to service_role;

-- ----------------------------------------------------------------------------
-- 3. RPC: PROVISION SEPARATE PHYSICAL TABLES FOR A CLASSROOM
-- ----------------------------------------------------------------------------

create function public.provision_classroom_tables(p_prefix text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_students text;
  v_polls text;
  v_options text;
  v_responses text;
begin
  if p_prefix is null or p_prefix !~ '^[a-z][a-z0-9_]{2,34}$' then
    return jsonb_build_object('ok', false, 'error', 'Invalid classroom table prefix.');
  end if;

  v_students  := p_prefix || '_students';
  v_polls     := p_prefix || '_polls';
  v_options   := p_prefix || '_poll_options';
  v_responses := p_prefix || '_poll_responses';

  execute format($sql$
    create table if not exists public.%I (
      id text primary key,
      reg_no text not null unique,
      aliases text[] not null default '{}',
      name text not null,
      role text not null default 'student' check (role in ('student', 'admin')),
      is_super_admin boolean not null default false,
      in_roster boolean not null default true,
      active boolean not null default true,
      password_hash text,
      must_change_password boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  $sql$, v_students);

  execute format($sql$
    create table if not exists public.%I (
      id text primary key,
      title text not null,
      description text not null default '',
      allow_multiple boolean not null default false,
      status text not null default 'open' check (status in ('open', 'closed')),
      deadline timestamptz,
      created_by text references public.%I(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  $sql$, v_polls, v_students);

  execute format($sql$
    create table if not exists public.%I (
      id text primary key,
      poll_id text not null references public.%I(id) on delete cascade,
      label text not null,
      option_limit integer check (option_limit is null or option_limit >= 1),
      sort_order integer not null default 0
    )
  $sql$, v_options, v_polls);

  execute format($sql$
    create table if not exists public.%I (
      id uuid primary key default gen_random_uuid(),
      poll_id text not null references public.%I(id) on delete cascade,
      user_id text not null references public.%I(id) on delete cascade,
      option_ids text[] not null,
      submitted_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (poll_id, user_id)
    )
  $sql$, v_responses, v_polls, v_students);

  execute format('create index if not exists %I on public.%I (reg_no)', 'idx_' || v_students || '_reg', v_students);
  execute format('create index if not exists %I on public.%I (poll_id, sort_order)', 'idx_' || v_options || '_poll', v_options);
  execute format('create index if not exists %I on public.%I (poll_id)', 'idx_' || v_responses || '_poll', v_responses);

  -- Strict RLS & explicit service_role grants
  execute format('alter table public.%I enable row level security', v_students);
  execute format('alter table public.%I enable row level security', v_polls);
  execute format('alter table public.%I enable row level security', v_options);
  execute format('alter table public.%I enable row level security', v_responses);

  execute format('revoke all on table public.%I from anon, authenticated', v_students);
  execute format('revoke all on table public.%I from anon, authenticated', v_polls);
  execute format('revoke all on table public.%I from anon, authenticated', v_options);
  execute format('revoke all on table public.%I from anon, authenticated', v_responses);

  execute format('grant all on table public.%I to service_role', v_students);
  execute format('grant all on table public.%I to service_role', v_polls);
  execute format('grant all on table public.%I to service_role', v_options);
  execute format('grant all on table public.%I to service_role', v_responses);

  -- Tell PostgREST to expose the newly created tables immediately
  perform pg_notify('pgrst', 'reload schema');

  return jsonb_build_object(
    'ok', true,
    'tables', jsonb_build_array(v_students, v_polls, v_options, v_responses)
  );
end;
$$;

revoke all on function public.provision_classroom_tables(text) from public, anon, authenticated;
grant execute on function public.provision_classroom_tables(text) to service_role;

-- ----------------------------------------------------------------------------
-- 4. RPC: ATOMIC RESPONSE SUBMISSION ON A CLASSROOM'S OWN TABLES
-- ----------------------------------------------------------------------------

create function public.submit_classroom_poll_response(
  p_prefix text,
  p_poll_id text,
  p_user_id text,
  p_option_ids text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_students text;
  v_polls text;
  v_options text;
  v_responses text;
  v_status text;
  v_deadline timestamptz;
  v_allow_multiple boolean;
  v_user_ok boolean;
  v_unique_ids text[];
  v_opt_id text;
  v_opt_exists boolean;
  v_opt_label text;
  v_opt_limit integer;
  v_prev_ids text[] := '{}';
  v_was_update boolean := false;
  v_count integer;
begin
  if p_prefix is null or p_prefix !~ '^[a-z][a-z0-9_]{2,34}$' then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid classroom table.');
  end if;

  v_students  := p_prefix || '_students';
  v_polls     := p_prefix || '_polls';
  v_options   := p_prefix || '_poll_options';
  v_responses := p_prefix || '_poll_responses';

  execute format('select status, deadline, allow_multiple from public.%I where id = $1 for update', v_polls)
    into v_status, v_deadline, v_allow_multiple
    using p_poll_id;

  if v_status is null then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Poll not found.');
  end if;

  execute format('select exists(select 1 from public.%I where id = $1 and active = true)', v_students)
    into v_user_ok
    using p_user_id;

  if not coalesce(v_user_ok, false) then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'You do not belong to this classroom.');
  end if;

  if v_status <> 'open' then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'This poll is closed and no longer accepting responses.');
  end if;

  if v_deadline is not null and v_deadline <= now() then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'The deadline for this poll has passed.');
  end if;

  select array_agg(distinct x) into v_unique_ids
  from unnest(coalesce(p_option_ids, '{}')) as x
  where x is not null and btrim(x) <> '';

  if v_unique_ids is null or array_length(v_unique_ids, 1) is null then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please select an option before submitting.');
  end if;

  if not v_allow_multiple and array_length(v_unique_ids, 1) > 1 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please choose only one option for this poll.');
  end if;

  for v_opt_id in select unnest(v_unique_ids) loop
    execute format('select exists(select 1 from public.%I where id = $1 and poll_id = $2)', v_options)
      into v_opt_exists
      using v_opt_id, p_poll_id;
    if not coalesce(v_opt_exists, false) then
      return jsonb_build_object('ok', false, 'status', 400, 'error', 'One of the selected options is no longer available.');
    end if;
  end loop;

  execute format('select option_ids from public.%I where poll_id = $1 and user_id = $2', v_responses)
    into v_prev_ids
    using p_poll_id, p_user_id;

  if v_prev_ids is not null then
    v_was_update := true;
  else
    v_prev_ids := '{}';
  end if;

  for v_opt_id in select unnest(v_unique_ids) loop
    if not (v_opt_id = any(v_prev_ids)) then
      execute format('select label, option_limit from public.%I where id = $1 and poll_id = $2', v_options)
        into v_opt_label, v_opt_limit
        using v_opt_id, p_poll_id;

      if v_opt_limit is not null and v_opt_limit > 0 then
        execute format(
          'select count(*) from public.%I r join public.%I u on u.id = r.user_id where r.poll_id = $1 and r.user_id <> $2 and u.active = true and u.in_roster = true and $3 = any(r.option_ids)',
          v_responses, v_students
        )
          into v_count
          using p_poll_id, p_user_id, v_opt_id;

        if v_count >= v_opt_limit then
          return jsonb_build_object(
            'ok', false,
            'status', 409,
            'error', format('"%s" is already full (%s/%s). Please pick another option.', v_opt_label, v_opt_limit, v_opt_limit)
          );
        end if;
      end if;
    end if;
  end loop;

  execute format(
    'insert into public.%I (poll_id, user_id, option_ids, submitted_at, updated_at) values ($1, $2, $3, now(), now()) on conflict (poll_id, user_id) do update set option_ids = excluded.option_ids, updated_at = now()',
    v_responses
  ) using p_poll_id, p_user_id, v_unique_ids;

  return jsonb_build_object(
    'ok', true,
    'updated', v_was_update,
    'message', case when v_was_update then 'Your response has been updated.' else 'Your response has been recorded!' end
  );
end;
$$;

revoke all on function public.submit_classroom_poll_response(text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.submit_classroom_poll_response(text, text, text, text[]) to service_role;

-- ----------------------------------------------------------------------------
-- 5. SEED PRIMARY CLASSROOM: "AIML 2025-2029" WITH ITS OWN SEPARATE TABLES
-- ----------------------------------------------------------------------------

insert into public.classrooms (id, name, section, code, join_token, table_prefix, status, requested_by_name, requested_by_reg_no, approved_by, approved_at)
values (
  'cls_aiml_2025_2029',
  'AIML 2025-2029',
  'BAM',
  'AIML-2025-2029',
  'AIML2025',
  'aiml_2025_2029',
  'approved',
  'SURYA V M',
  '927625BAM057',
  'SYSTEM',
  now()
);

select public.provision_classroom_tables('aiml_2025_2029');

insert into public.aiml_2025_2029_students (id, reg_no, aliases, name, role, is_super_admin, in_roster, active, password_hash, must_change_password)
values
  ('usr_927625bam001', '927625BAM001', '{}', 'ABINIVESH D', 'student', false, true, true, null, true),
  ('usr_927625bam002', '927625BAM002', '{}', 'ABISHEK M', 'student', false, true, true, null, true),
  ('usr_927625bam003', '927625BAM003', '{}', 'AJEYHARSAN P', 'student', false, true, true, null, true),
  ('usr_927625bam004', '927625BAM004', '{}', 'AKSHAYA LAKSHMI C', 'student', false, true, true, null, true),
  ('usr_927625bam005', '927625BAM005', '{}', 'ANBARASU S', 'student', false, true, true, null, true),
  ('usr_927625bam006', '927625BAM006', '{}', 'ASWANTH M S', 'student', false, true, true, null, true),
  ('usr_927625bam007', '927625BAM007', '{}', 'BALAJI K', 'student', false, true, true, null, true),
  ('usr_927625bam008', '927625BAM008', '{}', 'GOHUL SHIVA K A', 'student', false, true, true, null, true),
  ('usr_927625bam009', '927625BAM009', '{}', 'GOPIKA M', 'student', false, true, true, null, true),
  ('usr_927625bam010', '927625BAM010', '{}', 'GURUNANDHAN G', 'student', false, true, true, null, true),
  ('usr_927625bam011', '927625BAM011', '{}', 'HANISHKUMAR S', 'student', false, true, true, null, true),
  ('usr_927625bam012', '927625BAM012', '{}', 'HARSHA V', 'student', false, true, true, null, true),
  ('usr_927625bam013', '927625BAM013', '{}', 'HARSHAN T V', 'student', false, true, true, null, true),
  ('usr_927625bam014', '927625BAM014', '{}', 'JEYAPRANITHA P', 'student', false, true, true, null, true),
  ('usr_927625bam015', '927625BAM015', '{}', 'KARTHIKAYAN S', 'student', false, true, true, null, true),
  ('usr_927625bam016', '927625BAM016', '{}', 'KAVI SHREE P', 'student', false, true, true, null, true),
  ('usr_927625bam017', '927625BAM017', '{}', 'KRISHNA KUMAR P V', 'student', false, true, true, null, true),
  ('usr_927625bam018', '927625BAM018', '{}', 'LAKSHITHA M R', 'student', false, true, true, null, true),
  ('usr_927625bam019', '927625BAM019', '{}', 'LOHITH M', 'student', false, true, true, null, true),
  ('usr_927625bam020', '927625BAM020', '{}', 'MITHRA V', 'student', false, true, true, null, true),
  ('usr_927625bam022', '927625BAM022', '{}', 'MUTHUKUMARAN C', 'student', false, true, true, null, true),
  ('usr_927625bam023', '927625BAM023', '{}', 'NARESH R', 'student', false, true, true, null, true),
  ('usr_927625bam024', '927625BAM024', '{}', 'NITHISHREE K', 'student', false, true, true, null, true),
  ('usr_927625bam025', '927625BAM025', '{}', 'PAVITHRA S', 'student', false, true, true, null, true),
  ('usr_927625bam026', '927625BAM026', '{}', 'PRADEEPA S', 'student', false, true, true, null, true),
  ('usr_927625bam027', '927625BAM027', '{}', 'PRANAV S', 'student', false, true, true, null, true),
  ('usr_927625bam028', '927625BAM028', '{}', 'PRAVEEN S', 'student', false, true, true, null, true),
  ('usr_927625bam029', '927625BAM029', '{}', 'PRAVIN KUMAR SURESH KUMAR', 'student', false, true, true, null, true),
  ('usr_927625bam030', '927625BAM030', '{}', 'RADHA V', 'student', false, true, true, null, true),
  ('usr_927625bam031', '927625BAM031', '{}', 'RAGAVI S', 'student', false, true, true, null, true),
  ('usr_927625bam032', '927625BAM032', '{}', 'RAMYASRI S', 'student', false, true, true, null, true),
  ('usr_927625bam033', '927625BAM033', '{}', 'RAVIMANI M', 'student', false, true, true, null, true),
  ('usr_927625bam034', '927625BAM034', '{}', 'RITHICK S', 'student', false, true, true, null, true),
  ('usr_927625bam035', '927625BAM035', '{}', 'SABARISH S', 'student', false, true, true, null, true),
  ('usr_927625bam036', '927625BAM036', '{}', 'SADHURYA G', 'student', false, true, true, null, true),
  ('usr_927625bam037', '927625BAM037', '{}', 'SAHANA B', 'student', false, true, true, null, true),
  ('usr_927625bam038', '927625BAM038', '{}', 'SAILESH K', 'student', false, true, true, null, true),
  ('usr_927625bam039', '927625BAM039', '{}', 'SAKTHI SABAREESWARAN P', 'student', false, true, true, null, true),
  ('usr_927625bam040', '927625BAM040', '{}', 'SAKTHIVEL S', 'student', false, true, true, null, true),
  ('usr_927625bam041', '927625BAM041', '{}', 'SAMYUKTHA M', 'student', false, true, true, null, true),
  ('usr_927625bam042', '927625BAM042', '{}', 'SANJAY B', 'student', false, true, true, null, true),
  ('usr_927625bam043', '927625BAM043', '{}', 'SANJU S', 'student', false, true, true, null, true),
  ('usr_927625bam044', '927625BAM044', '{}', 'SANTHOSH RAJ R R', 'student', false, true, true, null, true),
  ('usr_927625bam045', '927625BAM045', '{}', 'SHANTHOSH D', 'student', false, true, true, null, true),
  ('usr_927625bam046', '927625BAM046', '{}', 'SHRI HARINI A', 'student', false, true, true, null, true),
  ('usr_927625bam047', '927625BAM047', '{}', 'SHRIMUKESH', 'student', false, true, true, null, true),
  ('usr_927625bam048', '927625BAM048', '{}', 'SOBIYA E', 'student', false, true, true, null, true),
  ('usr_927625bam049', '927625BAM049', '{}', 'SOPHIYA S', 'student', false, true, true, null, true),
  ('usr_927625bam050', '927625BAM050', '{}', 'SRI NITHIT T', 'student', false, true, true, null, true),
  ('usr_927625bam051', '927625BAM051', '{}', 'SRIRAM S N', 'student', false, true, true, null, true),
  ('usr_927625bam052', '927625BAM052', '{}', 'SUDHARSAN N S', 'student', false, true, true, null, true),
  ('usr_927625bam053', '927625BAM053', '{}', 'SUDHARSUN K', 'student', false, true, true, null, true),
  ('usr_927625bam054', '927625BAM054', '{}', 'SUGANANTH MOHANKUMAR', 'student', false, true, true, null, true),
  ('usr_927625bam056', '927625BAM056', '{}', 'SURYA S', 'student', false, true, true, null, true),
  ('usr_927625bam057', '927625BAM057', ARRAY['BAM057'], 'SURYA V M', 'admin', true, true, true, null, true),
  ('usr_927625bam058', '927625BAM058', '{}', 'THANYA G', 'student', false, true, true, null, true),
  ('usr_927625bam059', '927625BAM059', '{}', 'VASAN T', 'student', false, true, true, null, true),
  ('usr_927625bam060', '927625BAM060', '{}', 'VEDHA VARSHINI T', 'student', false, true, true, null, true),
  ('usr_927625bam061', '927625BAM061', '{}', 'VIKRAM S', 'student', false, true, true, null, true),
  ('usr_927625bam062', '927625BAM062', '{}', 'VISHALINI Y', 'student', false, true, true, null, true),
  ('usr_927625bam063', '927625BAM063', '{}', 'YUVAHARSHINI E', 'student', false, true, true, null, true),
  ('usr_927625bam401', '927625BAM401', '{}', 'SHAHUL HAMEED', 'student', false, true, true, null, true),
  ('usr_admin_elankeerthana', 'ELANKEERTHANA', '{}', 'ELANKEERTHANA', 'admin', false, false, true, null, true);

-- Populate global auth_directory lookup index (including alias BAM057)
insert into public.auth_directory (login_id, classroom_id, user_id)
select reg_no, 'cls_aiml_2025_2029', id from public.aiml_2025_2029_students
union all
select unnest(aliases), 'cls_aiml_2025_2029', id from public.aiml_2025_2029_students where array_length(aliases, 1) > 0;

-- ----------------------------------------------------------------------------
-- 6. VERIFICATION SUMMARY
--    Expected: 1 | 62 | 2 | 1 | 63 | 64 | 0
-- ----------------------------------------------------------------------------

select
  (select count(*) from public.classrooms) as total_classrooms,
  (select count(*) from public.aiml_2025_2029_students where in_roster = true and active = true) as aiml_roster_students,
  (select count(*) from public.aiml_2025_2029_students where role = 'admin' and active = true) as aiml_admins,
  (select count(*) from public.aiml_2025_2029_students where is_super_admin = true) as super_admins,
  (select count(*) from public.aiml_2025_2029_students) as aiml_total_accounts,
  (select count(*) from public.auth_directory) as directory_login_entries,
  (select count(*) from public.aiml_2025_2029_polls) as aiml_polls;
