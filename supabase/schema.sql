-- ============================================================================
-- ClassPoll — COMPLETE CLEAN REBUILD SQL (Supabase PostgreSQL)
-- Paste into: Supabase Dashboard -> SQL Editor -> New query -> Run
--
-- WARNING: This DROPS all existing ClassPoll tables and recreates everything
--          from scratch with ZERO polls, ZERO responses, and ZERO sessions.
--
-- What this creates:
--   - Tables: classrooms, class_users, polls, poll_options, poll_responses, sessions
--   - Strict RLS enabled on every table (service_role only)
--   - Atomic RPC: submit_poll_response(p_poll_id, p_user_id, p_option_ids)
--   - Default classroom: "AIML 2025-2029" (section: BAM, approved)
--   - All 62 named students (927625BAM001 – 927625BAM401)
--   - 2 Admins:
--       * SURYA V M (927625BAM057 / BAM057) -> Super Admin (approves new classrooms)
--       * ELANKEERTHANA -> Admin (not counted in 62-student poll total)
--   - must_change_password = true (popup prompts new password on first login)
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. DROP ALL EXISTING TABLES & FUNCTIONS (clean slate)
-- ----------------------------------------------------------------------------

drop function if exists public.submit_poll_response(text, text, text[]);

drop table if exists public.poll_responses cascade;
drop table if exists public.poll_options cascade;
drop table if exists public.polls cascade;
drop table if exists public.sessions cascade;
drop table if exists public.class_users cascade;
drop table if exists public.classrooms cascade;

-- ----------------------------------------------------------------------------
-- 2. CREATE TABLES
-- ----------------------------------------------------------------------------

