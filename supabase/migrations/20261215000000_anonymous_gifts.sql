-- SwipeHelp: giving without your name on show.
--
-- A donor can ask for their gift to show as "Anonymous". Their name is still kept on the
-- contribution, so the Trust Team can follow up and the donor sees it in their own history, but
-- recent_donations(), the public list on each card, shows "Anonymous" instead.

alter table public.contributions add column if not exists anonymous boolean not null default false;

-- contribute() gains p_anonymous (default false), so calls without it work as before
drop function if exists public.contribute(bigint, numeric, text);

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

create or replace function public.recent_donations(p_per_need integer default 3)
returns table (need_id bigint, donor_name text, amount numeric, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.need_id, case when r.anonymous then 'Anonymous' else r.donor_name end, r.amount, r.created_at
  from (
    select c.need_id, c.donor_name, c.anonymous, c.amount, c.created_at,
           row_number() over (partition by c.need_id order by c.created_at desc, c.id desc) as rn
    from public.contributions c
    join public.needs n on n.id = c.need_id
    where n.verification_status <> 'rejected'
  ) as r
  where r.rn <= least(greatest(coalesce(p_per_need, 3), 1), 10)
  order by r.created_at desc
$$;
