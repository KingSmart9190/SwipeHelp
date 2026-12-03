-- SwipeHelp: initial schema
--
-- Who can do what:
--   * Anyone can read requests ("needs") that haven't been rejected, and recent donations
--     (donor shown as "Ama M.", never their email or id).
--   * Signed-in users manage their own profile, saved/skipped lists, copy requests and needs.
--   * Money totals change only through contribute(), which checks the request is open and the
--     amount fits. No one, including the requester, can edit totals or verification directly.
--   * Supporting documents are private: only the uploader and the Trust Team can read them.
--   * Trust Team members (profiles.is_trust_team, set in the dashboard) verify needs.

-- ─── Profiles ──────────────────────────────────────────────────────────────────

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  full_name     text not null check (char_length(btrim(full_name)) between 1 and 120),
  role          text not null default 'donor' check (role in ('seeker', 'donor')),
  is_trust_team boolean not null default false,
  created_at    timestamptz not null default now()
);

-- "Ama Mensah" -> "Ama M.", the only form of a person's name shown to others
create function public.display_name(full_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when cardinality(parts) > 1 then parts[1] || ' ' || left(parts[cardinality(parts)], 1) || '.'
    else coalesce(nullif(parts[1], ''), 'Anonymous')
  end
  from (select regexp_split_to_array(btrim(coalesce(full_name, '')), '\s+') as parts) as p
$$;

-- Every new auth user gets a profile, from the name and role given at sign-up
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1), 'Anonymous'), 120),
    case when new.raw_user_meta_data ->> 'role' = 'seeker' then 'seeker' else 'donor' end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.is_trust_team()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select is_trust_team from public.profiles where id = auth.uid()), false)
$$;

alter table public.profiles enable row level security;

create policy "Users read their own profile; Trust Team reads all"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_trust_team()));

create policy "Users update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ─── Needs ─────────────────────────────────────────────────────────────────────

create table public.needs (
  id                  bigint generated always as identity primary key,
  owner_id            uuid references public.profiles (id) on delete set null,
  requester_name      text not null,
  title               text not null check (char_length(btrim(title)) between 1 and 120),
  category            text not null check (category in ('Education', 'Health', 'Rent', 'Utilities', 'Food', 'Other')),
  story               text not null check (char_length(btrim(story)) between 1 and 4000),
  story_more          text check (char_length(story_more) <= 4000),
  location            text not null default 'Ghana' check (char_length(location) <= 80),
  goal                numeric(12, 2) not null check (goal > 0 and goal <= 1000000),
  amount_raised       numeric(12, 2) not null default 0 check (amount_raised >= 0 and amount_raised <= goal),
  donor_count         integer not null default 0 check (donor_count >= 0),
  deadline            date,
  payout_to           text not null default 'Verified institution / recipient escrow',
  proof_path          text,
  proof_name          text check (char_length(proof_name) <= 200),
  proof_type          text check (char_length(proof_type) <= 60),
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  verified_by         text,
  verification_note   text,
  created_at          timestamptz not null default now()
);

create index needs_feed_idx on public.needs (verification_status, created_at desc);
create index needs_owner_idx on public.needs (owner_id);

-- New needs from the app always start at zero, unverified, owned by the poster.
-- Rows added from the dashboard or seed script (not as an app user) are left as written.
create function public.prepare_new_need()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if auth.uid() is null then
    raise exception 'Log in to post a need.';
  end if;
  if new.proof_path is not null and split_part(new.proof_path, '/', 1) <> auth.uid()::text then
    raise exception 'The supporting document must be one you uploaded.';
  end if;

  new.owner_id            := auth.uid();
  new.requester_name      := (select public.display_name(full_name) from public.profiles where id = auth.uid());
  new.amount_raised       := 0;
  new.donor_count         := 0;
  new.payout_to           := 'Verified institution / recipient escrow';
  new.verification_status := 'pending';
  new.verified_by         := null;
  new.verification_note   := null;
  new.created_at          := now();
  if new.requester_name is null then
    raise exception 'Your profile is missing. Log out and in again.';
  end if;
  return new;
end;
$$;

create trigger before_need_insert
  before insert on public.needs
  for each row execute function public.prepare_new_need();

alter table public.needs enable row level security;

create policy "Anyone reads needs that are not rejected; owners and Trust Team read all"
  on public.needs for select to anon, authenticated
  using (
    verification_status <> 'rejected'
    or owner_id = (select auth.uid())
    or (select public.is_trust_team())
  );

create policy "Signed-in users post needs as themselves"
  on public.needs for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy "Owners edit their needs"
  on public.needs for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Owners delete needs with no contributions"
  on public.needs for delete to authenticated
  using (owner_id = (select auth.uid()) and donor_count = 0);

