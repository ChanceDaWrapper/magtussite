-- The EA sync's timer: starts the GitHub "EA sync" workflow every two hours, from the database.
--
-- Why: GitHub's own schedule (the cron line in .github/workflows/ea-sync.yml) is "best effort". On this repo it fired
-- once in 33 hours, so games sat unpublished until someone pressed Run workflow. Supabase runs pg_cron on time, and
-- pg_net lets it make the same "Run workflow" request the Admin page's import button makes.
--
-- The two hours are counted from the Discord bot's 24 hour mark, so the mark always lands on a run. `/advance` pulls
-- as it sets up a week and passes the new week's mark (on the hour, 24 hours after the advance, rounded up) as the
-- hold_until input; each run saves it here through public.ea_timer_note (called by live_log.note_pull). Advance at
-- 7:13 pm and the mark is 8 pm the next day, so the timer runs at 10 pm, midnight, 2 am... 6 pm, and again at 10 pm
-- after the mark, every two hours until the next advance moves it. It skips two runs:
--   * the one at the advance's own hour (8 pm that night): /advance just pulled;
--   * the one at the mark itself: the bot pulls then, before fair simming unscheduled games.
-- Until a mark has been saved, it runs at the top of every even hour (UTC).
--
-- Setup (Supabase -> SQL Editor), once:
--   1. Put the GitHub token in the vault. It's the same kind of token as Vercel's GITHUB_DISPATCH_TOKEN: fine-grained,
--      repository ChanceDaWrapper/magtussite only, permission "Actions: Read and write". Type it yourself in the SQL
--      editor; it's stored encrypted and never leaves the database:
--          select vault.create_secret('github_pat_...', 'github_dispatch_token');
--      (to replace it later:  select vault.update_secret((select id from vault.secrets where name = 'github_dispatch_token'), 'github_pat_...'); )
--   2. Run this whole file. Running it again is safe.
--
-- Each tick that starts a run checks how GitHub answered the previous one, and writes a line to the Admin page's
-- Activity log if it was refused (expired token, wrong permission...). A healthy timer stays quiet; the sync logs its
-- own runs.
--
-- To stop it:  select cron.unschedule('ea-sync-timer');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- the last request sent, so the next tick can see GitHub's answer (pg_net is asynchronous); and the Discord bot's next
-- 24 hour mark
create table if not exists public.ea_timer (
  id int primary key default 1 check (id = 1),
  request_id bigint,
  sent_at timestamptz
);
alter table public.ea_timer add column if not exists hold_until timestamptz;
alter table public.ea_timer enable row level security;     -- no policies: nobody reads it through the API
revoke all on public.ea_timer from anon, authenticated;

-- Called by each EA sync run as it starts (live_log.note_pull, with the secret key). p_hold_until is the bot's 24 hour
-- mark in unix seconds: null keeps the one already saved, 0 or less clears it (back to even UTC hours).
create or replace function public.ea_timer_note(p_hold_until bigint default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ea_timer (id, hold_until)
  values (1, case when p_hold_until > 0 then to_timestamp(p_hold_until) end)
  on conflict (id) do update set
    hold_until = case when p_hold_until is null then public.ea_timer.hold_until
                      when p_hold_until > 0 then to_timestamp(p_hold_until) end;
end $$;

revoke execute on function public.ea_timer_note(bigint) from public, anon, authenticated;
grant execute on function public.ea_timer_note(bigint) to service_role;

create or replace function public._ea_timer_tick() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  tok text;
  prev public.ea_timer;
  res record;
  rid bigint;
  h int;
begin
  select * into prev from public.ea_timer where id = 1;

  -- 1. is this hour a run? Hours from the bot's 24 hour mark (negative before it): even ones run, except the
  --    advance's hour (-24, /advance just pulled) and the mark itself (0, the bot pulls)
  if prev.hold_until is null then
    h := extract(hour from now() at time zone 'utc')::int;
  else
    h := round(extract(epoch from date_trunc('hour', now()) - date_trunc('hour', prev.hold_until)) / 3600)::int;
    if h in (0, -24) then
      return;
    end if;
  end if;
  if h % 2 <> 0 then
    return;
  end if;

  -- 2. how did GitHub answer last time? (204 = workflow started)
  if prev.request_id is not null then
    select status_code, content, error_msg into res from net._http_response where id = prev.request_id;
    if found and coalesce(res.status_code, 0) <> 204 then
      perform public._log2('ea', 'Timer couldn’t start the EA sync',
        jsonb_build_object('sent', prev.sent_at, 'github_status', res.status_code, 'answer', left(coalesce(res.content, res.error_msg, ''), 500),
                           'fix', 'Check the github_dispatch_token in the Supabase vault (see supabase/ea_timer.sql)'),
        'error', 'Timer');
    end if;
  end if;

  -- 3. press "Run workflow"
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_dispatch_token';
  if tok is null then
    perform public._log2('ea', 'Timer couldn’t start the EA sync: no GitHub token in the vault',
      jsonb_build_object('fix', 'See the top of supabase/ea_timer.sql'), 'error', 'Timer');
    return;
  end if;
  rid := net.http_post(
    url := 'https://api.github.com/repos/ChanceDaWrapper/magtussite/actions/workflows/ea-sync.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || tok,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'magtus-ea-timer'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('requested_by', 'the timer')),
    timeout_milliseconds := 20000);
  insert into public.ea_timer (id, request_id, sent_at) values (1, rid, now())
  on conflict (id) do update set request_id = excluded.request_id, sent_at = excluded.sent_at;
end $$;

revoke execute on function public._ea_timer_tick() from public, anon, authenticated;

-- at the top of every hour; the tick decides which hours run (above)
do $$
begin
  if exists (select 1 from cron.job where jobname = 'ea-sync-timer') then
    perform cron.unschedule('ea-sync-timer');
  end if;
  perform cron.schedule('ea-sync-timer', '0 * * * *', 'select public._ea_timer_tick()');
end $$;

-- Check it:   select * from cron.job_run_details order by start_time desc limit 5;
--             select * from public.ea_timer;
-- Run once now (to test the token):   select public._ea_timer_tick();
