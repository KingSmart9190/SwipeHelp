-- SwipeHelp: proof that the money reached the payee, and a second chance for rejected requests.
--
--   1. Payouts. Once a verified request is fully funded, or its deadline has passed with money
--      raised, a Trust Team member pays whoever should be paid and records it with record_payout():
--      who was paid, the transaction reference and a receipt. Everyone sees that a request was
--      paid out (needs.paid_out_at). The details and receipt are visible to the poster, the
--      people who gave to it and the Trust Team. A paid-out request takes no more gifts and its
--      review is final.
--   2. Resubmitting. The poster of a rejected request can fix it (story, amount, document, ID and
--      payee details) and send it back to the Trust Team with a reply, up to three times, with
--      resubmit_need(). Each resubmission is kept in need_resubmissions with the reason it was
--      rejected.
  
-- ─── 1. Payouts ────────────────────────────────────────────────────────────────

alter table public.needs add column paid_out_at timestamptz;

create table public.payouts (
  need_id      bigint primary key references public.needs (id) on delete cascade,
  reviewer_id  uuid references public.profiles (id) on delete set null,
  amount       numeric(12, 2) not null check (amount > 0),
  paid_to      text not null check (char_length(paid_to) between 2 and 120),
  reference    text not null check (char_length(reference) between 3 and 80),
  receipt_path text not null,
  receipt_name text not null check (char_length(receipt_name) <= 200),
  paid_at      timestamptz not null default now()
);

create index payouts_reviewer_idx on public.payouts (reviewer_id);

-- Did the signed-in user give to this request? Used by the payout and receipt rules.
create function public.gave_to(p_need_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.contributions where need_id = p_need_id and donor_id = auth.uid());
$$;

revoke all on function public.gave_to(bigint) from public, anon;
grant execute on function public.gave_to(bigint) to authenticated;

alter table public.payouts enable row level security;

create policy "The poster, its donors and the Trust Team read a payout"
  on public.payouts for select to authenticated
  using (
    (select public.is_trust_team())
    or exists (select 1 from public.needs n where n.id = need_id and n.owner_id = (select auth.uid()))
    or public.gave_to(need_id)
  );

revoke all on public.payouts from anon, authenticated;
grant select on public.payouts to authenticated;

-- Receipts live at receipts/<request id>/<file>. Only the Trust Team uploads them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "The Trust Team uploads receipts"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (select public.is_trust_team()));

create policy "The poster, its donors and the Trust Team read receipts"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'receipts'
    and (
      (select public.is_trust_team())
      or exists (select 1 from public.needs n
                  where n.id::text = (storage.foldername(name))[1] and n.owner_id = (select auth.uid()))
      or exists (select 1 from public.contributions c
                  where c.need_id::text = (storage.foldername(name))[1] and c.donor_id = (select auth.uid()))
    )
  );

-- So a failed payout can clean up its upload; a receipt that belongs to a payout stays
create policy "The Trust Team removes receipts not yet used"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'receipts'
    and (select public.is_trust_team())
    and not exists (select 1 from public.payouts p where p.receipt_path = name)
  );

create function public.record_payout(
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

-- A paid-out request's review is final
create or replace function public.assert_can_review(p_need_id bigint)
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
  if exists (select 1 from public.needs where id = p_need_id and paid_out_at is not null) then
    raise exception 'This request has been paid out, so its review is final.';
  end if;
  if exists (select 1 from public.need_reviews where need_id = p_need_id and reviewer_id is distinct from auth.uid()) then
    raise exception 'Another reviewer decided this request, so only they can change it.';
  end if;
end;
$$;

-- A paid-out request takes no more gifts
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
  if v_need.paid_out_at is not null then
    raise exception 'This request has been paid out, so it can no longer take contributions.';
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

-- ─── 2. Resubmitting a rejected request ────────────────────────────────────────

create table public.need_resubmissions (
  id               bigint generated always as identity primary key,
  need_id          bigint not null references public.needs (id) on delete cascade,
  owner_id         uuid references public.profiles (id) on delete set null,
  rejection_reason text,
  rejected_by      uuid references public.profiles (id) on delete set null,
  reply            text check (char_length(reply) <= 500),
  created_at       timestamptz not null default now()
);

create index need_resubmissions_need_idx on public.need_resubmissions (need_id, created_at desc);

alter table public.need_resubmissions enable row level security;

create policy "The poster and the Trust Team read resubmissions"
  on public.need_resubmissions for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_trust_team()));

revoke all on public.need_resubmissions from anon, authenticated;
grant select on public.need_resubmissions to authenticated;

