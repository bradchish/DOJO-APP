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

-- (version 10) when a family agreed to their details being stored
alter table public.students add column if not exists data_consent_at timestamptz;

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
  if v_email is null and public.guardian_phone() is null then raise exception 'Please sign in again'; end if;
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

-- Version 8: billing periods (month / school term / weeks / classes), payment methods, emailing and automatic billing ---------

-- 8a. School settings for payments and automation (owners can edit these).
alter table public.schools
  add column if not exists payment_methods jsonb not null default '{}'::jsonb,   -- bank, PayID, online link, cash, card, notes
  add column if not exists billing jsonb not null default '{}'::jsonb,           -- automatic billing settings
  add column if not exists reply_email text,                                     -- replies to invoice emails go here
  add column if not exists state text not null default 'NSW' check (state in ('NSW', 'QLD'));
grant update (payment_methods, billing, reply_email, state) on public.schools to authenticated;
-- (added in version 9, needed by automatic billing below) membership holds
alter table public.students
  add column if not exists hold_from date,
  add column if not exists hold_until date,
  add column if not exists hold_reason text;

-- 8b. Invoices know which billing period they belong to; drafts wait for the dojo to check them.
alter table public.invoices
  add column if not exists period_key text,          -- e.g. 2027-03, NSW-2027-T1, 2027-02-01_2027-03-28
  add column if not exists period_label text,        -- e.g. "March 2027", "Term 1 2027"
  add column if not exists period_start date,
  add column if not exists period_end date,
  add column if not exists draft boolean not null default false,
  add column if not exists auto_send boolean not null default false,
  add column if not exists reminder_sent_at timestamptz;
create index if not exists invoices_period on public.invoices (school_id, period_key);

-- 8c. School terms and public holidays (official 2027 dates; add new years each year).
create table if not exists public.school_terms (
  state text not null, year int not null, term int not null, starts date not null, ends date not null,
  primary key (state, year, term));
create table if not exists public.school_holidays (
  state text not null, starts date not null, ends date not null, name text not null, primary key (state, starts));
create table if not exists public.public_holidays (
  state text not null, day date not null, name text not null, primary key (state, day));
alter table public.school_terms enable row level security;
alter table public.school_holidays enable row level security;
alter table public.public_holidays enable row level security;
drop policy if exists "anyone signed in" on public.school_terms;
drop policy if exists "anyone signed in" on public.school_holidays;
drop policy if exists "anyone signed in" on public.public_holidays;
create policy "anyone signed in" on public.school_terms for select to authenticated using (true);
create policy "anyone signed in" on public.school_holidays for select to authenticated using (true);
create policy "anyone signed in" on public.public_holidays for select to authenticated using (true);
grant select on public.school_terms, public.school_holidays, public.public_holidays to authenticated;

-- NSW public schools, Eastern division (education.nsw.gov.au). Queensland state schools (education.qld.gov.au).
insert into public.school_terms values
  ('NSW', 2027, 1, '2027-02-03', '2027-04-09'), ('NSW', 2027, 2, '2027-04-29', '2027-07-02'),
  ('NSW', 2027, 3, '2027-07-20', '2027-09-24'), ('NSW', 2027, 4, '2027-10-11', '2027-12-17'),
  ('QLD', 2027, 1, '2027-01-27', '2027-03-25'), ('QLD', 2027, 2, '2027-04-12', '2027-06-25'),
  ('QLD', 2027, 3, '2027-07-12', '2027-09-17'), ('QLD', 2027, 4, '2027-10-05', '2027-12-10')
on conflict (state, year, term) do update set starts = excluded.starts, ends = excluded.ends;
insert into public.school_holidays values
  ('NSW', '2026-12-18', '2027-01-27', 'Summer holidays'), ('NSW', '2027-04-12', '2027-04-23', 'Autumn holidays'),
  ('NSW', '2027-07-05', '2027-07-16', 'Winter holidays'), ('NSW', '2027-09-27', '2027-10-08', 'Spring holidays'),
  ('NSW', '2027-12-21', '2028-01-28', 'Summer holidays'),
  ('QLD', '2026-12-12', '2027-01-26', 'Summer holidays'), ('QLD', '2027-03-26', '2027-04-11', 'Easter holidays'),
  ('QLD', '2027-06-26', '2027-07-11', 'Winter holidays'), ('QLD', '2027-09-18', '2027-10-04', 'Spring holidays'),
  ('QLD', '2027-12-11', '2028-01-23', 'Summer holidays')
on conflict (state, starts) do update set ends = excluded.ends, name = excluded.name;
insert into public.public_holidays values
  ('NSW', '2027-01-01', 'New Year''s Day'), ('NSW', '2027-01-26', 'Australia Day'), ('NSW', '2027-03-26', 'Good Friday'),
  ('NSW', '2027-03-27', 'Easter Saturday'), ('NSW', '2027-03-28', 'Easter Sunday'), ('NSW', '2027-03-29', 'Easter Monday'),
  ('NSW', '2027-04-25', 'Anzac Day'), ('NSW', '2027-04-26', 'Anzac Day (additional day)'), ('NSW', '2027-06-14', 'King''s Birthday'),
  ('NSW', '2027-10-04', 'Labour Day'), ('NSW', '2027-12-25', 'Christmas Day'), ('NSW', '2027-12-26', 'Boxing Day'),
  ('NSW', '2027-12-27', 'Christmas Day (additional day)'), ('NSW', '2027-12-28', 'Boxing Day (additional day)'),
  ('QLD', '2027-01-01', 'New Year''s Day'), ('QLD', '2027-01-26', 'Australia Day'), ('QLD', '2027-03-26', 'Good Friday'),
  ('QLD', '2027-03-27', 'The day after Good Friday'), ('QLD', '2027-03-28', 'Easter Sunday'), ('QLD', '2027-03-29', 'Easter Monday'),
  ('QLD', '2027-04-26', 'Anzac Day'), ('QLD', '2027-05-03', 'Labour Day'), ('QLD', '2027-10-04', 'King''s Birthday'),
  ('QLD', '2027-12-25', 'Christmas Day'), ('QLD', '2027-12-26', 'Boxing Day'),
  ('QLD', '2027-12-27', 'Christmas Day (additional day)'), ('QLD', '2027-12-28', 'Boxing Day (additional day)')
on conflict (state, day) do update set name = excluded.name;

-- 8d. Automatic billing: called once a day by the daily-billing function (never by the app).
-- For each dojo with automatic billing on, creates invoices when a new month or term starts.
-- billing = {"mode": "off"|"review"|"auto", "cycle": "month"|"term", "day": 1, "days_before": 14,
--            "due_days": 14, "reminders": true, "reminder_days": 7, "description": "Membership fee"}
create or replace function public.kc_create_due_invoices(p_today date default current_date) returns int
language plpgsql security definer set search_path = public as $$
declare sc record; b jsonb; v_key text; v_label text; v_start date; v_end date; t record; n int := 0;
  v_desc text; v_due date; v_draft boolean; p record;
begin
  for sc in select * from public.schools s
    where coalesce(s.billing->>'mode', 'off') in ('review', 'auto')
      and (s.comped or s.subscription_status in ('active', 'past_due') or (s.subscription_status = 'trialing' and s.trial_ends >= p_today))
  loop
    b := sc.billing; v_key := null;
    if coalesce(b->>'cycle', 'month') = 'month' then
      if extract(day from p_today)::int = least(greatest(coalesce((b->>'day')::int, 1), 1), 28) then
        v_start := date_trunc('month', p_today)::date; v_end := (v_start + interval '1 month - 1 day')::date;
        v_key := to_char(v_start, 'YYYY-MM'); v_label := trim(to_char(v_start, 'Month')) || ' ' || to_char(v_start, 'YYYY');
      end if;
    else
      select * into t from public.school_terms st where st.state = sc.state
        and st.starts - coalesce((b->>'days_before')::int, 14) = p_today;
      if found then
        v_start := t.starts; v_end := t.ends;
        v_key := t.state || '-' || t.year || '-T' || t.term; v_label := 'Term ' || t.term || ' ' || t.year;
      end if;
    end if;
    continue when v_key is null;
    continue when exists (select 1 from public.invoices i where i.school_id = sc.id and i.period_key = v_key);   -- already billed

    v_desc := coalesce(nullif(b->>'description', ''), 'Membership fee') || ' – ' || v_label;
    v_due := p_today + coalesce((b->>'due_days')::int, 14);
    v_draft := (b->>'mode') = 'review';
    -- Who pays what: a family's plan, or the sum of each child's plan (or the usual fee); students not in a family pay their own.
    for p in
      with kids as (
        select s.*, pl.amount as plan_amount from public.students s left join public.plans pl on pl.id = s.plan_id and pl.active
        where s.school_id = sc.id and s.active
          and not (s.hold_until is not null and s.hold_until >= v_start and coalesce(s.hold_from, v_start) <= v_start)),
      fam as (
        select f.id as family_id, null::uuid as student_id, f.autopay,
          coalesce(fp.amount, case when bool_and(coalesce(k.plan_amount, sc.default_fee) is not null) then sum(coalesce(k.plan_amount, sc.default_fee)) end) as amount,
          ' (' || string_agg(k.first_name, ', ' order by k.first_name) || ')' as names
        from public.families f join kids k on k.family_id = f.id left join public.plans fp on fp.id = f.plan_id and fp.active
        where f.school_id = sc.id group by f.id, f.autopay, fp.amount),
      solo as (
        select null::uuid as family_id, k.id as student_id, k.autopay, coalesce(k.plan_amount, sc.default_fee) as amount, '' as names
        from kids k where k.family_id is null or not exists (select 1 from public.families f where f.id = k.family_id))
      select * from fam union all select * from solo
    loop
      continue when p.amount is null or p.amount <= 0 or coalesce(p.autopay, '') = 'active';
      insert into public.invoices (school_id, family_id, student_id, description, amount, due_on, period_key, period_label,
        period_start, period_end, draft, auto_send)
      values (sc.id, p.family_id, p.student_id, v_desc || p.names, p.amount, v_due, v_key, v_label, v_start, v_end, v_draft, not v_draft);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.kc_create_due_invoices(date) from public, anon, authenticated;
grant execute on function public.kc_create_due_invoices(date) to service_role;

-- 8e. Parents' members page: hide drafts, show the dojo's payment methods.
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
                     'grading_min_months', sc.grading_min_months, 'payment_details', sc.payment_details, 'payment_methods', sc.payment_methods) from public.schools sc where sc.id = k.school_id),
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
      from public.invoices i where not i.draft and (i.family_id in (select id from fams) or i.student_id in (select id from kids))), '[]'::jsonb),
    'forms', coalesce((select jsonb_agg(jsonb_build_object('token', r.token, 'title', r.title, 'student', k.first_name, 'completed_at', r.completed_at)
        order by r.completed_at nulls first, r.created_at desc)
      from public.form_requests r join kids k on k.id = r.student_id
      where r.completed_at is null or r.completed_at > now() - interval '60 days'), '[]'::jsonb)
  ) into v;
  return v;
end $$;


alter table public.schools alter column schema_version set default 8;
update public.schools set schema_version = 8 where schema_version < 8;


-- Version 9: instructors, holds, syllabus, grading days, announcements, self check-in, reports ---------------

-- 9a. Staff roles. Owners see everything; instructors can't see payments or change settings.
alter table public.staff add column if not exists role text not null default 'owner';
alter table public.staff add column if not exists created_at timestamptz not null default now();
alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('owner', 'instructor'));

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner')
$$;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- Invitations: the owner adds an instructor's email; when that person signs in with it, they join the dojo.
create table if not exists public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%_@_%'),
  role text not null default 'instructor' check (role in ('owner', 'instructor')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (school_id, email));
alter table public.staff_invites enable row level security;
grant select, insert, update, delete on public.staff_invites to authenticated;
drop policy if exists "owners manage invites" on public.staff_invites;
create policy "owners manage invites" on public.staff_invites for all to authenticated
  using (school_id = public.my_school() and public.is_owner())
  with check (school_id = public.my_school() and public.is_owner() and public.school_active());

drop policy if exists "own staff row" on public.staff;
drop policy if exists "staff read" on public.staff;
drop policy if exists "owner updates staff" on public.staff;
drop policy if exists "owner removes staff" on public.staff;
create policy "staff read" on public.staff for select to authenticated
  using (user_id = auth.uid() or (school_id = public.my_school() and public.is_owner()));
create policy "owner updates staff" on public.staff for update to authenticated
  using (school_id = public.my_school() and public.is_owner() and user_id <> auth.uid()) with check (school_id = public.my_school());
create policy "owner removes staff" on public.staff for delete to authenticated
  using (school_id = public.my_school() and public.is_owner() and user_id <> auth.uid());
revoke insert, update, delete on public.staff from authenticated;
grant select, delete on public.staff to authenticated;
grant update (role) on public.staff to authenticated;

-- The team list for the owner (with each person's sign-in email).
create or replace function public.staff_list() returns table (user_id uuid, email text, role text, last_sign_in_at timestamptz, is_me boolean)
language sql stable security definer set search_path = public, auth as $$
  select s.user_id, u.email::text, s.role, u.last_sign_in_at, s.user_id = auth.uid()
  from public.staff s join auth.users u on u.id = s.user_id
  where s.school_id = public.my_school() and public.is_owner()
  order by s.created_at
$$;
-- Called after signing in: if a dojo invited this (verified) email, join it.
create or replace function public.accept_staff_invite() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_email text := public.guardian_email(); inv record; v_school uuid;
begin
  select school_id into v_school from public.staff where user_id = auth.uid();
  if v_school is not null then return v_school; end if;
  if v_email is null then return null; end if;
  select * into inv from public.staff_invites where email = v_email and accepted_at is null order by created_at desc limit 1;
  if not found then return null; end if;
  insert into public.staff (user_id, school_id, role) values (auth.uid(), inv.school_id, inv.role);
  update public.staff_invites set accepted_at = now() where id = inv.id;
  return inv.school_id;
end $$;
revoke all on function public.staff_list() from public, anon;
revoke all on function public.accept_staff_invite() from public, anon;
grant execute on function public.staff_list() to authenticated;
grant execute on function public.accept_staff_invite() to authenticated;

-- Only owners change settings, see invoices, or change plans.
drop policy if exists "update own school" on public.schools;
create policy "update own school" on public.schools for update to authenticated
  using (id = public.my_school() and public.is_owner() and public.school_active()) with check (id = public.my_school());
drop policy if exists "school read" on public.invoices;
drop policy if exists "school insert" on public.invoices;
drop policy if exists "school update" on public.invoices;
drop policy if exists "school delete" on public.invoices;
create policy "school read" on public.invoices for select to authenticated using (school_id = public.my_school() and public.is_owner());
create policy "school insert" on public.invoices for insert to authenticated with check (school_id = public.my_school() and public.is_owner() and public.school_active());
create policy "school update" on public.invoices for update to authenticated using (school_id = public.my_school() and public.is_owner() and public.school_active()) with check (school_id = public.my_school());
create policy "school delete" on public.invoices for delete to authenticated using (school_id = public.my_school() and public.is_owner() and public.school_active());
drop policy if exists "school insert" on public.plans;
drop policy if exists "school update" on public.plans;
drop policy if exists "school delete" on public.plans;
create policy "school insert" on public.plans for insert to authenticated with check (school_id = public.my_school() and public.is_owner() and public.school_active());
create policy "school update" on public.plans for update to authenticated using (school_id = public.my_school() and public.is_owner() and public.school_active()) with check (school_id = public.my_school());
create policy "school delete" on public.plans for delete to authenticated using (school_id = public.my_school() and public.is_owner() and public.school_active());

-- 9b. School settings for stripes, syllabus and accounting exports.
alter table public.schools
  add column if not exists max_stripes int not null default 4 check (max_stripes between 0 and 10),
  add column if not exists grading_need_syllabus boolean not null default false,
  add column if not exists accounting jsonb not null default '{}'::jsonb;
grant update (max_stripes, grading_need_syllabus, accounting) on public.schools to authenticated;

-- 9c. When a student is archived (for the "members lost" report).
alter table public.students add column if not exists archived_on date;
update public.students s set archived_on = coalesce((select max(a.class_date) from public.attendance a where a.student_id = s.id), s.joined)
  where not s.active and s.archived_on is null;
create or replace function public.kc_archived_on() returns trigger language plpgsql as $$
begin
  if new.active is distinct from old.active then new.archived_on := case when new.active then null else current_date end; end if;
  return new;
end $$;
drop trigger if exists students_archived_on on public.students;
create trigger students_archived_on before update of active on public.students for each row execute function public.kc_archived_on();

-- 9d. Syllabus: what a student must know to be graded to each belt, and what each student has passed.
create table if not exists public.syllabus_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  belt text not null,                       -- the belt these are needed FOR
  category text not null default '',        -- e.g. Kihon, Kata, Kumite, Terminology
  name text not null,
  sort int not null default 0,
  created_at timestamptz not null default now());
create index if not exists syllabus_items_belt on public.syllabus_items (school_id, belt, sort);
create table if not exists public.student_skills (
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  item_id uuid not null references public.syllabus_items(id) on delete cascade,
  done_on date not null default current_date,
  primary key (student_id, item_id));

-- 9e. Grading days: an event, who's grading, results, certificates.
create table if not exists public.grading_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null default 'Grading',
  held_on date not null,
  starts_at time,
  location text,
  fee numeric(10,2),
  signer text,                              -- name printed under the signature line on certificates
  notes text,
  status text not null default 'planned' check (status in ('planned', 'done')),
  created_at timestamptz not null default now());
create table if not exists public.grading_entries (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  event_id uuid not null references public.grading_events(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  from_belt text, from_stripes int not null default 0,
  to_belt text, to_stripes int not null default 0,
  result text not null default 'invited' check (result in ('invited', 'pass', 'fail', 'absent')),
  invoice_id uuid references public.invoices(id) on delete set null,
  grading_id uuid references public.gradings(id) on delete set null,
  invited_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, student_id));

