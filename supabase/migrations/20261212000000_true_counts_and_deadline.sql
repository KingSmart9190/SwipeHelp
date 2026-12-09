-- SwipeHelp: numbers and statuses that always match the records behind them.
--
--   1. A verified request has all three checks. Requests verified before the checks existed are
--      given them (they were verified under the old single "identity and need" review), and a
--      constraint keeps it that way.
--   2. A request's amount raised and donor count are always worked out from its contributions:
--      a trigger recounts them whenever a contribution is added, changed or removed. The sample
--      requests' made-up totals are replaced by what their contributions actually add up to.
--   3. Posting a request can include an optional target deadline.

-- ─── 1. Verified means all three checks ─────────────────────────────────────────

update public.needs
   set identity_checked = true, document_checked = true, payee_checked = true
 where verification_status = 'verified'
   and not (identity_checked and document_checked and payee_checked);

alter table public.needs
  add constraint verified_has_all_checks
  check (verification_status <> 'verified' or (identity_checked and document_checked and payee_checked));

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
  v_before text;
begin
  perform public.assert_can_review(p_need_id);
  select proof_name into v_proof from public.needs where id = p_need_id;
  if p_document and v_proof is null then
    raise exception 'This request has no document to check.';
  end if;
  select verification_status into v_before from public.needs where id = p_need_id;
  -- One statement, so a verified request is never left without all three checks: unticking one
  -- sends it back to the shared queue in the same step
  update public.needs
     set identity_checked    = coalesce(p_identity, identity_checked),
         document_checked    = coalesce(p_document, document_checked),
         payee_checked       = coalesce(p_payee, payee_checked),
         verification_status = case
           when verification_status = 'verified'
            and not (coalesce(p_identity, identity_checked) and coalesce(p_document, document_checked) and coalesce(p_payee, payee_checked))
           then 'pending' else verification_status end,
         verified_by = case
           when verification_status = 'verified'
            and not (coalesce(p_identity, identity_checked) and coalesce(p_document, document_checked) and coalesce(p_payee, payee_checked))
           then null else verified_by end
   where id = p_need_id
  returning verification_status into v_status;
  insert into public.review_log (need_id, reviewer_id, action)
  select p_need_id, auth.uid(), c.name || case when c.value then ' ticked' else ' unticked' end
    from (values ('ID check', p_identity), ('document check', p_document), ('payee check', p_payee)) as c (name, value)
   where c.value is not null;

  if v_before = 'verified' and v_status = 'pending' then
    delete from public.need_reviews where need_id = p_need_id;
    insert into public.review_log (need_id, reviewer_id, action)
    values (p_need_id, auth.uid(), 'back to pending (check unticked)');
  end if;
  return v_status;
end;
$$;

-- ─── 2. Totals come from the contributions ──────────────────────────────────────

-- People, not payments: two gifts from one donor count once. Sample gifts have no donor id, so
-- they are told apart by name.
create function public.sync_need_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need bigint;
begin
  foreach v_need in array array_remove(array[
    case when tg_op <> 'INSERT' then old.need_id end,
    case when tg_op <> 'DELETE' then new.need_id end], null)
  loop
    update public.needs n
       set amount_raised = coalesce(t.total, 0),
           donor_count   = coalesce(t.donors, 0)
      from (select sum(amount) as total, count(distinct coalesce(donor_id::text, donor_name)) as donors
              from public.contributions where need_id = v_need) t
     where n.id = v_need;
  end loop;
  return null;
end;
$$;

revoke all on function public.sync_need_totals() from public, anon, authenticated;

create trigger contributions_sync_need_totals
  after insert or update or delete on public.contributions
  for each row execute function public.sync_need_totals();

