-- The EA sync's timer: starts the GitHub "EA sync" workflow every two hours, from the database.
--
-- Why: GitHub's own schedule (the cron line in .github/workflows/ea-sync.yml) is "best effort". On this repo it fired
-- once in 33 hours, so games sat unpublished until someone pressed Run workflow. Supabase runs pg_cron on time, and
-- pg_net lets it make the same "Run workflow" request the Admin page's import button makes.
--
-- The Discord bot pulls at each week's 24 hour mark (scheduling closes, unscheduled games are fair simmed). It passes
-- that time to every run it starts (the hold_until input; each run saves it here through public.ea_timer_note, called
-- by live_log.note_pull), and the timer skips its one run in the two hours before the mark, so the bot's pull isn't
-- doubled up by a timer run shortly before it. Every other run stays on the two-hour schedule.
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

-- Called by each EA sync run as it starts (live_log.note_pull, with the secret key). p_hold_until is the bot's next
-- 24 hour mark in unix seconds: null keeps the one already saved, 0 or less clears it.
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
begin
  select * into prev from public.ea_timer where id = 1;

  -- 1. skip the run in the two hours before the bot's 24 hour mark: the bot pulls then
  if prev.hold_until is not null and now() >= prev.hold_until - interval '2 hours' and now() < prev.hold_until then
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

-- every two hours, at 17 past (UTC), the same slots GitHub's schedule was meant to use
do $$
begin
  if exists (select 1 from cron.job where jobname = 'ea-sync-timer') then
    perform cron.unschedule('ea-sync-timer');
  end if;
  perform cron.schedule('ea-sync-timer', '17 */2 * * *', 'select public._ea_timer_tick()');
end $$;

-- Check it:   select * from cron.job_run_details order by start_time desc limit 5;
--             select * from public.ea_timer;
-- Run once now (to test the token):   select public._ea_timer_tick();
