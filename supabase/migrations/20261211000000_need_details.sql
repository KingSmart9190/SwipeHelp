-- SwipeHelp: the details the Trust Team checks — the poster's ID and who gets paid.
--
--   * need_details holds them, one row per request. Only the poster and the Trust Team can read
--     them: donors never see them, and they are not in the public needs table.
--   * The ID photo goes to the private proofs bucket, in the poster's own folder.
--   * Every request posted from the app must come with them. post_need() saves the request and its
--     details together; a request inserted without details is refused when the transaction ends.
--     Requests added from the dashboard or seed script are not affected.

create table public.need_details (
  need_id         bigint primary key references public.needs (id) on delete cascade,
  owner_id        uuid not null references public.profiles (id) on delete cascade,
  id_type         text not null check (id_type in ('ghana_card', 'passport', 'voter_id', 'drivers_licence')),
  id_number       text not null check (char_length(id_number) between 4 and 40),
  id_photo_path   text not null,
  payee_type      text not null check (payee_type in ('school', 'hospital', 'landlord', 'utility', 'vendor', 'other')),
  payee_name      text not null check (char_length(payee_name) between 2 and 120),
  payee_phone     text not null check (payee_phone ~ '^\+?[0-9]{9,15}$'),
  payee_reference text check (char_length(payee_reference) <= 120),
  created_at      timestamptz not null default now()
);

alter table public.need_details enable row level security;

create policy "Posters and the Trust Team read request details"
  on public.need_details for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_trust_team()));

create policy "Posters add details to their own requests"
  on public.need_details for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.needs n where n.id = need_id and n.owner_id = (select auth.uid()))
  );

revoke all on public.need_details from anon, authenticated;
grant select, insert on public.need_details to authenticated;

-- A request posted by an app user must have its details by the end of the transaction
create function public.require_need_details()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated'
     and not exists (select 1 from public.need_details where need_id = new.id) then
    raise exception 'Add your ID and who should be paid before posting.';
  end if;
  return null;
end;
$$;

create constraint trigger need_details_required
  after insert on public.needs
  deferrable initially deferred
  for each row execute function public.require_need_details();

revoke all on function public.require_need_details() from public, anon, authenticated;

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
  p_proof_type      text default null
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
  if v_phone !~ '^\+?[0-9]{9,15}$' then
    raise exception 'Enter a phone number for whoever should be paid, like 024 123 4567.';
  end if;

  insert into public.needs (title, category, story, goal, proof_path, proof_name, proof_type)
  values (p_title, p_category, p_story, p_goal, p_proof_path, p_proof_name, p_proof_type)
  returning id into v_id;

  insert into public.need_details
    (need_id, owner_id, id_type, id_number, id_photo_path, payee_type, payee_name, payee_phone, payee_reference)
  values
    (v_id, auth.uid(), p_id_type, btrim(p_id_number), p_id_photo_path, p_payee_type, btrim(p_payee_name), v_phone,
     nullif(btrim(coalesce(p_payee_reference, '')), ''));
  return v_id;
end;
$$;

revoke all on function public.post_need(text, text, text, numeric, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.post_need(text, text, text, numeric, text, text, text, text, text, text, text, text, text, text) to authenticated;
