-- Users can delete their own synced browser history even after disabling sync.
-- Read and insert remain gated by browser_preferences.history_sync_enabled.

drop policy if exists "Users delete their synced NEXO history" on public.browser_history;

create policy "Users delete their synced NEXO history"
  on public.browser_history for delete to authenticated
  using ((select auth.uid()) = user_id);