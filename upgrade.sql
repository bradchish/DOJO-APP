-- Dojo Tracker: upgrade to version 3
-- Adds payments and invoices, plans, families, autopay (Stripe), grading rules,
-- leads/trials, online sign-up with waiver.
-- Run this in Supabase > SQL Editor > New query AFTER schema.sql. Safe to run more than once.

-- 1. School settings ----------------------------------------------------------
alter table public.schools
  add column if not exists default_fee numeric(10,2),
  add column if not exists payment_details text,
  add column if not exists grading_min_classes int not null default 30,
  add column if not exists grading_min_months int not null default 3,
  add column if not exists waiver_text text not null default
'I agree that martial arts training involves physical contact and a risk of injury. I confirm that the people I am signing up are fit to train, and I have told the instructors about any injuries or medical conditions. I agree to follow the instructors'' directions and the rules of the dojo. I consent to first aid being given and emergency services being called if needed. I am the person signing up, or I am the parent or legal guardian of the people I am signing up.';

-- 2. Plans --------------------------------------------------------------------
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null,
  amount numeric(10,2) not null check (amount >= 0),
  per_family boolean not null default false,  -- true = one price covers the whole family
  stripe_link text,                           -- Stripe Payment Link for autopay (optional)
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Families -----------------------------------------------------------------
create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null,
  payer_name text,
  payer_email text,
  payer_phone text,
  plan_id uuid references public.plans(id) on delete set null,
  notes text,
  stripe_customer text,
  stripe_subscription text,
  autopay text,          -- null, 'active', 'past_due', 'cancelled'
  created_at timestamptz not null default now()
);
create index if not exists families_school on public.families (school_id);
create index if not exists families_stripe on public.families (stripe_customer);

-- 4. New student fields -------------------------------------------------------
alter table public.students
  add column if not exists family_id uuid references public.families(id) on delete set null,
  add column if not exists plan_id uuid references public.plans(id) on delete set null,
  add column if not exists needs_review boolean not null default false,
  add column if not exists last_contacted date,
  add column if not exists stripe_customer text,
  add column if not exists stripe_subscription text,
  add column if not exists autopay text;
create index if not exists students_family on public.students (family_id);
create index if not exists students_stripe on public.students (stripe_customer);

-- 5. Invoices (billed to a student OR a family) -------------------------------
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  description text not null,
  amount numeric(10,2) not null check (amount >= 0),
  issued_on date not null default current_date,
  due_on date not null default (current_date + 14),
  paid_on date,
  method text,
  emailed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);
alter table public.invoices alter column student_id drop not null;
alter table public.invoices
  add column if not exists family_id uuid references public.families(id) on delete cascade,
  add column if not exists stripe_invoice_id text unique;
alter table public.invoices drop constraint if exists invoices_payer;
alter table public.invoices add constraint invoices_payer check (student_id is not null or family_id is not null);
create index if not exists invoices_school_issued on public.invoices (school_id, issued_on desc);
create index if not exists invoices_student on public.invoices (student_id, issued_on desc);
create index if not exists invoices_family on public.invoices (family_id, issued_on desc);

-- 6. Leads (enquiries and trials) ---------------------------------------------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null,                 -- contact person
  email text,
  phone text,
  student_name text,                  -- who would train (if different, e.g. a child)
  student_age text,
  interest text,                      -- class they're interested in
  source text,
  status text not null default 'new' check (status in ('new','booked','trialled','joined','lost')),
  trial_date date,
  notes text,
  student_id uuid references public.students(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists leads_school on public.leads (school_id, created_at desc);

-- 7. Signed waivers -----------------------------------------------------------
create table if not exists public.waivers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  signed_name text not null,
  signature text not null,            -- PNG image (data URL)
  waiver_text text not null,          -- exact text they agreed to
  signed_at timestamptz not null default now()
);
create index if not exists waivers_student on public.waivers (student_id);

-- 8. Security: each school only sees its own rows ----------------------------
alter table public.plans    enable row level security;
alter table public.families enable row level security;
alter table public.invoices enable row level security;
alter table public.leads    enable row level security;
alter table public.waivers  enable row level security;

drop policy if exists "school access" on public.plans;
create policy "school access" on public.plans for all to authenticated
  using (school_id = public.my_school()) with check (school_id = public.my_school());
