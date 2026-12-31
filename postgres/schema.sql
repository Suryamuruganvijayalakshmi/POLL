-- ============================================================================
-- LostPoll by Zenithway Solutions — Standalone PostgreSQL / pgAdmin Schema
-- Run in: pgAdmin -> Databases -> lostpoll -> Query Tool -> Execute (F5)
--
-- This version removes Supabase-only roles (anon, authenticated, service_role)
-- and PostgREST schema reload notifications so it runs cleanly in ANY standard
-- PostgreSQL 14+ installation (local pgAdmin, Neon, Railway, Render, VPS).
-- ============================================================================

-- PostgreSQL 14+ (including PostgreSQL 19) has gen_random_uuid() built in,
-- so no extra extensions (like pgcrypto) are required.

-- ----------------------------------------------------------------------------
-- 1. DROP PREVIOUS TABLES & FUNCTIONS (clean rebuild)
-- ----------------------------------------------------------------------------

drop function if exists public.approve_classroom(text, text);
drop function if exists public.register_classroom(text, text, text, text, text);
drop function if exists public.submit_classroom_poll_response(text, text, text, text[]);
drop function if exists public.provision_classroom_tables(text);

drop table if exists public.aiml_2025_2029_poll_responses cascade;
drop table if exists public.aiml_2025_2029_poll_options cascade;
drop table if exists public.aiml_2025_2029_polls cascade;
drop table if exists public.aiml_2025_2029_students cascade;

drop table if exists public.sessions cascade;
drop table if exists public.auth_directory cascade;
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

-- ----------------------------------------------------------------------------
-- 3. FUNCTION: PROVISION SEPARATE PHYSICAL TABLES FOR A CLASSROOM
-- ----------------------------------------------------------------------------