-- 9f. Announcements shown on the members page (and optionally emailed).
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  body text not null default '' check (length(body) <= 4000),
  class_id uuid references public.classes(id) on delete set null,   -- null = everyone
  expires_on date,
  emailed_at timestamptz,
  created_at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['syllabus_items','student_skills','grading_events','grading_entries','announcements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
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

-- 9g. Who an email reaches: each student's own email, or their family's payer. One email per address.
drop function if exists public.kc_announcement_recipients(uuid);
drop function if exists public.kc_contacts(uuid, uuid[]);
drop function if exists public.kc_contacts(uuid, uuid[], text);
-- self = the email belongs to the student themself (so messages say "you" instead of their name).
create or replace function public.kc_contacts(p_school uuid, p_ids uuid[]) returns table (email text, first_name text, students text, self boolean)
language sql stable security definer set search_path = public as $$
  with c as (
    select lower(trim(coalesce(nullif(trim(s.email), ''), f.payer_email))) as email,
      case when nullif(trim(s.email), '') is not null then s.first_name else coalesce(nullif(split_part(trim(f.payer_name), ' ', 1), ''), '') end as first_name,
      s.first_name as kid, nullif(trim(s.email), '') is not null as own
    from public.students s left join public.families f on f.id = s.family_id
    where s.school_id = p_school and s.id = any(p_ids))
  select email, min(first_name), string_agg(distinct kid, ' and '), bool_and(own) from c where email like '%_@_%' group by email
$$;
create or replace function public.kc_announcement_recipients(p_id uuid) returns table (email text, first_name text, students text, self boolean)
language sql stable security definer set search_path = public as $$
  select r.* from public.announcements a,
    lateral public.kc_contacts(a.school_id, array(
      select s.id from public.students s where s.school_id = a.school_id and s.active
        and (a.class_id is null or exists (select 1 from public.attendance x where x.student_id = s.id and x.class_id = a.class_id
                                           and x.class_date >= current_date - 56)))) r
  where a.id = p_id
$$;
revoke all on function public.kc_contacts(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.kc_announcement_recipients(uuid) from public, anon, authenticated;
grant execute on function public.kc_contacts(uuid, uuid[]) to service_role;
grant execute on function public.kc_announcement_recipients(uuid) to service_role;

-- 9h. Self check-in. The class "on now" opens 45 minutes before it starts and closes 15 minutes after it finishes.
create or replace function public.kc_local_now(p_school uuid) returns timestamp
language sql stable security definer set search_path = public as $$
  select now() at time zone (case (select state from public.schools where id = p_school) when 'QLD' then 'Australia/Brisbane' else 'Australia/Sydney' end)
$$;
create or replace function public.kc_class_now(p_school uuid) returns public.classes
language sql stable security definer set search_path = public as $$
  select c.* from public.classes c, (select public.kc_local_now(p_school) as t) n
  where c.school_id = p_school and c.active and c.weekday = extract(dow from n.t)::int
    and n.t::time >= c.start_time - interval '45 minutes'
    and n.t::time <= coalesce(c.end_time, c.start_time + interval '90 minutes') + interval '15 minutes'
  order by abs(extract(epoch from (n.t::time - c.start_time))) limit 1
$$;
-- A signed-in parent (or adult student) checks a child in to the class that's on now.
create or replace function public.guardian_checkin(p_student uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k public.students; c public.classes; d date;
begin
  select s.* into k from public.students s where s.id = p_student and s.active
    and exists (select 1 from public.guardians g where public.is_me(g) and g.school_id = s.school_id
                and (g.student_id = s.id or (g.family_id is not null and g.family_id = s.family_id)));
  if not found then raise exception 'Student not found'; end if;
  if not public.school_active(k.school_id) then raise exception 'Check-in is paused for this dojo'; end if;
  c := public.kc_class_now(k.school_id);
  if c.id is null then raise exception 'No class is on right now. Check-in opens 45 minutes before class starts.'; end if;
  d := public.kc_local_now(k.school_id)::date;
  insert into public.attendance (school_id, student_id, class_id, class_date) values (k.school_id, k.id, c.id, d)
    on conflict (student_id, class_id, class_date) do nothing;
  return jsonb_build_object('class', c.name, 'start_time', c.start_time, 'date', d);
end $$;
revoke all on function public.kc_local_now(uuid) from public, anon;
revoke all on function public.kc_class_now(uuid) from public, anon;
revoke all on function public.guardian_checkin(uuid) from public, anon;
grant execute on function public.kc_local_now(uuid) to authenticated;
grant execute on function public.kc_class_now(uuid) to authenticated;
grant execute on function public.guardian_checkin(uuid) to authenticated;

-- 9i. Monthly report for the owner: members, new and lost, attendance, money.
create or replace function public.school_report(p_months int default 12) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_school uuid := public.my_school(); v jsonb;
begin
  if v_school is null or not public.is_owner() then raise exception 'Only the dojo owner can see reports'; end if;
  with m as (
    select g::date as m_start, least((g + interval '1 month - 1 day')::date, current_date) as m_end
    from generate_series(date_trunc('month', current_date) - make_interval(months => greatest(1, least(p_months, 36)) - 1),
                         date_trunc('month', current_date), interval '1 month') g)
  select jsonb_build_object(
    'months', (select jsonb_agg(jsonb_build_object(
        'month', to_char(m.m_start, 'YYYY-MM'), 'start', m.m_start, 'end', m.m_end,
        'active', (select count(*) from public.students s where s.school_id = v_school and s.joined <= m.m_end
                     and (s.archived_on is null or s.archived_on > m.m_end) and (s.active or s.archived_on is not null)),
        'new', (select count(*) from public.students s where s.school_id = v_school and s.joined between m.m_start and m.m_end),
        'lost', (select count(*) from public.students s where s.school_id = v_school and s.archived_on between m.m_start and m.m_end),
        'checkins', (select count(*) from public.attendance a where a.school_id = v_school and a.class_date between m.m_start and m.m_end),
        'training', (select count(distinct a.student_id) from public.attendance a where a.school_id = v_school and a.class_date between m.m_start and m.m_end),
        'invoiced', (select coalesce(sum(i.amount), 0) from public.invoices i where i.school_id = v_school and not i.draft and i.issued_on between m.m_start and m.m_end),
        'collected', (select coalesce(sum(i.amount), 0) from public.invoices i where i.school_id = v_school and i.paid_on between m.m_start and m.m_end)
      ) order by m.m_start) from m),
    'owing', (select coalesce(sum(amount), 0) from public.invoices where school_id = v_school and paid_on is null and not draft),
    'overdue', (select coalesce(sum(amount), 0) from public.invoices where school_id = v_school and paid_on is null and not draft and due_on < current_date),
    'on_hold', (select count(*) from public.students s where s.school_id = v_school and s.active and s.hold_until >= current_date and coalesce(s.hold_from, current_date) <= current_date),
    'active_now', (select count(*) from public.students where school_id = v_school and active)
  ) into v;
  return v;
end $$;
revoke all on function public.school_report(int) from public, anon;
grant execute on function public.school_report(int) to authenticated;

-- 9j. Members page: announcements, syllabus progress, holds, and checking in to the class that's on now.
create or replace function public.guardian_overview() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_email text := public.guardian_email(); v_phone text := public.guardian_phone(); v jsonb;
begin
  if v_email is null and v_phone is null then
    return jsonb_build_object('students', '[]'::jsonb, 'invoices', '[]'::jsonb, 'families', '[]'::jsonb, 'forms', '[]'::jsonb, 'announcements', '[]'::jsonb);
  end if;
  update public.guardians g set last_seen = now() where public.is_me(g);
  with g as (select * from public.guardians gg where public.is_me(gg)),
  kids as (
    select distinct s.* from public.students s join g on g.school_id = s.school_id
      and (g.student_id = s.id or (g.family_id is not null and s.family_id = g.family_id))
    where s.active),
  fams as (select distinct f.* from public.families f join g on g.family_id = f.id),
  nowc as (select sc.id as school_id, c.id, c.name, c.start_time, public.kc_local_now(sc.id)::date as d
           from public.schools sc, lateral public.kc_class_now(sc.id) c
           where sc.id in (select school_id from kids) and c.id is not null)
  select jsonb_build_object(
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'first_name', k.first_name, 'last_name', k.last_name, 'belt', k.belt, 'stripes', k.stripes,
        'dob', k.dob, 'joined', k.joined, 'phone', k.phone, 'emergency_name', k.emergency_name, 'emergency_phone', k.emergency_phone,
        'family_id', k.family_id,
        'on_hold_until', case when k.hold_until >= current_date and coalesce(k.hold_from, current_date) <= current_date then k.hold_until end,
        'school', (select jsonb_build_object('id', sc.id, 'name', sc.name, 'belts', sc.belts, 'grading_min_classes', sc.grading_min_classes,
                     'grading_min_months', sc.grading_min_months, 'grading_need_syllabus', sc.grading_need_syllabus,
                     'payment_details', sc.payment_details, 'payment_methods', sc.payment_methods) from public.schools sc where sc.id = k.school_id),
        'stats', (select to_jsonb(st) from public.student_stats st where st.student_id = k.id),
        'gradings', coalesce((select jsonb_agg(jsonb_build_object('belt', gr.belt, 'stripes', gr.stripes, 'graded_on', gr.graded_on) order by gr.graded_on desc)
                     from public.gradings gr where gr.student_id = k.id), '[]'::jsonb),
        'attendance', coalesce((select jsonb_agg(x order by x->>'class_date' desc) from (
                     select jsonb_build_object('class_date', a.class_date, 'class', c.name) as x
                     from public.attendance a join public.classes c on c.id = a.class_id
                     where a.student_id = k.id order by a.class_date desc limit 20) z), '[]'::jsonb),
        'skills', coalesce((select jsonb_agg(jsonb_build_object('belt', si.belt, 'category', si.category, 'name', si.name,
                       'done', exists (select 1 from public.student_skills ss where ss.student_id = k.id and ss.item_id = si.id))
                       order by si.sort, si.created_at)
                     from public.syllabus_items si join public.schools sc on sc.id = si.school_id
                     where si.school_id = k.school_id and si.belt = (
                       select nb.b from jsonb_array_elements_text(sc.belts) with ordinality nb(b, n)
                       where nb.n = (select cb.n from jsonb_array_elements_text(sc.belts) with ordinality cb(b, n) where cb.b = k.belt limit 1) + 1)), '[]'::jsonb),
        'class_now', (select jsonb_build_object('name', n.name, 'start_time', n.start_time,
                       'checked_in', exists (select 1 from public.attendance a where a.student_id = k.id and a.class_id = n.id and a.class_date = n.d))
                     from nowc n where n.school_id = k.school_id)
      ) order by k.first_name) from kids k), '[]'::jsonb),
    'families', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'payer_name', f.payer_name, 'payer_phone', f.payer_phone)) from fams f), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'description', i.description, 'amount', i.amount,
        'issued_on', i.issued_on, 'due_on', i.due_on, 'paid_on', i.paid_on, 'school_id', i.school_id) order by i.issued_on desc, i.number desc)
      from public.invoices i where not i.draft and (i.family_id in (select id from fams) or i.student_id in (select id from kids))), '[]'::jsonb),
    'forms', coalesce((select jsonb_agg(jsonb_build_object('token', r.token, 'title', r.title, 'student', k.first_name, 'completed_at', r.completed_at)
        order by r.completed_at nulls first, r.created_at desc)
      from public.form_requests r join kids k on k.id = r.student_id
      where r.completed_at is null or r.completed_at > now() - interval '60 days'), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', an.id, 'title', an.title, 'body', an.body, 'created_at', an.created_at,
        'school', (select name from public.schools where id = an.school_id)) order by an.created_at desc)
      from public.announcements an
      where an.school_id in (select school_id from kids) and (an.expires_on is null or an.expires_on >= current_date)
        and (an.class_id is null or exists (select 1 from public.attendance x join kids k on k.id = x.student_id
              where x.class_id = an.class_id and x.class_date >= current_date - 56))), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- 9k. Plans by size. Each plan covers a number of ACTIVE students (archived and on-hold students don't count).
--     Free trials and free (comped) dojos have no limit. Logins are unlimited on every plan.
--     Change the numbers here (and PLANS in app.js) if you change your plans.
alter table public.schools add column if not exists plan text;
alter table public.schools drop constraint if exists schools_plan_check;
alter table public.schools add constraint schools_plan_check check (plan is null or plan in ('starter', 'club', 'academy'));
create or replace function public.kc_plan_limit(p_plan text) returns int
language sql immutable as $$
  select case p_plan when 'starter' then 50 when 'club' then 150 else null end
$$;
create or replace function public.kc_student_count(p_school uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.students s
  where s.school_id = p_school and s.active
    and not (s.hold_until is not null and s.hold_until >= current_date and coalesce(s.hold_from, current_date) <= current_date)
$$;
-- The limit that applies right now (null = no limit).
create or replace function public.kc_school_limit(p_school uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when sc.comped or sc.subscription_status = 'trialing' then null else public.kc_plan_limit(sc.plan) end
  from public.schools sc where sc.id = p_school
$$;
-- For the app: which plan, how many students count, and the limit.
create or replace function public.plan_usage() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('plan', sc.plan, 'used', public.kc_student_count(sc.id), 'limit', public.kc_school_limit(sc.id),
    'limits', jsonb_build_object('starter', public.kc_plan_limit('starter'), 'club', public.kc_plan_limit('club'), 'academy', public.kc_plan_limit('academy')))
  from public.schools sc where sc.id = public.my_school()
$$;
revoke all on function public.kc_student_count(uuid) from public, anon, authenticated;
revoke all on function public.kc_school_limit(uuid) from public, anon, authenticated;
revoke all on function public.plan_usage() from public, anon;
grant execute on function public.kc_student_count(uuid) to service_role;
grant execute on function public.kc_school_limit(uuid) to service_role;
grant execute on function public.plan_usage() to authenticated;
-- Staff can't add (or bring back) a student past the plan's limit. Online sign-ups from families still
-- go through, so no family is turned away; the dojo is then asked to move up a plan.
create or replace function public.kc_check_plan_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_limit int; v_used int; v_plan text;
begin
  if not new.active or (tg_op = 'UPDATE' and old.active) then return new; end if;
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'authenticated' then return new; end if;
  v_limit := public.kc_school_limit(new.school_id);
  if v_limit is null then return new; end if;
  v_used := public.kc_student_count(new.school_id);
  if v_used >= v_limit then
    select initcap(plan) into v_plan from public.schools where id = new.school_id;
    raise exception 'PLAN_LIMIT: Your % plan covers % active students and you have %. Move up a plan in Settings › Subscription, or archive students who have left.', v_plan, v_limit, v_used;
  end if;
  return new;
end $$;
drop trigger if exists students_plan_limit on public.students;
create trigger students_plan_limit before insert or update of active on public.students for each row execute function public.kc_check_plan_limit();

alter table public.schools alter column schema_version set default 9;
update public.schools set schema_version = 9 where schema_version < 9;


-- Version 10: files and videos, messages and dojo chat, parent settings, updatable forms, consent ----------------

-- Form columns used below: when consent was given, when a parent last updated it, and earlier versions.
alter table public.form_requests add column if not exists consent_at timestamptz;
alter table public.form_requests add column if not exists updated_at timestamptz;
alter table public.form_requests add column if not exists history jsonb not null default '[]'::jsonb;

-- 10a. Parent settings: the name they show in messages, which emails they want, and privacy consent.
create table if not exists public.parent_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (length(display_name) <= 60),
  notify jsonb not null default '{}'::jsonb,       -- {"announcements": false, ...}; missing = on
  consent_at timestamptz,
  consent_declined_at timestamptz,
  updated_at timestamptz not null default now());
alter table public.parent_profiles enable row level security;
grant select, insert, update on public.parent_profiles to authenticated;
drop policy if exists "own profile" on public.parent_profiles;
create policy "own profile" on public.parent_profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Staff can see whether a student's family agreed to their details being stored (sign-up, forms or members page).
create or replace function public.student_consent(p_student uuid) returns jsonb
language sql stable security definer set search_path = public, auth as $$
  with pp as (
    select pp.consent_at, pp.consent_declined_at
    from public.students s
    join public.guardians g on g.school_id = s.school_id and (g.student_id = s.id or (g.family_id is not null and g.family_id = s.family_id))
    join auth.users u on (g.email is not null and lower(u.email) = g.email) or (g.phone is not null and u.phone = ltrim(g.phone, '+'))
    join public.parent_profiles pp on pp.user_id = u.id
    where s.id = p_student)
  select jsonb_build_object(
    'signup', s.data_consent_at,
    'form', (select max(r.consent_at) from public.form_requests r where r.student_id = s.id),
    'members_page', (select max(consent_at) from pp),
    'declined', (select max(consent_declined_at) from pp where consent_at is null))
  from public.students s where s.id = p_student and s.school_id = public.my_school()
$$;
revoke all on function public.student_consent(uuid) from public, anon;
grant execute on function public.student_consent(uuid) to authenticated;

-- Emails respect each parent's choices. p_kind: 'announcements', 'messages' or 'progress' (null = always send, e.g. invoices).
drop function if exists public.kc_announcement_recipients(uuid);
drop function if exists public.kc_contacts(uuid, uuid[]);
drop function if exists public.kc_contacts(uuid, uuid[], text);
create or replace function public.kc_contacts(p_school uuid, p_ids uuid[], p_kind text default null)
returns table (email text, first_name text, students text, self boolean)
language sql stable security definer set search_path = public, auth as $$
  with c as (
    select lower(trim(coalesce(nullif(trim(s.email), ''), f.payer_email))) as email,
      case when nullif(trim(s.email), '') is not null then s.first_name else coalesce(nullif(split_part(trim(f.payer_name), ' ', 1), ''), '') end as first_name,
      s.first_name as kid, nullif(trim(s.email), '') is not null as own
    from public.students s left join public.families f on f.id = s.family_id
    where s.school_id = p_school and s.id = any(p_ids))
  select c.email, min(c.first_name), string_agg(distinct c.kid, ' and '), bool_and(c.own) from c
  where c.email like '%_@_%'
    and (p_kind is null or not exists (select 1 from auth.users u join public.parent_profiles pp on pp.user_id = u.id
                                       where lower(u.email) = c.email and pp.notify ->> p_kind = 'false'))
  group by c.email
$$;
create or replace function public.kc_announcement_recipients(p_id uuid) returns table (email text, first_name text, students text, self boolean)
language sql stable security definer set search_path = public as $$
  select r.* from public.announcements a,
    lateral public.kc_contacts(a.school_id, array(
      select s.id from public.students s where s.school_id = a.school_id and s.active
        and (a.class_id is null or exists (select 1 from public.attendance x where x.student_id = s.id and x.class_id = a.class_id
                                           and x.class_date >= current_date - 56))), 'announcements') r
  where a.id = p_id
$$;
revoke all on function public.kc_contacts(uuid, uuid[], text) from public, anon, authenticated;
revoke all on function public.kc_announcement_recipients(uuid) from public, anon, authenticated;
grant execute on function public.kc_contacts(uuid, uuid[], text) to service_role;
grant execute on function public.kc_announcement_recipients(uuid) to service_role;

-- Has a parent turned off this kind of email? (Used by the send-email function.)
create or replace function public.kc_parent_opted_out(p_email text, p_kind text) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u join public.parent_profiles pp on pp.user_id = u.id
                 where lower(u.email) = lower(p_email) and pp.notify ->> p_kind = 'false')
$$;
revoke all on function public.kc_parent_opted_out(text, text) from public, anon, authenticated;
grant execute on function public.kc_parent_opted_out(text, text) to service_role;

-- 10b. Files: the dojo's library (syllabus, grading, forms, videos), announcement photos and videos,
--      and documents on a student's record (which their parents can also add). Stored privately in
--      Supabase Storage (bucket "dojo-files") and only ever shown through short-lived links.
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  kind text not null default 'library' check (kind in ('library', 'announcement', 'student')),
  title text not null check (length(title) between 1 and 150),
  description text check (length(description) <= 1000),
  category text not null default 'General',
  belt text,
  student_id uuid references public.students(id) on delete cascade,
  announcement_id uuid references public.announcements(id) on delete cascade,
  path text,                     -- school_id/file_id/name in the bucket (null for a link)
  url text check (url is null or url like 'https://%'),   -- a YouTube / Vimeo / Google Drive link instead of an upload
  mime text, size bigint,
  parents boolean not null default true,       -- library: can parents see it?
  uploaded_by uuid default auth.uid(),
  by_parent boolean not null default false,
  uploaded boolean not null default false,     -- set once the file has actually been stored
  created_at timestamptz not null default now(),
  check (path is not null or url is not null),
  check (path is null or path like school_id::text || '/' || id::text || '/%'),
  check (kind <> 'student' or student_id is not null),
  check (kind <> 'announcement' or announcement_id is not null));
create index if not exists files_school on public.files (school_id, kind, created_at desc);
alter table public.files enable row level security;
grant select, insert, update, delete on public.files to authenticated;
drop policy if exists "school read" on public.files;
drop policy if exists "school insert" on public.files;
drop policy if exists "school update" on public.files;
drop policy if exists "school delete" on public.files;
create policy "school read" on public.files for select to authenticated using (school_id = public.my_school());
create policy "school insert" on public.files for insert to authenticated with check (school_id = public.my_school() and public.school_active() and not by_parent and not uploaded);
create policy "school update" on public.files for update to authenticated using (school_id = public.my_school() and public.school_active()) with check (school_id = public.my_school());
create policy "school delete" on public.files for delete to authenticated using (school_id = public.my_school());
revoke update on public.files from authenticated;
grant update (title, description, category, belt, parents) on public.files to authenticated;