create table public.classrooms (
  id text primary key,
  name text not null,
  section text not null default '',
  code text not null unique,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by_name text not null default '',
  requested_by_reg_no text not null default '',
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_classrooms_status on public.classrooms (status);

create table public.class_users (
  id text primary key,
  classroom_id text not null references public.classrooms(id) on delete cascade,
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
);

create index idx_class_users_classroom_id on public.class_users (classroom_id);
create index idx_class_users_reg_no on public.class_users (reg_no);
create index idx_class_users_aliases on public.class_users using gin (aliases);

create table public.polls (
  id text primary key,
  classroom_id text not null references public.classrooms(id) on delete cascade,
  title text not null,
  description text not null default '',
  allow_multiple boolean not null default false,
  status text not null default 'open' check (status in ('open', 'closed')),
  deadline timestamptz,
  created_by text references public.class_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_polls_classroom_id on public.polls (classroom_id);

create table public.poll_options (
  id text primary key,
  poll_id text not null references public.polls(id) on delete cascade,
  label text not null,
  option_limit integer check (option_limit is null or option_limit >= 1),
  sort_order integer not null default 0
);

create index idx_poll_options_poll_id on public.poll_options (poll_id, sort_order);

create table public.poll_responses (
  id uuid primary key default gen_random_uuid(),
  poll_id text not null references public.polls(id) on delete cascade,
  user_id text not null references public.class_users(id) on delete cascade,
  option_ids text[] not null,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (poll_id, user_id)
);

create index idx_poll_responses_poll_id on public.poll_responses (poll_id);
create index idx_poll_responses_user_id on public.poll_responses (user_id);

create table public.sessions (
  token_hash text primary key,
  user_id text not null references public.class_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index idx_sessions_user_id on public.sessions (user_id);
create index idx_sessions_expires_at on public.sessions (expires_at);

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (strictly locked down; service_role only)
-- ----------------------------------------------------------------------------

alter table public.classrooms enable row level security;
alter table public.class_users enable row level security;
alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_responses enable row level security;
alter table public.sessions enable row level security;

revoke all on table public.classrooms from anon, authenticated;
revoke all on table public.class_users from anon, authenticated;
revoke all on table public.polls from anon, authenticated;
revoke all on table public.poll_options from anon, authenticated;
revoke all on table public.poll_responses from anon, authenticated;
revoke all on table public.sessions from anon, authenticated;

grant all on table public.classrooms to service_role;
grant all on table public.class_users to service_role;
grant all on table public.polls to service_role;
grant all on table public.poll_options to service_role;
grant all on table public.poll_responses to service_role;
grant all on table public.sessions to service_role;

-- ----------------------------------------------------------------------------
-- 4. ATOMIC RESPONSE SUBMISSION RPC (classroom-scoped & row-locked)
-- ----------------------------------------------------------------------------

create function public.submit_poll_response(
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
  v_poll record;
  v_user record;
  v_unique_ids text[];
  v_opt record;
  v_existing record;
  v_prev_ids text[] := '{}';
  v_count integer;
  v_opt_id text;
  v_was_update boolean := false;
begin
  select * into v_poll from public.polls where id = p_poll_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Poll not found.');
  end if;

  select * into v_user from public.class_users where id = p_user_id and active = true;
  if not found or v_user.classroom_id <> v_poll.classroom_id then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'You do not belong to this classroom.');
  end if;

  if v_poll.status <> 'open' then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'This poll is closed and no longer accepting responses.');
  end if;

  if v_poll.deadline is not null and v_poll.deadline <= now() then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'The deadline for this poll has passed.');
  end if;

  select array_agg(distinct x) into v_unique_ids
  from unnest(coalesce(p_option_ids, '{}')) as x
  where x is not null and btrim(x) <> '';

  if v_unique_ids is null or array_length(v_unique_ids, 1) is null then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please select an option before submitting.');
  end if;

  if not v_poll.allow_multiple and array_length(v_unique_ids, 1) > 1 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please choose only one option for this poll.');
  end if;

  for v_opt_id in select unnest(v_unique_ids) loop
    select * into v_opt from public.poll_options where id = v_opt_id and poll_id = p_poll_id;
    if not found then
      return jsonb_build_object('ok', false, 'status', 400, 'error', 'One of the selected options is no longer available.');
    end if;
  end loop;

  select * into v_existing from public.poll_responses where poll_id = p_poll_id and user_id = p_user_id;
  if found then
    v_was_update := true;
    v_prev_ids := coalesce(v_existing.option_ids, '{}');
  end if;

  for v_opt_id in select unnest(v_unique_ids) loop
    if not (v_opt_id = any(v_prev_ids)) then
      select * into v_opt from public.poll_options where id = v_opt_id and poll_id = p_poll_id;
      if v_opt.option_limit is not null and v_opt.option_limit > 0 then
        select count(*) into v_count
        from public.poll_responses r
        join public.class_users u on u.id = r.user_id
        where r.poll_id = p_poll_id
          and r.user_id <> p_user_id
          and u.classroom_id = v_poll.classroom_id
          and u.active = true
          and u.in_roster = true
          and v_opt_id = any(r.option_ids);

        if v_count >= v_opt.option_limit then
          return jsonb_build_object(
            'ok', false,
            'status', 409,
            'error', format('"%s" is already full (%s/%s). Please pick another option.', v_opt.label, v_opt.option_limit, v_opt.option_limit)
          );
        end if;
      end if;
    end if;
  end loop;

  insert into public.poll_responses (poll_id, user_id, option_ids, submitted_at, updated_at)
  values (p_poll_id, p_user_id, v_unique_ids, now(), now())
  on conflict (poll_id, user_id) do update
    set option_ids = excluded.option_ids,
        updated_at = now();

  return jsonb_build_object(
    'ok', true,
    'updated', v_was_update,
    'message', case when v_was_update then 'Your response has been updated.' else 'Your response has been recorded!' end
  );
end;
$$;

revoke all on function public.submit_poll_response(text, text, text[]) from public, anon, authenticated;
grant execute on function public.submit_poll_response(text, text, text[]) to service_role;

-- ----------------------------------------------------------------------------
-- 5. SEED DEFAULT CLASSROOM: "AIML 2025-2029"
-- ----------------------------------------------------------------------------

insert into public.classrooms (id, name, section, code, status, requested_by_name, requested_by_reg_no, approved_by, approved_at)
values (
  'cls_aiml_2025_2029',
  'AIML 2025-2029',
  'BAM',
  'AIML-2025-2029',
  'approved',
  'SURYA V M',
  '927625BAM057',
  'SYSTEM',
  now()
);

-- ----------------------------------------------------------------------------
-- 6. SEED ALL 62 NAMED STUDENTS + ELANKEERTHANA ADMIN
-- ----------------------------------------------------------------------------

insert into public.class_users (id, classroom_id, reg_no, aliases, name, role, is_super_admin, in_roster, active, password_hash, must_change_password)
values
  ('usr_927625bam001', 'cls_aiml_2025_2029', '927625BAM001', '{}', 'ABINIVESH D', 'student', false, true, true, null, true),
  ('usr_927625bam002', 'cls_aiml_2025_2029', '927625BAM002', '{}', 'ABISHEK M', 'student', false, true, true, null, true),
  ('usr_927625bam003', 'cls_aiml_2025_2029', '927625BAM003', '{}', 'AJEYHARSAN P', 'student', false, true, true, null, true),
  ('usr_927625bam004', 'cls_aiml_2025_2029', '927625BAM004', '{}', 'AKSHAYA LAKSHMI C', 'student', false, true, true, null, true),
  ('usr_927625bam005', 'cls_aiml_2025_2029', '927625BAM005', '{}', 'ANBARASU S', 'student', false, true, true, null, true),
  ('usr_927625bam006', 'cls_aiml_2025_2029', '927625BAM006', '{}', 'ASWANTH M S', 'student', false, true, true, null, true),
  ('usr_927625bam007', 'cls_aiml_2025_2029', '927625BAM007', '{}', 'BALAJI K', 'student', false, true, true, null, true),
  ('usr_927625bam008', 'cls_aiml_2025_2029', '927625BAM008', '{}', 'GOHUL SHIVA K A', 'student', false, true, true, null, true),
  ('usr_927625bam009', 'cls_aiml_2025_2029', '927625BAM009', '{}', 'GOPIKA M', 'student', false, true, true, null, true),
  ('usr_927625bam010', 'cls_aiml_2025_2029', '927625BAM010', '{}', 'GURUNANDHAN G', 'student', false, true, true, null, true),
  ('usr_927625bam011', 'cls_aiml_2025_2029', '927625BAM011', '{}', 'HANISHKUMAR S', 'student', false, true, true, null, true),
  ('usr_927625bam012', 'cls_aiml_2025_2029', '927625BAM012', '{}', 'HARSHA V', 'student', false, true, true, null, true),
  ('usr_927625bam013', 'cls_aiml_2025_2029', '927625BAM013', '{}', 'HARSHAN T V', 'student', false, true, true, null, true),
  ('usr_927625bam014', 'cls_aiml_2025_2029', '927625BAM014', '{}', 'JEYAPRANITHA P', 'student', false, true, true, null, true),
  ('usr_927625bam015', 'cls_aiml_2025_2029', '927625BAM015', '{}', 'KARTHIKAYAN S', 'student', false, true, true, null, true),
  ('usr_927625bam016', 'cls_aiml_2025_2029', '927625BAM016', '{}', 'KAVI SHREE P', 'student', false, true, true, null, true),
  ('usr_927625bam017', 'cls_aiml_2025_2029', '927625BAM017', '{}', 'KRISHNA KUMAR P V', 'student', false, true, true, null, true),
  ('usr_927625bam018', 'cls_aiml_2025_2029', '927625BAM018', '{}', 'LAKSHITHA M R', 'student', false, true, true, null, true),
  ('usr_927625bam019', 'cls_aiml_2025_2029', '927625BAM019', '{}', 'LOHITH M', 'student', false, true, true, null, true),
  ('usr_927625bam020', 'cls_aiml_2025_2029', '927625BAM020', '{}', 'MITHRA V', 'student', false, true, true, null, true),
  ('usr_927625bam022', 'cls_aiml_2025_2029', '927625BAM022', '{}', 'MUTHUKUMARAN C', 'student', false, true, true, null, true),
  ('usr_927625bam023', 'cls_aiml_2025_2029', '927625BAM023', '{}', 'NARESH R', 'student', false, true, true, null, true),
  ('usr_927625bam024', 'cls_aiml_2025_2029', '927625BAM024', '{}', 'NITHISHREE K', 'student', false, true, true, null, true),
  ('usr_927625bam025', 'cls_aiml_2025_2029', '927625BAM025', '{}', 'PAVITHRA S', 'student', false, true, true, null, true),
  ('usr_927625bam026', 'cls_aiml_2025_2029', '927625BAM026', '{}', 'PRADEEPA S', 'student', false, true, true, null, true),
  ('usr_927625bam027', 'cls_aiml_2025_2029', '927625BAM027', '{}', 'PRANAV S', 'student', false, true, true, null, true),
  ('usr_927625bam028', 'cls_aiml_2025_2029', '927625BAM028', '{}', 'PRAVEEN S', 'student', false, true, true, null, true),
  ('usr_927625bam029', 'cls_aiml_2025_2029', '927625BAM029', '{}', 'PRAVIN KUMAR SURESH KUMAR', 'student', false, true, true, null, true),
  ('usr_927625bam030', 'cls_aiml_2025_2029', '927625BAM030', '{}', 'RADHA V', 'student', false, true, true, null, true),
  ('usr_927625bam031', 'cls_aiml_2025_2029', '927625BAM031', '{}', 'RAGAVI S', 'student', false, true, true, null, true),
  ('usr_927625bam032', 'cls_aiml_2025_2029', '927625BAM032', '{}', 'RAMYASRI S', 'student', false, true, true, null, true),
  ('usr_927625bam033', 'cls_aiml_2025_2029', '927625BAM033', '{}', 'RAVIMANI M', 'student', false, true, true, null, true),
  ('usr_927625bam034', 'cls_aiml_2025_2029', '927625BAM034', '{}', 'RITHICK S', 'student', false, true, true, null, true),
  ('usr_927625bam035', 'cls_aiml_2025_2029', '927625BAM035', '{}', 'SABARISH S', 'student', false, true, true, null, true),
  ('usr_927625bam036', 'cls_aiml_2025_2029', '927625BAM036', '{}', 'SADHURYA G', 'student', false, true, true, null, true),
  ('usr_927625bam037', 'cls_aiml_2025_2029', '927625BAM037', '{}', 'SAHANA B', 'student', false, true, true, null, true),
  ('usr_927625bam038', 'cls_aiml_2025_2029', '927625BAM038', '{}', 'SAILESH K', 'student', false, true, true, null, true),
  ('usr_927625bam039', 'cls_aiml_2025_2029', '927625BAM039', '{}', 'SAKTHI SABAREESWARAN P', 'student', false, true, true, null, true),
  ('usr_927625bam040', 'cls_aiml_2025_2029', '927625BAM040', '{}', 'SAKTHIVEL S', 'student', false, true, true, null, true),
  ('usr_927625bam041', 'cls_aiml_2025_2029', '927625BAM041', '{}', 'SAMYUKTHA M', 'student', false, true, true, null, true),
  ('usr_927625bam042', 'cls_aiml_2025_2029', '927625BAM042', '{}', 'SANJAY B', 'student', false, true, true, null, true),
  ('usr_927625bam043', 'cls_aiml_2025_2029', '927625BAM043', '{}', 'SANJU S', 'student', false, true, true, null, true),
  ('usr_927625bam044', 'cls_aiml_2025_2029', '927625BAM044', '{}', 'SANTHOSH RAJ R R', 'student', false, true, true, null, true),
  ('usr_927625bam045', 'cls_aiml_2025_2029', '927625BAM045', '{}', 'SHANTHOSH D', 'student', false, true, true, null, true),
  ('usr_927625bam046', 'cls_aiml_2025_2029', '927625BAM046', '{}', 'SHRI HARINI A', 'student', false, true, true, null, true),
  ('usr_927625bam047', 'cls_aiml_2025_2029', '927625BAM047', '{}', 'SHRIMUKESH', 'student', false, true, true, null, true),
  ('usr_927625bam048', 'cls_aiml_2025_2029', '927625BAM048', '{}', 'SOBIYA E', 'student', false, true, true, null, true),
  ('usr_927625bam049', 'cls_aiml_2025_2029', '927625BAM049', '{}', 'SOPHIYA S', 'student', false, true, true, null, true),
  ('usr_927625bam050', 'cls_aiml_2025_2029', '927625BAM050', '{}', 'SRI NITHIT T', 'student', false, true, true, null, true),
  ('usr_927625bam051', 'cls_aiml_2025_2029', '927625BAM051', '{}', 'SRIRAM S N', 'student', false, true, true, null, true),
  ('usr_927625bam052', 'cls_aiml_2025_2029', '927625BAM052', '{}', 'SUDHARSAN N S', 'student', false, true, true, null, true),
  ('usr_927625bam053', 'cls_aiml_2025_2029', '927625BAM053', '{}', 'SUDHARSUN K', 'student', false, true, true, null, true),
  ('usr_927625bam054', 'cls_aiml_2025_2029', '927625BAM054', '{}', 'SUGANANTH MOHANKUMAR', 'student', false, true, true, null, true),
  ('usr_927625bam056', 'cls_aiml_2025_2029', '927625BAM056', '{}', 'SURYA S', 'student', false, true, true, null, true),
  ('usr_927625bam057', 'cls_aiml_2025_2029', '927625BAM057', ARRAY['BAM057'], 'SURYA V M', 'admin', true, true, true, null, true),
  ('usr_927625bam058', 'cls_aiml_2025_2029', '927625BAM058', '{}', 'THANYA G', 'student', false, true, true, null, true),
  ('usr_927625bam059', 'cls_aiml_2025_2029', '927625BAM059', '{}', 'VASAN T', 'student', false, true, true, null, true),
  ('usr_927625bam060', 'cls_aiml_2025_2029', '927625BAM060', '{}', 'VEDHA VARSHINI T', 'student', false, true, true, null, true),
  ('usr_927625bam061', 'cls_aiml_2025_2029', '927625BAM061', '{}', 'VIKRAM S', 'student', false, true, true, null, true),
  ('usr_927625bam062', 'cls_aiml_2025_2029', '927625BAM062', '{}', 'VISHALINI Y', 'student', false, true, true, null, true),
  ('usr_927625bam063', 'cls_aiml_2025_2029', '927625BAM063', '{}', 'YUVAHARSHINI E', 'student', false, true, true, null, true),
  ('usr_927625bam401', 'cls_aiml_2025_2029', '927625BAM401', '{}', 'SHAHUL HAMEED', 'student', false, true, true, null, true),
  ('usr_admin_elankeerthana', 'cls_aiml_2025_2029', 'ELANKEERTHANA', '{}', 'ELANKEERTHANA', 'admin', false, false, true, null, true);

-- ----------------------------------------------------------------------------
-- 7. VERIFICATION SUMMARY
--    Expected: 1 classroom | 62 roster students | 2 admins | 1 super admin | 63 accounts | 0 polls | 0 responses
-- ----------------------------------------------------------------------------

select
  (select count(*) from public.classrooms) as total_classrooms,
  (select count(*) from public.class_users where classroom_id = 'cls_aiml_2025_2029' and in_roster = true and active = true) as aiml_roster_students,
  (select count(*) from public.class_users where role = 'admin' and active = true) as total_admins,
  (select count(*) from public.class_users where is_super_admin = true) as super_admins,
  (select count(*) from public.class_users) as total_accounts,
  (select count(*) from public.polls) as total_polls,
  (select count(*) from public.poll_responses) as total_responses;
