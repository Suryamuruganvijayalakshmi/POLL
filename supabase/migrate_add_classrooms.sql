-- ============================================================================
-- Non-destructive UPGRADE script (use ONLY if you already ran the old schema.sql
-- and want to KEEP your existing polls, responses, and changed passwords!)
-- ============================================================================

create table if not exists public.classrooms (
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

alter table public.classrooms enable row level security;
revoke all on table public.classrooms from anon, authenticated;

insert into public.classrooms (id, name, section, code, status, requested_by_name, requested_by_reg_no, approved_by, approved_at)
values ('cls_aiml_2025_2029', 'AIML 2025-2029', 'BAM', 'AIML-2025-2029', 'approved', 'SURYA V M', '927625BAM057', 'SYSTEM', now())
on conflict (id) do nothing;

alter table public.class_users add column if not exists classroom_id text references public.classrooms(id) on delete cascade;
alter table public.class_users add column if not exists is_super_admin boolean not null default false;
update public.class_users set classroom_id = 'cls_aiml_2025_2029' where classroom_id is null;
alter table public.class_users alter column classroom_id set not null;

-- Make SURYA V M (927625BAM057 / BAM057) the Super Admin who approves new classrooms
update public.class_users set is_super_admin = true where id = 'usr_927625bam057';

alter table public.polls add column if not exists classroom_id text references public.classrooms(id) on delete cascade;
update public.polls set classroom_id = 'cls_aiml_2025_2029' where classroom_id is null;
alter table public.polls alter column classroom_id set not null;

create index if not exists idx_classrooms_status on public.classrooms (status);
create index if not exists idx_class_users_classroom_id on public.class_users (classroom_id);
create index if not exists idx_polls_classroom_id on public.polls (classroom_id);
