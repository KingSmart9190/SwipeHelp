-- SwipeHelp: what donors were shown stays what was checked, and changes reach every window.
--
--   1. A poster can edit their request (title, story, location, deadline) only while it is pending
--      and the Trust Team hasn't ticked any check yet. Once review has started, or the request is
--      verified, it is locked, so the Verified badge always refers to what was checked. A rejected
--      request is changed through resubmit_need(), which sends it back for review.
--   2. Requests are published to Supabase Realtime, so open pages hear about new gifts,
--      decisions and payouts as they happen. Realtime only sends each person the rows they are
--      allowed to read.

-- ─── 1. Lock requests once review starts ───────────────────────────────────────

create function public.guard_need_edits()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Only edits made directly by app users. The review, payout and resubmit functions run as
  -- their owner and are not affected.
  if current_user <> 'authenticated' then
    return new;
  end if;
  if old.verification_status = 'verified' then
    raise exception 'A verified request can''t be changed, so donors know they are giving to what was checked.';
  end if;
  if old.verification_status = 'rejected' then
    raise exception 'Use Fix and resubmit to change a request that wasn''t approved.';
  end if;
  if old.identity_checked or old.document_checked or old.payee_checked then
    raise exception 'The Trust Team has started checking this request, so it can''t be changed now.';
  end if;
  if new.deadline is distinct from old.deadline and new.deadline is not null
     and (new.deadline < current_date or new.deadline > current_date + 730) then
    raise exception 'Choose a deadline between today and two years from now, or leave it empty.';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_need_edits() from public, anon, authenticated;

create trigger before_need_edit
  before update of title, story, story_more, location, deadline on public.needs
  for each row execute function public.guard_need_edits();

-- ─── 2. Live updates ───────────────────────────────────────────────────────────

-- Supabase creates this publication; elsewhere (local tests) there is nothing to do
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'needs') then
    alter publication supabase_realtime add table public.needs;
  end if;
end;
$$;
