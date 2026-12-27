-- =====================================================================================================
-- Magtus live data (Supabase / Postgres)
--
-- Run this whole file once in Supabase: SQL Editor -> New query -> paste -> Run. It is safe to run again
-- (everything is "create or replace" / "if not exists"), so later versions of this file are applied the
-- same way.
--
-- What lives here: only things that change live or belong to one person. Weekly league data (standings,
-- stats, rosters) still comes from GitHub as static files.
--
--   members       one row per person who has signed in with Discord: their team and what they may do
--   watchlist     each member's starred players (private to them)
--   drafts        one row per draft class: is it live, the pick order, the clock
--   draft_picks   the picks entered so far
--   team_links    Discord account -> team, so an owner lands on their team the first time they sign in
--   activity      who changed what, and everything the EA sync did, for the Admin page
--   pick_ledger   who holds every draft pick: one row, which the website and the Discord bot both read and write
--
-- THE SECURITY MODEL, in one paragraph: every table has row level security on, and no table can be written
-- by a browser directly (except a member's own watchlist). Every change goes through one of the functions
-- below, and each function checks the caller's permissions first. Hiding a button on the website is only
-- for looks; these checks are what actually stop someone.
--
-- PERMISSIONS: a member's role is 'admin' (may do everything) or 'member' with a list of extra permissions.
-- The permission names are just text, so a new one needs no change here: add it to PERMS in
-- app/src/lib/live/types.ts and check it with has_perm('its.name') in a function. Today's:
--   draft.run        enter picks, run the clock, fix a pick, move a traded pick
--   draft.manage     set up, activate, complete, reset a draft
--   members.manage   change a member's team, through the Discord bot (only admins change roles and permissions)
--   picks.manage     import or move draft picks (pick_ledger_full and pick_ledger_save check it)
--   ea.import        start an EA import from the Admin page
-- =====================================================================================================

-- ---------- tables ----------
create table if not exists public.members (
  id          uuid primary key references auth.users on delete cascade,
  discord_id  text,                                  -- always the Discord sign-in record's id (auth.identities), set by sync_me() on every sign-in; never user_metadata
  username    text not null default 'member',
  avatar_url  text,
  team        text,                                  -- the team's name as the site spells it ("Broncos"), or null
  role        text not null default 'member' check (role in ('member', 'admin')),
  perms       text[] not null default '{}',
  created_at  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);

create table if not exists public.watchlist (
  user_id     uuid not null references auth.users on delete cascade,
  item        text not null,                         -- "<draft key>:<prospect id>", e.g. "m27-2029:P012"
  created_at  timestamptz not null default now(),
  primary key (user_id, item)
);

create table if not exists public.drafts (
  key               text primary key,                -- "<madden tag>-<class year>", e.g. "m27-2029"
  status            text not null default 'scouting' check (status in ('scouting', 'live', 'complete')),
  slots             jsonb not null default '[]',     -- the pick order: [{"slot":1,"round":1,"team":"Cardinals"}, ...]
  clock_by_round    int[] not null default '{60,60,45,45,45,30,30}',   -- seconds per pick, by round
  clock_started_at  timestamptz,                     -- when the current pick's clock started (null: not started)
  clock_seconds     int not null default 60,         -- how long that clock runs
  clock_left        numeric,                         -- seconds left while paused; null while running
  updated_at        timestamptz not null default now()
);

create table if not exists public.draft_picks (
  draft_key   text not null references public.drafts (key) on delete cascade,
  slot        int not null,
  round       int not null,
  team        text not null,
  prospect    text not null,                         -- the prospect's id in the class file ("P012")
  entered_by  uuid references auth.users on delete set null,
  at          timestamptz not null default now(),
  primary key (draft_key, slot),
  unique (draft_key, prospect)                       -- nobody is drafted twice
);

create table if not exists public.activity (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  actor_name  text,
  area        text not null,                         -- 'draft' | 'members' | 'ea'
  what        text not null
);
alter table public.activity add column if not exists level   text not null default 'info';   -- info | warn | error
alter table public.activity add column if not exists source  text not null default 'site';   -- site | sync | database
alter table public.activity add column if not exists details jsonb;                           -- shown under the line
create index if not exists activity_at on public.activity (at desc);

-- Discord account -> team: the website's copy of the Discord bot's record of who runs each team (its team_stint
-- documents, the one record). The bot writes it with the secret key after every change ("bot" rows) and puts it
-- right every 5 minutes; signing in reads it (_apply_link). "admin" and "league file" rows are from before: the
-- Admin page's old link box and Side Scripts/Data/discord_ids.csv, which the EA sync no longer sends.
create table if not exists public.team_links (
  discord_id  text primary key,
  team        text not null,
  owner_name  text,
  source      text not null default 'admin' check (source in ('admin', 'league file', 'bot')),
  updated_at  timestamptz not null default now()
);
-- (a table made before the bot kept it allows only 'admin' and 'league file': widen its check)
alter table public.team_links drop constraint if exists team_links_source_check;
alter table public.team_links add constraint team_links_source_check check (source in ('admin', 'league file', 'bot'));

-- The commissioner's calls on the Dev Watch projections (devtrait/site.py reads these with the secret key at every
-- EA sync). One row per player per season: season is EA's season index (league.json "idx"), player_id is that
-- season's rosterId. pin = hold him at `tier` (0 Normal .. 3 X-Factor), hold = keep his current trait, release =
-- take him out of a hold (rookie, CPU team, injured, too few games) and grade him like anyone else.
create table if not exists public.dev_overrides (
  season      int    not null,
  player_id   bigint not null,
  mode        text   not null check (mode in ('pin', 'hold', 'release')),
  tier        int    check (tier between 0 and 3),
  note        text,
  updated_by  uuid references auth.users on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (season, player_id),
  constraint dev_overrides_tier_iff_pin check ((mode = 'pin') = (tier is not null))
);

