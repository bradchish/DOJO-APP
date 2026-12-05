-- Dojo Tracker: database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- Safe to run once on a fresh project.

-- 1. Schools and staff -------------------------------------------------------
create table public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  belts jsonb not null default '["White","Blue","Purple","Brown","Black"]'::jsonb,
  created_at timestamptz not null default now()
);

create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade
);

-- Returns the school the signed-in user belongs to.
create function public.my_school() returns uuid
language sql stable security definer set search_path = public as $$
  select school_id from public.staff where user_id = auth.uid() limit 1
$$;
revoke all on function public.my_school() from public, anon;
grant execute on function public.my_school() to authenticated;

-- Called once, after the first sign-up, to create the school.
create function public.create_school(school_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'This account already has a school';
  end if;
  insert into public.schools (name) values (left(trim(school_name), 100)) returning id into new_id;
  insert into public.staff (user_id, school_id) values (auth.uid(), new_id);
  return new_id;
end $$;
revoke all on function public.create_school(text) from public, anon;
grant execute on function public.create_school(text) to authenticated;

-- 2. School data -------------------------------------------------------------
create table public.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  first_name text not null,
  last_name text not null default '',
  email text,
  phone text,
  dob date,
  emergency_name text,
  emergency_phone text,
  belt text,
  stripes int not null default 0 check (stripes between 0 and 10),
  notes text,
  active boolean not null default true,
  joined date not null default current_date,
  created_at timestamptz not null default now()
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null,
  weekday int not null check (weekday between 0 and 6), -- 0 = Sunday
  start_time time not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  class_date date not null,
  created_at timestamptz not null default now(),
  unique (student_id, class_id, class_date)
);
create index attendance_school_date on public.attendance (school_id, class_date desc);
create index attendance_student on public.attendance (student_id, class_date desc);

create table public.gradings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  belt text not null,
  stripes int not null default 0,
  graded_on date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);
create index gradings_student on public.gradings (student_id, graded_on desc);

-- 3. Security: every school only ever sees its own rows ----------------------
alter table public.schools    enable row level security;
alter table public.staff      enable row level security;
alter table public.students   enable row level security;
alter table public.classes    enable row level security;
alter table public.attendance enable row level security;
alter table public.gradings   enable row level security;

create policy "own staff row" on public.staff
  for select to authenticated using (user_id = auth.uid());

create policy "read own school" on public.schools
  for select to authenticated using (id = public.my_school());
create policy "update own school" on public.schools
  for update to authenticated using (id = public.my_school()) with check (id = public.my_school());

create policy "school access" on public.students
  for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());
create policy "school access" on public.classes
  for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());
create policy "school access" on public.attendance
  for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());
create policy "school access" on public.gradings
  for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());
