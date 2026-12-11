-- SwipeHelp: reporting a request, and thank-you notes after a payout.
--
--   1. Reports. Any signed-in user (not the poster, not the Trust Team) can report a request once,
--      with report_need(): scam, duplicate, offensive or other. When three people have open
--      reports on a request, it is paused (needs.held_at) and takes no gifts until a Trust Team
--      member deals with it through resolve_reports(): dismiss the reports, which un-pauses it, or
--      remove the request, which rejects it with a note its poster sees. Reporters see only their
--      own reports; the Trust Team sees them all, with who sent them.
--   2. Thank-you notes. Once a request is paid out, its poster can post up to five short updates,
--      each with an optional photo, with post_need_update(). The poster, the people who gave to it
--      and the Trust Team can read them. Photos live in the private "updates" bucket.
--
-- Safe to run more than once.

-- ─── 1. Reports ────────────────────────────────────────────────────────────────

alter table public.needs add column if not exists held_at timestamptz;

create table if not exists public.need_reports (
  id          bigint generated always as identity primary key,
  need_id     bigint not null references public.needs (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason      text not null check (reason in ('scam', 'duplicate', 'offensive', 'other')),
  details     text check (details is null or char_length(details) <= 500),
  status      text not null default 'open' check (status in ('open', 'dismissed', 'upheld')),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (need_id, reporter_id)
);

create index if not exists need_reports_open_idx on public.need_reports (need_id) where status = 'open';

alter table public.need_reports enable row level security;

drop policy if exists "Reporters read their own reports; the Trust Team reads all" on public.need_reports;
create policy "Reporters read their own reports; the Trust Team reads all"
  on public.need_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_trust_team()));

-- Written only through report_need() and resolve_reports()
revoke all on public.need_reports from anon, authenticated;
grant select on public.need_reports to authenticated;