-- Is this person a parent (or adult student) of anyone at this dojo / of this student?
create or replace function public.kc_parent_of_school(p_school uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.guardians g join public.students s on s.school_id = g.school_id
                   and (g.student_id = s.id or (g.family_id is not null and g.family_id = s.family_id))
                 where public.is_me(g) and g.school_id = p_school and s.active)
$$;
create or replace function public.kc_parent_of_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.guardians g join public.students s on s.id = p_student and s.school_id = g.school_id
                   and (g.student_id = s.id or (g.family_id is not null and g.family_id = s.family_id))
                 where public.is_me(g))
$$;
-- Which of these files may the signed-in person open? (Used by the "files" function.)
create or replace function public.kc_readable_files(p_ids uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select f.id from public.files f
  where f.id = any(p_ids) and (
    f.school_id = public.my_school()
    or (f.kind = 'library' and f.parents and public.kc_parent_of_school(f.school_id))
    or (f.kind = 'announcement' and public.kc_parent_of_school(f.school_id)
        and exists (select 1 from public.announcements a where a.id = f.announcement_id and (a.expires_on is null or a.expires_on >= current_date - 30)))
    or (f.kind = 'student' and public.kc_parent_of_student(f.student_id)))
$$;
-- May they upload this file's contents (once) or delete it?
create or replace function public.kc_writable_file(p_id uuid, p_delete boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.files f where f.id = p_id and (
    (f.school_id = public.my_school() and (p_delete or public.school_active()))
    or (f.by_parent and f.uploaded_by = auth.uid() and public.kc_parent_of_student(f.student_id))))
$$;
-- The library, announcement attachments and their children's documents, for the members page.
create or replace function public.guardian_files() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'title', f.title, 'description', f.description,
      'category', f.category, 'belt', f.belt, 'student_id', f.student_id, 'announcement_id', f.announcement_id,
      'mime', f.mime, 'size', f.size, 'url', f.url, 'has_file', f.path is not null, 'by_parent', f.by_parent,
      'mine', f.uploaded_by = auth.uid(), 'school_id', f.school_id, 'created_at', f.created_at) order by f.created_at desc), '[]'::jsonb)
  from public.files f
  where (f.path is null or f.uploaded) and f.id in (select public.kc_readable_files(array(
    select x.id from public.files x where x.school_id in (select g.school_id from public.guardians g where public.is_me(g)))))