drop policy if exists "school access" on public.families;
create policy "school access" on public.families for all to authenticated
  using (school_id = public.my_school()) with check (school_id = public.my_school());
drop policy if exists "school access" on public.invoices;
create policy "school access" on public.invoices for all to authenticated
  using (school_id = public.my_school()) with check (school_id = public.my_school());
drop policy if exists "school access" on public.leads;
create policy "school access" on public.leads for all to authenticated
  using (school_id = public.my_school()) with check (school_id = public.my_school());
drop policy if exists "school access" on public.waivers;
create policy "school access" on public.waivers for all to authenticated
  using (school_id = public.my_school()) with check (school_id = public.my_school());

-- Let signed-in staff use the new tables (newer Supabase projects don't grant this automatically).
-- Row level security above still limits each school to its own rows. The public gets no table access.
grant select, insert, update, delete on public.plans, public.families, public.invoices, public.leads, public.waivers to authenticated;
grant usage on all sequences in schema public to authenticated;

-- Version 4: class finish times, undoable gradings, version marker
alter table public.classes add column if not exists end_time time;
alter table public.gradings
  add column if not exists prev_belt text,
  add column if not exists prev_stripes int;
alter table public.schools add column if not exists schema_version int not null default 4;
update public.schools set schema_version = 4 where schema_version < 4;

-- Version 5: grading fee, and per-student totals worked out by the database
-- (the app can only fetch 1,000 rows at a time, so totals are calculated here instead).
alter table public.schools add column if not exists grading_fee numeric(10,2);

create or replace view public.student_stats with (security_invoker = true) as
select s.id as student_id,
  max(a.class_date) as last_seen,
  count(a.id)::int as total_classes,
  g.last_graded,
  (count(a.id) filter (where a.class_date >= coalesce(g.last_graded, s.joined)))::int as classes_since_grading,
  coalesce(sum(extract(epoch from (c.end_time - c.start_time)) / 60) filter (where c.end_time > c.start_time), 0)::int as minutes_trained
from public.students s
left join public.attendance a on a.student_id = s.id
left join public.classes c on c.id = a.class_id
left join lateral (select max(gr.graded_on) as last_graded from public.gradings gr where gr.student_id = s.id) g on true
group by s.id, s.joined, g.last_graded;
revoke all on public.student_stats from anon;
grant select on public.student_stats to authenticated;

alter table public.schools alter column schema_version set default 5;
update public.schools set schema_version = 5 where schema_version < 5;

-- Version 6: selling to many dojos (subscriptions) and the parents' members page ----------

-- 6a. Subscription status for each dojo. Existing dojos are "comped" (free), e.g. your own.
alter table public.schools
  add column if not exists subscription_status text not null default 'trialing',  -- trialing | active | past_due | cancelled
  add column if not exists trial_ends date not null default (current_date + 14),
  add column if not exists comped boolean not null default false,
  add column if not exists stripe_customer text,
  add column if not exists stripe_subscription text,
  add column if not exists current_period_end timestamptz;
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'schools' and column_name = 'v6_done') then
    update public.schools set comped = true;            -- dojos that existed before selling started
    alter table public.schools add column v6_done boolean not null default true;
  end if;
end $$;

-- Can the signed-in user's dojo make changes? (free trial, paying, payment retrying, or comped)
create or replace function public.school_active(p_school uuid default public.my_school()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.schools s where s.id = p_school and (
    s.comped or s.subscription_status in ('active', 'past_due')
    or (s.subscription_status = 'trialing' and s.trial_ends >= current_date)))
$$;
revoke all on function public.school_active(uuid) from public, anon;
grant execute on function public.school_active(uuid) to authenticated;

-- Owners may edit their settings, but never their own subscription fields.
revoke update on public.schools from authenticated;
grant update (name, belts, default_fee, payment_details, grading_min_classes, grading_min_months, waiver_text, grading_fee)
  on public.schools to authenticated;
drop policy if exists "update own school" on public.schools;
create policy "update own school" on public.schools for update to authenticated
  using (id = public.my_school() and public.school_active()) with check (id = public.my_school());