-- Returns true when this report paused the request
create or replace function public.report_need(p_need_id bigint, p_reason text, p_details text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need    public.needs;
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
  v_open    integer;
begin
  if auth.uid() is null then
    raise exception 'Log in to report a request.';
  end if;
  if public.is_trust_team() then
    raise exception 'Trust Team members act on requests from the review queue instead of reporting them.';
  end if;
  select * into v_need from public.needs where id = p_need_id for update;
  if not found or v_need.verification_status = 'rejected' then
    raise exception 'This request is no longer available.';
  end if;
  if v_need.owner_id = auth.uid() then
    raise exception 'You can''t report your own request.';
  end if;
  if p_reason is null or p_reason not in ('scam', 'duplicate', 'offensive', 'other') then
    raise exception 'Choose why you are reporting this request.';
  end if;
  if p_reason = 'other' and v_details is null then
    raise exception 'Say what is wrong with this request.';
  end if;
  if char_length(coalesce(v_details, '')) > 500 then
    raise exception 'Keep the details under 500 characters.';
  end if;
  if exists (select 1 from public.need_reports where need_id = p_need_id and reporter_id = auth.uid()) then
    raise exception 'You have already reported this request. The Trust Team will look into it.';
  end if;

  insert into public.need_reports (need_id, reporter_id, reason, details)
  values (p_need_id, auth.uid(), p_reason, v_details);

  -- Three open reports pause it, unless it has already been paid out
  select count(*) into v_open from public.need_reports where need_id = p_need_id and status = 'open';
  if v_open >= 3 and v_need.held_at is null and v_need.paid_out_at is null then
    update public.needs set held_at = now() where id = p_need_id;
    return true;
  end if;
  return false;
end;
$$;

revoke all on function public.report_need(bigint, text, text) from public, anon;
grant execute on function public.report_need(bigint, text, text) to authenticated;

-- p_outcome: 'dismissed' (the request is fine) or 'upheld' (remove it; p_note tells the poster why)
create or replace function public.resolve_reports(p_need_id bigint, p_outcome text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need public.needs;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_open integer;
begin
  if not public.is_trust_team() then
    raise exception 'Only the Trust Team can act on reports.';
  end if;
  select * into v_need from public.needs where id = p_need_id for update;
  if not found then
    raise exception 'That need does not exist.';
  end if;
  if v_need.owner_id = auth.uid() then
    raise exception 'You can''t act on reports about your own request.';
  end if;
  select count(*) into v_open from public.need_reports where need_id = p_need_id and status = 'open';
  if v_open = 0 then
    raise exception 'There are no open reports on this request.';
  end if;
  if p_outcome is null or p_outcome not in ('dismissed', 'upheld') then
    raise exception 'Choose whether to dismiss the reports or remove the request.';
  end if;

  if p_outcome = 'upheld' then
    if v_note is null then
      raise exception 'Add a note saying why the request is being removed. Its poster will see it.';
    end if;
    if v_need.paid_out_at is not null then
      raise exception 'This request has been paid out, so it can''t be removed. Contact the people who gave to it directly.';
    end if;
    update public.needs
       set verification_status = 'rejected',
           verified_by         = 'SwipeHelp Trust Team',
           verification_note   = v_note,
           held_at             = null
     where id = p_need_id;
    insert into public.need_reviews (need_id, reviewer_id, status)
    values (p_need_id, auth.uid(), 'rejected')
    on conflict (need_id) do update
      set reviewer_id = excluded.reviewer_id, status = excluded.status, decided_at = now();
  else
    update public.needs set held_at = null where id = p_need_id;
  end if;

  update public.need_reports
     set status = p_outcome, resolved_by = auth.uid(), resolved_at = now()
   where need_id = p_need_id and status = 'open';

  insert into public.review_log (need_id, reviewer_id, action, note)
  values (p_need_id, auth.uid(),
          case when p_outcome = 'upheld' then 'removed after ' else 'dismissed ' end
            || v_open || case when v_open = 1 then ' report' else ' reports' end,
          v_note);
end;
$$;

revoke all on function public.resolve_reports(bigint, text, text) from public, anon;
grant execute on function public.resolve_reports(bigint, text, text) to authenticated;

-- A paused request takes no gifts (otherwise as in 20261215000000_anonymous_gifts.sql)
create or replace function public.contribute(p_need_id bigint, p_amount numeric, p_method text, p_anonymous boolean default false)
returns public.contributions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need      public.needs;
  v_remaining numeric(12, 2);
  v_row       public.contributions;
begin
  if auth.uid() is null then
    raise exception 'Log in to contribute.';
  end if;
  if public.is_trust_team() then
    raise exception 'Trust Team accounts can''t contribute.';
  end if;
  if p_method is null or p_method not in ('momo', 'card') then
    raise exception 'Choose mobile money or card.';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount in cedis, like 25 or 25.50.';
  end if;

  -- Lock the need so two gifts at once can't push it past its goal
  select * into v_need from public.needs where id = p_need_id for update;
  if not found or v_need.verification_status = 'rejected' then
    raise exception 'This request is no longer available.';
  end if;
  if v_need.paid_out_at is not null then
    raise exception 'This request has been paid out, so it can no longer take contributions.';
  end if;
  if v_need.held_at is not null then
    raise exception 'This request is paused while the Trust Team looks into reports about it.';
  end if;
  if v_need.deadline is not null and v_need.deadline < current_date then
    raise exception 'This request has expired, so it can no longer take contributions.';
  end if;
  v_remaining := v_need.goal - v_need.amount_raised;
  if v_remaining <= 0 then
    raise exception 'This request is already fully funded.';
  end if;
  if p_amount > v_remaining then
    raise exception 'This request only needs GH₵ % more.',
      to_char(v_remaining, case when v_remaining = trunc(v_remaining) then 'FM999,999,990' else 'FM999,999,990.00' end);
  end if;

  insert into public.contributions (need_id, donor_id, donor_name, amount, method, anonymous)
  values (
    p_need_id,
    auth.uid(),
    coalesce((select public.display_name(full_name) from public.profiles where id = auth.uid()), 'Anonymous'),
    p_amount,
    p_method,
    coalesce(p_anonymous, false)
  )
  returning * into v_row;

  -- The totals on the request are updated by the sync_need_totals trigger
  return v_row;
end;
$$;

revoke all on function public.contribute(bigint, numeric, text, boolean) from public, anon;
grant execute on function public.contribute(bigint, numeric, text, boolean) to authenticated;

-- ─── 2. Thank-you notes ────────────────────────────────────────────────────────

create table if not exists public.need_updates (
  id         bigint generated always as identity primary key,
  need_id    bigint not null references public.needs (id) on delete cascade,
  author_id  uuid references public.profiles (id) on delete set null,
  message    text not null check (char_length(message) between 1 and 1000),
  photo_path text,
  photo_name text check (photo_name is null or char_length(photo_name) <= 200),
  created_at timestamptz not null default now()
);

create index if not exists need_updates_need_idx on public.need_updates (need_id);

alter table public.need_updates enable row level security;

drop policy if exists "The poster, its donors and the Trust Team read updates" on public.need_updates;
create policy "The poster, its donors and the Trust Team read updates"
  on public.need_updates for select to authenticated
  using (
    (select public.is_trust_team())
    or exists (select 1 from public.needs n where n.id = need_id and n.owner_id = (select auth.uid()))
    or public.gave_to(need_id)
  );

-- Written only through post_need_update()
revoke all on public.need_updates from anon, authenticated;
grant select on public.need_updates to authenticated;

-- Photos live at updates/<request id>/<file>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('updates', 'updates', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Posters upload photos for their paid-out requests" on storage.objects;
create policy "Posters upload photos for their paid-out requests"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'updates'
    and exists (select 1 from public.needs n
                 where n.id::text = (storage.foldername(name))[1]
                   and n.owner_id = (select auth.uid()) and n.paid_out_at is not null)
  );

drop policy if exists "The poster, its donors and the Trust Team see update photos" on storage.objects;
create policy "The poster, its donors and the Trust Team see update photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'updates'
    and (
      (select public.is_trust_team())
      or exists (select 1 from public.needs n
                  where n.id::text = (storage.foldername(name))[1] and n.owner_id = (select auth.uid()))
      or exists (select 1 from public.contributions c
                  where c.need_id::text = (storage.foldername(name))[1] and c.donor_id = (select auth.uid()))
    )
  );

-- So a failed post can clean up its upload; a photo that belongs to an update stays
drop policy if exists "Posters remove photos not yet used" on storage.objects;
create policy "Posters remove photos not yet used"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'updates'
    and exists (select 1 from public.needs n
                 where n.id::text = (storage.foldername(name))[1] and n.owner_id = (select auth.uid()))
    and not exists (select 1 from public.need_updates u where u.photo_path = name)
  );

