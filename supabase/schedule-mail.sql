-- Run after installing the migrations and deploying the Edge Function.
-- Uses the existing private Workspace cron token; it is never exported to a client.
select cron.schedule('payment-center-mail-every-minute','* * * * *', $job$
 select net.http_post(
  url := 'https://kcsxspifrkuhbdmfahoy.supabase.co/functions/v1/payment-center',
  headers := jsonb_build_object('Content-Type','application/json','x-workspace-sync-token',public.get_workspace_sync_cron_token()),
  body := '{"action":"process_mail"}'::jsonb,timeout_milliseconds := 120000);
$job$);
