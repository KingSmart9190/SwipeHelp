-- SwipeHelp: record which verification checks the Trust Team has done on each request.
--
--   identity_checked  the requester is who they say they are
--   document_checked  the bill, invoice or receipt attached is genuine and matches the request
--   payee_checked     the school, hospital, landlord or provider to be paid is real and confirmed
--
-- Each card shows a chip per check. Only the Trust Team can set them, through set_need_checks().
-- App users have no insert or update grant on these columns, so they cannot set them directly.

alter table public.needs
  add column identity_checked boolean not null default false,
  add column document_checked boolean not null default false,
  add column payee_checked    boolean not null default false;

-- Pass null to leave a check as it is.
create function public.set_need_checks(
  p_need_id  bigint,
  p_identity boolean default null,
  p_document boolean default null,
  p_payee    boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_proof text;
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
end;
$$;

revoke all on function public.set_need_checks(bigint, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_need_checks(bigint, boolean, boolean, boolean) to authenticated;
