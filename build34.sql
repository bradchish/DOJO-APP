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
