-- ============================================================================
-- ClassPoll (2025 BAM) — Supabase PostgreSQL Schema & Seed Script
-- Paste this entire script into: Supabase Dashboard -> SQL Editor -> New query -> Run
-- Safe to re-run: uses IF NOT EXISTS and ON CONFLICT DO NOTHING.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------

create table if not exists public.class_users (
  id text primary key,
  reg_no text not null unique,
  aliases text[] not null default '{}',
  name text not null,
  role text not null default 'student' check (role in ('student', 'admin')),
  in_roster boolean not null default true,
  active boolean not null default true,
  -- NULL when account uses its initial default login (Reg No / Admin ID).
  -- Once the user completes mandatory first-login password change,
  -- Cloudflare Pages Functions stores a salted PBKDF2-SHA256 hash here.
  password_hash text,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_class_users_reg_no on public.class_users (reg_no);
create index if not exists idx_class_users_aliases on public.class_users using gin (aliases);

create table if not exists public.polls (
  id text primary key,
  title text not null,
  description text not null default '',
  allow_multiple boolean not null default false,
  status text not null default 'open' check (status in ('open', 'closed')),
  deadline timestamptz,
  created_by text references public.class_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.poll_options (
  id text primary key,
  poll_id text not null references public.polls(id) on delete cascade,
  label text not null,
  option_limit integer check (option_limit is null or option_limit >= 1),
  sort_order integer not null default 0
);

create index if not exists idx_poll_options_poll_id on public.poll_options (poll_id, sort_order);

create table if not exists public.poll_responses (
  id uuid primary key default gen_random_uuid(),
  poll_id text not null references public.polls(id) on delete cascade,
  user_id text not null references public.class_users(id) on delete cascade,
  option_ids text[] not null,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (poll_id, user_id)
);

create index if not exists idx_poll_responses_poll_id on public.poll_responses (poll_id);
create index if not exists idx_poll_responses_user_id on public.poll_responses (user_id);

create table if not exists public.sessions (
  token_hash text primary key,
  user_id text not null references public.class_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_sessions_user_id on public.sessions (user_id);
create index if not exists idx_sessions_expires_at on public.sessions (expires_at);

-- ----------------------------------------------------------------------------
-- 2. Row Level Security (strictly locked down; accessed only by service_role
--    inside Cloudflare Pages Functions)
-- ----------------------------------------------------------------------------

alter table public.class_users enable row level security;
alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_responses enable row level security;
alter table public.sessions enable row level security;

revoke all on table public.class_users from anon, authenticated;
revoke all on table public.polls from anon, authenticated;
revoke all on table public.poll_options from anon, authenticated;
revoke all on table public.poll_responses from anon, authenticated;
revoke all on table public.sessions from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Atomic Response Submission RPC (prevents overbooking limited slots)
-- ----------------------------------------------------------------------------

create or replace function public.submit_poll_response(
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
  v_unique_ids text[];
  v_opt record;
  v_existing record;
  v_prev_ids text[] := '{}';
  v_count integer;
  v_opt_id text;
  v_was_update boolean := false;
begin
  -- Lock the poll row so concurrent submissions are checked sequentially
  select * into v_poll
  from public.polls
  where id = p_poll_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Poll not found.');
  end if;

  if v_poll.status <> 'open' then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'This poll is closed and no longer accepting responses.');
  end if;

  if v_poll.deadline is not null and v_poll.deadline <= now() then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'The deadline for this poll has passed.');
  end if;

  -- Deduplicate and validate option list
  select array_agg(distinct x) into v_unique_ids
  from unnest(coalesce(p_option_ids, '{}')) as x
  where x is not null and btrim(x) <> '';

  if v_unique_ids is null or array_length(v_unique_ids, 1) is null then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please select an option before submitting.');
  end if;

  if not v_poll.allow_multiple and array_length(v_unique_ids, 1) > 1 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Please choose only one option for this poll.');
  end if;

  -- Check every selected option belongs to this poll
  for v_opt_id in select unnest(v_unique_ids) loop
    select * into v_opt
    from public.poll_options
    where id = v_opt_id and poll_id = p_poll_id;

    if not found then
      return jsonb_build_object('ok', false, 'status', 400, 'error', 'One of the selected options is no longer available.');
    end if;
  end loop;

  -- Look up existing response for this user
  select * into v_existing
  from public.poll_responses
  where poll_id = p_poll_id and user_id = p_user_id;

  if found then
    v_was_update := true;
    v_prev_ids := coalesce(v_existing.option_ids, '{}');
  end if;

  -- Enforce option capacity limits atomically (counting active roster students, excluding this user)
  for v_opt_id in select unnest(v_unique_ids) loop
    if not (v_opt_id = any(v_prev_ids)) then
      select * into v_opt
      from public.poll_options
      where id = v_opt_id and poll_id = p_poll_id;

      if v_opt.option_limit is not null and v_opt.option_limit > 0 then
        select count(*) into v_count
        from public.poll_responses r
        join public.class_users u on u.id = r.user_id
        where r.poll_id = p_poll_id
          and r.user_id <> p_user_id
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

  -- Upsert response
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
-- 4. Seed 2025 BAM Class Roster (59 named students) + ELANKEERTHANA admin
--    Initial login password = Register Number / Admin ID.
--    must_change_password = true forces every user to set a new password on
--    their first login!
--    Blank register numbers (927625BAM023, 927625BAM047, 927625BAM054) can be
--    added later from Admin -> Students.
-- ----------------------------------------------------------------------------

insert into public.class_users (id, reg_no, aliases, name, role, in_roster, active, password_hash, must_change_password)
values
  ('usr_927625bam001', '927625BAM001', '{}', 'ABINIVESH D', 'student', true, true, null, true),
  ('usr_927625bam002', '927625BAM002', '{}', 'ABISHEK M', 'student', true, true, null, true),
  ('usr_927625bam003', '927625BAM003', '{}', 'AJEYHARSAN P', 'student', true, true, null, true),
  ('usr_927625bam004', '927625BAM004', '{}', 'AKSHAYA LAKSHMI C', 'student', true, true, null, true),
  ('usr_927625bam005', '927625BAM005', '{}', 'ANBARASU S', 'student', true, true, null, true),
  ('usr_927625bam006', '927625BAM006', '{}', 'ASWANTH M S', 'student', true, true, null, true),
  ('usr_927625bam007', '927625BAM007', '{}', 'BALAJI K', 'student', true, true, null, true),
  ('usr_927625bam008', '927625BAM008', '{}', 'GOHUL SHIVA K A', 'student', true, true, null, true),
  ('usr_927625bam009', '927625BAM009', '{}', 'GOPIKA M', 'student', true, true, null, true),
  ('usr_927625bam010', '927625BAM010', '{}', 'GURUNANDHAN G', 'student', true, true, null, true),
  ('usr_927625bam011', '927625BAM011', '{}', 'HANISHKUMAR S', 'student', true, true, null, true),
  ('usr_927625bam012', '927625BAM012', '{}', 'HARSHA V', 'student', true, true, null, true),
  ('usr_927625bam013', '927625BAM013', '{}', 'HARSHAN T V', 'student', true, true, null, true),
  ('usr_927625bam014', '927625BAM014', '{}', 'JEYAPRANITHA P', 'student', true, true, null, true),
  ('usr_927625bam015', '927625BAM015', '{}', 'KARTHIKAYAN S', 'student', true, true, null, true),
  ('usr_927625bam016', '927625BAM016', '{}', 'KAVI SHREE P', 'student', true, true, null, true),
  ('usr_927625bam017', '927625BAM017', '{}', 'KRISHNA KUMAR P V', 'student', true, true, null, true),
  ('usr_927625bam018', '927625BAM018', '{}', 'LAKSHITHA M R', 'student', true, true, null, true),
  ('usr_927625bam019', '927625BAM019', '{}', 'LOHITH M', 'student', true, true, null, true),
  ('usr_927625bam020', '927625BAM020', '{}', 'MITHRA V', 'student', true, true, null, true),
  ('usr_927625bam022', '927625BAM022', '{}', 'MUTHUKUMARAN C', 'student', true, true, null, true),
  ('usr_927625bam024', '927625BAM024', '{}', 'NITHISHREE K', 'student', true, true, null, true),
  ('usr_927625bam025', '927625BAM025', '{}', 'PAVITHRA S', 'student', true, true, null, true),
  ('usr_927625bam026', '927625BAM026', '{}', 'PRADEEPA S', 'student', true, true, null, true),
  ('usr_927625bam027', '927625BAM027', '{}', 'PRANAV S', 'student', true, true, null, true),
  ('usr_927625bam028', '927625BAM028', '{}', 'PRAVEEN S', 'student', true, true, null, true),
  ('usr_927625bam029', '927625BAM029', '{}', 'PRAVIN KUMAR SURESH KUMAR', 'student', true, true, null, true),
  ('usr_927625bam030', '927625BAM030', '{}', 'RADHA V', 'student', true, true, null, true),
  ('usr_927625bam031', '927625BAM031', '{}', 'RAGAVI S', 'student', true, true, null, true),
  ('usr_927625bam032', '927625BAM032', '{}', 'RAMYASRI S', 'student', true, true, null, true),
  ('usr_927625bam033', '927625BAM033', '{}', 'RAVIMANI M', 'student', true, true, null, true),
  ('usr_927625bam034', '927625BAM034', '{}', 'RITHICK S', 'student', true, true, null, true),
  ('usr_927625bam035', '927625BAM035', '{}', 'SABARISH S', 'student', true, true, null, true),
  ('usr_927625bam036', '927625BAM036', '{}', 'SADHURYA G', 'student', true, true, null, true),
  ('usr_927625bam037', '927625BAM037', '{}', 'SAHANA B', 'student', true, true, null, true),
  ('usr_927625bam038', '927625BAM038', '{}', 'SAILESH K', 'student', true, true, null, true),
  ('usr_927625bam039', '927625BAM039', '{}', 'SAKTHI SABAREESWARAN P', 'student', true, true, null, true),
  ('usr_927625bam040', '927625BAM040', '{}', 'SAKTHIVEL S', 'student', true, true, null, true),
  ('usr_927625bam041', '927625BAM041', '{}', 'SAMYUKTHA M', 'student', true, true, null, true),
  ('usr_927625bam042', '927625BAM042', '{}', 'SANJAY B', 'student', true, true, null, true),
  ('usr_927625bam043', '927625BAM043', '{}', 'SANJU S', 'student', true, true, null, true),
  ('usr_927625bam044', '927625BAM044', '{}', 'SANTHOSH RAJ R R', 'student', true, true, null, true),
  ('usr_927625bam045', '927625BAM045', '{}', 'SHANTHOSH D', 'student', true, true, null, true),
  ('usr_927625bam046', '927625BAM046', '{}', 'SHRI HARINI A', 'student', true, true, null, true),
  ('usr_927625bam048', '927625BAM048', '{}', 'SOBIYA E', 'student', true, true, null, true),
  ('usr_927625bam049', '927625BAM049', '{}', 'SOPHIYA S', 'student', true, true, null, true),
  ('usr_927625bam050', '927625BAM050', '{}', 'SRI NITHIT T', 'student', true, true, null, true),
  ('usr_927625bam051', '927625BAM051', '{}', 'SRIRAM S N', 'student', true, true, null, true),
  ('usr_927625bam052', '927625BAM052', '{}', 'SUDHARSAN N S', 'student', true, true, null, true),
  ('usr_927625bam053', '927625BAM053', '{}', 'SUDHARSUN K', 'student', true, true, null, true),
  ('usr_927625bam056', '927625BAM056', '{}', 'SURYA S', 'student', true, true, null, true),
  ('usr_927625bam057', '927625BAM057', ARRAY['BAM057'], 'SURYA V M', 'admin', true, true, null, true),
  ('usr_927625bam058', '927625BAM058', '{}', 'THANYA G', 'student', true, true, null, true),
  ('usr_927625bam059', '927625BAM059', '{}', 'VASAN T', 'student', true, true, null, true),
  ('usr_927625bam060', '927625BAM060', '{}', 'VEDHA VARSHINI T', 'student', true, true, null, true),
  ('usr_927625bam061', '927625BAM061', '{}', 'VIKRAM S', 'student', true, true, null, true),
  ('usr_927625bam062', '927625BAM062', '{}', 'VISHALINI Y', 'student', true, true, null, true),
  ('usr_927625bam063', '927625BAM063', '{}', 'YUVAHARSHINI E', 'student', true, true, null, true),
  ('usr_927625bam401', '927625BAM401', '{}', 'SHAHUL HAMEED', 'student', true, true, null, true),
  ('usr_admin_elankeerthana', 'ELANKEERTHANA', '{}', 'ELANKEERTHANA', 'admin', false, true, null, true)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 5. Starter Polls (0 responses — admins can edit or delete anytime)
-- ----------------------------------------------------------------------------

insert into public.polls (id, title, description, allow_multiple, status, deadline, created_by)
values
  (
    'poll_welcome_viva',
    'Lab Viva Time Slot Sign-up',
    'Choose one slot for the upcoming lab viva. Each slot can hold up to 20 students. (Sample poll — admins can edit or delete this.)',
    false,
    'open',
    now() + interval '3 days',
    'usr_admin_elankeerthana'
  ),
  (
    'poll_welcome_topic',
    'Extra Revision Session Topic',
    'Vote for the topic you would like covered in this week''s revision session. (Sample poll — admins can edit or delete this.)',
    false,
    'open',
    now() + interval '5 days',
    'usr_927625bam057'
  )
on conflict (id) do nothing;

insert into public.poll_options (id, poll_id, label, option_limit, sort_order)
values
  ('opt_viva_1', 'poll_welcome_viva', 'Session 1: 9:00 AM – 10:30 AM', 20, 0),
  ('opt_viva_2', 'poll_welcome_viva', 'Session 2: 11:00 AM – 12:30 PM', 20, 1),
  ('opt_viva_3', 'poll_welcome_viva', 'Session 3: 2:00 PM – 3:30 PM', 20, 2),
  ('opt_top_1', 'poll_welcome_topic', 'Unit 1 & 2 Important Questions', null, 0),
  ('opt_top_2', 'poll_welcome_topic', 'Problem Solving & Numericals', null, 1),
  ('opt_top_3', 'poll_welcome_topic', 'Previous Year Question Paper Review', null, 2)
on conflict (id) do nothing;

-- Quick verification query: should return 59 roster students and 2 admins
select
  count(*) filter (where in_roster = true and active = true) as total_roster_students,
  count(*) filter (where role = 'admin' and active = true) as total_admins,
  count(*) as total_accounts
from public.class_users;
