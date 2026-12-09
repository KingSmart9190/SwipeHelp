-- SwipeHelp: every review decision belongs to one reviewer.
--
--   * need_reviews records who verified or rejected each request. The review page shows each
--     reviewer only the requests they decided themselves; pending requests are a shared queue.
--   * Once a request is decided, only the reviewer who decided it can change its checks or status.
--     (To reassign one, for example after someone leaves, delete its need_reviews row in the dashboard.)
--   * review_log keeps every check and decision: who, what and when. Nobody can edit or delete it
--     from the app.
-- Both tables are readable by the Trust Team only.

create table public.need_reviews (
  need_id     bigint primary key references public.needs (id) on delete cascade,
  reviewer_id uuid references public.profiles (id) on delete set null,
  status      text not null check (status in ('verified', 'rejected')),
  decided_at  timestamptz not null default now()
);

create table public.review_log (
  id          bigint generated always as identity primary key,
  need_id     bigint not null references public.needs (id) on delete cascade,
  reviewer_id uuid references public.profiles (id) on delete set null,
  action      text not null,
  note        text,
  created_at  timestamptz not null default now()
);

create index review_log_need_idx on public.review_log (need_id, created_at desc);
create index need_reviews_reviewer_idx on public.need_reviews (reviewer_id);

alter table public.need_reviews enable row level security;
alter table public.review_log enable row level security;

create policy "The Trust Team reads review decisions"
  on public.need_reviews for select to authenticated
  using ((select public.is_trust_team()));

create policy "The Trust Team reads the review log"
  on public.review_log for select to authenticated
  using ((select public.is_trust_team()));

revoke all on public.need_reviews, public.review_log from anon, authenticated;
grant select on public.need_reviews, public.review_log to authenticated;

-- Shared by both review functions: Trust Team only, never your own request, and a decided
-- request belongs to the reviewer who decided it.
create function public.assert_can_review(p_need_id bigint)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_trust_team() then
    raise exception 'Only the Trust Team can verify needs.';
  end if;
  if not exists (select 1 from public.needs where id = p_need_id) then
    raise exception 'That need does not exist.';
  end if;
  if exists (select 1 from public.needs where id = p_need_id and owner_id = auth.uid()) then
    raise exception 'You can''t review your own request.';
  end if;
  if exists (select 1 from public.need_reviews where need_id = p_need_id and reviewer_id is distinct from auth.uid()) then
    raise exception 'Another reviewer decided this request, so only they can change it.';
  end if;
end;
$$;

revoke all on function public.assert_can_review(bigint) from public, anon, authenticated;

create or replace function public.set_need_verification(p_need_id bigint, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_all_checked boolean;
begin
  perform public.assert_can_review(p_need_id);
  if p_status not in ('pending', 'verified', 'rejected') then
    raise exception 'Unknown verification status.';
  end if;
  select identity_checked and document_checked and payee_checked into v_all_checked
    from public.needs where id = p_need_id;
  if p_status = 'verified' and not v_all_checked then
    raise exception 'Tick all three checks before verifying.';
  end if;
  update public.needs
     set verification_status = p_status,
         verified_by         = case when p_status = 'pending' then null else 'SwipeHelp Trust Team' end,
         verification_note   = p_note
   where id = p_need_id;

  if p_status = 'pending' then
    delete from public.need_reviews where need_id = p_need_id;
  else
    insert into public.need_reviews (need_id, reviewer_id, status)
    values (p_need_id, auth.uid(), p_status)
    on conflict (need_id) do update
      set reviewer_id = excluded.reviewer_id, status = excluded.status, decided_at = now();
  end if;
  insert into public.review_log (need_id, reviewer_id, action, note)
  values (p_need_id, auth.uid(), 'marked ' || p_status, p_note);
end;
$$;

-- Pass null to leave a check as it is. Returns the request's status afterwards.
create or replace function public.set_need_checks(
  p_need_id  bigint,
  p_identity boolean default null,
  p_document boolean default null,
  p_payee    boolean default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_proof  text;
  v_status text;
begin
  perform public.assert_can_review(p_need_id);
  select proof_name into v_proof from public.needs where id = p_need_id;
  if p_document and v_proof is null then
    raise exception 'This request has no document to check.';
  end if;
  update public.needs
     set identity_checked = coalesce(p_identity, identity_checked),
         document_checked = coalesce(p_document, document_checked),
         payee_checked    = coalesce(p_payee, payee_checked)
   where id = p_need_id;
  insert into public.review_log (need_id, reviewer_id, action)
  select p_need_id, auth.uid(), c.name || case when c.value then ' ticked' else ' unticked' end
    from (values ('ID check', p_identity), ('document check', p_document), ('payee check', p_payee)) as c (name, value)
   where c.value is not null;

  -- Unticking a check on a verified request sends it back to the shared queue
  update public.needs
     set verification_status = 'pending',
         verified_by         = null
   where id = p_need_id
     and verification_status = 'verified'
     and not (identity_checked and document_checked and payee_checked);
  if found then
    delete from public.need_reviews where need_id = p_need_id;
    insert into public.review_log (need_id, reviewer_id, action)
    values (p_need_id, auth.uid(), 'back to pending (check unticked)');
  end if;
  select verification_status into v_status from public.needs where id = p_need_id;
  return v_status;
end;
$$;