-- contribute() no longer adds to the totals itself; the trigger does
create or replace function public.contribute(p_need_id bigint, p_amount numeric, p_method text)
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

  insert into public.contributions (need_id, donor_id, donor_name, amount, method)
  values (
    p_need_id,
    auth.uid(),
    coalesce((select public.display_name(full_name) from public.profiles where id = auth.uid()), 'Anonymous'),
    p_amount,
    p_method
  )
  returning * into v_row;

  -- The totals on the request are updated by the sync_need_totals trigger
  return v_row;
end;
$$;

-- Recount every request from its contributions now
update public.needs n
   set amount_raised = coalesce(t.total, 0),
       donor_count   = coalesce(t.donors, 0)
  from public.needs m
  left join (select need_id, sum(amount) as total, count(distinct coalesce(donor_id::text, donor_name)) as donors
               from public.contributions group by need_id) t on t.need_id = m.id
 where n.id = m.id
   and (n.amount_raised, n.donor_count) is distinct from (coalesce(t.total, 0), coalesce(t.donors, 0));

-- ─── 3. Optional deadline when posting ──────────────────────────────────────────

drop function public.post_need(text, text, text, numeric, text, text, text, text, text, text, text, text, text, text);
-- Post a request with its ID and payee details in one step. Runs as the caller, so the usual
-- rules for new requests (zero totals, pending, owned by you) still apply.
create function public.post_need(
  p_title           text,
  p_category        text,
  p_story           text,
  p_goal            numeric,
  p_id_type         text,
  p_id_number       text,
  p_id_photo_path   text,
  p_payee_type      text,
  p_payee_name      text,
  p_payee_phone     text,
  p_payee_reference text default null,
  p_proof_path      text default null,
  p_proof_name      text default null,
  p_proof_type      text default null,
  p_deadline        date default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id    bigint;
  v_phone text := regexp_replace(coalesce(p_payee_phone, ''), '[\s-]', '', 'g');
begin
  if auth.uid() is null then
    raise exception 'Log in to post a need.';
  end if;
  if p_id_type is null or p_id_type not in ('ghana_card', 'passport', 'voter_id', 'drivers_licence') then
    raise exception 'Choose the type of ID you are using.';
  end if;
  if char_length(btrim(coalesce(p_id_number, ''))) not between 4 and 40 then
    raise exception 'Enter your ID number as it appears on the card.';
  end if;
  if p_id_photo_path is null or split_part(p_id_photo_path, '/', 1) <> auth.uid()::text then
    raise exception 'Add a photo of your ID.';
  end if;
  if p_payee_type is null or p_payee_type not in ('school', 'hospital', 'landlord', 'utility', 'vendor', 'other') then
    raise exception 'Choose who should be paid.';
  end if;
  if char_length(btrim(coalesce(p_payee_name, ''))) not between 2 and 120 then
    raise exception 'Enter the name of the school, hospital, landlord or business to be paid.';
  end if;
  if p_deadline is not null and (p_deadline < current_date or p_deadline > current_date + 730) then
    raise exception 'Choose a deadline between today and two years from now, or leave it empty.';
  end if;
  if v_phone !~ '^\+?[0-9]{9,15}$' then
    raise exception 'Enter a phone number for whoever should be paid, like 024 123 4567.';
  end if;

  insert into public.needs (title, category, story, goal, proof_path, proof_name, proof_type, deadline)
  values (p_title, p_category, p_story, p_goal, p_proof_path, p_proof_name, p_proof_type, p_deadline)
  returning id into v_id;

  insert into public.need_details
    (need_id, owner_id, id_type, id_number, id_photo_path, payee_type, payee_name, payee_phone, payee_reference)
  values
    (v_id, auth.uid(), p_id_type, btrim(p_id_number), p_id_photo_path, p_payee_type, btrim(p_payee_name), v_phone,
     nullif(btrim(coalesce(p_payee_reference, '')), ''));
  return v_id;
end;
$$;

revoke all on function public.post_need(text, text, text, numeric, text, text, text, text, text, text, text, text, text, text, date) from public, anon;
grant execute on function public.post_need(text, text, text, numeric, text, text, text, text, text, text, text, text, text, text, date) to authenticated;