-- 6b. Parent logins: the dojo adds a parent's email to a family (or to one student).
create table if not exists public.guardians (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%_@_%'),
  family_id uuid references public.families(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  last_seen timestamptz,
  created_at timestamptz not null default now(),
  check (family_id is not null or student_id is not null)
);
-- (unique index for guardians is created in version 7 below)
create index if not exists guardians_email on public.guardians (email);
alter table public.guardians enable row level security;
grant select, insert, update, delete on public.guardians to authenticated;

-- 6c. Everyone reads their own dojo's data; changes need an active subscription.
do $$ declare t text; begin
  foreach t in array array['students','classes','attendance','gradings','plans','families','invoices','leads','waivers','guardians'] loop
    execute format('drop policy if exists "school access" on public.%I', t);
    execute format('drop policy if exists "school read" on public.%I', t);
    execute format('drop policy if exists "school insert" on public.%I', t);
    execute format('drop policy if exists "school update" on public.%I', t);
    execute format('drop policy if exists "school delete" on public.%I', t);
    execute format('create policy "school read" on public.%I for select to authenticated using (school_id = public.my_school())', t);
    execute format('create policy "school insert" on public.%I for insert to authenticated with check (school_id = public.my_school() and public.school_active())', t);
    execute format('create policy "school update" on public.%I for update to authenticated using (school_id = public.my_school() and public.school_active()) with check (school_id = public.my_school())', t);
    execute format('create policy "school delete" on public.%I for delete to authenticated using (school_id = public.my_school() and public.school_active())', t);
  end loop;
end $$;

-- 6d. What a signed-in parent can see. Only through these functions: parents get no
-- direct table access, so instructor notes, other families and settings stay private.
-- The login email must be verified (the emailed code does that).
create or replace function public.guardian_email() returns text
language sql stable security definer set search_path = public, auth as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

create or replace function public.guardian_overview() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_email text := public.guardian_email(); v jsonb;
begin
  if v_email is null then return jsonb_build_object('students', '[]'::jsonb, 'invoices', '[]'::jsonb, 'families', '[]'::jsonb); end if;
  update public.guardians set last_seen = now() where email = v_email;
  with g as (select * from public.guardians where email = v_email),
  kids as (
    select distinct s.* from public.students s join g on g.school_id = s.school_id
      and (g.student_id = s.id or (g.family_id is not null and s.family_id = g.family_id))
    where s.active),
  fams as (select distinct f.* from public.families f join g on g.family_id = f.id)
  select jsonb_build_object(
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'first_name', k.first_name, 'last_name', k.last_name, 'belt', k.belt, 'stripes', k.stripes,
        'dob', k.dob, 'joined', k.joined, 'phone', k.phone, 'emergency_name', k.emergency_name, 'emergency_phone', k.emergency_phone,
        'family_id', k.family_id,
        'school', (select jsonb_build_object('id', sc.id, 'name', sc.name, 'belts', sc.belts, 'grading_min_classes', sc.grading_min_classes,
                     'grading_min_months', sc.grading_min_months, 'payment_details', sc.payment_details) from public.schools sc where sc.id = k.school_id),
        'stats', (select to_jsonb(st) from public.student_stats st where st.student_id = k.id),
        'gradings', coalesce((select jsonb_agg(jsonb_build_object('belt', gr.belt, 'stripes', gr.stripes, 'graded_on', gr.graded_on) order by gr.graded_on desc)
                     from public.gradings gr where gr.student_id = k.id), '[]'::jsonb),
        'attendance', coalesce((select jsonb_agg(x order by x->>'class_date' desc) from (
                     select jsonb_build_object('class_date', a.class_date, 'class', c.name) as x
                     from public.attendance a join public.classes c on c.id = a.class_id
                     where a.student_id = k.id order by a.class_date desc limit 20) z), '[]'::jsonb)
      ) order by k.first_name) from kids k), '[]'::jsonb),
    'families', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'payer_name', f.payer_name, 'payer_phone', f.payer_phone)) from fams f), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'description', i.description, 'amount', i.amount,
        'issued_on', i.issued_on, 'due_on', i.due_on, 'paid_on', i.paid_on, 'school_id', i.school_id) order by i.issued_on desc, i.number desc)
      from public.invoices i where i.family_id in (select id from fams) or i.student_id in (select id from kids)), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- Parents can update phone numbers and emergency contacts, nothing else.
