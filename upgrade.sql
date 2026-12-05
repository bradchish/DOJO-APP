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
