-- SwipeHelp: rules behind the Trust Team review page.
--
--   * A request can be marked verified only once all three checks are ticked.
--   * Unticking a check on a verified request sends it back to pending, so the "Verified" pill
--     never shows next to a check that isn't done.
--   * set_need_checks() now returns the request's status, so the page can show that change.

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

drop function public.set_need_checks(bigint, boolean, boolean, boolean);

-- Pass null to leave a check as it is. Returns the request's status afterwards.
create function public.set_need_checks(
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

revoke all on function public.set_need_checks(bigint, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_need_checks(bigint, boolean, boolean, boolean) to authenticated;