create or replace function public.post_need_update(
  p_need_id    bigint,
  p_message    text,
  p_photo_path text default null,
  p_photo_name text default null
)
returns public.need_updates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need    public.needs;
  v_message text := btrim(coalesce(p_message, ''));
  v_row     public.need_updates;
begin
  if auth.uid() is null then
    raise exception 'Log in to post an update.';
  end if;
  select * into v_need from public.needs where id = p_need_id;
  if not found or v_need.owner_id is distinct from auth.uid() then
    raise exception 'That request isn''t yours.';
  end if;
  if v_need.paid_out_at is null then
    raise exception 'You can post a thank-you once your request has been paid out.';
  end if;
  if v_message = '' then
    raise exception 'Write a short message for the people who gave.';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep your message under 1,000 characters.';
  end if;
  if (select count(*) from public.need_updates where need_id = p_need_id) >= 5 then
    raise exception 'You have already posted five updates on this request.';
  end if;
  if p_photo_path is not null
     and (split_part(p_photo_path, '/', 1) <> p_need_id::text
          or not exists (select 1 from storage.objects where bucket_id = 'updates' and name = p_photo_path)) then
    raise exception 'The photo didn''t upload. Try attaching it again.';
  end if;

  insert into public.need_updates (need_id, author_id, message, photo_path, photo_name)
  values (p_need_id, auth.uid(), v_message, p_photo_path,
          case when p_photo_path is null then null else left(coalesce(nullif(btrim(p_photo_name), ''), 'photo'), 200) end)
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.post_need_update(bigint, text, text, text) from public, anon;
grant execute on function public.post_need_update(bigint, text, text, text) to authenticated;