create or replace function public.guardian_update_contact(p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_email text := public.guardian_email(); r jsonb;
begin
  if v_email is null then raise exception 'Please sign in again'; end if;
  for r in select * from jsonb_array_elements(coalesce(p->'students', '[]'::jsonb)) loop
    update public.students s set
      phone = nullif(left(trim(coalesce(r->>'phone', '')), 40), ''),
      emergency_name = nullif(left(trim(coalesce(r->>'emergency_name', '')), 100), ''),
      emergency_phone = nullif(left(trim(coalesce(r->>'emergency_phone', '')), 40), '')
    where s.id = (r->>'id')::uuid and exists (select 1 from public.guardians g where g.email = v_email and g.school_id = s.school_id
      and (g.student_id = s.id or (g.family_id is not null and g.family_id = s.family_id)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p->'families', '[]'::jsonb)) loop
    update public.families f set payer_phone = nullif(left(trim(coalesce(r->>'payer_phone', '')), 40), '')
    where f.id = (r->>'id')::uuid and exists (select 1 from public.guardians g where g.email = v_email and g.family_id = f.id);
  end loop;
  return true;
end $$;

revoke all on function public.guardian_email() from public, anon;
revoke all on function public.guardian_overview() from public, anon;
revoke all on function public.guardian_update_contact(jsonb) from public, anon;
grant execute on function public.guardian_email() to authenticated;
grant execute on function public.guardian_overview() to authenticated;
grant execute on function public.guardian_update_contact(jsonb) to authenticated;

alter table public.schools alter column schema_version set default 6;
update public.schools set schema_version = 6 where schema_version < 6;

-- Version 7: online membership forms, and parent sign-in by mobile number ------------------

-- 7a. Parents can be linked by email, mobile, or both. Mobiles are stored as digits, e.g. 61412345678.
alter table public.guardians alter column email drop not null;
alter table public.guardians add column if not exists phone text check (phone is null or phone ~ '^[0-9]{8,15}$');
alter table public.guardians drop constraint if exists guardians_contact;
alter table public.guardians add constraint guardians_contact check (email is not null or phone is not null);
drop index if exists public.guardians_unique;
create unique index if not exists guardians_unique2 on public.guardians (school_id, email, phone, family_id, student_id) nulls not distinct;
create index if not exists guardians_phone on public.guardians (phone);

-- The signed-in user's verified email and verified mobile (either may be null).
create or replace function public.guardian_phone() returns text
language sql stable security definer set search_path = public, auth as $$
  select nullif(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), '') from auth.users u
  where u.id = auth.uid() and u.phone_confirmed_at is not null
$$;
-- Is this guardians row the signed-in parent?
create or replace function public.is_me(g public.guardians) returns boolean
language sql stable security definer set search_path = public as $$
  select (g.email is not null and g.email = public.guardian_email()) or (g.phone is not null and g.phone = public.guardian_phone())
$$;

-- 7b. Forms a dojo builds (fields stored as a list), and each copy sent to a student.
create table if not exists public.forms (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  title text not null,
  intro text,
  fields jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.form_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  form_id uuid references public.forms(id) on delete set null,
  student_id uuid not null references public.students(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),   -- the secret part of the parent's link
  title text not null,
  form_snapshot jsonb not null,                           -- the form as it was when sent
  sent_at timestamptz,
  completed_at timestamptz,
  answers jsonb,
  signed_name text,
  signature text,
  created_at timestamptz not null default now()
);
create index if not exists form_requests_student on public.form_requests (student_id, created_at desc);
create index if not exists form_requests_form on public.form_requests (form_id);
alter table public.forms enable row level security;
alter table public.form_requests enable row level security;
grant select, insert, update, delete on public.forms, public.form_requests to authenticated;
do $$ declare t text; begin
  foreach t in array array['forms','form_requests'] loop
    execute format('drop policy if exists "school read" on public.%I', t);
    execute format('drop policy if exists "school insert" on public.%I', t);
    execute format('drop policy if exists "school update" on public.%I', t);
    execute format('drop policy if exists "school delete" on public.%I', t);
    execute format('create policy "school read" on public.%I for select to authenticated using (school_id = public.my_school())', t);
    execute format('create policy "school insert" on public.%I for insert to authenticated with check (school_id = public.my_school() and public.school_active())', t);
    execute format('create policy "school update" on public.%I for update to authenticated using (school_id = public.my_school() and public.school_active()) with check (school_id = public.my_school())', t);
    execute format('create policy "school delete" on public.%I for delete to authenticated using (school_id = public.my_school() and public.school_active())', t);
  end loop;
end $$;

