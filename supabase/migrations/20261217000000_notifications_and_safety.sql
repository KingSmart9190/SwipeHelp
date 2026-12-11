-- SwipeHelp: in-app notifications, and two safety fixes for reports.
--
--   1. Notifications. The database writes them itself, with triggers, so nothing is missed:
--        posters:     request verified, not approved, paused by reports, reopened, a gift
--                     received, paid out
--        donors:      a request they gave to was paid out, or its poster posted a thank-you
--        Trust Team:  a request was reported
--      Each person reads and clears only their own, and new ones arrive live (Realtime).
--   2. A paused request can't be paid out, even from the dashboard: deal with its reports first.
--
-- Safe to run more than once.

-- ─── 1. Notifications ──────────────────────────────────────────────────────────

create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('verified', 'rejected', 'paused', 'reopened', 'gift', 'paid_out',
                                           'gave_paid_out', 'thanks', 'reported')),
  need_id    bigint references public.needs (id) on delete cascade,
  title      text not null,
  body       text,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);

create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "Users read their own notifications" on public.notifications;
create policy "Users read their own notifications"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

-- Written only by the triggers below; cleared with mark_notifications_read()
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create or replace function public.mark_notifications_read()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;

revoke all on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;

-- 'GH₵ 50' or 'GH₵ 50.50'
create or replace function public.format_cedis(p_amount numeric)
returns text
language sql
stable
set search_path = ''
as $$
  select 'GH₵ ' || to_char(p_amount, case when p_amount = trunc(p_amount) then 'FM999,999,990' else 'FM999,999,990.00' end);
$$;

-- Changes to a request: tell its poster, and on payout its donors
create or replace function public.notify_need_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.owner_id is not null then
    if new.verification_status is distinct from old.verification_status and new.verification_status = 'verified' then
      insert into public.notifications (user_id, kind, need_id, title, body)
      values (new.owner_id, 'verified', new.id, 'Your request was verified',
              new.title || ' now shows the Verified badge to donors.');
    elsif new.verification_status is distinct from old.verification_status and new.verification_status = 'rejected' then
      insert into public.notifications (user_id, kind, need_id, title, body)
      values (new.owner_id, 'rejected', new.id, 'Your request wasn''t approved',
              new.title || ': ' || coalesce(new.verification_note, 'see My Requests for what to fix.'));
    end if;

    if old.held_at is null and new.held_at is not null then
      insert into public.notifications (user_id, kind, need_id, title, body)
      values (new.owner_id, 'paused', new.id, 'Your request is paused',
              new.title || ' was reported by several people. Gifts are paused while the Trust Team checks it.');
    elsif old.held_at is not null and new.held_at is null and new.verification_status <> 'rejected' then
      insert into public.notifications (user_id, kind, need_id, title, body)
      values (new.owner_id, 'reopened', new.id, 'Your request is open again',
              new.title || ' was checked and can take gifts again.');
    end if;
  end if;

  if old.paid_out_at is null and new.paid_out_at is not null then
    if new.owner_id is not null then
      insert into public.notifications (user_id, kind, need_id, title, body)
      values (new.owner_id, 'paid_out', new.id, 'Your request was paid out',
              new.title || ': the receipt is in My Requests. You can now thank the people who gave.');
    end if;
    insert into public.notifications (user_id, kind, need_id, title, body)
    select distinct c.donor_id, 'gave_paid_out', new.id, 'A request you gave to was paid out',
           new.title || ': see who was paid, and the receipt, in My Impact.'
      from public.contributions c
     where c.need_id = new.id and c.donor_id is not null and c.donor_id is distinct from new.owner_id;
  end if;
  return null;
end;
$$;

revoke all on function public.notify_need_change() from public, anon, authenticated;

drop trigger if exists after_need_change_notify on public.needs;
create trigger after_need_change_notify
  after update of verification_status, held_at, paid_out_at on public.needs
  for each row execute function public.notify_need_change();

-- A gift: tell the poster (as "Someone" when the donor hid their name)
create or replace function public.notify_gift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need public.needs;
begin
  select * into v_need from public.needs where id = new.need_id;
  if v_need.owner_id is not null and v_need.owner_id is distinct from new.donor_id then
    insert into public.notifications (user_id, kind, need_id, title, body)
    values (v_need.owner_id, 'gift', v_need.id, 'You received a gift',
            case when new.anonymous then 'Someone' else new.donor_name end
              || ' gave ' || public.format_cedis(new.amount) || ' to ' || v_need.title || '.');
  end if;
  return null;
end;
$$;

revoke all on function public.notify_gift() from public, anon, authenticated;

drop trigger if exists after_gift_notify on public.contributions;
create trigger after_gift_notify
  after insert on public.contributions
  for each row execute function public.notify_gift();