create function public.set_need_verification(p_need_id bigint, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_trust_team() then
    raise exception 'Only the Trust Team can verify needs.';
  end if;
  if p_status not in ('pending', 'verified', 'rejected') then
    raise exception 'Unknown verification status.';
  end if;
  update public.needs
     set verification_status = p_status,
         verified_by         = case when p_status = 'pending' then null else 'SwipeHelp Trust Team' end,
         verification_note   = p_note
   where id = p_need_id;
  if not found then
    raise exception 'That need does not exist.';
  end if;
end;
$$;

-- ─── Contributions ─────────────────────────────────────────────────────────────

create table public.contributions (
  id         bigint generated always as identity primary key,
  need_id    bigint not null references public.needs (id) on delete restrict,
  donor_id   uuid references public.profiles (id) on delete set null,
  donor_name text not null,
  amount     numeric(12, 2) not null check (amount > 0),
  method     text not null check (method in ('momo', 'card', 'seed')),
  created_at timestamptz not null default now()
);

create index contributions_need_idx on public.contributions (need_id, created_at desc);
create index contributions_donor_idx on public.contributions (donor_id, created_at desc);

alter table public.contributions enable row level security;

create policy "Donors read their own contributions"
  on public.contributions for select to authenticated
  using (donor_id = (select auth.uid()));

-- The only way to add a contribution. Payment itself is simulated for now: this records the
-- pledge and updates the totals. A payment provider would confirm the charge before calling it.
create function public.contribute(p_need_id bigint, p_amount numeric, p_method text)
returns public.contributions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need      public.needs;
  v_remaining numeric(12, 2);
  v_new_donor boolean;
  v_row       public.contributions;
begin
  if auth.uid() is null then
    raise exception 'Log in to contribute.';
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

  v_new_donor := not exists (
    select 1 from public.contributions where need_id = p_need_id and donor_id = auth.uid()
  );

  insert into public.contributions (need_id, donor_id, donor_name, amount, method)
  values (
    p_need_id,
    auth.uid(),
    coalesce((select public.display_name(full_name) from public.profiles where id = auth.uid()), 'Anonymous'),
    p_amount,
    p_method
  )
  returning * into v_row;

  update public.needs
     set amount_raised = amount_raised + p_amount,
         donor_count   = donor_count + case when v_new_donor then 1 else 0 end
   where id = p_need_id;

  return v_row;
end;
$$;

-- The latest few donations for each visible need, without donor ids
create function public.recent_donations(p_per_need integer default 3)
returns table (need_id bigint, donor_name text, amount numeric, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.need_id, r.donor_name, r.amount, r.created_at
  from (
    select c.need_id, c.donor_name, c.amount, c.created_at,
           row_number() over (partition by c.need_id order by c.created_at desc, c.id desc) as rn
    from public.contributions c
    join public.needs n on n.id = c.need_id
    where n.verification_status <> 'rejected'
  ) as r
  where r.rn <= least(greatest(coalesce(p_per_need, 3), 1), 10)
  order by r.created_at desc
$$;

-- ─── Saved and skipped needs ───────────────────────────────────────────────────

create table public.saved_needs (
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  need_id    bigint not null references public.needs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, need_id)
);

create table public.skipped_needs (
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  need_id    bigint not null references public.needs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, need_id)
);

alter table public.saved_needs enable row level security;
alter table public.skipped_needs enable row level security;

create policy "Users manage their own saved needs"
  on public.saved_needs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own skipped needs"
  on public.skipped_needs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ─── Requests for a redacted copy of a supporting document ─────────────────────

create table public.copy_requests (
  id           bigint generated always as identity primary key,
  need_id      bigint not null references public.needs (id) on delete cascade,
  requester_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'sent', 'declined')),
  created_at   timestamptz not null default now(),
  unique (need_id, requester_id)
);

alter table public.copy_requests enable row level security;

create policy "Users read their own copy requests; Trust Team reads all"
  on public.copy_requests for select to authenticated
  using (requester_id = (select auth.uid()) or (select public.is_trust_team()));

create policy "Users ask for copies as themselves"
  on public.copy_requests for insert to authenticated
  with check (requester_id = (select auth.uid()) and status = 'pending');

create policy "Trust Team updates copy requests"
  on public.copy_requests for update to authenticated
  using ((select public.is_trust_team()))
  with check ((select public.is_trust_team()));

-- ─── Privileges ────────────────────────────────────────────────────────────────
-- Supabase grants every table and function to anon and authenticated by default.
-- Start from nothing and grant only what the app uses; RLS then limits the rows.

revoke all on public.profiles, public.needs, public.contributions,
              public.saved_needs, public.skipped_needs, public.copy_requests
  from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, role) on public.profiles to authenticated;

grant select on public.needs to anon, authenticated;
grant insert (title, category, story, story_more, location, goal, deadline, proof_path, proof_name, proof_type)
  on public.needs to authenticated;
grant update (title, story, story_more, location, deadline) on public.needs to authenticated;
grant delete on public.needs to authenticated;

grant select on public.contributions to authenticated;

grant select, insert, delete on public.saved_needs, public.skipped_needs to authenticated;

grant select, insert on public.copy_requests to authenticated;
grant update (status) on public.copy_requests to authenticated;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.prepare_new_need() from public, anon, authenticated;
revoke all on function public.contribute(bigint, numeric, text) from public, anon;
revoke all on function public.set_need_verification(bigint, text, text) from public, anon;
grant execute on function public.contribute(bigint, numeric, text) to authenticated;
grant execute on function public.set_need_verification(bigint, text, text) to authenticated;
grant execute on function public.recent_donations(integer) to anon, authenticated;
grant execute on function public.is_trust_team() to anon, authenticated;
grant execute on function public.display_name(text) to anon, authenticated;

-- ─── Storage: supporting documents ─────────────────────────────────────────────
-- Files live at proofs/<user id>/<file>. The bucket is private; the app uses short-lived links.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "Users upload supporting documents to their own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = (select auth.uid()::text));

create policy "Uploaders and the Trust Team read supporting documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'proofs'
    and ((storage.foldername(name))[1] = (select auth.uid()::text) or (select public.is_trust_team()))
  );

create policy "Users delete their own supporting documents"
  on storage.objects for delete to authenticated
  using (bucket_id = 'proofs' and (storage.foldername(name))[1] = (select auth.uid()::text));
