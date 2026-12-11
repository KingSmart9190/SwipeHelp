-- SwipeHelp: two-step sign-in for the Trust Team, phone notifications, deleting your account,
-- and the Trust Team overview.
--
--   1. Two-step sign-in. Every Trust Team power (reviewing, paying out, reading ID details and
--      documents, handling reports) goes through is_trust_team(). It now also needs a session
--      that passed the second step (an authenticator app code, Supabase's "aal2"), so a stolen
--      password alone can't move money. is_trust_member() is the plain flag, used to keep
--      Trust Team accounts from giving, posting or reporting whether or not they have passed it.
--   2. Phone notifications. The app saves each device's push subscription here; the send-push
--      Edge Function (supabase/functions/send-push) reads them when a notification is written.
--   3. Deleting your account. Personal details go; gifts and paid-out requests stay in the
--      records without your name, so totals and receipts stay correct.
--   4. trust_overview(): the numbers at the top of the review queue.
--
-- Safe to run more than once.

-- ---------- 1. Two-step sign-in ----------
create or replace function public.is_trust_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select is_trust_team from public.profiles where id = auth.uid()), false)
$$;

revoke all on function public.is_trust_member() from public;
grant execute on function public.is_trust_member() to anon, authenticated;

create or replace function public.is_trust_team()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_trust_member()
     and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
$$;

-- Trust Team accounts never give, post or report, signed in fully or not
create or replace function public.block_trust_members()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and public.is_trust_member() then
    raise exception '%', tg_argv[0];
  end if;
  return new;
end;
$$;

revoke all on function public.block_trust_members() from public, anon, authenticated;

drop trigger if exists contributions_no_trust_team on public.contributions;
create trigger contributions_no_trust_team
  before insert on public.contributions
  for each row execute function public.block_trust_members('Trust Team accounts can''t contribute.');

drop trigger if exists needs_no_trust_team on public.needs;
create trigger needs_no_trust_team
  before insert on public.needs
  for each row execute function public.block_trust_members('Trust Team accounts can''t post requests.');

drop trigger if exists need_reports_no_trust_team on public.need_reports;
create trigger need_reports_no_trust_team
  before insert on public.need_reports
  for each row execute function public.block_trust_members(
    'Trust Team members act on requests from the review queue instead of reporting them.');

-- ---------- 2. Phone notifications ----------
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  p256dh     text not null check (char_length(p256dh) between 20 and 200),
  auth       text not null check (char_length(auth) between 8 and 100),
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- Nobody reads or writes it directly: the functions below save and remove a device, and
-- send-push reads it with the service role
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- A device belongs to whoever turned notifications on last, so a shared phone follows its user
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Log in to turn on notifications.';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- Ten devices each is plenty; forget the oldest beyond that
  delete from public.push_subscriptions
  where user_id = auth.uid()
    and endpoint not in (select endpoint from public.push_subscriptions where user_id = auth.uid()
                         order by created_at desc limit 10);
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
revoke all on function public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;

-- ---------- 3. Deleting your account ----------
-- Why the account can't be deleted yet, or null if it can
create or replace function public.account_deletion_blocker()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return 'Log in to delete your account.';
  end if;
  if public.is_trust_member() then
    return 'Trust Team accounts can''t be deleted here. Ask the project owner to take you off the Trust Team first.';
  end if;
  if exists (select 1 from public.needs
             where owner_id = auth.uid() and paid_out_at is null
               and verification_status <> 'rejected' and amount_raised > 0) then
    return 'One of your requests has received gifts and hasn''t been paid out yet. You can delete your account once it has been paid out.';
  end if;
  return null;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me     uuid := auth.uid();
  v_reason text := public.account_deletion_blocker();
begin
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;
  -- Requests nobody gave to are removed entirely
  delete from public.needs n
  where n.owner_id = v_me
    and not exists (select 1 from public.contributions c where c.need_id = n.id);
  -- Paid-out requests stay as a record of where the money went, without the poster's name
  update public.needs set requester_name = 'Former member' where owner_id = v_me;
  -- Gifts stay in the totals, shown as anonymous
  update public.contributions set donor_name = 'Former member', anonymous = true where donor_id = v_me;
  -- The sign-in and profile go; saved lists, reports, notifications and devices go with them,
  -- and the links from requests and gifts are cleared
  delete from auth.users where id = v_me;
end;
$$;

revoke all on function public.account_deletion_blocker() from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.account_deletion_blocker() to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- 4. The Trust Team overview ----------
create or replace function public.trust_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.is_trust_team() then
    raise exception 'Only the Trust Team can see this.';
  end if;
  with open_needs as (
    select * from public.needs
    where verification_status = 'verified' and paid_out_at is null and held_at is null
      and amount_raised < goal and (deadline is null or deadline >= current_date)
  )
  select jsonb_build_object(
    'pending',     (select count(*) from public.needs where verification_status = 'pending'),
    'open',        (select count(*) from open_needs),
    'endingSoon',  (select count(*) from open_needs where deadline <= current_date + 7),
    'toPayOut',    (select count(*) from public.needs
                    where verification_status = 'verified' and paid_out_at is null and held_at is null
                      and amount_raised > 0 and (amount_raised >= goal or deadline < current_date)),
    'paused',      (select count(*) from public.needs where held_at is not null and paid_out_at is null
                      and verification_status <> 'rejected'),
    'openReports', (select count(*) from public.need_reports where status = 'open'),
    'raised',      (select coalesce(sum(amount), 0) from public.contributions),
    'raised30',    (select coalesce(sum(amount), 0) from public.contributions where created_at > now() - interval '30 days'),
    'paidOut',     (select coalesce(sum(amount), 0) from public.payouts),
    'paidCount',   (select count(*) from public.payouts),
    'gifts',       (select count(*) from public.contributions),
    'donors',      (select count(distinct donor_id) from public.contributions),
    'posted30',    (select count(*) from public.needs where created_at > now() - interval '30 days'),
    'reviewHours', (select round((avg(extract(epoch from r.decided_at - n.created_at)) / 3600)::numeric, 1)
                    from public.need_reviews r join public.needs n on n.id = r.need_id
                    where r.decided_at > now() - interval '90 days'),
    'payoutHours', (select round((avg(extract(epoch from p.paid_at - f.funded_at)) / 3600)::numeric, 1)
                    from public.payouts p
                    join lateral (select max(c.created_at) as funded_at from public.contributions c
                                  where c.need_id = p.need_id) f on true
                    where p.paid_at > now() - interval '90 days' and f.funded_at is not null)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.trust_overview() from public, anon;
grant execute on function public.trust_overview() to authenticated;