-- 7c. Filling in a form from the emailed/texted link (no login; the link's token is the key).
create or replace function public.get_form_request(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('title', r.title, 'form', r.form_snapshot, 'completed_at', r.completed_at,
    'school', sc.name, 'student', jsonb_build_object('first_name', s.first_name, 'last_name', s.last_name))
  from public.form_requests r join public.students s on s.id = r.student_id join public.schools sc on sc.id = r.school_id
  where r.token = p_token
$$;

create or replace function public.submit_form_request(p_token uuid, p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.form_requests%rowtype; v_sig text := p->>'signature'; v_name text := left(trim(coalesce(p->>'signed_name', '')), 100);
  needs_sig boolean;
begin
  select * into r from public.form_requests where token = p_token for update;
  if not found then raise exception 'This form link is not valid'; end if;
  if r.completed_at is not null then raise exception 'This form has already been filled in'; end if;
  if jsonb_typeof(p->'answers') <> 'object' or length((p->'answers')::text) > 60000 then raise exception 'Answers are missing or too long'; end if;
  needs_sig := exists (select 1 from jsonb_array_elements(r.form_snapshot->'fields') f where f->>'type' = 'signature');
  if needs_sig then
    if v_name = '' then raise exception 'Please type your full name'; end if;
    if v_sig is null or v_sig not like 'data:image/png;base64,%' or length(v_sig) > 300000 then raise exception 'Please sign in the box'; end if;
  else v_sig := null;
  end if;
  update public.form_requests set answers = p->'answers', signed_name = nullif(v_name, ''), signature = v_sig, completed_at = now()
  where id = r.id;
  return true;
end $$;

revoke all on function public.get_form_request(uuid) from public;
revoke all on function public.submit_form_request(uuid, jsonb) from public;
grant execute on function public.get_form_request(uuid) to anon, authenticated;
grant execute on function public.submit_form_request(uuid, jsonb) to anon, authenticated;
revoke all on function public.guardian_phone() from public, anon;
revoke all on function public.is_me(public.guardians) from public, anon;
grant execute on function public.guardian_phone() to authenticated;
grant execute on function public.is_me(public.guardians) to authenticated;

-- 7d. Parents' members page and contact updates now match by email OR mobile, and list forms to fill in.
create or replace function public.guardian_overview() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_email text := public.guardian_email(); v_phone text := public.guardian_phone(); v jsonb;
begin
  if v_email is null and v_phone is null then
    return jsonb_build_object('students', '[]'::jsonb, 'invoices', '[]'::jsonb, 'families', '[]'::jsonb, 'forms', '[]'::jsonb);
  end if;
  update public.guardians g set last_seen = now() where public.is_me(g);
  with g as (select * from public.guardians gg where public.is_me(gg)),
  kids as (
    select distinct s.* from public.students s join g on g.school_id = s.school_id
      and (g.student_id = s.id or (g.family_id is not null and s.family_id = g.family_id))
    where s.active),
  fams as (select distinct f.* from public.families f join g on g.family_id = f.id)
  select jsonb_build_object(
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'first_name', k.first_name, 'last_name', k.last_name, 'belt', k.belt, 'stripes', k.stripes,
        'dob', k.dob, 'joined', k.joined, 'phone', k.phone, 'emergency_name', k.emergency_name, 'emergency_phone', k.emergency_phone,
        'family_id', k.family_id,
        'school', (select jsonb_build_object('id', sc.id, 'name', sc.name, 'belts', sc.belts, 'grading_min_classes', sc.grading_min_classes,
                     'grading_min_months', sc.grading_min_months, 'payment_details', sc.payment_details) from public.schools sc where sc.id = k.school_id),
        'stats', (select to_jsonb(st) from public.student_stats st where st.student_id = k.id),
        'gradings', coalesce((select jsonb_agg(jsonb_build_object('belt', gr.belt, 'stripes', gr.stripes, 'graded_on', gr.graded_on) order by gr.graded_on desc)
                     from public.gradings gr where gr.student_id = k.id), '[]'::jsonb),
        'attendance', coalesce((select jsonb_agg(x order by x->>'class_date' desc) from (
                     select jsonb_build_object('class_date', a.class_date, 'class', c.name) as x
                     from public.attendance a join public.classes c on c.id = a.class_id
                     where a.student_id = k.id order by a.class_date desc limit 20) z), '[]'::jsonb)
      ) order by k.first_name) from kids k), '[]'::jsonb),
    'families', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'payer_name', f.payer_name, 'payer_phone', f.payer_phone)) from fams f), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'description', i.description, 'amount', i.amount,
        'issued_on', i.issued_on, 'due_on', i.due_on, 'paid_on', i.paid_on, 'school_id', i.school_id) order by i.issued_on desc, i.number desc)
      from public.invoices i where i.family_id in (select id from fams) or i.student_id in (select id from kids)), '[]'::jsonb),
    'forms', coalesce((select jsonb_agg(jsonb_build_object('token', r.token, 'title', r.title, 'student', k.first_name, 'completed_at', r.completed_at)
        order by r.completed_at nulls first, r.created_at desc)
      from public.form_requests r join kids k on k.id = r.student_id
      where r.completed_at is null or r.completed_at > now() - interval '60 days'), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function public.guardian_update_contact(p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if public.guardian_email() is null and public.guardian_phone() is null then raise exception 'Please sign in again'; end if;
  for r in select * from jsonb_array_elements(coalesce(p->'students', '[]'::jsonb)) loop
    update public.students s set
      phone = nullif(left(trim(coalesce(r->>'phone', '')), 40), ''),
      emergency_name = nullif(left(trim(coalesce(r->>'emergency_name', '')), 100), ''),
      emergency_phone = nullif(left(trim(coalesce(r->>'emergency_phone', '')), 40), '')
    where s.id = (r->>'id')::uuid and exists (select 1 from public.guardians g where public.is_me(g) and g.school_id = s.school_id
      and (g.student_id = s.id or (g.family_id is not null and g.family_id = s.family_id)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p->'families', '[]'::jsonb)) loop
    update public.families f set payer_phone = nullif(left(trim(coalesce(r->>'payer_phone', '')), 40), '')
    where f.id = (r->>'id')::uuid and exists (select 1 from public.guardians g where public.is_me(g) and g.family_id = f.id);
  end loop;
  return true;
end $$;

alter table public.schools alter column schema_version set default 7;
update public.schools set schema_version = 7 where schema_version < 7;

-- The billing functions use Supabase's server role; newer projects don't grant it table access automatically.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- 9. Public forms (no login): trial booking and sign-up -----------------------
-- These are the ONLY things the public can do. They can't read any data.

-- What the public forms need to show: school name, waiver, plans, classes.
create or replace function public.public_school(p_school uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', s.name,
    'waiver_text', s.waiver_text,
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', pl.id, 'name', pl.name, 'amount', pl.amount, 'per_family', pl.per_family) order by pl.amount)
                       from public.plans pl where pl.school_id = s.id and pl.active), '[]'::jsonb),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'weekday', c.weekday, 'start_time', c.start_time) order by c.weekday, c.start_time)
                       from public.classes c where c.school_id = s.id and c.active), '[]'::jsonb))
  from public.schools s where s.id = p_school