-- The commissioner's per-position tier targets for the Dev Watch projections: { "xfactor": {"QB": 4, ...}, "superstar": {...} }.
-- One row per season (EA season index). No row = the engine's own defaults.
create table if not exists public.dev_targets (
  season      int primary key,
  targets     jsonb not null,
  updated_by  uuid references auth.users on delete set null,
  updated_at  timestamptz not null default now()
);

-- Who holds every draft pick: one row, the one record. The website changes it with pick_ledger_save (below), the
-- Discord bot with the secret key when a trade is approved (the bot's picks.py, which also describes `data`). `version`
-- goes up by one on every save, and a save says which version it read, so two at once can't undo each other. No row:
-- the picks haven't been imported yet. `data` has Discord ids in the picks' histories, so nobody reads the table
-- itself: everyone gets pick_ledger_view.
create table if not exists public.pick_ledger (
  id          text primary key default 'current' check (id = 'current'),
  version     int not null check (version > 0),
  data        jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at  timestamptz not null default now()
);

-- ---------- permission check (used by every rule and function below) ----------
create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = auth.uid() and (m.role = 'admin' or p = any (m.perms)));
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = auth.uid() and m.role = 'admin');
$$;

-- internal: write one line to the activity log (not callable from a browser; see the revoke at the bottom)
create or replace function public._log(p_area text, p_what text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into activity (actor, actor_name, area, what)
  values (auth.uid(), (select username from members where id = auth.uid()), p_area, p_what);
end $$;

-- the same, with details (shown under the line on the Admin page), a level and a name when nobody is signed in
create or replace function public._log2(p_area text, p_what text, p_details jsonb, p_level text default 'info', p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into activity (actor, actor_name, area, what, details, level, source)
  values (auth.uid(), coalesce(p_name, (select username from members where id = auth.uid())), p_area, p_what, p_details, p_level,
          case when auth.uid() is null then 'database' else 'site' end);
end $$;

-- internal: give a member the team their Discord account is linked to (if they have none yet). Returns the team.
create or replace function public._apply_link(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare m members; t text;
begin
  select * into m from members where id = p_id;
  if not found or m.team is not null or m.discord_id is null then return null; end if;
  select team into t from team_links where discord_id = m.discord_id;
  if t is null then return null; end if;
  update members set team = t where id = p_id;
  perform _log2('members', format('%s was linked to the %s (their Discord account is on file)', m.username, t),
                jsonb_build_object('discord id', m.discord_id, 'team', t), 'info', m.username);
  return t;
end $$;

-- ---------- members ----------
-- One member per Discord account. A member's Discord id decides whose wallet they see and which team they are
-- given, so it must never be a value the member can type. (If this line is skipped, it is because two members
-- already share an id: see the notice it prints.)
do $$
declare dups int;
begin
  select count(*) into dups
    from (select discord_id from public.members where discord_id is not null group by discord_id having count(*) > 1) d;
  if dups > 0 then
    raise notice 'members_discord_id_key was NOT created: % Discord id(s) are on more than one member. Find them with: select discord_id, count(*), array_agg(username) from public.members where discord_id is not null group by discord_id having count(*) > 1; Clear the wrong ones (update public.members set discord_id = null where id = ''...''), then run this file again.', dups;
  else
    create unique index if not exists members_discord_id_key on public.members (discord_id) where discord_id is not null;
  end if;
end $$;

-- A new sign-in gets a members row. The very first person to sign in becomes the admin (that should be you:
-- sign in before sharing the site), everyone after is a plain member until an admin changes that.
--
-- The Discord id is left empty here on purpose. It must come from auth.identities (the sign-in record Supabase
-- writes itself; a member cannot edit it), never from raw_user_meta_data (a member can change that with
-- auth.updateUser). Supabase inserts the identity row AFTER the auth.users row, in the same transaction, so it
-- is not there yet when this trigger runs. sync_me() fills the id in from the identity right after sign-in
-- (the site calls it every time) and then gives the member the team their Discord account is linked to. Setting
-- it here whenever the identity happens to be visible would add nothing, and a clash with the unique index
-- would make this trigger fail and block the sign-up itself. The name and avatar are still looked up on the
-- identity first (display only), with the sign-in metadata as the fallback.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
        idata jsonb; dname text; davatar text;
begin
  select i.identity_data into idata
    from auth.identities i where i.user_id = new.id and i.provider = 'discord'
    order by i.created_at limit 1;
  dname := coalesce(nullif(idata -> 'custom_claims' ->> 'global_name', ''), nullif(idata ->> 'full_name', ''),
                    nullif(idata ->> 'name', ''), nullif(idata ->> 'user_name', ''),
                    nullif(meta -> 'custom_claims' ->> 'global_name', ''), nullif(meta ->> 'full_name', ''),
                    nullif(meta ->> 'name', ''), nullif(meta ->> 'user_name', ''));
  davatar := coalesce(nullif(idata ->> 'avatar_url', ''), nullif(meta ->> 'avatar_url', ''));
  insert into members (id, discord_id, username, avatar_url, role)
  values (new.id, null, coalesce(dname, 'member'), davatar,
          case when exists (select 1 from members where role = 'admin') then 'member' else 'admin' end)
  on conflict (id) do nothing;
  perform _log2('members', format('%s joined the site', coalesce(dname, 'Someone')),
                jsonb_build_object('role', (select role from members where id = new.id)), 'info', dname);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Called by the site after each sign-in: refresh my name and avatar from Discord, set my Discord id from the
-- sign-in record, and return my row.
--
-- The Discord id is read from auth.identities (provider 'discord'), which a member cannot edit, and that record
-- always wins: Supabase links a Discord account to at most one sign-in, so it is the one id that can be trusted.
-- The id on file is overwritten with it every time (and emptied if the sign-in has no Discord identity), so a
-- wrong id left by an older version of this function, which trusted the editable sign-in metadata
-- (auth.jwt() -> 'user_metadata'), is corrected the next time its owner or its real owner signs in. That
-- metadata is used for the display name and avatar only, and only when the identity has none. If the identity's
-- id is on file for ANOTHER member, that row is the wrong one: its id is emptied first (so the unique index
-- cannot fail the sign-in) and a warning goes to the Activity log. A corrected id is logged as a warning too.
-- Both are written at most once a day per case, so repeated calls cannot flood the log. Nobody's team is
-- changed here: the log text says an admin should check it (Admin -> Members).
create or replace function public.sync_me() returns public.members
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
        meta jsonb := coalesce(auth.jwt() -> 'user_metadata', '{}'::jsonb);
        idata jsonb; did text; dname text; davatar text;
        old_did text; cleared text; warn_what text;
        me members;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select nullif(coalesce(i.provider_id, i.identity_data ->> 'provider_id', i.identity_data ->> 'sub'), ''), i.identity_data
    into did, idata
    from auth.identities i where i.user_id = uid and i.provider = 'discord'
    order by i.created_at limit 1;
  dname := coalesce(nullif(idata -> 'custom_claims' ->> 'global_name', ''), nullif(idata ->> 'full_name', ''),
                    nullif(idata ->> 'name', ''), nullif(idata ->> 'user_name', ''),
                    nullif(meta -> 'custom_claims' ->> 'global_name', ''), nullif(meta ->> 'full_name', ''),
                    nullif(meta ->> 'name', ''), nullif(meta ->> 'user_name', ''));
  davatar := coalesce(nullif(idata ->> 'avatar_url', ''), nullif(meta ->> 'avatar_url', ''));
  select m.discord_id into old_did from members m where m.id = uid;
  if did is not null then
    select string_agg(m.username, ', ' order by m.username) into cleared
      from members m where m.discord_id = did and m.id <> uid;
    if cleared is not null then
      update members set discord_id = null where discord_id = did and id <> uid;
    end if;
  end if;
  insert into members (id, discord_id, username, avatar_url, role)
  values (uid, did, coalesce(dname, 'member'), davatar,
          case when exists (select 1 from members where role = 'admin') then 'member' else 'admin' end)
  on conflict (id) do update
    set username = excluded.username, avatar_url = excluded.avatar_url,
        discord_id = excluded.discord_id, last_seen = now()
  returning * into me;
  if cleared is not null then
    warn_what := format('%s signed in as Discord account %s, which was on file for %s. It was removed from %s. An admin should check the team of both.',
                        me.username, did, cleared, cleared);
    if not exists (select 1 from activity a where a.actor = uid and a.level = 'warn' and a.what = warn_what
                   and a.at > now() - interval '1 day') then
      perform _log2('members', warn_what, jsonb_build_object('discord id from sign-in', did, 'removed from', cleared),
                    'warn', me.username);
    end if;
  end if;
  if old_did is not null and old_did is distinct from did then
    warn_what := format('%s: the Discord id on file (%s) didn''t match the sign-in (%s); it was corrected. An admin should check their team.',
                        me.username, old_did, coalesce(did, 'none'));
    if not exists (select 1 from activity a where a.actor = uid and a.level = 'warn' and a.what = warn_what
                   and a.at > now() - interval '1 day') then
      perform _log2('members', warn_what, jsonb_build_object('discord id on file', old_did, 'discord id from sign-in', did),
                    'warn', me.username);
    end if;
  end if;
  if me.team is null and _apply_link(me.id) is not null then
    select * into me from members where id = me.id;
  end if;
  return me;
end $$;

-- Change a member's role or permissions: only an admin may; the last admin can't be demoted (the site would be
-- locked out of its own Admin page). p_team is IGNORED: who runs a team is the Discord bot's record, changed on the
-- Admin page's "Every team" board (a request the bot carries out, for a Discord admin) or with /team assign, and the
-- bot writes members.team itself with the secret key. (The parameter stays so older pages don't break.)
create or replace function public.member_update(p_id uuid, p_team text, p_role text, p_perms text[]) returns public.members
language plpgsql security definer set search_path = public as $$
declare old members; new_row members;
begin
  if not has_perm('members.manage') then raise exception 'You are not allowed to manage members'; end if;
  select * into old from members where id = p_id for update;
  if not found then raise exception 'No such member'; end if;
  if (p_role is distinct from old.role or p_perms is distinct from old.perms) and not is_admin() then
    raise exception 'Only an admin can change roles and permissions';
  end if;
  if p_role not in ('member', 'admin') then raise exception 'Unknown role %', p_role; end if;
  if old.role = 'admin' and p_role <> 'admin' and (select count(*) from members where role = 'admin') <= 1 then
    raise exception 'This is the only admin. Make someone else an admin first.';
  end if;
  update members set role = p_role, perms = coalesce(p_perms, '{}') where id = p_id
  returning * into new_row;
  perform _log2('members', format('%s: team %s, role %s, permissions %s', new_row.username,
                                 coalesce(new_row.team, 'none'), new_row.role,
                                 case when cardinality(new_row.perms) = 0 then 'none' else array_to_string(new_row.perms, ', ') end),
                jsonb_build_object('before', jsonb_build_object('team', old.team, 'role', old.role, 'permissions', old.perms),
                                   'after', jsonb_build_object('team', new_row.team, 'role', new_row.role, 'permissions', new_row.perms)));
  return new_row;
end $$;

-- ---------- the draft ----------
create or replace function public.server_now() returns timestamptz language sql stable as $$ select now() $$;

-- Create the draft row for a class, or replace its order and clocks. Refused once picks are in (use
-- draft_trade to move single picks, or draft_reset to start over).
create or replace function public.draft_setup(p_key text, p_slots jsonb, p_by_round int[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('draft.manage') then raise exception 'You are not allowed to set up a draft'; end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) = 0 then raise exception 'The pick order is empty'; end if;
  if exists (select 1 from draft_picks where draft_key = p_key) then
    raise exception 'Picks are already in. Reset the draft first, or move single picks instead.';
  end if;
  insert into drafts (key, slots, clock_by_round) values (p_key, p_slots, coalesce(p_by_round, '{60,60,45,45,45,30,30}'))
  on conflict (key) do update set slots = excluded.slots, clock_by_round = excluded.clock_by_round, updated_at = now();
  perform _log('draft', format('%s: set up with %s picks', p_key, jsonb_array_length(p_slots)));
end $$;

-- scouting -> live -> complete (and back). Going live starts the first clock.
create or replace function public.draft_status(p_key text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare d drafts;
begin
  if not has_perm('draft.manage') then raise exception 'You are not allowed to change the draft''s status'; end if;
  if p_status not in ('scouting', 'live', 'complete') then raise exception 'Unknown status %', p_status; end if;
  select * into d from drafts where key = p_key for update;
  if not found then raise exception 'Set the draft up first'; end if;
  update drafts set status = p_status, updated_at = now(),
    clock_started_at = case when p_status = 'live' and d.status <> 'live' then now() else clock_started_at end,
    clock_left = case when p_status = 'live' and d.status <> 'live' then null else clock_left end
  where key = p_key;
  perform _log('draft', format('%s: status %s -> %s', p_key, d.status, p_status));
end $$;

-- The clock. p_action: 'start' (restart for the current pick), 'pause', 'resume', 'add' (p_seconds more).
create or replace function public.draft_clock(p_key text, p_action text, p_seconds int default 15) returns void
language plpgsql security definer set search_path = public as $$
declare d drafts; n int; r int; left_now numeric;
begin
  if not has_perm('draft.run') then raise exception 'You are not allowed to run the clock'; end if;
  select * into d from drafts where key = p_key for update;
  if not found then raise exception 'No such draft'; end if;
  left_now := coalesce(d.clock_left, greatest(0, d.clock_seconds - extract(epoch from now() - coalesce(d.clock_started_at, now()))));
  if p_action = 'start' then
    select count(*) into n from draft_picks where draft_key = p_key;
    r := coalesce((select (e ->> 'round')::int from jsonb_array_elements(d.slots) e where (e ->> 'slot')::int = n + 1), 1);
    update drafts set clock_started_at = now(), clock_left = null, updated_at = now(),
      clock_seconds = coalesce(d.clock_by_round[least(r, cardinality(d.clock_by_round))], 60) where key = p_key;
  elsif p_action = 'pause' then
    update drafts set clock_left = left_now, updated_at = now() where key = p_key;
  elsif p_action = 'resume' then
    if d.clock_left is null then return; end if;
    update drafts set clock_seconds = ceil(d.clock_left), clock_started_at = now(), clock_left = null, updated_at = now() where key = p_key;
  elsif p_action = 'add' then
    if d.clock_left is not null then
      update drafts set clock_left = d.clock_left + p_seconds, updated_at = now() where key = p_key;
    else
      update drafts set clock_seconds = ceil(left_now) + p_seconds, clock_started_at = now(), updated_at = now() where key = p_key;
    end if;
  else
    raise exception 'Unknown clock action %', p_action;
  end if;
  perform _log('draft', format('%s: clock %s', p_key, p_action));
end $$;

create or replace function public.draft_clock_rounds(p_key text, p_by_round int[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('draft.run') then raise exception 'You are not allowed to change the clock'; end if;
  if p_by_round is null or cardinality(p_by_round) = 0 then raise exception 'Give at least one round''s clock'; end if;
  update drafts set clock_by_round = p_by_round, updated_at = now() where key = p_key;
  perform _log('draft', format('%s: clock by round %s', p_key, array_to_string(p_by_round, ' / ')));
end $$;

-- Enter the next pick. The slot, round and team come from the order, never from the browser. Restarts the
-- clock for the next pick, and marks the draft complete after the last one.
create or replace function public.draft_pick(p_key text, p_prospect text, p_label text default null) returns int
language plpgsql security definer set search_path = public as $$
declare d drafts; n int; s jsonb; nxt jsonb;
begin
  if not has_perm('draft.run') then raise exception 'You are not allowed to enter picks'; end if;
  select * into d from drafts where key = p_key for update;
  if not found then raise exception 'No such draft'; end if;
  if d.status <> 'live' then raise exception 'The draft is not live'; end if;
  select count(*) into n from draft_picks where draft_key = p_key;
  select e into s from jsonb_array_elements(d.slots) e where (e ->> 'slot')::int = n + 1;
  if s is null then raise exception 'Every pick is already in'; end if;
  if exists (select 1 from draft_picks where draft_key = p_key and prospect = p_prospect) then
    raise exception 'That player has already been picked';
  end if;
  insert into draft_picks (draft_key, slot, round, team, prospect, entered_by)
  values (p_key, n + 1, (s ->> 'round')::int, s ->> 'team', p_prospect, auth.uid());
  select e into nxt from jsonb_array_elements(d.slots) e where (e ->> 'slot')::int = n + 2;
  if nxt is null then
    update drafts set status = 'complete', clock_left = null, updated_at = now() where key = p_key;
  else
    update drafts set clock_started_at = now(), clock_left = null, updated_at = now(),
      clock_seconds = coalesce(d.clock_by_round[least((nxt ->> 'round')::int, cardinality(d.clock_by_round))], 60) where key = p_key;
  end if;
  perform _log('draft', format('%s: pick %s, %s take %s', p_key, n + 1, s ->> 'team', coalesce(p_label, p_prospect)));
  return n + 1;
end $$;

-- Take back the latest pick.
create or replace function public.draft_undo(p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare last_slot int;
begin
  if not has_perm('draft.run') then raise exception 'You are not allowed to undo picks'; end if;
  perform 1 from drafts where key = p_key for update;
  select max(slot) into last_slot from draft_picks where draft_key = p_key;
  if last_slot is null then raise exception 'There is no pick to undo'; end if;
  delete from draft_picks where draft_key = p_key and slot = last_slot;
  update drafts set status = case when status = 'complete' then 'live' else status end,
    clock_started_at = now(), clock_left = null, updated_at = now() where key = p_key;
  perform _log('draft', format('%s: undid pick %s', p_key, last_slot));
end $$;

-- Correct an earlier pick (the wrong player was entered).
create or replace function public.draft_fix(p_key text, p_slot int, p_prospect text, p_label text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('draft.run') then raise exception 'You are not allowed to change picks'; end if;
  if exists (select 1 from draft_picks where draft_key = p_key and prospect = p_prospect and slot <> p_slot) then
    raise exception 'That player was picked somewhere else';
  end if;
  update draft_picks set prospect = p_prospect, entered_by = auth.uid(), at = now() where draft_key = p_key and slot = p_slot;
  if not found then raise exception 'Pick % has not been made yet', p_slot; end if;
  update drafts set updated_at = now() where key = p_key;
  perform _log('draft', format('%s: pick %s corrected to %s', p_key, p_slot, coalesce(p_label, p_prospect)));
end $$;

-- A pick changed hands (a trade in Madden): give slot p_slot to p_team.
create or replace function public.draft_trade(p_key text, p_slot int, p_team text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('draft.run') then raise exception 'You are not allowed to move picks'; end if;
  update drafts set updated_at = now(), slots = (
    select jsonb_agg(case when (e ->> 'slot')::int = p_slot then jsonb_set(e, '{team}', to_jsonb(p_team)) else e end
                     order by (e ->> 'slot')::int)
    from jsonb_array_elements(slots) e)
  where key = p_key;
  if not found then raise exception 'No such draft'; end if;
  update draft_picks set team = p_team where draft_key = p_key and slot = p_slot;
  perform _log('draft', format('%s: pick %s now belongs to %s', p_key, p_slot, p_team));
end $$;

-- Wipe every pick and go back to scouting.
create or replace function public.draft_reset(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('draft.manage') then raise exception 'You are not allowed to reset a draft'; end if;
  delete from draft_picks where draft_key = p_key;
  update drafts set status = 'scouting', clock_started_at = null, clock_left = null, updated_at = now() where key = p_key;
  perform _log('draft', format('%s: reset (all picks removed)', p_key));
end $$;

-- ---------- dev trait overrides ----------
-- Set (or change) the commissioner's call on one player. Applies at the next EA sync.
create or replace function public.dev_override_set(p_season int, p_player_id bigint, p_mode text, p_tier int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('devtrait.manage') then raise exception 'You are not allowed to change dev trait overrides'; end if;
  if p_mode not in ('pin', 'hold', 'release') then raise exception 'Unknown mode %', p_mode; end if;
  if p_mode = 'pin' and (p_tier is null or p_tier not between 0 and 3) then raise exception 'A pin needs a tier from 0 (Normal) to 3 (X-Factor)'; end if;
  insert into dev_overrides (season, player_id, mode, tier, note, updated_by)
  values (p_season, p_player_id, p_mode, case when p_mode = 'pin' then p_tier end, nullif(trim(p_note), ''), auth.uid())
  on conflict (season, player_id) do update
    set mode = excluded.mode, tier = excluded.tier, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  perform _log2('devtrait', format('Dev trait %s set for player %s (season %s)%s', p_mode, p_player_id, p_season,
                                   case when p_mode = 'pin' then format(', tier %s', p_tier) else '' end),
                jsonb_build_object('season', p_season, 'player', p_player_id, 'mode', p_mode, 'tier', p_tier, 'note', nullif(trim(p_note), '')));
end $$;

create or replace function public.dev_override_delete(p_season int, p_player_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('devtrait.manage') then raise exception 'You are not allowed to change dev trait overrides'; end if;
  delete from dev_overrides where season = p_season and player_id = p_player_id;
  perform _log2('devtrait', format('Dev trait override removed for player %s (season %s)', p_player_id, p_season), null);
end $$;

-- Set the per-position tier targets for a season. Applies at the next EA sync.
create or replace function public.dev_targets_set(p_season int, p_targets jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t text; g record;
begin
  if not has_perm('devtrait.manage') then raise exception 'You are not allowed to change dev trait targets'; end if;
  if p_targets is null or jsonb_typeof(p_targets) <> 'object' then raise exception 'Targets must be an object'; end if;
  for t in select jsonb_object_keys(p_targets) loop
    if t not in ('xfactor', 'superstar') then raise exception 'Unknown tier %', t; end if;
    if jsonb_typeof(p_targets -> t) <> 'object' then raise exception 'Targets for % must be an object of position group to count', t; end if;
    for g in select key, value from jsonb_each(p_targets -> t) loop
      if jsonb_typeof(g.value) <> 'number' or (g.value #>> '{}') !~ '^[0-9]+$' or (g.value #>> '{}')::int > 60 then
        raise exception 'Target for % % must be a whole number from 0 to 60', t, g.key;
      end if;
    end loop;
  end loop;
  insert into dev_targets (season, targets, updated_by) values (p_season, p_targets, auth.uid())
  on conflict (season) do update set targets = excluded.targets, updated_by = excluded.updated_by, updated_at = now();
  perform _log2('devtrait', format('Dev trait targets set (season %s)', p_season), jsonb_build_object('season', p_season, 'targets', p_targets));
end $$;

create or replace function public.dev_targets_clear(p_season int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('devtrait.manage') then raise exception 'You are not allowed to change dev trait targets'; end if;
  delete from dev_targets where season = p_season;
  perform _log2('devtrait', format('Dev trait targets reset to engine defaults (season %s)', p_season), null);
end $$;

-- ---------- draft picks ----------
-- Who holds each pick, for every page: { years, imported_at, imported_by, version, owners: {"2029-7-Broncos": team},
-- unconfirmed: [keys] }, or null before the first import. Who imported it is only for signed-in members, and nothing
-- else in the ledger (the picks' histories, with Discord ids) is given out here.
create or replace function public.pick_ledger_view() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'years', coalesce(l.data -> 'years', '[]'::jsonb),
    'imported_at', l.data -> 'imported_at',
    'imported_by', case when exists (select 1 from members m where m.id = auth.uid()) then l.data -> 'imported_by' end,
    'version', l.version,
    'owners', (select coalesce(jsonb_object_agg(p.key, p.value -> 'owner'), '{}'::jsonb)
               from jsonb_each(l.data -> 'picks') p where coalesce(p.value ->> 'owner', '') <> ''),
    'unconfirmed', (select coalesce(jsonb_agg(p.key order by p.key), '[]'::jsonb) from jsonb_each(l.data -> 'picks') p
                    where coalesce(p.value ->> 'owner', '') <> '' and p.value -> 'confirmed' is distinct from 'true'::jsonb))
  from pick_ledger l where l.id = 'current';
$$;

-- The whole ledger, to change it: { version, data }, or null before the first import.
create or replace function public.pick_ledger_full() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not has_perm('picks.manage') then
    raise exception 'You are not allowed to change draft picks' using errcode = 'insufficient_privilege';
  end if;
  return (select jsonb_build_object('version', l.version, 'data', l.data) from pick_ledger l where l.id = 'current');
end $$;

-- Save the whole ledger, only if it is still at the version that was read (p_expected; 0: only if there is none yet).
-- Returns { ok: true, version } or, when somebody else saved first, { ok: false, conflict: true, version } with nothing
-- written: read it again and redo the change. p_what is the Activity line, written with the change or not at all. The
-- rules about picks are the website's (app/server/picks.js); this only refuses something that isn't a ledger.
create or replace function public.pick_ledger_save(p_expected int, p_data jsonb, p_what text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if not has_perm('picks.manage') then
    raise exception 'You are not allowed to change draft picks' using errcode = 'insufficient_privilege';
  end if;
  if p_expected is null or p_expected < 0 then raise exception 'Say which version of the pick list you changed'; end if;
  if coalesce(trim(p_what), '') = '' then raise exception 'Say what changed'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data -> 'picks') is distinct from 'object'
     or jsonb_typeof(p_data -> 'years') is distinct from 'array' or jsonb_typeof(p_data -> 'trades') is distinct from 'object'
     or jsonb_typeof(p_data -> 'imported_at') is distinct from 'number' then
    raise exception 'That isn''t a pick list';
  end if;
  if octet_length(p_data::text) > 4000000 then raise exception 'That pick list is too big'; end if;
  if p_data -> 'years' = '[]'::jsonb or p_data -> 'picks' = '{}'::jsonb
     or exists (select 1 from jsonb_array_elements(p_data -> 'years') y where y #>> '{}' !~ '^2[01][0-9]{2}$') then
    raise exception 'That pick list has no picks, or no draft years';
  end if;
  if exists (select 1 from jsonb_each(p_data -> 'picks') p
             where p.key !~ '^[0-9]{4}-[1-7]-.+$' or jsonb_typeof(p.value) <> 'object'
                or jsonb_typeof(p.value -> 'owner') is distinct from 'string' or trim(p.value ->> 'owner') = ''
                or jsonb_typeof(p.value -> 'moves') is distinct from 'array') then
    raise exception 'A pick in that list has no owner, or isn''t a pick';
  end if;

  if p_expected = 0 then
    insert into pick_ledger (id, version, data) values ('current', 1, jsonb_set(p_data, '{version}', '1'))
    on conflict (id) do nothing returning version into n;
  else
    update pick_ledger set version = p_expected + 1, data = jsonb_set(p_data, '{version}', to_jsonb(p_expected + 1)), updated_at = now()
    where id = 'current' and version = p_expected returning version into n;
  end if;
  if n is null then
    return jsonb_build_object('ok', false, 'conflict', true, 'version', (select version from pick_ledger where id = 'current'));
  end if;
  perform _log2('picks', left(p_what, 500), jsonb_build_object('version', n));
  return jsonb_build_object('ok', true, 'version', n);
end $$;

-- ---------- Discord links ----------
-- Retired: the Discord bot keeps team_links now (see the table above). Kept only so an old page gets a clear answer;
-- nobody signed in may call them (the grants below).
create or replace function public.team_link_set(p_discord_id text, p_team text) returns void
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Discord links are kept by the Discord bot now. Change a team on the Admin page''s Every team board, or with /team assign.';
end $$;

create or replace function public.team_link_delete(p_discord_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Discord links are kept by the Discord bot now. Change a team on the Admin page''s Every team board, or with /team unassign.';
end $$;

-- The EA sync sends Side Scripts/Data/discord_ids.csv here every run (with the secret key; not callable from the
-- website). Replaces the "league file" links, never touches links made by hand, gives teams to members who have
-- signed in without one, and logs what changed. Returns a one-line summary.
create or replace function public.sync_league_links(p_links jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare added int; changed int; removed int; linked int := 0; m record;
begin
  create temp table _in on commit drop as
    select distinct on (e ->> 'discord_id') e ->> 'discord_id' as discord_id, e ->> 'team' as team, e ->> 'owner_name' as owner_name
    from jsonb_array_elements(p_links) e where (e ->> 'discord_id') ~ '^[0-9]{15,22}$' and coalesce(e ->> 'team', '') <> '';
  select count(*) into added from _in i where not exists (select 1 from team_links l where l.discord_id = i.discord_id);
  select count(*) into changed from _in i join team_links l using (discord_id) where l.source = 'league file' and l.team <> i.team;
  select count(*) into removed from team_links l where l.source = 'league file' and not exists (select 1 from _in i where i.discord_id = l.discord_id);
  delete from team_links l where l.source = 'league file' and not exists (select 1 from _in i where i.discord_id = l.discord_id);
  insert into team_links (discord_id, team, owner_name, source)
    select discord_id, team, owner_name, 'league file' from _in
  on conflict (discord_id) do update set team = excluded.team, owner_name = excluded.owner_name, updated_at = now()
    where team_links.source = 'league file';
  for m in select id from members where team is null and discord_id in (select discord_id from team_links) loop
    if _apply_link(m.id) is not null then linked := linked + 1; end if;
  end loop;
  if added + changed + removed + linked > 0 then
    perform _log2('members', format('Discord links updated from the league file: %s new, %s changed, %s removed, %s member(s) given their team',
                                    added, changed, removed, linked),
                  jsonb_build_object('links in the file', (select count(*) from _in)), 'info', 'EA sync');
  end if;
  return format('%s links (%s new, %s changed, %s removed), %s member(s) given their team', (select count(*) from _in), added, changed, removed, linked);
end $$;

-- ---------- EA import (the website's server function calls these with the member's own sign-in) ----------
create or replace function public.ea_import_log(p_what text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('ea.import') then raise exception 'You are not allowed to start an EA import'; end if;
  perform _log('ea', p_what);
end $$;

-- ---------- row level security: who may read what (writes go through the functions above) ----------
alter table public.members     enable row level security;
alter table public.watchlist   enable row level security;
alter table public.drafts      enable row level security;
alter table public.draft_picks enable row level security;
alter table public.activity    enable row level security;

drop policy if exists "members: signed-in people can read" on public.members;
create policy "members: signed-in people can read" on public.members for select to authenticated using (true);

drop policy if exists "watchlist: only my own" on public.watchlist;
create policy "watchlist: only my own" on public.watchlist for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "drafts: anyone can read" on public.drafts;
create policy "drafts: anyone can read" on public.drafts for select to anon, authenticated using (true);

-- Picks are public once the draft is live or complete. While it is still "scouting" (not activated yet, or an admin
-- hid the board again) only the people who run the draft can see what has been entered.
drop policy if exists "draft_picks: anyone can read" on public.draft_picks;
drop policy if exists "draft_picks: public once the draft is live" on public.draft_picks;
create policy "draft_picks: public once the draft is live" on public.draft_picks for select to anon, authenticated
  using (exists (select 1 from drafts d where d.key = draft_key and d.status <> 'scouting')
         or has_perm('draft.run') or has_perm('draft.manage'));

alter table public.team_links enable row level security;
drop policy if exists "team_links: people who manage members can read" on public.team_links;
create policy "team_links: people who manage members can read" on public.team_links for select to authenticated
  using (has_perm('members.manage'));

alter table public.dev_overrides enable row level security;
drop policy if exists "dev_overrides: people who manage dev traits can read" on public.dev_overrides;
create policy "dev_overrides: people who manage dev traits can read" on public.dev_overrides for select to authenticated
  using (has_perm('devtrait.manage'));

alter table public.dev_targets enable row level security;
drop policy if exists "dev_targets: people who manage dev traits can read" on public.dev_targets;
create policy "dev_targets: people who manage dev traits can read" on public.dev_targets for select to authenticated
  using (has_perm('devtrait.manage'));

-- no policy: the website only reaches it through the pick_ledger functions
alter table public.pick_ledger enable row level security;

drop policy if exists "activity: people who run things can read" on public.activity;
create policy "activity: people who run things can read" on public.activity for select to authenticated
  using (has_perm('members.manage') or has_perm('draft.run') or has_perm('draft.manage') or has_perm('ea.import'));

-- ---------- grants: what the website's two roles may touch at all ----------
-- Supabase no longer opens new tables to the website automatically, so each is granted here by name. A grant lets
-- a role ask; the row level security above still decides which rows come back. "anon" is a visitor who isn't signed
-- in, "authenticated" is a signed-in member. A table added later needs its own line here.
grant usage on schema public to anon, authenticated, service_role;

revoke all on public.members, public.watchlist, public.drafts, public.draft_picks, public.activity from anon, authenticated;
grant select                         on public.members     to authenticated;
grant select, insert, update, delete on public.watchlist   to authenticated;
grant select                         on public.drafts      to anon, authenticated;
grant select                         on public.draft_picks to anon, authenticated;
grant select                         on public.activity    to authenticated;
revoke all on public.team_links from anon, authenticated;
grant select                         on public.team_links  to authenticated;
grant all                            on public.team_links  to service_role;
revoke all on public.dev_overrides from anon, authenticated;
grant select                         on public.dev_overrides to authenticated;
grant all                            on public.dev_overrides to service_role;
revoke all on public.dev_targets from anon, authenticated;
grant select                         on public.dev_targets to authenticated;
grant all                            on public.dev_targets to service_role;
revoke all on public.pick_ledger from public, anon, authenticated;
grant all                            on public.pick_ledger to service_role;
-- the secret key (server-side only: the Discord bot and the EA sync); the website never uses it
grant all on public.members, public.watchlist, public.drafts, public.draft_picks, public.activity to service_role;

-- functions: the permission checks are also used by the read rules, so visitors need them too; every function that
-- changes something is for signed-in members (and checks their permissions itself)
grant execute on function public.has_perm(text), public.is_admin(), public.server_now() to anon, authenticated;
grant execute on function
  public.sync_me(),
  public.member_update(uuid, text, text, text[]),
  public.draft_setup(text, jsonb, int[]),
  public.draft_status(text, text),
  public.draft_clock(text, text, int),
  public.draft_clock_rounds(text, int[]),
  public.draft_pick(text, text, text),
  public.draft_undo(text),
  public.draft_fix(text, int, text, text),
  public.draft_trade(text, int, text),
  public.draft_reset(text),
  public.ea_import_log(text),
  public.dev_override_set(int, bigint, text, int, text),
  public.dev_override_delete(int, bigint),
  public.dev_targets_set(int, jsonb),
  public.dev_targets_clear(int)
to authenticated;
-- who holds each pick is public; the whole record, and changing it, is for a member who may (each checks that itself)
revoke execute on function public.pick_ledger_view(), public.pick_ledger_full(), public.pick_ledger_save(int, jsonb, text) from public, anon, authenticated;
grant execute on function public.pick_ledger_view() to anon, authenticated;
grant execute on function public.pick_ledger_full(), public.pick_ledger_save(int, jsonb, text) to authenticated;
-- the EA sync only (secret key). The EA sync no longer sends the league file (the bot keeps team_links), but the
-- function stays for a commissioner who runs it by hand.
revoke execute on function public.sync_league_links(jsonb) from public, anon, authenticated;
grant execute on function public.sync_league_links(jsonb) to service_role;
-- retired (the bot keeps team_links): nobody signed in may call these any more
revoke execute on function public.team_link_set(text, text), public.team_link_delete(text) from public, anon, authenticated;
grant execute on function public.team_link_set(text, text), public.team_link_delete(text) to service_role;

-- the log writer is for the functions above only
revoke execute on function public._log(text, text) from public, anon, authenticated;
revoke execute on function public._log2(text, text, jsonb, text, text) from public, anon, authenticated;
revoke execute on function public._apply_link(uuid) from public, anon, authenticated;

-- ---------- live updates: push changes to these tables to every open page ----------
do $$
declare t text;
begin
  foreach t in array array['drafts', 'draft_picks', 'members'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
