-- =============================================================================
-- Pre-portfolio hardening — guarantees the 2026-12-07 whole-project review
-- found missing at the database level.
--
-- 1. profiles.completion_tracked_at — `profile_completed` must fire exactly
--    once per user (profile spec). `is_complete` flips back and forth as fields
--    are cleared and refilled, so it cannot gate the event; this column is set
--    once, the first time the event fires, and never cleared. Backfilled for
--    profiles already complete, whose event has already fired.
--
-- 2. jobs.research_started_at — a per-job lock for the company research agent.
--    The route claims it with a conditional UPDATE (null or older than the
--    route's maxDuration) and clears it when the run ends. Without it, two tabs
--    researching one job ran two billed browser sessions and the last save won.
--
-- 3. ai_usage retention — rows only matter inside the longest rate window
--    (24h). An AFTER INSERT trigger drops the inserting user's rows older than
--    7 days, so the table stays bounded without a scheduler. SECURITY DEFINER
--    because users have no DELETE policy on ai_usage (deliberately: they must
--    not be able to reset their own quota).
--
-- 4. Same-owner foreign keys — FK checks ignore RLS, so a user could insert a
--    jobs / agent_logs row pointing at ANOTHER user's run or job (and learn
--    whether that uuid exists from FK success vs failure). The insert/update
--    policies now also require referenced rows to be the caller's own.
--
-- 5. Storage path prefix — InsForge's own storage.objects policies grant by
--    `uploaded_by` only, so a user could pre-claim `resumes/<other-user>/…`
--    and block that user's uploads. A RESTRICTIVE policy (ANDed with the
--    platform's permissive ones, which are left untouched) pins every object in
--    the `resumes` bucket to the caller's own `{userId}/` prefix.
--
--    For a rebuild, the platform-managed permissive policies live at the time
--    of writing are, for role `authenticated` on storage.objects:
--      select: uploaded_by = auth.jwt()->>'sub' or bucket is public
--      insert/update/delete: uploaded_by = auth.jwt()->>'sub'
--
-- Re-runnable: every step is guarded or a no-op the second time.
-- =============================================================================

-- 1 ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists completion_tracked_at timestamptz;

update public.profiles
   set completion_tracked_at = coalesce(updated_at, now())
 where is_complete and completion_tracked_at is null;

-- 2 ---------------------------------------------------------------------------
alter table public.jobs
  add column if not exists research_started_at timestamptz;

-- 3 ---------------------------------------------------------------------------
create or replace function public.prune_ai_usage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.ai_usage
   where user_id = new.user_id
     and created_at < now() - interval '7 days';
  return null;
end;
$$;

revoke all on function public.prune_ai_usage() from public;

drop trigger if exists ai_usage_prune on public.ai_usage;
create trigger ai_usage_prune
  after insert on public.ai_usage
  for each row execute function public.prune_ai_usage();

-- 4 ---------------------------------------------------------------------------
drop policy if exists jobs_insert_own on public.jobs;
create policy jobs_insert_own on public.jobs
  for insert with check (
    user_id = auth.uid()
    and (run_id is null or exists (
      select 1 from public.agent_runs r
       where r.id = run_id and r.user_id = auth.uid()))
  );

drop policy if exists jobs_update_own on public.jobs;
create policy jobs_update_own on public.jobs
  for update using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (run_id is null or exists (
      select 1 from public.agent_runs r
       where r.id = run_id and r.user_id = auth.uid()))
  );

drop policy if exists agent_logs_insert_own on public.agent_logs;
create policy agent_logs_insert_own on public.agent_logs
  for insert with check (
    user_id = auth.uid()
    and (run_id is null or exists (
      select 1 from public.agent_runs r
       where r.id = run_id and r.user_id = auth.uid()))
    and (job_id is null or exists (
      select 1 from public.jobs j
       where j.id = job_id and j.user_id = auth.uid()))
  );

drop policy if exists agent_logs_update_own on public.agent_logs;
create policy agent_logs_update_own on public.agent_logs
  for update using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (run_id is null or exists (
      select 1 from public.agent_runs r
       where r.id = run_id and r.user_id = auth.uid()))
    and (job_id is null or exists (
      select 1 from public.jobs j
       where j.id = job_id and j.user_id = auth.uid()))
  );

-- 5 ---------------------------------------------------------------------------
drop policy if exists resumes_own_prefix on storage.objects;
create policy resumes_own_prefix on storage.objects
  as restrictive
  for all to authenticated
  using (bucket <> 'resumes' or split_part(key, '/', 1) = (select auth.jwt() ->> 'sub'))
  with check (bucket <> 'resumes' or split_part(key, '/', 1) = (select auth.jwt() ->> 'sub'));