-- A thank-you: tell everyone who gave
create or replace function public.notify_thanks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need public.needs;
begin
  select * into v_need from public.needs where id = new.need_id;
  insert into public.notifications (user_id, kind, need_id, title, body)
  select distinct c.donor_id, 'thanks', v_need.id, 'A thank-you from ' || v_need.requester_name,
         v_need.title || ': "' || left(new.message, 140) || case when char_length(new.message) > 140 then '…"' else '"' end
    from public.contributions c
   where c.need_id = new.need_id and c.donor_id is not null and c.donor_id is distinct from new.author_id;
  return null;
end;
$$;

revoke all on function public.notify_thanks() from public, anon, authenticated;

drop trigger if exists after_thanks_notify on public.need_updates;
create trigger after_thanks_notify
  after insert on public.need_updates
  for each row execute function public.notify_thanks();

-- A report: tell the Trust Team (except a member who posted the request)
create or replace function public.notify_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need public.needs;
begin
  select * into v_need from public.needs where id = new.need_id;
  insert into public.notifications (user_id, kind, need_id, title, body)
  select p.id, 'reported', v_need.id, 'A request was reported',
         v_need.title || ': ' || case new.reason
           when 'scam' then 'looks like a scam'
           when 'duplicate' then 'posted more than once'
           when 'offensive' then 'offensive or inappropriate'
           else 'something else' end || '.'
    from public.profiles p
   where p.is_trust_team and p.id is distinct from v_need.owner_id;
  return null;
end;
$$;

revoke all on function public.notify_report() from public, anon, authenticated;

drop trigger if exists after_report_notify on public.need_reports;
create trigger after_report_notify
  after insert on public.need_reports
  for each row execute function public.notify_report();

-- New notifications arrive live. Supabase creates this publication; elsewhere there is nothing to do.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

-- ─── 2. A paused request can't be paid out ─────────────────────────────────────
-- As in 20261213000000_payouts_and_resubmit.sql, with the pause check added

create or replace function public.record_payout(
  p_need_id      bigint,
  p_paid_to      text,
  p_reference    text,
  p_receipt_path text,
  p_receipt_name text
)
returns public.payouts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need public.needs;
  v_row  public.payouts;
begin
  if not public.is_trust_team() then
    raise exception 'Only the Trust Team can record payouts.';
  end if;
  -- Lock the request so no gift lands while it is being paid out
  select * into v_need from public.needs where id = p_need_id for update;
  if not found then
    raise exception 'That need does not exist.';
  end if;
  if v_need.owner_id = auth.uid() then
    raise exception 'You can''t pay out your own request.';
  end if;
  if v_need.paid_out_at is not null then
    raise exception 'This request has already been paid out.';
  end if;
  if v_need.verification_status <> 'verified' then
    raise exception 'Only a verified request can be paid out.';
  end if;
  if v_need.held_at is not null then
    raise exception 'This request is paused because of reports. Deal with them under Reported first.';
  end if;
  if v_need.amount_raised <= 0 then
    raise exception 'Nothing has been raised for this request yet.';
  end if;
  if v_need.amount_raised < v_need.goal and (v_need.deadline is null or v_need.deadline >= current_date) then
    raise exception 'Pay out once the request is fully funded or its deadline has passed.';
  end if;
  if char_length(btrim(coalesce(p_paid_to, ''))) not between 2 and 120 then
    raise exception 'Enter who was paid.';
  end if;
  if char_length(btrim(coalesce(p_reference, ''))) not between 3 and 80 then
    raise exception 'Enter the transaction reference from the payment.';
  end if;
  if p_receipt_path is null
     or split_part(p_receipt_path, '/', 1) <> p_need_id::text
     or not exists (select 1 from storage.objects where bucket_id = 'receipts' and name = p_receipt_path) then
    raise exception 'Attach the payment receipt.';
  end if;

  insert into public.payouts (need_id, reviewer_id, amount, paid_to, reference, receipt_path, receipt_name)
  values (p_need_id, auth.uid(), v_need.amount_raised, btrim(p_paid_to), btrim(p_reference), p_receipt_path,
          left(coalesce(nullif(btrim(p_receipt_name), ''), 'receipt'), 200))
  returning * into v_row;

  update public.needs set paid_out_at = v_row.paid_at where id = p_need_id;

  insert into public.review_log (need_id, reviewer_id, action, note)
  values (p_need_id, auth.uid(), 'paid out GH₵ ' || v_row.amount || ' to ' || v_row.paid_to, 'Reference ' || v_row.reference);
  return v_row;
end;
$$;

revoke all on function public.record_payout(bigint, text, text, text, text) from public, anon;
grant execute on function public.record_payout(bigint, text, text, text, text) to authenticated;