$$;

-- Trial / enquiry form
create or replace function public.submit_lead(p_school uuid, p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_name text := left(trim(coalesce(p->>'name', '')), 100);
  v_email text := lower(left(trim(coalesce(p->>'email', '')), 200));
  v_phone text := left(trim(coalesce(p->>'phone', '')), 40);
  v_trial date;
begin
  if coalesce(p->>'website', '') <> '' then return true; end if;   -- spam trap
  if not exists (select 1 from public.schools where id = p_school) then raise exception 'Unknown school'; end if;
  if v_name = '' then raise exception 'Please enter your name'; end if;
  if v_email = '' and v_phone = '' then raise exception 'Please enter an email or phone number'; end if;
  begin v_trial := nullif(p->>'trial_date', '')::date; exception when others then v_trial := null; end;
  insert into public.leads (school_id, name, email, phone, student_name, student_age, interest, source, trial_date, notes, status)
  values (p_school, v_name, nullif(v_email, ''), nullif(v_phone, ''),
    nullif(left(trim(coalesce(p->>'student_name', '')), 100), ''), nullif(left(trim(coalesce(p->>'student_age', '')), 20), ''),
    nullif(left(trim(coalesce(p->>'interest', '')), 100), ''), coalesce(nullif(left(trim(coalesce(p->>'source', '')), 40), ''), 'Website'),
    v_trial, nullif(left(trim(coalesce(p->>'notes', '')), 1000), ''),
    case when v_trial is null then 'new' else 'booked' end);
  return true;
end $$;

-- Sign-up form: creates the students (and a family if needed) and stores the signed waiver.
create or replace function public.submit_signup(p_school uuid, p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  people jsonb := coalesce(p->'people', '[]'::jsonb);
  person jsonb;
  v_self boolean := coalesce((p->>'self')::boolean, false);
  v_payer text := left(trim(coalesce(p->>'payer_name', '')), 100);
  v_email text := lower(left(trim(coalesce(p->>'email', '')), 200));
  v_phone text := left(trim(coalesce(p->>'phone', '')), 40);
  v_signed text := left(trim(coalesce(p->>'signed_name', '')), 100);
  v_sig text := p->>'signature';
  v_plan public.plans%rowtype;
  v_waiver text; v_belt text; v_family uuid; v_sid uuid; v_first_sid uuid;
  v_first text; v_last text; v_dob date; n int := 0;
begin
  if coalesce(p->>'website', '') <> '' then return 0; end if;     -- spam trap
  select waiver_text, belts->>0 into v_waiver, v_belt from public.schools where id = p_school;
  if not found then raise exception 'Unknown school'; end if;
  if jsonb_typeof(people) <> 'array' or jsonb_array_length(people) < 1 or jsonb_array_length(people) > 6 then
    raise exception 'Add between 1 and 6 people'; end if;
  if v_payer = '' then raise exception 'Please enter your name'; end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Please enter a valid email'; end if;
  if v_signed = '' or not coalesce((p->>'agree')::boolean, false) then raise exception 'Please read and sign the waiver'; end if;
  if v_sig is null or v_sig not like 'data:image/png;base64,%' or length(v_sig) > 300000 then raise exception 'Please sign in the box'; end if;
  begin
    select * into v_plan from public.plans where id = nullif(p->>'plan_id', '')::uuid and school_id = p_school and active;
  exception when others then v_plan := null; end;

  -- A family is created unless one adult is signing up just themselves.
  if not (v_self and jsonb_array_length(people) = 1) then
    insert into public.families (school_id, name, payer_name, payer_email, payer_phone, plan_id)
    values (p_school,
      coalesce(nullif(split_part(v_payer, ' ', array_length(string_to_array(v_payer, ' '), 1)), ''), v_payer) || ' family',
      v_payer, v_email, nullif(v_phone, ''), case when v_plan.per_family then v_plan.id end)
    returning id into v_family;
  end if;

  for person in select * from jsonb_array_elements(people) loop
    v_first := left(trim(coalesce(person->>'first_name', '')), 60);
    v_last := left(trim(coalesce(person->>'last_name', '')), 60);
    if v_first = '' then raise exception 'Each person needs a first name'; end if;
    begin v_dob := nullif(person->>'dob', '')::date; exception when others then v_dob := null; end;
    insert into public.students (school_id, first_name, last_name, email, phone, dob, emergency_name, emergency_phone,
      belt, notes, family_id, plan_id, needs_review)
    values (p_school, v_first, v_last,
      case when v_family is null then v_email end, case when v_family is null then nullif(v_phone, '') end, v_dob,
      nullif(left(trim(coalesce(p->>'emergency_name', '')), 100), ''), nullif(left(trim(coalesce(p->>'emergency_phone', '')), 40), ''),
      v_belt, nullif('Medical/injuries: ' || nullif(left(trim(coalesce(p->>'medical', '')), 1000), ''), ''),
      v_family, case when v_plan.id is not null and not v_plan.per_family then v_plan.id end, true)
    returning id into v_sid;
    v_first_sid := coalesce(v_first_sid, v_sid);
    insert into public.waivers (school_id, student_id, signed_name, signature, waiver_text)
    values (p_school, v_sid, v_signed, v_sig, v_waiver);
    n := n + 1;
  end loop;

  -- If they came through the trial form, mark that enquiry as joined.
  update public.leads set status = 'joined', student_id = v_first_sid
  where school_id = p_school and status <> 'joined' and lower(email) = v_email;
  return n;
end $$;

revoke all on function public.public_school(uuid) from public;
revoke all on function public.submit_lead(uuid, jsonb) from public;
revoke all on function public.submit_signup(uuid, jsonb) from public;
grant execute on function public.public_school(uuid) to anon, authenticated;
grant execute on function public.submit_lead(uuid, jsonb) to anon, authenticated;
grant execute on function public.submit_signup(uuid, jsonb) to anon, authenticated;