create function public.provision_classroom_tables(p_prefix text)
returns jsonb
language plpgsql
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

  return jsonb_build_object(
    'ok', true,
    'tables', jsonb_build_array(v_students, v_polls, v_options, v_responses)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. FUNCTION: ATOMIC RESPONSE SUBMISSION ON A CLASSROOM'S OWN TABLES
-- ----------------------------------------------------------------------------

create function public.submit_classroom_poll_response(
  p_prefix text,
  p_poll_id text,
  p_user_id text,
  p_option_ids text[]
)
returns jsonb
language plpgsql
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

-- ----------------------------------------------------------------------------
-- 5. FUNCTIONS: REGISTER & APPROVE NEW CLASSROOMS (Super Admin SURYA V M ONLY)
-- ----------------------------------------------------------------------------

create function public.register_classroom(
  p_name text,
  p_section text,
  p_admin_name text,
  p_admin_reg_no text,
  p_password_hash text
)
returns jsonb
language plpgsql
as $$
declare
  v_reg text := upper(regexp_replace(coalesce(p_admin_reg_no, ''), '\s+', '', 'g'));
  v_name text := btrim(coalesce(p_name, ''));
  v_section text := upper(btrim(coalesce(p_section, '')));
  v_admin_name text := upper(btrim(coalesce(p_admin_name, '')));
  v_cls_id text := 'cls_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_base text;
  v_prefix text;
  v_code text;
  v_token text;
begin
  if length(v_name) < 3 then
    return jsonb_build_object('ok', false, 'error', 'Classroom name must be at least 3 characters.');
  end if;
  if length(v_admin_name) < 2 or length(v_reg) < 3 then
    return jsonb_build_object('ok', false, 'error', 'Admin name and login ID are required.');
  end if;
  if exists (select 1 from public.auth_directory where login_id = v_reg) then
    return jsonb_build_object('ok', false, 'error', format('Login ID "%s" is already registered.', v_reg));
  end if;

  v_base := trim(both '_' from regexp_replace(lower(v_name || '_' || v_section), '[^a-z0-9]+', '_', 'g'));
  if v_base !~ '^[a-z]' then v_base := 'c_' || v_base; end if;
  v_prefix := left(v_base, 26) || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
  v_code := upper(left(regexp_replace(v_name || '-' || v_section, '[^a-zA-Z0-9]+', '-', 'g'), 26)) || '-' || upper(right(v_cls_id, 4));
  v_token := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.classrooms (
    id, name, section, code, join_token, table_prefix, status,
    requested_by_name, requested_by_reg_no, pending_admin_password_hash
  ) values (
    v_cls_id, v_name, v_section, v_code, v_token, v_prefix, 'pending',
    v_admin_name, v_reg, p_password_hash
  );

  return jsonb_build_object(
    'ok', true,
    'classroom_id', v_cls_id,
    'status', 'pending',
    'table_prefix', v_prefix,
    'join_token', v_token
  );
end;
$$;

create function public.approve_classroom(
  p_classroom_id text,
  p_approver_reg_no text
)
returns jsonb
language plpgsql
as $$
declare
  v_approver_is_super boolean := false;
  v_cls record;
  v_admin_id text;
begin
  -- Verify approver is Super Admin (SURYA V M / 927625BAM057 / BAM057)
  select s.is_super_admin
    into v_approver_is_super
  from public.auth_directory d
  join public.aiml_2025_2029_students s on s.id = d.user_id
  where d.login_id = upper(btrim(coalesce(p_approver_reg_no, '')))
    and d.classroom_id = 'cls_aiml_2025_2029'
    and s.active = true
  limit 1;

  if not coalesce(v_approver_is_super, false) then
    return jsonb_build_object('ok', false, 'error', 'Only Super Admin SURYA V M (BAM057) can approve new classrooms.');
  end if;

  select * into v_cls from public.classrooms where id = p_classroom_id for update;
  if v_cls.id is null then
    return jsonb_build_object('ok', false, 'error', 'Classroom not found.');
  end if;

  perform public.provision_classroom_tables(v_cls.table_prefix);

  if not exists (select 1 from public.auth_directory where login_id = v_cls.requested_by_reg_no) then
    v_admin_id := 'usr_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
    execute format(
      'insert into public.%I (id, reg_no, aliases, name, role, is_super_admin, in_roster, active, password_hash, must_change_password) values ($1, $2, $3, $4, ''admin'', false, false, true, $5, $6)',
      v_cls.table_prefix || '_students'
    ) using v_admin_id, v_cls.requested_by_reg_no, '{}'::text[], v_cls.requested_by_name, v_cls.pending_admin_password_hash, (v_cls.pending_admin_password_hash is null);

    insert into public.auth_directory (login_id, classroom_id, user_id)
    values (v_cls.requested_by_reg_no, v_cls.id, v_admin_id);
  end if;

  update public.classrooms
     set status = 'approved',
         pending_admin_password_hash = null,
         approved_by = upper(btrim(p_approver_reg_no)),
         approved_at = now(),
         updated_at = now()
   where id = p_classroom_id;

  return jsonb_build_object(
    'ok', true,
    'classroom_id', v_cls.id,
    'status', 'approved',
    'table_prefix', v_cls.table_prefix,
    'join_token', v_cls.join_token
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. SEED PRIMARY CLASSROOM: "AIML 2025-2029" WITH ITS OWN SEPARATE TABLES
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

insert into public.auth_directory (login_id, classroom_id, user_id)
select reg_no, 'cls_aiml_2025_2029', id from public.aiml_2025_2029_students
union all
select unnest(aliases), 'cls_aiml_2025_2029', id from public.aiml_2025_2029_students where array_length(aliases, 1) > 0;

-- ----------------------------------------------------------------------------
-- 6. VERIFICATION SUMMARY (Expected: 1 | 62 | 2 | 1 | 63 | 64 | 0)
-- ----------------------------------------------------------------------------

select
  (select count(*) from public.classrooms) as total_classrooms,
  (select count(*) from public.aiml_2025_2029_students where in_roster = true and active = true) as aiml_roster_students,
  (select count(*) from public.aiml_2025_2029_students where role = 'admin' and active = true) as aiml_admins,
  (select count(*) from public.aiml_2025_2029_students where is_super_admin = true) as super_admins,
  (select count(*) from public.aiml_2025_2029_students) as aiml_total_accounts,
  (select count(*) from public.auth_directory) as directory_login_entries,
  (select count(*) from public.aiml_2025_2029_polls) as aiml_polls;