$$;
-- A parent adds a document (e.g. a filled-in paper form) to their child's record.
create or replace function public.guardian_add_file(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_student uuid := (p->>'student_id')::uuid; v_school uuid; v_id uuid := gen_random_uuid();
  v_name text := regexp_replace(left(coalesce(p->>'name', 'file'), 80), '[^A-Za-z0-9._-]+', '_', 'g');
begin
  if not public.kc_parent_of_student(v_student) then raise exception 'Student not found'; end if;
  select school_id into v_school from public.students where id = v_student;
  if not public.school_active(v_school) then raise exception 'Uploads are paused for this dojo'; end if;
  if coalesce((p->>'size')::bigint, 0) > 52428800 then raise exception 'That file is too big (50 MB at most)'; end if;
  if (select count(*) from public.files where by_parent and uploaded_by = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many uploads today. Please try again tomorrow.'; end if;
  insert into public.files (id, school_id, kind, title, category, student_id, path, mime, size, parents, uploaded_by, by_parent)
  values (v_id, v_school, 'student', left(coalesce(nullif(trim(p->>'title'), ''), v_name), 150), 'Documents', v_student,
          v_school || '/' || v_id || '/' || v_name, left(p->>'mime', 100), (p->>'size')::bigint, true, auth.uid(), true);
  return jsonb_build_object('id', v_id, 'path', v_school || '/' || v_id || '/' || v_name);
end $$;
revoke all on function public.kc_parent_of_school(uuid) from public, anon;
revoke all on function public.kc_parent_of_student(uuid) from public, anon;
revoke all on function public.kc_readable_files(uuid[]) from public, anon;
revoke all on function public.kc_writable_file(uuid, boolean) from public, anon;
revoke all on function public.guardian_files() from public, anon;
revoke all on function public.guardian_add_file(jsonb) from public, anon;
grant execute on function public.kc_parent_of_school(uuid) to authenticated;
grant execute on function public.kc_parent_of_student(uuid) to authenticated;
grant execute on function public.kc_readable_files(uuid[]) to authenticated;
grant execute on function public.kc_writable_file(uuid, boolean) to authenticated;
grant execute on function public.guardian_files() to authenticated;
grant execute on function public.guardian_add_file(jsonb) to authenticated;

-- The private storage bucket (up to 200 MB a file; Supabase's project-wide upload limit must also allow it).
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit) values ('dojo-files', 'dojo-files', false, 209715200)
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
exception when others then raise notice 'Please create a private Storage bucket named dojo-files in the dashboard (%).', sqlerrm;
end $$;

-- 10c. Messages: each parent can message the dojo privately, and (if the dojo turns it on) there's a dojo chat.
alter table public.schools add column if not exists chat_mode text not null default 'off';
alter table public.schools drop constraint if exists schools_chat_mode_check;
alter table public.schools add constraint schools_chat_mode_check check (chat_mode in ('off', 'staff', 'everyone'));
grant update (chat_mode) on public.schools to authenticated;
create table if not exists public.threads (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  kind text not null check (kind in ('direct', 'group')),
  person text not null default '',             -- direct: the parent's email or mobile; group: ''
  title text,                                  -- direct: e.g. "Mia (Ava, Ben)"
  last_at timestamptz not null default now(),
  last_body text,
  last_from_staff boolean not null default false,
  parent_notified_at timestamptz, staff_notified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (school_id, kind, person));
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  thread_id uuid not null references public.threads(id) on delete cascade,
  from_staff boolean not null default false,
  sender uuid default auth.uid(),
  sender_name text not null default '',
  body text not null check (length(body) between 1 and 2000),
  deleted_at timestamptz,
  created_at timestamptz not null default now());
create index if not exists messages_thread on public.messages (thread_id, created_at);
create table if not exists public.thread_reads (
  thread_id uuid not null references public.threads(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  read_at timestamptz not null default now(),
  primary key (thread_id, user_id));
alter table public.threads enable row level security;
alter table public.messages enable row level security;
alter table public.thread_reads enable row level security;
grant select on public.threads to authenticated;
grant select, insert on public.messages to authenticated;
grant update (deleted_at) on public.messages to authenticated;
grant select, insert, update, delete on public.thread_reads to authenticated;
drop policy if exists "school read" on public.threads;
create policy "school read" on public.threads for select to authenticated using (school_id = public.my_school());
drop policy if exists "school read" on public.messages;
drop policy if exists "staff send" on public.messages;
drop policy if exists "staff moderate" on public.messages;
create policy "school read" on public.messages for select to authenticated using (school_id = public.my_school());
create policy "staff send" on public.messages for insert to authenticated
  with check (school_id = public.my_school() and public.school_active() and from_staff and sender = auth.uid()
              and exists (select 1 from public.threads t where t.id = thread_id and t.school_id = public.my_school()));
create policy "staff moderate" on public.messages for update to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());
drop policy if exists "own reads" on public.thread_reads;
create policy "own reads" on public.thread_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Keep each thread's latest message for the inbox.
create or replace function public.kc_thread_touch() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.threads set last_at = new.created_at, last_body = left(new.body, 140), last_from_staff = new.from_staff where id = new.thread_id;
  return new;
end $$;
drop trigger if exists messages_touch on public.messages;
create trigger messages_touch after insert on public.messages for each row execute function public.kc_thread_touch();

create or replace function public.kc_me() returns text language sql stable security definer set search_path = public as $$
  select coalesce(public.guardian_email(), public.guardian_phone())
$$;
-- The parent's conversations: a private one with each dojo, plus the dojo chat if it's on.
create or replace function public.guardian_threads() returns jsonb
language sql stable security definer set search_path = public as $$
  with sc as (select distinct sc.id, sc.name, sc.chat_mode from public.schools sc join public.guardians g on g.school_id = sc.id
              where public.is_me(g) and public.kc_parent_of_school(sc.id)),
  t as (
    select sc.id as school_id, sc.name as school, 'direct' as kind, th.id as thread_id, th.last_at, th.last_body, true as can_post
    from sc left join public.threads th on th.school_id = sc.id and th.kind = 'direct' and th.person = public.kc_me()
    union all
    select sc.id, sc.name, 'group', th.id, th.last_at, th.last_body, sc.chat_mode = 'everyone'
    from sc left join public.threads th on th.school_id = sc.id and th.kind = 'group' and th.person = ''
    where sc.chat_mode <> 'off')
  select coalesce(jsonb_agg(jsonb_build_object('school_id', t.school_id, 'school', t.school, 'kind', t.kind, 'thread_id', t.thread_id,
      'last_at', t.last_at, 'last_body', t.last_body, 'can_post', t.can_post,
      'unread', (select count(*) from public.messages m where m.thread_id = t.thread_id and m.deleted_at is null and m.sender is distinct from auth.uid()
                  and m.created_at > coalesce((select r.read_at from public.thread_reads r where r.thread_id = t.thread_id and r.user_id = auth.uid()), '-infinity')))
    order by t.kind desc, t.school), '[]'::jsonb)
  from t
$$;
-- Read a conversation (and mark it read).
create or replace function public.guardian_messages(p_school uuid, p_kind text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_thread uuid; v jsonb;
begin
  if not public.kc_parent_of_school(p_school) then raise exception 'Not found'; end if;
  if p_kind = 'group' and (select chat_mode from public.schools where id = p_school) = 'off' then raise exception 'The dojo chat is turned off'; end if;
  select id into v_thread from public.threads where school_id = p_school and kind = p_kind and person = case when p_kind = 'group' then '' else public.kc_me() end;
  if v_thread is null then return '[]'::jsonb; end if;
  insert into public.thread_reads (thread_id, user_id, read_at) values (v_thread, auth.uid(), now())
    on conflict (thread_id, user_id) do update set read_at = now();
  select coalesce(jsonb_agg(x order by x->>'created_at'), '[]'::jsonb) into v from (
    select jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'mine', m.sender = auth.uid(), 'sender_name', m.sender_name,
      'body', case when m.deleted_at is null then m.body else '' end, 'deleted', m.deleted_at is not null, 'created_at', m.created_at) as x
    from public.messages m where m.thread_id = v_thread order by m.created_at desc limit 200) z;
  return v;
end $$;
-- Send a message to the dojo (direct) or the dojo chat (group).
create or replace function public.guardian_send(p_school uuid, p_kind text, p_body text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare v_me text := public.kc_me(); v_thread uuid; v_name text; v_kids text; v_id uuid; v_mode text;
begin
  if not public.kc_parent_of_school(p_school) then raise exception 'Not found'; end if;
  if not public.school_active(p_school) then raise exception 'Messages are paused for this dojo'; end if;
  if p_kind not in ('direct', 'group') then raise exception 'Unknown conversation'; end if;
  select chat_mode into v_mode from public.schools where id = p_school;
  if p_kind = 'group' and v_mode <> 'everyone' then raise exception 'Only the dojo can post in the chat'; end if;
  if length(trim(coalesce(p_body, ''))) = 0 then raise exception 'Type a message'; end if;
  if (select count(*) from public.messages where sender = auth.uid() and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'You are sending messages very quickly. Please wait a few minutes.'; end if;
  select string_agg(distinct s.first_name, ', ') into v_kids from public.guardians g join public.students s on s.school_id = g.school_id
    and (g.student_id = s.id or (g.family_id is not null and g.family_id = s.family_id)) where public.is_me(g) and g.school_id = p_school and s.active;
  select nullif(trim(display_name), '') into v_name from public.parent_profiles where user_id = auth.uid();
  v_name := coalesce(v_name, split_part(v_me, '@', 1));
  insert into public.threads (school_id, kind, person, title) values (p_school, p_kind, case when p_kind = 'group' then '' else v_me end,
      case when p_kind = 'group' then 'Dojo chat' else v_name || coalesce(' (' || v_kids || ')', '') end)
    on conflict (school_id, kind, person) do update set title = case when excluded.kind = 'direct' then excluded.title else public.threads.title end
    returning id into v_thread;
  insert into public.messages (school_id, thread_id, from_staff, sender, sender_name, body)
    values (p_school, v_thread, false, auth.uid(), v_name || coalesce(' · ' || v_kids || '''s family', ''), left(trim(p_body), 2000))
    returning id into v_id;
  insert into public.thread_reads (thread_id, user_id, read_at) values (v_thread, auth.uid(), now())
    on conflict (thread_id, user_id) do update set read_at = now();
  return v_id;
end $$;
-- Staff: start (or find) a private conversation with a parent, or the dojo chat.
create or replace function public.staff_thread_for(p_person text, p_title text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare v uuid;
begin
  if public.my_school() is null then raise exception 'Not staff'; end if;
  insert into public.threads (school_id, kind, person, title) values (public.my_school(), 'direct', lower(trim(p_person)), left(p_title, 120))
    on conflict (school_id, kind, person) do update set title = coalesce(public.threads.title, excluded.title)
    returning id into v;
  return v;
end $$;
create or replace function public.staff_group_thread() returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare v uuid;
begin
  if public.my_school() is null then raise exception 'Not staff'; end if;
  insert into public.threads (school_id, kind, person, title) values (public.my_school(), 'group', '', 'Dojo chat')
    on conflict (school_id, kind, person) do update set title = 'Dojo chat' returning id into v;
  return v;
end $$;
revoke all on function public.kc_me() from public, anon;
revoke all on function public.guardian_threads() from public, anon;
revoke all on function public.guardian_messages(uuid, text) from public, anon;
revoke all on function public.guardian_send(uuid, text, text) from public, anon;
revoke all on function public.staff_thread_for(text, text) from public, anon;
revoke all on function public.staff_group_thread() from public, anon;
grant execute on function public.kc_me() to authenticated;
grant execute on function public.guardian_threads() to authenticated;
grant execute on function public.guardian_messages(uuid, text) to authenticated;
grant execute on function public.guardian_send(uuid, text, text) to authenticated;
grant execute on function public.staff_thread_for(text, text) to authenticated;
grant execute on function public.staff_group_thread() to authenticated;

-- 10d. Forms parents can look back at and update (when signed in), and consent to storing the details.
create or replace function public.get_form_request(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('title', r.title, 'form', r.form_snapshot, 'completed_at', r.completed_at, 'updated_at', r.updated_at,
    'school', sc.name, 'student', jsonb_build_object('first_name', s.first_name, 'last_name', s.last_name),
    'can_update', r.completed_at is not null and public.kc_parent_of_student(r.student_id),
    'answers', case when public.kc_parent_of_student(r.student_id) then r.answers end,
    'signed_name', case when public.kc_parent_of_student(r.student_id) then r.signed_name end)
  from public.form_requests r join public.students s on s.id = r.student_id join public.schools sc on sc.id = r.school_id
  where r.token = p_token
$$;
create or replace function public.submit_form_request(p_token uuid, p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.form_requests%rowtype; v_sig text := p->>'signature'; v_name text := left(trim(coalesce(p->>'signed_name', '')), 100);
  needs_sig boolean; v_update boolean;
begin
  select * into r from public.form_requests where token = p_token for update;
  if not found then raise exception 'This form link is not valid'; end if;
  v_update := r.completed_at is not null;
  if v_update and not public.kc_parent_of_student(r.student_id) then
    raise exception 'This form has already been filled in. To change it, sign in to the members page.'; end if;
  if not coalesce((p->>'consent')::boolean, false) then raise exception 'Please tick the box to agree to these details being stored'; end if;
  if jsonb_typeof(p->'answers') <> 'object' or length((p->'answers')::text) > 60000 then raise exception 'Answers are missing or too long'; end if;
  needs_sig := exists (select 1 from jsonb_array_elements(r.form_snapshot->'fields') f where f->>'type' = 'signature');
  if needs_sig then
    if v_name = '' then raise exception 'Please type your full name'; end if;
    if v_update and v_sig is null then v_sig := r.signature;      -- keep the earlier signature
    elsif v_sig is null or v_sig not like 'data:image/png;base64,%' or length(v_sig) > 300000 then raise exception 'Please sign in the box'; end if;
  else v_sig := null;
  end if;
  update public.form_requests set
    history = case when v_update then history || jsonb_build_array(jsonb_build_object('answers', r.answers, 'signed_name', r.signed_name,
                'at', coalesce(r.updated_at, r.completed_at))) else history end,
    answers = p->'answers', signed_name = nullif(v_name, ''), signature = v_sig, consent_at = now(),
    completed_at = coalesce(completed_at, now()), updated_at = case when v_update then now() end
  where id = r.id;
  return true;
end $$;
-- Contact details: parents who sign in with a mobile number can update them too.
create or replace function public.guardian_update_contact(p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if public.kc_me() is null then raise exception 'Please sign in again'; end if;
  for r in select * from jsonb_array_elements(coalesce(p->'students', '[]'::jsonb)) loop
    update public.students s set
      phone = nullif(left(trim(coalesce(r->>'phone', '')), 40), ''),
      emergency_name = nullif(left(trim(coalesce(r->>'emergency_name', '')), 100), ''),
      emergency_phone = nullif(left(trim(coalesce(r->>'emergency_phone', '')), 40), '')
    where s.id = (r->>'id')::uuid and public.kc_parent_of_student(s.id);
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p->'families', '[]'::jsonb)) loop
    update public.families f set payer_phone = nullif(left(trim(coalesce(r->>'payer_phone', '')), 40), '')
    where f.id = (r->>'id')::uuid and exists (select 1 from public.guardians g where public.is_me(g) and g.family_id = f.id);
  end loop;
  return true;
end $$;

-- 10e. Members page: all forms (to view and update), more attendance, the parent's settings and unread messages.
create or replace function public.guardian_overview_v10() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb := public.guardian_overview(); k jsonb; kids jsonb := '[]'::jsonb;
begin
  for k in select * from jsonb_array_elements(coalesce(v->'students', '[]'::jsonb)) loop
    kids := kids || jsonb_build_array(k || jsonb_build_object(
      'attendance', coalesce((select jsonb_agg(x order by x->>'class_date' desc) from (
         select jsonb_build_object('class_date', a.class_date, 'class', c.name) as x
         from public.attendance a join public.classes c on c.id = a.class_id
         where a.student_id = (k->>'id')::uuid order by a.class_date desc limit 120) z), '[]'::jsonb)));
  end loop;
  return v || jsonb_build_object(
    'students', kids,
    'forms', coalesce((select jsonb_agg(jsonb_build_object('token', r.token, 'title', r.title, 'student', s.first_name,
        'completed_at', r.completed_at, 'updated_at', r.updated_at) order by r.completed_at nulls first, r.created_at desc)
      from public.form_requests r join public.students s on s.id = r.student_id
      where s.active and public.kc_parent_of_student(s.id)), '[]'::jsonb),
    'profile', (select to_jsonb(pp) - 'user_id' from public.parent_profiles pp where pp.user_id = auth.uid()),
    'me', public.kc_me(),
    'reply_email', (select jsonb_object_agg(sc.id, coalesce(sc.reply_email, '')) from public.schools sc
                    where sc.id in (select g.school_id from public.guardians g where public.is_me(g))),
    'unread', (select coalesce(sum((t->>'unread')::int), 0) from jsonb_array_elements(public.guardian_threads()) t));
end $$;
revoke all on function public.guardian_overview_v10() from public, anon;
grant execute on function public.guardian_overview_v10() to authenticated;

-- 10f. Importing from another app (Gymdesk, Revolutionise Sport, Clubworx, spreadsheets...):
--      everything one import creates is tagged, so it can be undone in one go.
alter table public.students add column if not exists import_batch uuid;
alter table public.families add column if not exists import_batch uuid;
alter table public.attendance add column if not exists import_batch uuid;
alter table public.leads add column if not exists import_batch uuid;
alter table public.classes add column if not exists import_batch uuid;
create index if not exists students_import on public.students (import_batch) where import_batch is not null;
create index if not exists attendance_import on public.attendance (import_batch) where import_batch is not null;

alter table public.schools alter column schema_version set default 10;
update public.schools set schema_version = 10 where schema_version < 10;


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
  if not coalesce((p->>'consent')::boolean, false) then raise exception 'Please tick the box to agree to your details being stored'; end if;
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
      belt, notes, family_id, plan_id, needs_review, data_consent_at)
    values (p_school, v_first, v_last,
      case when v_family is null then v_email end, case when v_family is null then nullif(v_phone, '') end, v_dob,
      nullif(left(trim(coalesce(p->>'emergency_name', '')), 100), ''), nullif(left(trim(coalesce(p->>'emergency_phone', '')), 40), ''),
      v_belt, nullif('Medical/injuries: ' || nullif(left(trim(coalesce(p->>'medical', '')), 1000), ''), ''),
      v_family, case when v_plan.id is not null and not v_plan.per_family then v_plan.id end, true, now())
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

-- Version 11: kids & adults rank systems, class allowances, student profiles, certificate designs ------------------

-- 11a. Rank systems. schools.ranks = { kids_on, kids_until, tip, adults: [rank], kids: [rank] }
--      rank = { n: grade name, l: belt name, c1, c2, p: 'half'|'centre', sn: stripes on the belt, sc: their colour }
--      schools.belts stays as the list of every grade name, so older parts keep working.
alter table public.schools add column if not exists ranks jsonb;
grant update (ranks) on public.schools to authenticated;
alter table public.students
  add column if not exists rank_system text,
  add column if not exists allow_limit int,
  add column if not exists allow_period text,
  add column if not exists allow_from date,
  add column if not exists allow_to date;
do $$ begin
  alter table public.students add constraint students_rank_system_chk check (rank_system is null or rank_system in ('kids', 'adults'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.students add constraint students_allow_chk check (
    (allow_limit is null or allow_limit between 0 and 1000)
    and (allow_period is null or allow_period in ('week', 'fortnight', 'month', 'term', 'dates', 'total')));
exception when duplicate_object then null; end $$;

-- 11b. Class allowances on plans: e.g. 1 class a week, 10 a term.
alter table public.plans
  add column if not exists class_limit int,
  add column if not exists limit_period text;
do $$ begin
  alter table public.plans add constraint plans_limit_chk check (
    (class_limit is null or class_limit between 0 and 1000) and (limit_period is null or limit_period in ('week', 'fortnight', 'month', 'term')));
exception when duplicate_object then null; end $$;

-- How many classes a student may come to in the period around p_day, and how many they've used.
-- A student's own allowance (e.g. 5 classes during Term 1) wins over their plan's.
create or replace function public.kc_allowance_calc(p_student uuid, p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s record; v_lim int; v_per text; v_from date; v_to date; v_start date; v_end date; v_label text; v_used int; v_term record;
begin
  select st.*, sc.state as sc_state into s from public.students st join public.schools sc on sc.id = st.school_id where st.id = p_student;
  if not found then return null; end if;
  if s.allow_limit is not null then
    v_lim := s.allow_limit; v_per := coalesce(s.allow_period, 'week'); v_from := s.allow_from; v_to := s.allow_to;
  else
    select pl.class_limit, pl.limit_period into v_lim, v_per from public.plans pl
      where pl.id = coalesce(s.plan_id, (select f.plan_id from public.families f where f.id = s.family_id)) and pl.active;
    if v_lim is null then return null; end if;
    v_per := coalesce(v_per, 'week');
  end if;
  if v_per = 'week' then
    v_start := p_day - (extract(isodow from p_day)::int - 1); v_end := v_start + 6; v_label := 'this week';
  elsif v_per = 'fortnight' then
    v_start := p_day - ((p_day - date '2024-01-01') % 14); v_end := v_start + 13; v_label := 'this fortnight';
  elsif v_per = 'month' then
    v_start := date_trunc('month', p_day)::date; v_end := (date_trunc('month', p_day) + interval '1 month - 1 day')::date; v_label := 'this month';
  elsif v_per = 'term' then
    select t.* into v_term from public.school_terms t where t.state = s.sc_state and p_day between t.starts and t.ends limit 1;
    if not found then return jsonb_build_object('limit', v_lim, 'used', 0, 'label', 'school holidays', 'off', true, 'period', v_per); end if;
    v_start := v_term.starts; v_end := v_term.ends; v_label := 'in Term ' || v_term.term;
  elsif v_per = 'dates' then
    v_start := coalesce(v_from, date '2000-01-01'); v_end := coalesce(v_to, date '2999-12-31');
    if p_day < v_start then return jsonb_build_object('limit', v_lim, 'used', 0, 'label', 'starts ' || to_char(v_start, 'FMDD Mon'), 'off', true, 'period', v_per); end if;
    if p_day > v_end then return jsonb_build_object('limit', v_lim, 'used', 0, 'label', 'ended ' || to_char(v_end, 'FMDD Mon'), 'off', true, 'period', v_per); end if;
    v_label := case when v_to is null then 'since ' || to_char(v_start, 'FMDD Mon') else 'until ' || to_char(v_end, 'FMDD Mon') end;
  else -- 'total': a class pack
    v_start := coalesce(v_from, date '2000-01-01'); v_end := coalesce(v_to, date '2999-12-31'); v_label := 'in pack';
  end if;
  select count(*) into v_used from public.attendance a where a.student_id = p_student and a.class_date between v_start and v_end;
  return jsonb_build_object('limit', v_lim, 'used', v_used, 'label', v_label, 'starts', v_start, 'ends', v_end, 'period', v_per);
end $$;
revoke all on function public.kc_allowance_calc(uuid, date) from public, anon, authenticated;

-- Staff: every active student with an allowance, for check-in.
create or replace function public.kc_allowances(p_day date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(s.id, x.a), '{}'::jsonb)
  from public.students s, lateral (select public.kc_allowance_calc(s.id, p_day) as a) x
  where s.school_id = public.my_school() and s.active and x.a is not null
$$;
revoke all on function public.kc_allowances(date) from public, anon;
grant execute on function public.kc_allowances(date) to authenticated;

-- 11c. Student profiles: photo, preferred name and a note for instructors. Parents can edit their own children's.
create table if not exists public.student_profiles (
  student_id uuid primary key references public.students(id) on delete cascade,
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  preferred_name text check (preferred_name is null or length(preferred_name) <= 40),
  instructor_note text check (instructor_note is null or length(instructor_note) <= 300),
  photo text check (photo is null or (photo like 'data:image/%' and length(photo) <= 60000)),
  updated_at timestamptz not null default now(),
  updated_by text);
alter table public.student_profiles enable row level security;
drop policy if exists "school access" on public.student_profiles;
create policy "school access" on public.student_profiles for all to authenticated
  using (school_id = public.my_school()) with check (school_id = public.my_school() and student_id in (select id from public.students where school_id = public.my_school()));
grant select, insert, update, delete on public.student_profiles to authenticated;

create or replace function public.guardian_save_profile(p_student uuid, p_name text, p_note text, p_photo text, p_photo_set boolean default true)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_school uuid;
begin
  if not public.kc_parent_of_student(p_student) then raise exception 'Not your child'; end if;
  select school_id into v_school from public.students where id = p_student and active;
  if v_school is null then raise exception 'Student not found'; end if;
  insert into public.student_profiles (student_id, school_id, preferred_name, instructor_note, photo, updated_at, updated_by)
  values (p_student, v_school, nullif(trim(left(coalesce(p_name, ''), 40)), ''), nullif(trim(left(coalesce(p_note, ''), 300)), ''), p_photo, now(), 'parent')
  on conflict (student_id) do update set preferred_name = excluded.preferred_name, instructor_note = excluded.instructor_note,
    photo = case when p_photo_set then excluded.photo else public.student_profiles.photo end, updated_at = now(), updated_by = 'parent';
end $$;
revoke all on function public.guardian_save_profile(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.guardian_save_profile(uuid, text, text, text, boolean) to authenticated;

-- 11d. Certificate designs: the standard one with options, or the dojo's own picture with fields placed on it.
create table if not exists public.certificate_templates (
  school_id uuid primary key default public.my_school() references public.schools(id) on delete cascade,
  layout jsonb not null default '{}'::jsonb,
  image text check (image is null or (image like 'data:image/%' and length(image) <= 4000000)),
  updated_at timestamptz not null default now());
alter table public.certificate_templates enable row level security;
drop policy if exists "staff read" on public.certificate_templates;
drop policy if exists "owner write" on public.certificate_templates;
create policy "staff read" on public.certificate_templates for select to authenticated using (school_id = public.my_school());
create policy "owner write" on public.certificate_templates for all to authenticated
  using (school_id = public.my_school() and public.is_owner()) with check (school_id = public.my_school() and public.is_owner());
grant select, insert, update, delete on public.certificate_templates to authenticated;

-- 11e. Members page: each child's rank system, profile and class allowance.
create or replace function public.guardian_overview_v11() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb := public.guardian_overview_v10(); k jsonb; kids jsonb := '[]'::jsonb; s record;
begin
  for k in select * from jsonb_array_elements(coalesce(v->'students', '[]'::jsonb)) loop
    select st.rank_system, sc.ranks, public.kc_local_now(sc.id)::date as today into s
      from public.students st join public.schools sc on sc.id = st.school_id where st.id = (k->>'id')::uuid;
    kids := kids || jsonb_build_array(k || jsonb_build_object(
      'rank_system', s.rank_system,
      'school', coalesce(k->'school', '{}'::jsonb) || jsonb_build_object('ranks', s.ranks),
      'profile', (select jsonb_build_object('preferred_name', p.preferred_name, 'instructor_note', p.instructor_note, 'photo', p.photo)
                  from public.student_profiles p where p.student_id = (k->>'id')::uuid),
      'allowance', public.kc_allowance_calc((k->>'id')::uuid, coalesce(s.today, current_date))));
  end loop;
  return v || jsonb_build_object('students', kids);
end $$;
revoke all on function public.guardian_overview_v11() from public, anon;
grant execute on function public.guardian_overview_v11() to authenticated;

alter table public.schools alter column schema_version set default 11;
update public.schools set schema_version = 11 where schema_version < 11;

-- Version 12: app feedback, deleting your own account (Google Play requirement) -----------------------------------

-- 12a. Feedback about KyuConnect from dojo staff and parents. Read it in Supabase › Table Editor › app_feedback.
create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  email text, role text, school_id uuid, school_name text,
  kind text not null check (kind in ('idea', 'problem', 'praise', 'other')),
  rating int check (rating is null or rating between 1 and 5),
  message text not null check (length(message) between 1 and 4000),
  page text check (page is null or length(page) <= 200),
  device text check (device is null or length(device) <= 300),
  emailed_at timestamptz,
  created_at timestamptz not null default now());
alter table public.app_feedback enable row level security;
drop policy if exists "send own" on public.app_feedback;
drop policy if exists "see own" on public.app_feedback;
create policy "send own" on public.app_feedback for insert to authenticated with check (user_id = auth.uid());
create policy "see own" on public.app_feedback for select to authenticated using (user_id = auth.uid());
grant select, insert on public.app_feedback to authenticated;
-- Who sent it is filled in here, not trusted from the app. At most 10 a day per person.
create or replace function public.kc_feedback_fill() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare v_role text; v_school uuid;
begin
  if (select count(*) from public.app_feedback where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Thanks! You have sent a lot of feedback today. Please try again tomorrow.';
  end if;
  select s.role, s.school_id into v_role, v_school from public.staff s where s.user_id = auth.uid();
  new.user_id := auth.uid(); new.emailed_at := null; new.created_at := now();
  new.email := (select u.email from auth.users u where u.id = auth.uid());
  new.role := coalesce(v_role, 'parent');
  new.school_id := coalesce(v_school, (select g.school_id from public.guardians g where public.is_me(g) limit 1));
  new.school_name := (select name from public.schools where id = new.school_id);
  return new;
end $$;
drop trigger if exists kc_feedback_fill on public.app_feedback;
create trigger kc_feedback_fill before insert on public.app_feedback for each row execute function public.kc_feedback_fill();

-- 12b. Delete my account. A parent's login and profile go; the dojo keeps its own records of their children.
--      The last owner of a dojo deletes the whole dojo and all its data (after cancelling any subscription).
create or replace function public.delete_my_account(p_confirm text default '') returns text
language plpgsql volatile security definer set search_path = public, auth as $$
declare v_school uuid; v_role text; v_name text; v_sub text; v_comped boolean; v_owners int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select s.school_id, s.role into v_school, v_role from public.staff s where s.user_id = auth.uid();
  if v_school is not null and v_role = 'owner' then
    select name, subscription_status, comped into v_name, v_sub, v_comped from public.schools where id = v_school;
    select count(*) into v_owners from public.staff where school_id = v_school and role = 'owner' and user_id <> auth.uid();
    if v_owners = 0 then
      if lower(trim(coalesce(p_confirm, ''))) <> lower(trim(v_name)) then raise exception 'Type your dojo''s name exactly to confirm'; end if;
      if not coalesce(v_comped, false) and v_sub in ('active', 'past_due') then
        raise exception 'Cancel your KyuConnect subscription first (Settings › Subscription › Manage billing), then delete your account.';
      end if;
      delete from public.schools where id = v_school;   -- removes every student, invoice, form and message of the dojo
    end if;
  end if;
  delete from public.parent_profiles where user_id = auth.uid();
  delete from public.app_feedback where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
  return 'deleted';
end $$;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

alter table public.schools alter column schema_version set default 12;
update public.schools set schema_version = 12 where schema_version < 12;

-- Version 13: one-off and short-run classes, a class timetable for parents, social media links -----------------------

-- 13a. Classes can run every week (no dates), once (starts_on = ends_on), or a set number of weeks.
alter table public.classes
  add column if not exists starts_on date,
  add column if not exists ends_on date,
  add column if not exists repeats int,
  add column if not exists instructor text,
  add column if not exists audience text,
  add column if not exists notes text;
do $$ begin
  alter table public.classes add constraint classes_dates_chk check (ends_on is null or starts_on is null or ends_on >= starts_on);
exception when duplicate_object then null; end $$;

-- The class on now (for QR and parent check-in) now skips classes outside their dates.
create or replace function public.kc_class_now(p_school uuid) returns public.classes
language sql stable security definer set search_path = public as $$
  select c.* from public.classes c, (select public.kc_local_now(p_school) as t) n
  where c.school_id = p_school and c.active and c.weekday = extract(dow from n.t)::int
    and (c.starts_on is null or n.t::date >= c.starts_on) and (c.ends_on is null or n.t::date <= c.ends_on)
    and n.t::time >= c.start_time - interval '45 minutes'
    and n.t::time <= coalesce(c.end_time, c.start_time + interval '90 minutes') + interval '15 minutes'
  order by abs(extract(epoch from (n.t::time - c.start_time))) limit 1
$$;

-- 13b. Timetable for parents: the classes of every dojo they belong to.
create or replace function public.guardian_timetable() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('school_id', sc.id, 'school', sc.name, 'classes', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'weekday', c.weekday, 'start_time', c.start_time, 'end_time', c.end_time,
        'starts_on', c.starts_on, 'ends_on', c.ends_on, 'repeats', c.repeats, 'instructor', c.instructor, 'audience', c.audience, 'notes', c.notes)
        order by c.weekday, c.start_time)
      from public.classes c where c.school_id = sc.id and c.active and (c.ends_on is null or c.ends_on >= current_date - 7)), '[]'::jsonb))), '[]'::jsonb)
  from public.schools sc where sc.id in (select g.school_id from public.guardians g where public.is_me(g))
$$;
revoke all on function public.guardian_timetable() from public, anon;
grant execute on function public.guardian_timetable() to authenticated;

-- 13c. The dojo's social media links and hashtags, for "Post to socials".
alter table public.schools add column if not exists socials jsonb not null default '{}'::jsonb;
grant update (socials) on public.schools to authenticated;

alter table public.schools alter column schema_version set default 13;
update public.schools set schema_version = 13 where schema_version < 13;
-- Columns used by version 14+ functions (added here so a fresh run can create those functions; safe to re-run).
alter table public.classes add column if not exists location_text text check (location_text is null or length(location_text) <= 200);
alter table public.schools add column if not exists club_type text not null default 'dojo';


-- Version 14: phone notifications, online payments and autopay, bookings, cancelling classes, trial follow-ups,
--             video homework, the dojo shop, locations, instructor pay ---------------------------------------------

-- 14a. Phone (push) notifications: one row per phone or browser that said yes.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null, auth text not null,
  user_agent text, created_at timestamptz not null default now(), last_ok timestamptz);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own devices" on public.push_subscriptions;
create policy "own devices" on public.push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;
-- Who to send a notification to (used only by the server). Parents of these students (or every parent of the dojo),
-- skipping anyone who turned that kind of notification off.
create or replace function public.kc_push_parents(p_school uuid, p_students uuid[], p_kind text)
returns table (user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public, auth as $$
  select distinct ps.user_id, ps.endpoint, ps.p256dh, ps.auth
  from public.guardians g
  join auth.users u on (u.email_confirmed_at is not null and lower(u.email) = g.email)
                    or (g.phone is not null and u.phone_confirmed_at is not null and regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g') = g.phone)
  join public.push_subscriptions ps on ps.user_id = u.id
  left join public.parent_profiles pp on pp.user_id = u.id
  where g.school_id = p_school
    and (p_students is null or g.student_id = any(p_students)
         or (g.family_id is not null and g.family_id in (select s.family_id from public.students s where s.id = any(p_students))))
    and coalesce(pp.notify->'push'->>p_kind, 'true') <> 'false' and coalesce(pp.notify->>'push_on', 'true') <> 'false'
$$;
create or replace function public.kc_push_staff(p_school uuid, p_kind text)
returns table (user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select ps.user_id, ps.endpoint, ps.p256dh, ps.auth from public.staff st join public.push_subscriptions ps on ps.user_id = st.user_id
  left join public.parent_profiles pp on pp.user_id = st.user_id
  where st.school_id = p_school and coalesce(pp.notify->'push'->>p_kind, 'true') <> 'false' and coalesce(pp.notify->>'push_on', 'true') <> 'false'
$$;
revoke all on function public.kc_push_parents(uuid, uuid[], text) from public, anon, authenticated;
revoke all on function public.kc_push_staff(uuid, text) from public, anon, authenticated;

-- 14b. Online payments (Stripe Connect): the dojo's own Stripe account gets the money.
alter table public.schools
  add column if not exists stripe_account text,
  add column if not exists stripe_ready boolean not null default false,
  add column if not exists online_pay boolean not null default false,
  add column if not exists trial_followup jsonb not null default '{}'::jsonb;
grant update (online_pay, trial_followup) on public.schools to authenticated;
alter table public.invoices
  add column if not exists pay_intent text,
  add column if not exists paid_via text,
  add column if not exists autopay_tried_at timestamptz,
  add column if not exists autopay_error text;
alter table public.families
  add column if not exists pay_customer text, add column if not exists pay_method text, add column if not exists pay_method_label text,
  add column if not exists autopay_on boolean not null default false;
alter table public.students
  add column if not exists pay_customer text, add column if not exists pay_method text, add column if not exists pay_method_label text,
  add column if not exists autopay_on boolean not null default false;
-- An invoice, if the signed-in person may pay it: staff of the dojo, or a parent of the family or student.
create or replace function public.pay_invoice_info(p_invoice uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'number', i.number, 'description', i.description, 'amount', i.amount, 'paid_on', i.paid_on,
    'school_id', i.school_id, 'school', sc.name, 'stripe_account', sc.stripe_account, 'ready', sc.stripe_ready and sc.online_pay,
    'family_id', i.family_id, 'student_id', i.student_id,
    'payer_email', coalesce(f.payer_email, s.email), 'payer_name', coalesce(f.payer_name, s.first_name || ' ' || coalesce(s.last_name, '')),
    'customer', coalesce(f.pay_customer, s.pay_customer))
  from public.invoices i join public.schools sc on sc.id = i.school_id
  left join public.families f on f.id = i.family_id left join public.students s on s.id = i.student_id
  where i.id = p_invoice and not i.draft and (i.school_id = public.my_school()
    or (i.family_id is not null and exists (select 1 from public.guardians g where public.is_me(g) and g.family_id = i.family_id))
    or (i.student_id is not null and public.kc_parent_of_student(i.student_id)))
$$;
-- Which payer (family or student) a parent may set autopay for.
create or replace function public.pay_payer_info(p_family uuid, p_student uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('school_id', sc.id, 'school', sc.name, 'stripe_account', sc.stripe_account, 'ready', sc.stripe_ready and sc.online_pay,
    'family_id', f.id, 'student_id', s.id, 'email', coalesce(f.payer_email, s.email), 'name', coalesce(f.payer_name, s.first_name || ' ' || coalesce(s.last_name, '')),
    'customer', coalesce(f.pay_customer, s.pay_customer))
  from public.schools sc left join public.families f on f.id = p_family and f.school_id = sc.id left join public.students s on s.id = p_student and s.school_id = sc.id
  where (f.id is not null or s.id is not null) and sc.id = coalesce(f.school_id, s.school_id) and (sc.id = public.my_school()
    or (f.id is not null and exists (select 1 from public.guardians g where public.is_me(g) and g.family_id = f.id))
    or (s.id is not null and public.kc_parent_of_student(s.id)))
$$;
-- A parent turns autopay off (turning it on happens after they save a card or bank account with Stripe).
create or replace function public.guardian_autopay_off(p_family uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.pay_payer_info(p_family, p_student) is null then raise exception 'Not found'; end if;
  if p_family is not null then update public.families set autopay_on = false where id = p_family; end if;
  if p_student is not null then update public.students set autopay_on = false where id = p_student; end if;
end $$;
revoke all on function public.pay_invoice_info(uuid) from public, anon;
revoke all on function public.pay_payer_info(uuid, uuid) from public, anon;
revoke all on function public.guardian_autopay_off(uuid, uuid) from public, anon;
grant execute on function public.pay_invoice_info(uuid) to authenticated;
grant execute on function public.pay_payer_info(uuid, uuid) to authenticated;
grant execute on function public.guardian_autopay_off(uuid, uuid) to authenticated;

-- 14c. Locations, instructors (with pay rates) and class settings for bookings.
create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null check (length(name) between 1 and 80), address text check (length(address) <= 200),
  active boolean not null default true, created_at timestamptz not null default now());
create table if not exists public.instructors (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  rate numeric(10,2), rate_type text not null default 'class' check (rate_type in ('class', 'hour')),
  active boolean not null default true, created_at timestamptz not null default now());
alter table public.classes
  add column if not exists location_id uuid references public.locations(id) on delete set null,
  add column if not exists instructor_id uuid references public.instructors(id) on delete set null,
  add column if not exists capacity int check (capacity is null or capacity between 1 and 1000),
  add column if not exists booking boolean not null default false;
-- Someone covering a class on one date.
create table if not exists public.class_covers (
  class_id uuid not null references public.classes(id) on delete cascade,
  class_date date not null,
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  instructor_id uuid not null references public.instructors(id) on delete cascade,
  primary key (class_id, class_date));
-- A class that isn't running on one date.
create table if not exists public.class_cancellations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  class_date date not null, reason text check (length(reason) <= 300),
  created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  unique (class_id, class_date));
-- A place in a class that needs booking (or on its waitlist).
create table if not exists public.class_bookings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  class_date date not null,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null default 'booked' check (status in ('booked', 'waitlist', 'cancelled')),
  created_at timestamptz not null default now(), promoted_at timestamptz, booked_by uuid default auth.uid(),
  unique (class_id, class_date, student_id));
create index if not exists class_bookings_class on public.class_bookings (class_id, class_date, status, created_at);
do $$ declare t text; begin
  foreach t in array array['locations', 'instructors', 'class_covers', 'class_cancellations', 'class_bookings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "school read" on public.%I', t);
    execute format('drop policy if exists "school write" on public.%I', t);
    execute format('create policy "school read" on public.%I for select to authenticated using (school_id = public.my_school())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- Owners manage locations and instructors (pay rates); any staff can cancel classes, cover them and manage bookings.
create policy "school write" on public.locations for all to authenticated using (school_id = public.my_school() and public.is_owner()) with check (school_id = public.my_school() and public.is_owner());
create policy "school write" on public.instructors for all to authenticated using (school_id = public.my_school() and public.is_owner()) with check (school_id = public.my_school() and public.is_owner());
create policy "school write" on public.class_covers for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());
create policy "school write" on public.class_cancellations for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());
create policy "school write" on public.class_bookings for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school());

-- Does the class run on that date (its day, its dates, not cancelled)?
create or replace function public.kc_class_runs(c public.classes, d date) returns boolean
language sql stable set search_path = public as $$
  select c.active and c.weekday = extract(dow from d)::int and (c.starts_on is null or d >= c.starts_on) and (c.ends_on is null or d <= c.ends_on)
    and not exists (select 1 from public.class_cancellations x where x.class_id = c.id and x.class_date = d)
$$;
-- The class on now now also skips cancelled ones.
create or replace function public.kc_class_now(p_school uuid) returns public.classes
language sql stable security definer set search_path = public as $$
  select c.* from public.classes c, (select public.kc_local_now(p_school) as t) n
  where c.school_id = p_school and public.kc_class_runs(c, n.t::date)
    and n.t::time >= c.start_time - interval '45 minutes'
    and n.t::time <= coalesce(c.end_time, c.start_time + interval '90 minutes') + interval '15 minutes'
  order by abs(extract(epoch from (n.t::time - c.start_time))) limit 1
$$;

-- Book (or join the waitlist), and cancel a booking (the first on the waitlist moves up).
create or replace function public.kc_book(p_student uuid, p_class uuid, p_date date, p_staff boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.classes; v_booked int; v_status text; v_pos int;
begin
  select * into c from public.classes where id = p_class;
  if c.id is null or not exists (select 1 from public.students s where s.id = p_student and s.school_id = c.school_id and s.active) then raise exception 'Class not found'; end if;
  if p_staff then if c.school_id <> public.my_school() then raise exception 'Class not found'; end if;
  elsif not public.kc_parent_of_student(p_student) then raise exception 'Class not found'; end if;
  if not public.kc_class_runs(c, p_date) then raise exception 'That class isn''t running on that day'; end if;
  if p_date < (public.kc_local_now(c.school_id))::date then raise exception 'That class has already happened'; end if;
  perform pg_advisory_xact_lock(hashtext(p_class::text || p_date::text));
  if exists (select 1 from public.class_bookings where class_id = p_class and class_date = p_date and student_id = p_student and status <> 'cancelled') then
    select status into v_status from public.class_bookings where class_id = p_class and class_date = p_date and student_id = p_student;
  else
    select count(*) into v_booked from public.class_bookings where class_id = p_class and class_date = p_date and status = 'booked';
    v_status := case when c.capacity is null or v_booked < c.capacity then 'booked' else 'waitlist' end;
    insert into public.class_bookings (school_id, class_id, class_date, student_id, status)
    values (c.school_id, p_class, p_date, p_student, v_status)
    on conflict (class_id, class_date, student_id) do update set status = excluded.status, created_at = now(), promoted_at = null;
  end if;
  select count(*) + 1 into v_pos from public.class_bookings b where b.class_id = p_class and b.class_date = p_date and b.status = 'waitlist'
    and b.created_at < (select created_at from public.class_bookings where class_id = p_class and class_date = p_date and student_id = p_student);
  return jsonb_build_object('status', v_status, 'position', case when v_status = 'waitlist' then v_pos end);
end $$;
create or replace function public.kc_unbook(p_student uuid, p_class uuid, p_date date, p_staff boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.classes; v_was text; v_next uuid;
begin
  select * into c from public.classes where id = p_class;
  if c.id is null then raise exception 'Class not found'; end if;
  if p_staff then if c.school_id <> public.my_school() then raise exception 'Class not found'; end if;
  elsif not public.kc_parent_of_student(p_student) then raise exception 'Class not found'; end if;
  perform pg_advisory_xact_lock(hashtext(p_class::text || p_date::text));
  select status into v_was from public.class_bookings where class_id = p_class and class_date = p_date and student_id = p_student;
  update public.class_bookings set status = 'cancelled' where class_id = p_class and class_date = p_date and student_id = p_student and status <> 'cancelled';
  -- A place opened up: the first on the waitlist gets it.
  if (c.capacity is null or (select count(*) from public.class_bookings where class_id = p_class and class_date = p_date and status = 'booked') < c.capacity) then
    select student_id into v_next from public.class_bookings where class_id = p_class and class_date = p_date and status = 'waitlist' order by created_at limit 1;
    if v_next is not null then update public.class_bookings set status = 'booked', promoted_at = now() where class_id = p_class and class_date = p_date and student_id = v_next; end if;
  end if;
  return jsonb_build_object('promoted', v_next);
end $$;
create or replace function public.guardian_book(p_student uuid, p_class uuid, p_date date) returns jsonb
language sql security definer set search_path = public as $$ select public.kc_book(p_student, p_class, p_date, false) $$;
create or replace function public.guardian_unbook(p_student uuid, p_class uuid, p_date date) returns jsonb
language sql security definer set search_path = public as $$ select public.kc_unbook(p_student, p_class, p_date, false) $$;
create or replace function public.staff_book(p_student uuid, p_class uuid, p_date date) returns jsonb
language sql security definer set search_path = public as $$ select public.kc_book(p_student, p_class, p_date, true) $$;
create or replace function public.staff_unbook(p_student uuid, p_class uuid, p_date date) returns jsonb
language sql security definer set search_path = public as $$ select public.kc_unbook(p_student, p_class, p_date, true) $$;
revoke all on function public.kc_book(uuid, uuid, date, boolean) from public, anon, authenticated;
revoke all on function public.kc_unbook(uuid, uuid, date, boolean) from public, anon, authenticated;
revoke all on function public.guardian_book(uuid, uuid, date) from public, anon;
revoke all on function public.guardian_unbook(uuid, uuid, date) from public, anon;
revoke all on function public.staff_book(uuid, uuid, date) from public, anon;
revoke all on function public.staff_unbook(uuid, uuid, date) from public, anon;
grant execute on function public.guardian_book(uuid, uuid, date) to authenticated;
grant execute on function public.guardian_unbook(uuid, uuid, date) to authenticated;
grant execute on function public.staff_book(uuid, uuid, date) to authenticated;
grant execute on function public.staff_unbook(uuid, uuid, date) to authenticated;

-- Parents' timetable: classes, locations, cancellations, how full each booked class is, and their children's bookings.
create or replace function public.guardian_timetable() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('school_id', sc.id, 'school', sc.name,
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'weekday', c.weekday, 'start_time', c.start_time, 'end_time', c.end_time,
        'starts_on', c.starts_on, 'ends_on', c.ends_on, 'repeats', c.repeats, 'instructor', coalesce(i.name, c.instructor), 'audience', c.audience, 'notes', c.notes,
        'location_id', c.location_id, 'location_text', c.location_text, 'capacity', c.capacity, 'booking', c.booking) order by c.weekday, c.start_time)
      from public.classes c left join public.instructors i on i.id = c.instructor_id
      where c.school_id = sc.id and c.active and (c.ends_on is null or c.ends_on >= current_date - 7)), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address)) from public.locations l where l.school_id = sc.id and l.active), '[]'::jsonb),
    'cancellations', coalesce((select jsonb_agg(jsonb_build_object('class_id', x.class_id, 'class_date', x.class_date, 'reason', x.reason))
      from public.class_cancellations x where x.school_id = sc.id and x.class_date >= current_date - 7), '[]'::jsonb),
    'counts', coalesce((select jsonb_agg(jsonb_build_object('class_id', b.class_id, 'class_date', b.class_date, 'booked', b.n, 'waitlist', b.w)) from (
      select class_id, class_date, count(*) filter (where status = 'booked') n, count(*) filter (where status = 'waitlist') w
      from public.class_bookings where school_id = sc.id and class_date >= current_date group by class_id, class_date) b), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('class_id', b.class_id, 'class_date', b.class_date, 'student_id', b.student_id, 'status', b.status,
        'position', case when b.status = 'waitlist' then (select count(*) + 1 from public.class_bookings w where w.class_id = b.class_id and w.class_date = b.class_date and w.status = 'waitlist' and w.created_at < b.created_at) end))
      from public.class_bookings b where b.school_id = sc.id and b.class_date >= current_date and b.status <> 'cancelled' and public.kc_parent_of_student(b.student_id)), '[]'::jsonb),
    'kids', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'first_name', s.first_name)) from public.students s
      where s.school_id = sc.id and s.active and public.kc_parent_of_student(s.id)), '[]'::jsonb))), '[]'::jsonb)
  from public.schools sc where sc.id in (select g.school_id from public.guardians g where public.is_me(g))
$$;

-- 14d. Trial follow-ups: when each email went.
alter table public.leads
  add column if not exists followup1_at timestamptz,
  add column if not exists followup2_at timestamptz,
  add column if not exists joined_at timestamptz;
create or replace function public.kc_lead_joined() returns trigger language plpgsql as $$
begin
  if new.status = 'joined' and coalesce(old.status, '') <> 'joined' then new.joined_at := coalesce(new.joined_at, now()); end if;
  return new;
end $$;
drop trigger if exists kc_lead_joined on public.leads;
create trigger kc_lead_joined before insert or update of status on public.leads for each row execute function public.kc_lead_joined();

-- 14e. Video homework: parents upload a practice video; instructors watch, comment and tick it off.
alter table public.files add column if not exists reviewed_at timestamptz, add column if not exists reviewed_by text;
create table if not exists public.file_comments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  from_staff boolean not null default false, author_name text, created_by uuid default auth.uid(),
  created_at timestamptz not null default now());
alter table public.file_comments enable row level security;
drop policy if exists "school access" on public.file_comments;
create policy "school access" on public.file_comments for all to authenticated using (school_id = public.my_school()) with check (school_id = public.my_school() and from_staff);
grant select, insert, update, delete on public.file_comments to authenticated;
create or replace function public.guardian_add_file(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_student uuid := (p->>'student_id')::uuid; v_school uuid; v_id uuid := gen_random_uuid();
  v_hw boolean := coalesce((p->>'homework')::boolean, false);
  v_name text := regexp_replace(left(coalesce(p->>'name', 'file'), 80), '[^A-Za-z0-9._-]+', '_', 'g');
begin
  if not public.kc_parent_of_student(v_student) then raise exception 'Student not found'; end if;
  select school_id into v_school from public.students where id = v_student;
  if not public.school_active(v_school) then raise exception 'Uploads are paused for this dojo'; end if;
  if coalesce((p->>'size')::bigint, 0) > (52428800 + (v_hw::int) * 157286400) then
    raise exception 'That file is too big (% MB at most)', 50 + (v_hw::int) * 150; end if;
  if v_hw and coalesce(p->>'mime', '') not like 'video/%' then raise exception 'Please choose a video'; end if;
  if (select count(*) from public.files where by_parent and uploaded_by = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many uploads today. Please try again tomorrow.'; end if;
  insert into public.files (id, school_id, kind, title, category, belt, student_id, path, mime, size, parents, uploaded_by, by_parent)
  values (v_id, v_school, 'student', left(coalesce(nullif(trim(p->>'title'), ''), v_name), 150), case when v_hw then 'Homework' else 'Documents' end,
          case when v_hw then left(p->>'belt', 40) end, v_student, v_school || '/' || v_id || '/' || v_name, left(p->>'mime', 100), (p->>'size')::bigint, true, auth.uid(), true);
  return jsonb_build_object('id', v_id, 'path', v_school || '/' || v_id || '/' || v_name);
end $$;
-- Comments on a homework video, for its family; and a parent replying.
create or replace function public.guardian_comments() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'file_id', c.file_id, 'body', c.body, 'from_staff', c.from_staff, 'author_name', c.author_name, 'created_at', c.created_at) order by c.created_at), '[]'::jsonb)
  from public.file_comments c join public.files f on f.id = c.file_id where f.kind = 'student' and public.kc_parent_of_student(f.student_id)
$$;
create or replace function public.guardian_comment(p_file uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare f public.files;
begin
  select * into f from public.files where id = p_file;
  if f.id is null or f.kind <> 'student' or not public.kc_parent_of_student(f.student_id) then raise exception 'Not found'; end if;
  insert into public.file_comments (school_id, file_id, body, from_staff, author_name)
  values (f.school_id, p_file, left(trim(p_body), 2000), false, coalesce((select display_name from public.parent_profiles where user_id = auth.uid()), 'Parent'));
end $$;
revoke all on function public.guardian_comments() from public, anon;
revoke all on function public.guardian_comment(uuid, text) from public, anon;
grant execute on function public.guardian_comments() to authenticated;
grant execute on function public.guardian_comment(uuid, text) to authenticated;
-- guardian_files now also says whether homework has been checked.
create or replace function public.guardian_files() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'title', f.title, 'description', f.description,
      'category', f.category, 'belt', f.belt, 'student_id', f.student_id, 'announcement_id', f.announcement_id,
      'mime', f.mime, 'size', f.size, 'url', f.url, 'has_file', f.path is not null, 'by_parent', f.by_parent, 'reviewed_at', f.reviewed_at, 'reviewed_by', f.reviewed_by,
      'mine', f.uploaded_by = auth.uid(), 'school_id', f.school_id, 'created_at', f.created_at) order by f.created_at desc), '[]'::jsonb)
  from public.files f
  where (f.path is null or f.uploaded) and f.id in (select public.kc_readable_files(array(
    select x.id from public.files x where x.school_id in (select g.school_id from public.guardians g where public.is_me(g)))))
$$;

-- 14f. The dojo shop: uniforms, belts and gear, sold by adding them to an invoice.
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  price numeric(10,2) not null check (price >= 0),
  sizes text[] not null default '{}',
  stock jsonb not null default '{}'::jsonb,         -- size (or "") -> how many in stock; empty = don't track
  track_stock boolean not null default false,
  active boolean not null default true, created_at timestamptz not null default now());
alter table public.products enable row level security;
drop policy if exists "school read" on public.products;
drop policy if exists "owner write" on public.products;
create policy "school read" on public.products for select to authenticated using (school_id = public.my_school());
create policy "owner write" on public.products for all to authenticated using (school_id = public.my_school() and public.is_owner()) with check (school_id = public.my_school() and public.is_owner());
grant select, insert, update, delete on public.products to authenticated;
create or replace function public.sell_product(p_product uuid, p_size text, p_qty int, p_student uuid, p_family uuid, p_due date) returns uuid
language plpgsql security definer set search_path = public as $$
declare pr public.products; v_left int; v_inv uuid; v_key text := coalesce(p_size, '');
begin
  if not public.is_owner() or not public.school_active() then raise exception 'Only the dojo owner can sell items'; end if;
  select * into pr from public.products where id = p_product and school_id = public.my_school() and active for update;
  if pr.id is null then raise exception 'Item not found'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 50 then raise exception 'Choose how many (1 to 50)'; end if;
  if array_length(pr.sizes, 1) > 0 and not (v_key = any(pr.sizes)) then raise exception 'Choose a size'; end if;
  if pr.track_stock then
    v_left := coalesce((pr.stock->>v_key)::int, 0);
    if v_left < p_qty then raise exception 'Only % left in that size', v_left; end if;
    update public.products set stock = jsonb_set(stock, array[v_key], to_jsonb(v_left - p_qty)) where id = pr.id;
  end if;
  insert into public.invoices (school_id, student_id, family_id, description, amount, due_on)
  values (pr.school_id, case when p_family is null then p_student end, p_family,
          left(pr.name || case when v_key <> '' then ' (size ' || v_key || ')' else '' end || case when p_qty > 1 then ' × ' || p_qty else '' end
               || coalesce(' – ' || (select first_name from public.students where id = p_student), ''), 200),
          pr.price * p_qty, coalesce(p_due, current_date + 7))
  returning id into v_inv;
  return v_inv;
end $$;
revoke all on function public.sell_product(uuid, text, int, uuid, uuid, date) from public, anon;
grant execute on function public.sell_product(uuid, text, int, uuid, uuid, date) to authenticated;

-- 14g. Instructor hours and pay: every class that had attendance counts as taught, by its instructor (or whoever covered it).
create or replace function public.instructor_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_school uuid := public.my_school();
begin
  if v_school is null or not public.is_owner() then raise exception 'Only the dojo owner can see pay'; end if;
  return coalesce((select jsonb_agg(r order by r->>'name') from (
    select jsonb_build_object('instructor_id', i.id, 'name', coalesce(i.name, 'No instructor set'), 'rate', i.rate, 'rate_type', i.rate_type,
      'classes', count(*), 'minutes', sum(t.minutes),
      'pay', case when i.rate is null then null when i.rate_type = 'hour' then round(i.rate * sum(t.minutes) / 60.0, 2) else round(i.rate * count(*), 2) end,
      'sessions', jsonb_agg(jsonb_build_object('date', t.class_date, 'class', t.name, 'minutes', t.minutes, 'cover', t.cover) order by t.class_date)) as r
    from (select distinct a.class_id, a.class_date, c.name, coalesce(cv.instructor_id, c.instructor_id) as instructor_id, cv.instructor_id is not null as cover,
            coalesce(extract(epoch from (c.end_time - c.start_time)) / 60, 60)::int as minutes
          from public.attendance a join public.classes c on c.id = a.class_id
          left join public.class_covers cv on cv.class_id = a.class_id and cv.class_date = a.class_date
          where a.school_id = v_school and a.class_date between p_from and p_to) t
    left join public.instructors i on i.id = t.instructor_id
    group by i.id, i.name, i.rate, i.rate_type) x), '[]'::jsonb);
end $$;
revoke all on function public.instructor_report(date, date) from public, anon;
grant execute on function public.instructor_report(date, date) to authenticated;

-- 14h. Members page: online payment, autopay, bookings and homework comments for each family.
create or replace function public.guardian_overview_v14() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb := public.guardian_overview_v11(); k jsonb; kids jsonb := '[]'::jsonb; s record;
begin
  for k in select * from jsonb_array_elements(coalesce(v->'students', '[]'::jsonb)) loop
    select st.autopay_on, st.pay_method_label, f.autopay_on as fam_autopay, f.pay_method_label as fam_label, sc.online_pay and sc.stripe_ready as pay_ready
      into s from public.students st join public.schools sc on sc.id = st.school_id left join public.families f on f.id = st.family_id where st.id = (k->>'id')::uuid;
    kids := kids || jsonb_build_array(k || jsonb_build_object(
      'school', coalesce(k->'school', '{}'::jsonb) || jsonb_build_object('pay_ready', coalesce(s.pay_ready, false), 'club_type', s.club_type),
      'autopay_on', case when k->>'family_id' is not null then s.fam_autopay else s.autopay_on end,
      'pay_method_label', case when k->>'family_id' is not null then s.fam_label else s.pay_method_label end));
  end loop;
  return v || jsonb_build_object('students', kids, 'comments', public.guardian_comments());
end $$;
revoke all on function public.guardian_overview_v14() from public, anon;
grant execute on function public.guardian_overview_v14() to authenticated;

-- One parent's devices (by their email), e.g. for a message reply.
create or replace function public.kc_push_email(p_school uuid, p_email text, p_kind text)
returns table (user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public, auth as $$
  select ps.user_id, ps.endpoint, ps.p256dh, ps.auth from auth.users u join public.push_subscriptions ps on ps.user_id = u.id
  left join public.parent_profiles pp on pp.user_id = u.id
  where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null
    and exists (select 1 from public.guardians g where g.school_id = p_school and g.email = lower(trim(p_email)))
    and coalesce(pp.notify->'push'->>p_kind, 'true') <> 'false' and coalesce(pp.notify->>'push_on', 'true') <> 'false'
$$;
revoke all on function public.kc_push_email(uuid, text, text) from public, anon, authenticated;

alter table public.schools alter column schema_version set default 14;
update public.schools set schema_version = 14 where schema_version < 14;

-- ===================================================================
-- Version 15: subscription plans in one table (students and locations),
-- yearly billing, and founding-member discounts.
-- Change limits, prices shown and Stripe price IDs in Table Editor › subscription_plans.
-- ===================================================================
create table if not exists public.subscription_plans (
  id text primary key check (id ~ '^[a-z0-9_]{2,30}$'),
  name text not null,
  students int check (students is null or students > 0),        -- empty = unlimited
  locations int check (locations is null or locations > 0),     -- empty = unlimited
  price_month text,                                              -- shown on the plan cards, e.g. $49 (also checked against Stripe)
  price_year text,                                               -- e.g. $490 (empty = no yearly option)
  stripe_month text,                                             -- Stripe price ID (price_...) for monthly
  stripe_year text,                                              -- Stripe price ID for yearly
  sort int not null default 0,
  active boolean not null default true,                          -- false = hidden from new sign-ups (current dojos keep it)
  updated_at timestamptz not null default now());
alter table public.subscription_plans enable row level security;
drop policy if exists sub_plans_read on public.subscription_plans;
create policy sub_plans_read on public.subscription_plans for select using (true);
revoke all on public.subscription_plans from anon, authenticated;
grant select on public.subscription_plans to anon, authenticated;
insert into public.subscription_plans (id, name, students, locations, price_month, price_year, sort) values
  ('starter', 'Starter', 50, 1, '$29', '$290', 1),
  ('club', 'Club', 150, 2, '$49', '$490', 2),
  ('academy', 'Academy', null, null, '$79', '$790', 3)
on conflict (id) do nothing;

alter table public.schools add column if not exists billing_interval text not null default 'month' check (billing_interval in ('month', 'year'));
alter table public.schools add column if not exists price_locked boolean not null default false;   -- has a founding-member (or other) discount
alter table public.schools drop constraint if exists schools_plan_check;

-- Limits now come from the plans table.
create or replace function public.kc_plan_limit(p_plan text) returns int
language sql stable security definer set search_path = public as $$
  select students from public.subscription_plans where id = p_plan
$$;
create or replace function public.kc_location_limit(p_school uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when sc.comped or sc.subscription_status = 'trialing' then null else (select p.locations from public.subscription_plans p where p.id = sc.plan) end
  from public.schools sc where sc.id = p_school
$$;
revoke all on function public.kc_location_limit(uuid) from public, anon, authenticated;
grant execute on function public.kc_location_limit(uuid) to service_role;

create or replace function public.plan_usage() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('plan', sc.plan, 'used', public.kc_student_count(sc.id), 'limit', public.kc_school_limit(sc.id),
    'locations', (select count(*)::int from public.locations l where l.school_id = sc.id and l.active),
    'location_limit', public.kc_location_limit(sc.id), 'interval', sc.billing_interval, 'price_locked', sc.price_locked,
    'limits', (select coalesce(jsonb_object_agg(p.id, p.students), '{}'::jsonb) from public.subscription_plans p))
  from public.schools sc where sc.id = public.my_school()
$$;
revoke all on function public.plan_usage() from public, anon;
grant execute on function public.plan_usage() to authenticated;

-- Staff can't add (or bring back) a location past the plan's limit.
create or replace function public.kc_check_location_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_limit int; v_used int; v_plan text;
begin
  if not new.active or (tg_op = 'UPDATE' and old.active) then return new; end if;
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'authenticated' then return new; end if;
  v_limit := public.kc_location_limit(new.school_id);
  if v_limit is null then return new; end if;
  select count(*) into v_used from public.locations where school_id = new.school_id and active and id <> new.id;
  if v_used >= v_limit then
    select coalesce(p.name, initcap(sc.plan)) into v_plan from public.schools sc left join public.subscription_plans p on p.id = sc.plan where sc.id = new.school_id;
    raise exception 'PLAN_LIMIT: Your % plan covers % location%. Move up a plan in Settings › Subscription to add more.', v_plan, v_limit, case when v_limit = 1 then '' else 's' end;
  end if;
  return new;
end $$;
drop trigger if exists locations_plan_limit on public.locations;
create trigger locations_plan_limit before insert or update of active on public.locations for each row execute function public.kc_check_location_limit();

alter table public.schools alter column schema_version set default 15;
update public.schools set schema_version = 15 where schema_version < 15;


-- ===================================================================
-- Version 16: several certificate designs per dojo, club type, and an email switch for parent messages.
-- ===================================================================
alter table public.schools drop constraint if exists schools_club_type_check;
alter table public.schools add constraint schools_club_type_check check (club_type in ('dojo', 'dojang', 'academy', 'gym', 'kwoon', 'club'));
alter table public.schools add column if not exists email_parent_messages boolean not null default true;
grant update (club_type, email_parent_messages) on public.schools to authenticated;
-- Staff mark homework videos as checked.
grant update (reviewed_at, reviewed_by) on public.files to authenticated;

create table if not exists public.cert_designs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  name text not null default 'My design' check (length(name) between 1 and 80),
  layout jsonb not null default '{}'::jsonb,
  image text check (image is null or (image like 'data:image/%' and length(image) <= 4000000)),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index if not exists cert_designs_school on public.cert_designs (school_id);
create unique index if not exists cert_designs_one_default on public.cert_designs (school_id) where is_default;
alter table public.cert_designs enable row level security;
drop policy if exists "staff read" on public.cert_designs;
drop policy if exists "owner write" on public.cert_designs;
create policy "staff read" on public.cert_designs for select to authenticated using (school_id = public.my_school());
create policy "owner write" on public.cert_designs for all to authenticated
  using (school_id = public.my_school() and public.is_owner()) with check (school_id = public.my_school() and public.is_owner());
grant select, insert, update, delete on public.cert_designs to authenticated;
-- Bring the one saved design across (once per dojo).
insert into public.cert_designs (school_id, name, layout, image, is_default, updated_at)
select t.school_id, 'My design', t.layout, t.image, true, t.updated_at from public.certificate_templates t
where not exists (select 1 from public.cert_designs d where d.school_id = t.school_id);

alter table public.schools alter column schema_version set default 16;
update public.schools set schema_version = 16 where schema_version < 16;

-- ===================================================================
-- 17. Build 20: school-term-only classes, events (with files and expressions of interest).
-- ===================================================================
-- 17a. A class can skip school holidays (uses the school holiday dates for the dojo's state).
alter table public.classes add column if not exists term_only boolean not null default false;
create or replace function public.kc_in_school_hols(p_school uuid, d date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.school_holidays h join public.schools s on s.state = h.state
                 where s.id = p_school and d between h.starts and h.ends)
$$;
create or replace function public.kc_class_runs(c public.classes, d date) returns boolean
language sql stable set search_path = public as $$
  select c.active and c.weekday = extract(dow from d)::int and (c.starts_on is null or d >= c.starts_on) and (c.ends_on is null or d <= c.ends_on)
    and not (c.term_only and public.kc_in_school_hols(c.school_id, d))
    and not exists (select 1 from public.class_cancellations x where x.class_id = c.id and x.class_date = d)
$$;

-- Parents' timetable: now also says which classes skip school holidays, and when the holidays are.
create or replace function public.guardian_timetable() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('school_id', sc.id, 'school', sc.name,
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'weekday', c.weekday, 'start_time', c.start_time, 'end_time', c.end_time,
        'starts_on', c.starts_on, 'ends_on', c.ends_on, 'repeats', c.repeats, 'term_only', c.term_only, 'instructor', coalesce(i.name, c.instructor), 'audience', c.audience, 'notes', c.notes,
        'location_id', c.location_id, 'location_text', c.location_text, 'capacity', c.capacity, 'booking', c.booking) order by c.weekday, c.start_time)
      from public.classes c left join public.instructors i on i.id = c.instructor_id
      where c.school_id = sc.id and c.active and (c.ends_on is null or c.ends_on >= current_date - 7)), '[]'::jsonb),
    'holidays', coalesce((select jsonb_agg(jsonb_build_object('starts', h.starts, 'ends', h.ends, 'name', h.name) order by h.starts)
      from public.school_holidays h where h.state = sc.state and h.ends >= current_date - 7), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address)) from public.locations l where l.school_id = sc.id and l.active), '[]'::jsonb),
    'cancellations', coalesce((select jsonb_agg(jsonb_build_object('class_id', x.class_id, 'class_date', x.class_date, 'reason', x.reason))
      from public.class_cancellations x where x.school_id = sc.id and x.class_date >= current_date - 7), '[]'::jsonb),
    'counts', coalesce((select jsonb_agg(jsonb_build_object('class_id', b.class_id, 'class_date', b.class_date, 'booked', b.n, 'waitlist', b.w)) from (
      select class_id, class_date, count(*) filter (where status = 'booked') n, count(*) filter (where status = 'waitlist') w
      from public.class_bookings where school_id = sc.id and class_date >= current_date group by class_id, class_date) b), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('class_id', b.class_id, 'class_date', b.class_date, 'student_id', b.student_id, 'status', b.status,
        'position', case when b.status = 'waitlist' then (select count(*) + 1 from public.class_bookings w where w.class_id = b.class_id and w.class_date = b.class_date and w.status = 'waitlist' and w.created_at < b.created_at) end))
      from public.class_bookings b where b.school_id = sc.id and b.class_date >= current_date and b.status <> 'cancelled' and public.kc_parent_of_student(b.student_id)), '[]'::jsonb),
    'kids', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'first_name', s.first_name)) from public.students s
      where s.school_id = sc.id and s.active and public.kc_parent_of_student(s.id)), '[]'::jsonb))), '[]'::jsonb)
  from public.schools sc where sc.id in (select g.school_id from public.guardians g where public.is_me(g))
$$;
revoke all on function public.guardian_timetable() from public, anon;
grant execute on function public.guardian_timetable() to authenticated;

-- 17b. Events: special trainings, seminars, competitions, camps, gradings and uploaded calendars.
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  kind text not null default 'training' check (kind in ('training', 'seminar', 'competition', 'grading', 'camp', 'social', 'calendar', 'other')),
  title text not null check (length(title) between 1 and 120),
  starts_on date, ends_on date,
  start_time time, end_time time,
  place text check (length(place) <= 200),
  details text check (length(details) <= 3000),
  link text check (link is null or link ~* '^https?://'),
  cost text check (length(cost) <= 60),
  interest boolean not null default true,           -- parents can say they're interested
  interest_closes date,                             -- empty = until the event starts
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (kind = 'calendar' or starts_on is not null),
  check (ends_on is null or starts_on is null or ends_on >= starts_on));
create index if not exists events_school on public.events (school_id, starts_on);
alter table public.events enable row level security;
drop policy if exists "school read" on public.events;
drop policy if exists "school write" on public.events;
create policy "school read" on public.events for select to authenticated using (school_id = public.my_school());
create policy "school write" on public.events for all to authenticated
  using (school_id = public.my_school() and public.school_active()) with check (school_id = public.my_school() and public.school_active());
grant select, insert, update, delete on public.events to authenticated;

create table if not exists public.event_interest (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  note text check (length(note) <= 300),
  user_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (event_id, student_id));
create index if not exists event_interest_event on public.event_interest (event_id);
alter table public.event_interest enable row level security;
drop policy if exists "school read" on public.event_interest;
drop policy if exists "school delete" on public.event_interest;
create policy "school read" on public.event_interest for select to authenticated using (school_id = public.my_school());
create policy "school delete" on public.event_interest for delete to authenticated using (school_id = public.my_school());
grant select, delete on public.event_interest to authenticated;

-- Event files (a flyer, entry form or a whole calendar).
alter table public.files add column if not exists event_id uuid references public.events(id) on delete cascade;
alter table public.files drop constraint if exists files_kind_check;
alter table public.files add constraint files_kind_check check (kind in ('library', 'announcement', 'student', 'event'));
do $$ begin
  alter table public.files add constraint files_event_chk check (kind <> 'event' or event_id is not null);
exception when duplicate_object then null; end $$;

create or replace function public.kc_readable_files(p_ids uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select f.id from public.files f
  where f.id = any(p_ids) and (
    f.school_id = public.my_school()
    or (f.kind = 'library' and f.parents and public.kc_parent_of_school(f.school_id))
    or (f.kind = 'announcement' and public.kc_parent_of_school(f.school_id)
        and exists (select 1 from public.announcements a where a.id = f.announcement_id and (a.expires_on is null or a.expires_on >= current_date - 30)))
    or (f.kind = 'event' and public.kc_parent_of_school(f.school_id)
        and exists (select 1 from public.events e where e.id = f.event_id and e.active))
    or (f.kind = 'student' and public.kc_parent_of_student(f.student_id)))
$$;
create or replace function public.guardian_files() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'title', f.title, 'description', f.description,
      'category', f.category, 'belt', f.belt, 'student_id', f.student_id, 'announcement_id', f.announcement_id, 'event_id', f.event_id,
      'mime', f.mime, 'size', f.size, 'url', f.url, 'has_file', f.path is not null, 'by_parent', f.by_parent, 'reviewed_at', f.reviewed_at, 'reviewed_by', f.reviewed_by,
      'mine', f.uploaded_by = auth.uid(), 'school_id', f.school_id, 'created_at', f.created_at) order by f.created_at desc), '[]'::jsonb)
  from public.files f
  where (f.path is null or f.uploaded) and f.id in (select public.kc_readable_files(array(
    select x.id from public.files x where x.school_id in (select g.school_id from public.guardians g where public.is_me(g)))))
$$;

-- Parents: upcoming events (and calendars) at their dojos, and who they've said is interested.
create or replace function public.guardian_events() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'school_id', e.school_id, 'school', sc.name, 'kind', e.kind, 'title', e.title,
      'starts_on', e.starts_on, 'ends_on', e.ends_on, 'start_time', e.start_time, 'end_time', e.end_time, 'place', e.place, 'details', e.details,
      'link', e.link, 'cost', e.cost, 'created_at', e.created_at,
      'interest', e.interest and e.kind <> 'calendar' and coalesce(e.interest_closes, e.starts_on) >= current_date,
      'interest_closes', e.interest_closes,
      'interested', (select count(*) from public.event_interest i where i.event_id = e.id),
      'mine', coalesce((select jsonb_agg(jsonb_build_object('student_id', i.student_id, 'note', i.note))
        from public.event_interest i where i.event_id = e.id and public.kc_parent_of_student(i.student_id)), '[]'::jsonb),
      'kids', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'first_name', s.first_name) order by s.first_name) from public.students s
        where s.school_id = e.school_id and s.active and public.kc_parent_of_student(s.id)), '[]'::jsonb))
      order by e.kind = 'calendar' desc, e.starts_on nulls first, e.start_time nulls first), '[]'::jsonb)
  from public.events e join public.schools sc on sc.id = e.school_id
  where e.active and (e.kind = 'calendar' or coalesce(e.ends_on, e.starts_on) >= current_date)
    and e.school_id in (select g.school_id from public.guardians g where public.is_me(g))
    and public.kc_parent_of_school(e.school_id)
$$;
-- A parent says a child is interested (or not any more).
create or replace function public.guardian_event_interest(p_event uuid, p_student uuid, p_on boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event and active;
  if e.id is null or not public.kc_parent_of_student(p_student)
     or not exists (select 1 from public.students s where s.id = p_student and s.school_id = e.school_id and s.active) then
    raise exception 'Event not found'; end if;
  if p_on then
    if not e.interest or e.kind = 'calendar' or coalesce(e.interest_closes, e.starts_on) < current_date then
      raise exception 'This event isn''t taking expressions of interest any more'; end if;
    insert into public.event_interest (school_id, event_id, student_id, note)
    values (e.school_id, p_event, p_student, nullif(left(trim(coalesce(p_note, '')), 300), ''))
    on conflict (event_id, student_id) do update set note = excluded.note, user_id = auth.uid(), created_at = now();
  else
    delete from public.event_interest where event_id = p_event and student_id = p_student;
  end if;
  return jsonb_build_object('ok', true, 'school_id', e.school_id, 'title', e.title);
end $$;
revoke all on function public.kc_in_school_hols(uuid, date) from public, anon;
grant execute on function public.kc_in_school_hols(uuid, date) to authenticated;
revoke all on function public.guardian_events() from public, anon;
revoke all on function public.guardian_event_interest(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.guardian_events() to authenticated;
grant execute on function public.guardian_event_interest(uuid, uuid, boolean, text) to authenticated;



-- ===================================================================
-- 18. Build 21: organisations. A head club links other clubs (or its own branches)
--     and posts announcements to all of them.
-- ===================================================================
create table if not exists public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  head_school_id uuid not null unique references public.schools(id) on delete cascade,
  join_code text not null unique,
  created_at timestamptz not null default now());
alter table public.organisations enable row level security;   -- read and changed only through the functions below
alter table public.schools add column if not exists org_id uuid references public.organisations(id) on delete set null;
alter table public.schools add column if not exists org_joined_at timestamptz;

create table if not exists public.org_announcements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  school_id uuid not null default public.my_school() references public.schools(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  body text not null default '' check (length(body) <= 4000),
  audience text not null default 'everyone' check (audience in ('everyone', 'parents', 'staff')),
  expires_on date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now());
create index if not exists org_announcements_org on public.org_announcements (org_id, created_at desc);

create or replace function public.kc_my_org() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.schools where id = public.my_school()
$$;
create or replace function public.kc_is_head() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organisations o where o.head_school_id = public.my_school())
$$;

alter table public.org_announcements enable row level security;
drop policy if exists "org read" on public.org_announcements;
drop policy if exists "head write" on public.org_announcements;
drop policy if exists "head delete" on public.org_announcements;
create policy "org read" on public.org_announcements for select to authenticated using (org_id = public.kc_my_org());
create policy "head write" on public.org_announcements for insert to authenticated
  with check (org_id = public.kc_my_org() and public.kc_is_head() and school_id = public.my_school() and public.school_active());
create policy "head delete" on public.org_announcements for delete to authenticated using (org_id = public.kc_my_org() and public.kc_is_head());
grant select, insert, delete on public.org_announcements to authenticated;

-- A short code other clubs type in to join (no 0/O or 1/I so it's easy to read out).
create or replace function public.kc_org_code() returns text
language plpgsql volatile set search_path = public as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text;
begin
  loop
    c := '';
    for i in 1..8 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); if i = 4 then c := c || '-'; end if; end loop;
    exit when not exists (select 1 from public.organisations where join_code = c);
  end loop;
  return c;
end $$;

create or replace function public.org_create(p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_school uuid := public.my_school(); v_org uuid; v_name text := trim(coalesce(p_name, ''));
begin
  if v_school is null or not public.is_owner() then raise exception 'Only the owner can set up an organisation'; end if;
  if (select org_id from public.schools where id = v_school) is not null then raise exception 'Your club is already in an organisation. Leave it first.'; end if;
  if length(v_name) < 1 or length(v_name) > 80 then raise exception 'Give the organisation a name (up to 80 characters)'; end if;
  insert into public.organisations (name, head_school_id, join_code) values (v_name, v_school, public.kc_org_code()) returning id into v_org;
  update public.schools set org_id = v_org, org_joined_at = now() where id = v_school;
  return jsonb_build_object('id', v_org);
end $$;

create or replace function public.org_join(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_school uuid := public.my_school(); o public.organisations;
begin
  if v_school is null or not public.is_owner() then raise exception 'Only the owner can join an organisation'; end if;
  if (select org_id from public.schools where id = v_school) is not null then raise exception 'Your club is already in an organisation. Leave it first.'; end if;
  select * into o from public.organisations where join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if o.id is null then
    select * into o from public.organisations where replace(join_code, '-', '') = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  end if;
  if o.id is null then raise exception 'That code didn''t match an organisation. Check it with the head club.'; end if;
  update public.schools set org_id = o.id, org_joined_at = now() where id = v_school;
  return jsonb_build_object('id', o.id, 'name', o.name);
end $$;

create or replace function public.org_leave() returns void
language plpgsql security definer set search_path = public as $$
declare v_school uuid := public.my_school();
begin
  if v_school is null or not public.is_owner() then raise exception 'Only the owner can leave the organisation'; end if;
  if public.kc_is_head() then raise exception 'You''re the head club. Close the organisation instead.'; end if;
  update public.schools set org_id = null, org_joined_at = null where id = v_school;
end $$;

-- Head club only: remove a club, rename, new join code, or close the organisation.
create or replace function public.org_manage(p_action text, p_school uuid default null, p_name text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.organisations;
begin
  select * into o from public.organisations where head_school_id = public.my_school();
  if o.id is null or not public.is_owner() then raise exception 'Only the head club''s owner can do that'; end if;
  if p_action = 'remove' then
    if p_school = o.head_school_id then raise exception 'You can''t remove the head club'; end if;
    update public.schools set org_id = null, org_joined_at = null where id = p_school and org_id = o.id;
  elsif p_action = 'rename' then
    if length(trim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the organisation a name (up to 80 characters)'; end if;
    update public.organisations set name = trim(p_name) where id = o.id;
  elsif p_action = 'new_code' then
    update public.organisations set join_code = public.kc_org_code() where id = o.id;
  elsif p_action = 'close' then
    update public.schools set org_id = null, org_joined_at = null where org_id = o.id;
    delete from public.organisations where id = o.id;
  else raise exception 'Unknown action'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Staff: the organisation, its clubs and their locations.
create or replace function public.org_overview() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when o.id is null then null else jsonb_build_object('id', o.id, 'name', o.name,
    'is_head', o.head_school_id = public.my_school(),
    'join_code', case when o.head_school_id = public.my_school() and public.is_owner() then o.join_code end,
    'head', (select name from public.schools where id = o.head_school_id),
    'clubs', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'state', s.state, 'club_type', s.club_type,
        'is_head', s.id = o.head_school_id, 'joined_at', s.org_joined_at,
        'locations', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'address', l.address) order by l.name)
          from public.locations l where l.school_id = s.id and l.active), '[]'::jsonb))
      order by s.id <> o.head_school_id, s.name) from public.schools s where s.org_id = o.id), '[]'::jsonb)) end
  from (select 1) x left join public.organisations o on o.id = public.kc_my_org()
$$;

-- Parents: announcements from the organisations their clubs belong to.
create or replace function public.guardian_org_announcements() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'created_at', a.created_at,
      'org', o.name, 'from', hs.name) order by a.created_at desc), '[]'::jsonb)
  from public.org_announcements a join public.organisations o on o.id = a.org_id join public.schools hs on hs.id = a.school_id
  where a.audience in ('everyone', 'parents') and (a.expires_on is null or a.expires_on >= current_date) and a.created_at > now() - interval '120 days'
    and a.org_id in (select s.org_id from public.schools s where s.org_id is not null
      and s.id in (select g.school_id from public.guardians g where public.is_me(g)))
$$;

-- For the push function: everyone to notify at every club in an organisation.
create or replace function public.kc_push_org(p_org uuid, p_audience text)
returns table (user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select distinct x.user_id, x.endpoint, x.p256dh, x.auth from public.schools s
  cross join lateral (
    select * from public.kc_push_parents(s.id, null, 'announcements') where p_audience in ('everyone', 'parents')
    union all
    select * from public.kc_push_staff(s.id, 'general') where p_audience in ('everyone', 'staff')) x
  where s.org_id = p_org
$$;

revoke all on function public.kc_my_org() from public, anon;
revoke all on function public.kc_is_head() from public, anon;
revoke all on function public.kc_org_code() from public, anon, authenticated;
revoke all on function public.org_create(text) from public, anon;
revoke all on function public.org_join(text) from public, anon;
revoke all on function public.org_leave() from public, anon;
revoke all on function public.org_manage(text, uuid, text) from public, anon;
revoke all on function public.org_overview() from public, anon;
revoke all on function public.guardian_org_announcements() from public, anon;
revoke all on function public.kc_push_org(uuid, text) from public, anon, authenticated;
grant execute on function public.kc_my_org() to authenticated;
grant execute on function public.kc_is_head() to authenticated;
grant execute on function public.org_create(text) to authenticated;
grant execute on function public.org_join(text) to authenticated;
grant execute on function public.org_leave() to authenticated;
grant execute on function public.org_manage(text, uuid, text) to authenticated;
grant execute on function public.org_overview() to authenticated;
grant execute on function public.guardian_org_announcements() to authenticated;
grant execute on function public.kc_push_org(uuid, text) to service_role;

alter table public.schools alter column schema_version set default 18;
update public.schools set schema_version = 18 where schema_version < 18;

-- ===================================================================
-- 19. Build 23: school holidays for every state and territory, plan
--     counting outside the billed term, and organisation standards.
--     Safe to run more than once.
-- ===================================================================

-- 19a. Every state and territory can be chosen.
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.schools'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) ~ '\mstate\M' loop
    execute format('alter table public.schools drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.schools add constraint schools_state_check check (state in ('NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT'));

-- Government school terms for 2027 (students' first and last days), from each education department.
insert into public.school_terms values
  ('VIC', 2027, 1, '2027-01-27', '2027-03-25'), ('VIC', 2027, 2, '2027-04-12', '2027-06-25'),
  ('VIC', 2027, 3, '2027-07-12', '2027-09-17'), ('VIC', 2027, 4, '2027-10-04', '2027-12-17'),
  ('SA', 2027, 1, '2027-01-27', '2027-04-09'), ('SA', 2027, 2, '2027-04-26', '2027-07-02'),
  ('SA', 2027, 3, '2027-07-19', '2027-09-24'), ('SA', 2027, 4, '2027-10-11', '2027-12-10'),
  ('WA', 2027, 1, '2027-02-01', '2027-04-09'), ('WA', 2027, 2, '2027-04-27', '2027-07-02'),
  ('WA', 2027, 3, '2027-07-19', '2027-09-24'), ('WA', 2027, 4, '2027-10-11', '2027-12-16'),
  ('TAS', 2027, 1, '2027-02-04', '2027-04-09'), ('TAS', 2027, 2, '2027-04-26', '2027-07-02'),
  ('TAS', 2027, 3, '2027-07-19', '2027-09-24'), ('TAS', 2027, 4, '2027-10-11', '2027-12-16'),
  ('ACT', 2027, 1, '2027-02-01', '2027-04-09'), ('ACT', 2027, 2, '2027-04-28', '2027-07-02'),
  ('ACT', 2027, 3, '2027-07-20', '2027-09-24'), ('ACT', 2027, 4, '2027-10-12', '2027-12-17'),
  ('NT', 2027, 1, '2027-01-27', '2027-04-02'), ('NT', 2027, 2, '2027-04-13', '2027-06-18'),
  ('NT', 2027, 3, '2027-07-13', '2027-09-17'), ('NT', 2027, 4, '2027-10-05', '2027-12-09')
on conflict (state, year, term) do update set starts = excluded.starts, ends = excluded.ends;

-- The holidays between those terms (the summer after 2027 runs to the end of January until 2028 dates are added).
insert into public.school_holidays values
  ('VIC', '2026-12-19', '2027-01-26', 'Summer holidays'), ('VIC', '2027-03-26', '2027-04-11', 'Autumn holidays'),
  ('VIC', '2027-06-26', '2027-07-11', 'Winter holidays'), ('VIC', '2027-09-18', '2027-10-03', 'Spring holidays'),
  ('VIC', '2027-12-18', '2028-01-26', 'Summer holidays'),
  ('SA', '2026-12-12', '2027-01-26', 'Summer holidays'), ('SA', '2027-04-10', '2027-04-25', 'Autumn holidays'),
  ('SA', '2027-07-03', '2027-07-18', 'Winter holidays'), ('SA', '2027-09-25', '2027-10-10', 'Spring holidays'),
  ('SA', '2027-12-11', '2028-01-30', 'Summer holidays'),
  ('WA', '2026-12-18', '2027-01-31', 'Summer holidays'), ('WA', '2027-04-10', '2027-04-26', 'Autumn holidays'),
  ('WA', '2027-07-03', '2027-07-18', 'Winter holidays'), ('WA', '2027-09-25', '2027-10-10', 'Spring holidays'),
  ('WA', '2027-12-17', '2028-01-31', 'Summer holidays'),
  ('TAS', '2026-12-19', '2027-02-03', 'Summer holidays'), ('TAS', '2027-04-10', '2027-04-25', 'Autumn holidays'),
  ('TAS', '2027-07-03', '2027-07-18', 'Winter holidays'), ('TAS', '2027-09-25', '2027-10-10', 'Spring holidays'),
  ('TAS', '2027-12-17', '2028-02-02', 'Summer holidays'),
  ('ACT', '2026-12-19', '2027-01-31', 'Summer holidays'), ('ACT', '2027-04-10', '2027-04-27', 'Autumn holidays'),
  ('ACT', '2027-07-03', '2027-07-19', 'Winter holidays'), ('ACT', '2027-09-25', '2027-10-11', 'Spring holidays'),
  ('ACT', '2027-12-18', '2028-01-31', 'Summer holidays'),
  ('NT', '2026-12-11', '2027-01-26', 'Summer holidays'), ('NT', '2027-04-03', '2027-04-12', 'Easter holidays'),
  ('NT', '2027-06-19', '2027-07-12', 'Dry season holidays'), ('NT', '2027-09-18', '2027-10-04', 'Spring holidays'),
  ('NT', '2027-12-10', '2028-01-26', 'Summer holidays')
on conflict (state, starts) do update set ends = excluded.ends, name = excluded.name;

-- National public holidays for the new states (their own state-only days can be added later).
insert into public.public_holidays
select s, d::date, n from unnest(array['VIC', 'SA', 'WA', 'TAS', 'ACT', 'NT']) s,
  (values ('2027-01-01', 'New Year''s Day'), ('2027-01-26', 'Australia Day'), ('2027-03-26', 'Good Friday'), ('2027-03-29', 'Easter Monday'),
          ('2027-04-25', 'Anzac Day'), ('2027-12-25', 'Christmas Day'), ('2027-12-26', 'Boxing Day'),
          ('2027-12-27', 'Christmas Day (additional day)'), ('2027-12-28', 'Boxing Day (additional day)')) v(d, n)
on conflict (state, day) do update set name = excluded.name;
insert into public.public_holidays values
  ('VIC', '2027-06-14', 'King''s Birthday'), ('SA', '2027-06-14', 'King''s Birthday'), ('TAS', '2027-06-14', 'King''s Birthday'),
  ('ACT', '2027-06-14', 'King''s Birthday'), ('NT', '2027-06-14', 'King''s Birthday'),
  ('WA', '2027-04-26', 'Anzac Day (additional day)'), ('ACT', '2027-04-26', 'Anzac Day (additional day)')
on conflict (state, day) do update set name = excluded.name;

-- 19b. Class plans: a class can be left out of plans (open mats, holiday sessions, gradings),
--      and a term plan can say what happens to classes in the school holidays.
alter table public.classes add column if not exists counts_to_plan boolean not null default true;
alter table public.plans add column if not exists holiday_classes text not null default 'free';
do $$ begin
  alter table public.plans add constraint plans_holiday_chk check (holiday_classes in ('free', 'prev', 'next'));
exception when duplicate_object then null; end $$;

-- How many classes a student may come to in the period around p_day, and how many they've used.
-- Term plans: 'free' = holidays aren't counted, 'prev' = the holidays count towards the term just finished,
-- 'next' = towards the term coming up. Classes marked "doesn't count" are never counted.
create or replace function public.kc_allowance_calc(p_student uuid, p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s record; v_lim int; v_per text; v_from date; v_to date; v_start date; v_end date; v_label text; v_used int;
  v_tn int; v_ts date; v_te date; v_o date; v_hol text := 'free';
begin
  select st.*, sc.state as sc_state into s from public.students st join public.schools sc on sc.id = st.school_id where st.id = p_student;
  if not found then return null; end if;
  select coalesce(pl.holiday_classes, 'free') into v_hol from public.plans pl
    where pl.id = coalesce(s.plan_id, (select f.plan_id from public.families f where f.id = s.family_id));
  v_hol := coalesce(v_hol, 'free');
  if s.allow_limit is not null then
    v_lim := s.allow_limit; v_per := coalesce(s.allow_period, 'week'); v_from := s.allow_from; v_to := s.allow_to;
  else
    select pl.class_limit, pl.limit_period into v_lim, v_per from public.plans pl
      where pl.id = coalesce(s.plan_id, (select f.plan_id from public.families f where f.id = s.family_id)) and pl.active;
    if v_lim is null then return null; end if;
    v_per := coalesce(v_per, 'week');
  end if;
  if v_per = 'week' then
    v_start := p_day - (extract(isodow from p_day)::int - 1); v_end := v_start + 6; v_label := 'this week';
  elsif v_per = 'fortnight' then
    v_start := p_day - ((p_day - date '2024-01-01') % 14); v_end := v_start + 13; v_label := 'this fortnight';
  elsif v_per = 'month' then
    v_start := date_trunc('month', p_day)::date; v_end := (date_trunc('month', p_day) + interval '1 month - 1 day')::date; v_label := 'this month';
  elsif v_per = 'term' then
    v_tn := null; v_ts := null; v_te := null; v_o := null;
    if v_hol = 'prev' then
      -- the term that started most recently, up to the day before the next one starts
      select t.term, t.starts, t.ends into v_tn, v_ts, v_te from public.school_terms t where t.state = s.sc_state and t.starts <= p_day order by t.starts desc limit 1;
      if v_tn is not null then
        select t.starts into v_o from public.school_terms t where t.state = s.sc_state and t.starts > v_ts order by t.starts limit 1;
        v_start := v_ts; v_end := coalesce(v_o - 1, v_te + 42);
        if p_day > v_end then v_tn := null; end if;
      end if;
    elsif v_hol = 'next' then
      -- the next term to finish, from the day after the one before it ended
      select t.term, t.starts, t.ends into v_tn, v_ts, v_te from public.school_terms t where t.state = s.sc_state and t.ends >= p_day order by t.ends limit 1;
      if v_tn is not null then
        select t.ends into v_o from public.school_terms t where t.state = s.sc_state and t.ends < v_ts order by t.ends desc limit 1;
        v_start := coalesce(v_o + 1, v_ts - 42); v_end := v_te;
        if p_day < v_start then v_tn := null; end if;
      end if;
    else
      select t.term, t.starts, t.ends into v_tn, v_ts, v_te from public.school_terms t where t.state = s.sc_state and p_day between t.starts and t.ends limit 1;
      v_start := v_ts; v_end := v_te;
    end if;
    if v_tn is null then return jsonb_build_object('limit', v_lim, 'used', 0, 'label', 'school holidays', 'off', true, 'period', v_per); end if;
    v_label := 'in Term ' || v_tn || case when p_day between v_ts and v_te then '' else ' (holidays)' end;
  elsif v_per = 'dates' then
    v_start := coalesce(v_from, date '2000-01-01'); v_end := coalesce(v_to, date '2999-12-31');
    if p_day < v_start then return jsonb_build_object('limit', v_lim, 'used', 0, 'label', 'starts ' || to_char(v_start, 'FMDD Mon'), 'off', true, 'period', v_per); end if;
    if p_day > v_end then return jsonb_build_object('limit', v_lim, 'used', 0, 'label', 'ended ' || to_char(v_end, 'FMDD Mon'), 'off', true, 'period', v_per); end if;
    v_label := case when v_to is null then 'since ' || to_char(v_start, 'FMDD Mon') else 'until ' || to_char(v_end, 'FMDD Mon') end;
  else -- 'total': a class pack
    v_start := coalesce(v_from, date '2000-01-01'); v_end := coalesce(v_to, date '2999-12-31'); v_label := 'in pack';
  end if;
  select count(*) into v_used from public.attendance a left join public.classes c on c.id = a.class_id
    where a.student_id = p_student and a.class_date between v_start and v_end and coalesce(c.counts_to_plan, true);
  return jsonb_build_object('limit', v_lim, 'used', v_used, 'label', v_label, 'starts', v_start, 'ends', v_end, 'period', v_per);
end $$;
revoke all on function public.kc_allowance_calc(uuid, date) from public, anon, authenticated;

-- 19c. Organisation standards: the head club shares its belt ranks, membership plans and certificate
--      designs; each club in the organisation can copy one in and then change its copy however it likes.
create table if not exists public.org_standards (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  kind text not null check (kind in ('ranks', 'plan', 'certificate')),
  name text not null check (length(name) between 1 and 80),
  note text check (note is null or length(note) <= 300),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 4500000),
  source_id uuid,                      -- the head club's own plan or certificate design it came from
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index if not exists org_standards_org on public.org_standards (org_id, kind);
alter table public.org_standards enable row level security;
drop policy if exists "org read" on public.org_standards;
drop policy if exists "head write" on public.org_standards;
create policy "org read" on public.org_standards for select to authenticated using (org_id = public.kc_my_org());
create policy "head write" on public.org_standards for all to authenticated
  using (org_id = public.kc_my_org() and public.kc_is_head() and public.is_owner())
  with check (org_id = public.kc_my_org() and public.kc_is_head() and public.is_owner() and public.school_active());
grant select, insert, update, delete on public.org_standards to authenticated;

-- Which standard a club's own copy came from (so it can show "the head club has updated this").
alter table public.plans add column if not exists org_standard_id uuid;
alter table public.plans add column if not exists org_copied_at timestamptz;
alter table public.cert_designs add column if not exists org_standard_id uuid;
alter table public.cert_designs add column if not exists org_copied_at timestamptz;
alter table public.schools add column if not exists ranks_standard_id uuid;
alter table public.schools add column if not exists ranks_copied_at timestamptz;

notify pgrst, 'reload schema';

-- ===================================================================
-- 20. Build 24: classes on several days, and plans billed quarterly.
--     Safe to run more than once.
-- ===================================================================

-- 20a. A class on Mon, Wed and Fri is three linked classes (one per day) sharing a series_id.
alter table public.classes add column if not exists series_id uuid;
create index if not exists classes_series on public.classes (series_id) where series_id is not null;

-- 20b. Each plan can be billed every month, quarter or school term. Empty = the club's usual automatic billing.
alter table public.plans add column if not exists billing_period text;
do $$ begin
  alter table public.plans add constraint plans_billing_period_chk check (billing_period is null or billing_period in ('month', 'quarter', 'term'));
exception when duplicate_object then null; end $$;

-- Automatic billing, now per billing period. On a billing day it bills everyone whose plan uses that period
-- (or the club's usual period when their plan doesn't say). Quarters start in January, April, July and October.
-- billing = {"mode": "off"|"review"|"auto", "cycle": "month"|"quarter"|"term", "day": 1, "days_before": 14,
--            "due_days": 14, "reminders": true, "reminder_days": 7, "description": "Membership fee"}
create or replace function public.kc_create_due_invoices(p_today date default current_date) returns int
language plpgsql security definer set search_path = public as $$
declare sc record; b jsonb; per text; v_key text; v_label text; v_start date; v_end date; t record; n int := 0;
  v_desc text; v_due date; v_draft boolean; p record; v_cycle text; v_day int;
begin
  for sc in select * from public.schools s
    where coalesce(s.billing->>'mode', 'off') in ('review', 'auto')
      and (s.comped or s.subscription_status in ('active', 'past_due') or (s.subscription_status = 'trialing' and s.trial_ends >= p_today))
  loop
    b := sc.billing;
    v_cycle := coalesce(nullif(b->>'cycle', ''), 'month');
    v_day := least(greatest(coalesce((b->>'day')::int, 1), 1), 28);
    foreach per in array array['month', 'quarter', 'term'] loop
      v_key := null;
      if per = 'month' and extract(day from p_today)::int = v_day then
        v_start := date_trunc('month', p_today)::date; v_end := (v_start + interval '1 month - 1 day')::date;
        v_key := to_char(v_start, 'YYYY-MM'); v_label := trim(to_char(v_start, 'Month')) || ' ' || to_char(v_start, 'YYYY');
      elsif per = 'quarter' and extract(day from p_today)::int = v_day and extract(month from p_today)::int in (1, 4, 7, 10) then
        v_start := date_trunc('quarter', p_today)::date; v_end := (v_start + interval '3 months - 1 day')::date;
        v_key := to_char(v_start, 'YYYY') || '-Q' || to_char(v_start, 'Q');
        v_label := trim(to_char(v_start, 'Mon')) || '–' || trim(to_char(v_end, 'Mon')) || ' ' || to_char(v_start, 'YYYY');
      elsif per = 'term' then
        select * into t from public.school_terms st where st.state = sc.state
          and st.starts - coalesce((b->>'days_before')::int, 14) = p_today;
        if found then
          v_start := t.starts; v_end := t.ends;
          v_key := t.state || '-' || t.year || '-T' || t.term; v_label := 'Term ' || t.term || ' ' || t.year;
        end if;
      end if;
      continue when v_key is null;
      continue when exists (select 1 from public.invoices i where i.school_id = sc.id and i.period_key = v_key);   -- already billed

      v_desc := coalesce(nullif(b->>'description', ''), 'Membership fee') || ' – ' || v_label;
      v_due := p_today + coalesce((b->>'due_days')::int, 14);
      v_draft := (b->>'mode') = 'review';
      -- Who pays what this period: a family's plan, or the sum of each child's plan (or the usual fee) for the
      -- children billed this period; students not in a family pay their own.
      for p in
        with kids as (
          select s.*, pl.amount as plan_amount, coalesce(pl.billing_period, v_cycle) as period
          from public.students s left join public.plans pl on pl.id = s.plan_id and pl.active
          where s.school_id = sc.id and s.active
            and not (s.hold_until is not null and s.hold_until >= v_start and coalesce(s.hold_from, v_start) <= v_start)),
        fam_plan as (
          select f.id as family_id, null::uuid as student_id, f.autopay, fp.amount,
            ' (' || string_agg(k.first_name, ', ' order by k.first_name) || ')' as names
          from public.families f join kids k on k.family_id = f.id join public.plans fp on fp.id = f.plan_id and fp.active
          where f.school_id = sc.id and coalesce(fp.billing_period, v_cycle) = per
          group by f.id, f.autopay, fp.amount),
        fam_kids as (
          select f.id as family_id, null::uuid as student_id, f.autopay,
            case when bool_and(coalesce(k.plan_amount, sc.default_fee) is not null) then sum(coalesce(k.plan_amount, sc.default_fee)) end as amount,
            ' (' || string_agg(k.first_name, ', ' order by k.first_name) || ')' as names
          from public.families f join kids k on k.family_id = f.id
          where f.school_id = sc.id and k.period = per
            and not exists (select 1 from public.plans fp where fp.id = f.plan_id and fp.active)
          group by f.id, f.autopay),
        solo as (
          select null::uuid as family_id, k.id as student_id, k.autopay, coalesce(k.plan_amount, sc.default_fee) as amount, '' as names
          from kids k where k.period = per and (k.family_id is null or not exists (select 1 from public.families f where f.id = k.family_id)))
        select * from fam_plan union all select * from fam_kids union all select * from solo
      loop
        continue when p.amount is null or p.amount <= 0 or coalesce(p.autopay, '') = 'active';
        insert into public.invoices (school_id, family_id, student_id, description, amount, due_on, period_key, period_label,
          period_start, period_end, draft, auto_send)
        values (sc.id, p.family_id, p.student_id, v_desc || p.names, p.amount, v_due, v_key, v_label, v_start, v_end, v_draft, not v_draft);
        n := n + 1;
      end loop;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.kc_create_due_invoices(date) from public, anon, authenticated;
grant execute on function public.kc_create_due_invoices(date) to service_role;

notify pgrst, 'reload schema';
-- ===================================================================
-- 21. Build 26: fixes found by the full check.
--     Safe to run more than once.
-- ===================================================================

-- 21a. Club owners can record which shared belt ranks they copied from their organisation.
grant update (ranks_standard_id, ranks_copied_at) on public.schools to authenticated;

-- 21b. Parents' page: the main version failed with 'record "s" has no field "club_type"', so the app fell back to an
--      older version without online payment, autopay and homework comments. It now reads club_type too.
create or replace function public.guardian_overview_v14() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb := public.guardian_overview_v11(); k jsonb; kids jsonb := '[]'::jsonb; s record;
begin
  for k in select * from jsonb_array_elements(coalesce(v->'students', '[]'::jsonb)) loop
    select st.autopay_on, st.pay_method_label, f.autopay_on as fam_autopay, f.pay_method_label as fam_label,
           sc.online_pay and sc.stripe_ready as pay_ready, sc.club_type
      into s from public.students st join public.schools sc on sc.id = st.school_id left join public.families f on f.id = st.family_id where st.id = (k->>'id')::uuid;
    kids := kids || jsonb_build_array(k || jsonb_build_object(
      'school', coalesce(k->'school', '{}'::jsonb) || jsonb_build_object('pay_ready', coalesce(s.pay_ready, false), 'club_type', coalesce(s.club_type, 'dojo')),
      'autopay_on', case when k->>'family_id' is not null then s.fam_autopay else s.autopay_on end,
      'pay_method_label', case when k->>'family_id' is not null then s.fam_label else s.pay_method_label end));
  end loop;
  return v || jsonb_build_object('students', kids, 'comments', public.guardian_comments());
end $$;
revoke all on function public.guardian_overview_v14() from public, anon;
grant execute on function public.guardian_overview_v14() to authenticated;

notify pgrst, 'reload schema';

-- Build 32: two-step login (authenticator app).
-- Anyone who has turned on two-step login must have entered their 6-digit code (aal2)
-- before the database gives them any club data. Everyone else carries on as before.
create or replace function public.kc_mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
revoke all on function public.kc_mfa_ok() from public, anon;
grant execute on function public.kc_mfa_ok() to authenticated;

-- staff access everywhere goes through my_school(): no code, no club
create or replace function public.my_school() returns uuid
language sql stable security definer set search_path = public as $$
  select school_id from public.staff where user_id = auth.uid() and (select public.kc_mfa_ok()) limit 1
$$;

-- and a safety net on every protected table
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and rowsecurity loop
    execute format('drop policy if exists kc_two_step on public.%I', t.tablename);
    execute format('create policy kc_two_step on public.%I as restrictive for all to authenticated using ((select public.kc_mfa_ok())) with check ((select public.kc_mfa_ok()))', t.tablename);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ===================================================================
-- Build 34: weekly, fortnightly and every-N-days billing, and a record of emails sent.
--           Safe to run more than once.
-- ===================================================================

-- 34a. Plans (and the club's usual billing) can be billed every week, fortnight or any number of days.
alter table public.plans add column if not exists billing_days int;
alter table public.plans drop constraint if exists plans_billing_period_chk;
alter table public.plans add constraint plans_billing_period_chk check (billing_period is null or billing_period in ('month', 'quarter', 'term', 'week', 'fortnight', 'days'));
alter table public.plans drop constraint if exists plans_billing_days_chk;
alter table public.plans add constraint plans_billing_days_chk check (billing_days is null or billing_days between 1 and 365);
grant insert (billing_days), update (billing_days) on public.plans to authenticated;

-- 'week' -> 'days:7', 'fortnight' -> 'days:14', 'days' + 10 -> 'days:10'; month, quarter and term stay as they are.
create or replace function public.kc_period(p text, d int) returns text language sql immutable as $$
  select case p when 'week' then 'days:7' when 'fortnight' then 'days:14'
                when 'days' then 'days:' || least(greatest(coalesce(d, 7), 1), 365) else coalesce(p, 'month') end
$$;

-- Automatic billing. Monthly, quarterly and term periods as before. Day-based periods are counted from the club's
-- start date (billing.anchor, default Monday 5 Jan 2026): a weekly plan bills on that weekday every week,
-- fortnightly every second week, "every 10 days" every 10 days. Each invoice covers the days until the next one.
create or replace function public.kc_create_due_invoices(p_today date default current_date) returns int
language plpgsql security definer set search_path = public as $$
declare sc record; b jsonb; per text; v_key text; v_label text; v_start date; v_end date; t record; n int := 0;
  v_desc text; v_due date; v_draft boolean; p record; v_cycle text; v_day int; v_cdays int; v_anchor date; v_n int; v_pers text[];
begin
  for sc in select * from public.schools s
    where coalesce(s.billing->>'mode', 'off') in ('review', 'auto')
      and (s.comped or s.subscription_status in ('active', 'past_due') or (s.subscription_status = 'trialing' and s.trial_ends >= p_today))
  loop
    b := sc.billing;
    v_cdays := nullif(b->>'cycle_days', '')::int;
    v_cycle := public.kc_period(coalesce(nullif(b->>'cycle', ''), 'month'), v_cdays);
    v_anchor := coalesce(nullif(b->>'anchor', '')::date, date '2026-01-05');
    -- the usual periods, plus every "every N days" period a plan (or the club) uses
    select array['month', 'quarter', 'term'] || coalesce(array_agg(distinct x) filter (where x like 'days:%'), '{}') into v_pers
      from (select public.kc_period(coalesce(pl.billing_period, b->>'cycle', 'month'), case when pl.billing_period is null then v_cdays else pl.billing_days end) as x
              from public.plans pl where pl.school_id = sc.id and pl.active
            union all select v_cycle) z;
    v_day := least(greatest(coalesce((b->>'day')::int, 1), 1), 28);
    foreach per in array v_pers loop
      v_key := null;
      if per = 'month' and extract(day from p_today)::int = v_day then
        v_start := date_trunc('month', p_today)::date; v_end := (v_start + interval '1 month - 1 day')::date;
        v_key := to_char(v_start, 'YYYY-MM'); v_label := trim(to_char(v_start, 'Month')) || ' ' || to_char(v_start, 'YYYY');
      elsif per = 'quarter' and extract(day from p_today)::int = v_day and extract(month from p_today)::int in (1, 4, 7, 10) then
        v_start := date_trunc('quarter', p_today)::date; v_end := (v_start + interval '3 months - 1 day')::date;
        v_key := to_char(v_start, 'YYYY') || '-Q' || to_char(v_start, 'Q');
        v_label := trim(to_char(v_start, 'Mon')) || '–' || trim(to_char(v_end, 'Mon')) || ' ' || to_char(v_start, 'YYYY');
      elsif per = 'term' then
        select * into t from public.school_terms st where st.state = sc.state
          and st.starts - coalesce((b->>'days_before')::int, 14) = p_today;
        if found then
          v_start := t.starts; v_end := t.ends;
          v_key := t.state || '-' || t.year || '-T' || t.term; v_label := 'Term ' || t.term || ' ' || t.year;
        end if;
      elsif per like 'days:%' then
        v_n := greatest(split_part(per, ':', 2)::int, 1);
        if p_today >= v_anchor and (p_today - v_anchor) % v_n = 0 then
          v_start := p_today; v_end := p_today + v_n - 1;
          v_key := 'D' || v_n || '-' || to_char(p_today, 'YYYY-MM-DD');
          v_label := case v_n when 7 then 'Week of ' || to_char(v_start, 'FMDD Mon YYYY')
                              when 14 then 'Fortnight from ' || to_char(v_start, 'FMDD Mon YYYY')
                              else to_char(v_start, 'FMDD Mon') || ' – ' || to_char(v_end, 'FMDD Mon YYYY') end;
        end if;
      end if;
      continue when v_key is null;
      continue when exists (select 1 from public.invoices i where i.school_id = sc.id and i.period_key = v_key);   -- already billed

      v_desc := coalesce(nullif(b->>'description', ''), 'Membership fee') || ' – ' || v_label;
      v_due := p_today + case when per like 'days:%' then least(coalesce((b->>'due_days')::int, 14), split_part(per, ':', 2)::int) else coalesce((b->>'due_days')::int, 14) end;
      v_draft := (b->>'mode') = 'review';
      -- Who pays what this period: a family's plan, or the sum of each child's plan (or the usual fee) for the
      -- children billed this period; students not in a family pay their own.
      for p in
        with kids as (
          select s.*, pl.amount as plan_amount, case when pl.id is null then v_cycle else public.kc_period(coalesce(pl.billing_period, b->>'cycle', 'month'), case when pl.billing_period is null then v_cdays else pl.billing_days end) end as period
          from public.students s left join public.plans pl on pl.id = s.plan_id and pl.active
          where s.school_id = sc.id and s.active
            and not (s.hold_until is not null and s.hold_until >= v_start and coalesce(s.hold_from, v_start) <= v_start)),
        fam_plan as (
          select f.id as family_id, null::uuid as student_id, f.autopay, fp.amount,
            ' (' || string_agg(k.first_name, ', ' order by k.first_name) || ')' as names
          from public.families f join kids k on k.family_id = f.id join public.plans fp on fp.id = f.plan_id and fp.active
          where f.school_id = sc.id and public.kc_period(coalesce(fp.billing_period, b->>'cycle', 'month'), case when fp.billing_period is null then v_cdays else fp.billing_days end) = per
          group by f.id, f.autopay, fp.amount),
        fam_kids as (
          select f.id as family_id, null::uuid as student_id, f.autopay,
            case when bool_and(coalesce(k.plan_amount, sc.default_fee) is not null) then sum(coalesce(k.plan_amount, sc.default_fee)) end as amount,
            ' (' || string_agg(k.first_name, ', ' order by k.first_name) || ')' as names
          from public.families f join kids k on k.family_id = f.id
          where f.school_id = sc.id and k.period = per
            and not exists (select 1 from public.plans fp where fp.id = f.plan_id and fp.active)
          group by f.id, f.autopay),
        solo as (
          select null::uuid as family_id, k.id as student_id, k.autopay, coalesce(k.plan_amount, sc.default_fee) as amount, '' as names
          from kids k where k.period = per and (k.family_id is null or not exists (select 1 from public.families f where f.id = k.family_id)))
        select * from fam_plan union all select * from fam_kids union all select * from solo
      loop
        continue when p.amount is null or p.amount <= 0 or coalesce(p.autopay, '') = 'active';
        insert into public.invoices (school_id, family_id, student_id, description, amount, due_on, period_key, period_label,
          period_start, period_end, draft, auto_send)
        values (sc.id, p.family_id, p.student_id, v_desc || p.names, p.amount, v_due, v_key, v_label, v_start, v_end, v_draft, not v_draft);
        n := n + 1;
      end loop;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.kc_create_due_invoices(date) from public, anon, authenticated;
grant execute on function public.kc_create_due_invoices(date) to service_role;

-- 34b. A record of every email the app sends for a club (invoices, reminders, messages, announcements...).
create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  sent_at timestamptz not null default now(),
  kind text not null default 'other',
  to_email text not null,
  subject text not null default '',
  status text not null default 'sent' check (status in ('sent', 'failed')),
  ref_id text,
  resend_id text);
create index if not exists email_log_school_sent on public.email_log (school_id, sent_at desc);
alter table public.email_log enable row level security;
drop policy if exists email_log_owner_read on public.email_log;
create policy email_log_owner_read on public.email_log for select to authenticated using (school_id = public.my_school() and public.is_owner());
drop policy if exists kc_two_step on public.email_log;
create policy kc_two_step on public.email_log as restrictive for all to authenticated using ((select public.kc_mfa_ok())) with check ((select public.kc_mfa_ok()));
revoke all on public.email_log from anon;
revoke insert, update, delete on public.email_log from authenticated;
grant select on public.email_log to authenticated;

notify pgrst, 'reload schema';

