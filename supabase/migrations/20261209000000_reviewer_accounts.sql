-- SwipeHelp: Trust Team accounts are reviewer accounts, kept apart from giving and asking.
--
--   * They can't post requests or contribute, so no reviewer has money or a request riding on
--     a decision. (A reviewer who wants to give uses a separate, personal account.)
--   * Nobody reviews their own request, even one posted before they joined the Trust Team.
--
-- The functions below are the earlier versions with one check added near the top of each.

create or replace function public.prepare_new_need()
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
  if public.is_trust_team() then
    raise exception 'Trust Team accounts can''t post requests.';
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

create or replace function public.contribute(p_need_id bigint, p_amount numeric, p_method text)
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

create or replace function public.set_need_verification(p_need_id bigint, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_all_checked boolean;
begin
  if not public.is_trust_team() then
    raise exception 'Only the Trust Team can verify needs.';
  end if;
  if exists (select 1 from public.needs where id = p_need_id and owner_id = auth.uid()) then
    raise exception 'You can''t review your own request.';
  end if;
  if p_status not in ('pending', 'verified', 'rejected') then
    raise exception 'Unknown verification status.';
  end if;
  select identity_checked and document_checked and payee_checked into v_all_checked
    from public.needs where id = p_need_id;
  if not found then
    raise exception 'That need does not exist.';
  end if;
  if p_status = 'verified' and not v_all_checked then
    raise exception 'Tick all three checks before verifying.';
  end if;
  update public.needs
     set verification_status = p_status,
         verified_by         = case when p_status = 'pending' then null else 'SwipeHelp Trust Team' end,
         verification_note   = p_note
   where id = p_need_id;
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
  if not public.is_trust_team() then
    raise exception 'Only the Trust Team can verify needs.';
  end if;
  if exists (select 1 from public.needs where id = p_need_id and owner_id = auth.uid()) then
    raise exception 'You can''t review your own request.';
  end if;
  select proof_name into v_proof from public.needs where id = p_need_id;
  if not found then
    raise exception 'That need does not exist.';
  end if;
  if p_document and v_proof is null then
    raise exception 'This request has no document to check.';
  end if;
  update public.needs
     set identity_checked = coalesce(p_identity, identity_checked),
         document_checked = coalesce(p_document, document_checked),
         payee_checked    = coalesce(p_payee, payee_checked)
   where id = p_need_id;
  update public.needs
     set verification_status = 'pending',
         verified_by         = null
   where id = p_need_id
     and verification_status = 'verified'
     and not (identity_checked and document_checked and payee_checked);
  select verification_status into v_status from public.needs where id = p_need_id;
  return v_status;
end;
$$;