-- Pass null for p_id_photo_path or p_proof_path to keep the ones already on record.
create function public.resubmit_need(
  p_need_id         bigint,
  p_story           text,
  p_goal            numeric,
  p_id_type         text,
  p_id_number       text,
  p_payee_type      text,
  p_payee_name      text,
  p_payee_phone     text,
  p_payee_reference text default null,
  p_id_photo_path   text default null,
  p_proof_path      text default null,
  p_proof_name      text default null,
  p_proof_type      text default null,
  p_reply           text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need     public.needs;
  v_details  public.need_details;
  v_reviewer uuid;
  v_photo    text;
  v_phone    text := regexp_replace(coalesce(p_payee_phone, ''), '[\s-]', '', 'g');
begin
  if auth.uid() is null then
    raise exception 'Log in to resubmit your request.';
  end if;
  select * into v_need from public.needs where id = p_need_id for update;
  if not found or v_need.owner_id is distinct from auth.uid() then
    raise exception 'That request isn''t yours.';
  end if;
  if v_need.verification_status <> 'rejected' then
    raise exception 'Only a request that wasn''t approved can be resubmitted.';
  end if;
  if (select count(*) from public.need_resubmissions where need_id = p_need_id) >= 3 then
    raise exception 'This request has been resubmitted three times. Post a new request instead.';
  end if;
  if char_length(btrim(coalesce(p_story, ''))) not between 1 and 4000 then
    raise exception 'Tell supporters your story.';
  end if;
  if p_goal is null or p_goal < 1 or p_goal > 1000000 or p_goal <> round(p_goal, 2) then
    raise exception 'Enter an amount of at least GH₵ 1.';
  end if;
  if p_goal < v_need.amount_raised then
    raise exception 'The amount can''t be less than the GH₵ % already raised.',
      to_char(v_need.amount_raised, case when v_need.amount_raised = trunc(v_need.amount_raised) then 'FM999,999,990' else 'FM999,999,990.00' end);
  end if;
  if p_id_type is null or p_id_type not in ('ghana_card', 'passport', 'voter_id', 'drivers_licence') then
    raise exception 'Choose the type of ID you are using.';
  end if;
  if char_length(btrim(coalesce(p_id_number, ''))) not between 4 and 40 then
    raise exception 'Enter your ID number as it appears on the card.';
  end if;

  select * into v_details from public.need_details where need_id = p_need_id;
  v_photo := coalesce(p_id_photo_path, v_details.id_photo_path);
  if v_photo is null or split_part(v_photo, '/', 1) <> auth.uid()::text then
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
  if p_proof_path is not null and split_part(p_proof_path, '/', 1) <> auth.uid()::text then
    raise exception 'The supporting document must be one you uploaded.';
  end if;
  if char_length(coalesce(p_reply, '')) > 500 then
    raise exception 'Keep your message to the Trust Team under 500 characters.';
  end if;

  select reviewer_id into v_reviewer from public.need_reviews where need_id = p_need_id;
  insert into public.need_resubmissions (need_id, owner_id, rejection_reason, rejected_by, reply)
  values (p_need_id, auth.uid(), v_need.verification_note, v_reviewer, nullif(btrim(coalesce(p_reply, '')), ''));

  -- Back to the shared queue, with every check to be made again
  delete from public.need_reviews where need_id = p_need_id;
  update public.needs
     set story               = btrim(p_story),
         goal                = p_goal,
         proof_path          = coalesce(p_proof_path, proof_path),
         proof_name          = case when p_proof_path is null then proof_name else left(p_proof_name, 200) end,
         proof_type          = case when p_proof_path is null then proof_type else left(p_proof_type, 60) end,
         verification_status = 'pending',
         verified_by         = null,
         verification_note   = null,
         identity_checked    = false,
         document_checked    = false,
         payee_checked       = false
   where id = p_need_id;

  insert into public.need_details
    (need_id, owner_id, id_type, id_number, id_photo_path, payee_type, payee_name, payee_phone, payee_reference)
  values
    (p_need_id, auth.uid(), p_id_type, btrim(p_id_number), v_photo, p_payee_type, btrim(p_payee_name), v_phone,
     nullif(btrim(coalesce(p_payee_reference, '')), ''))
  on conflict (need_id) do update
    set id_type = excluded.id_type, id_number = excluded.id_number, id_photo_path = excluded.id_photo_path,
        payee_type = excluded.payee_type, payee_name = excluded.payee_name, payee_phone = excluded.payee_phone,
        payee_reference = excluded.payee_reference;

  insert into public.review_log (need_id, reviewer_id, action, note)
  values (p_need_id, auth.uid(), 'resubmitted by the poster', nullif(btrim(coalesce(p_reply, '')), ''));
end;
$$;

revoke all on function public.resubmit_need(bigint, text, numeric, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.resubmit_need(bigint, text, numeric, text, text, text, text, text, text, text, text, text, text, text) to authenticated;
