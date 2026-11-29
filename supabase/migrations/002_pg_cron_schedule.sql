-- YazıPusulası — Kalıcı Zamanlanmış Görev (Supabase pg_cron + pg_net)
-- Render Free (ve benzeri uyku modlu ücretsiz Node.js barındırmaları) kapalıyken bile
-- arka plan değerlendirme kuyruğunun ve son teslim kapatma işlemlerinin kesintisiz çalışması için
-- Supabase PostgreSQL pg_cron + pg_net uzantıları ile Edge Function her dakika tetiklenir.
--
-- Kurulum adımları:
-- 1) Supabase Dashboard > Database > Extensions bölümünden `pg_cron` ve `pg_net` uzantılarını etkinleştirin.
-- 2) Aşağıdaki SQL bloğundaki <PROJECT_REF> ve <CRON_SECRET> değerlerini kendi projenize göre doldurup çalıştırın.

-- CREATE EXTENSION IF NOT EXISTS pg_cron;
-- CREATE EXTENSION IF NOT EXISTS pg_net;

-- SELECT cron.unschedule('yazipusulasi-eval-queue-every-minute')
-- WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'yazipusulasi-eval-queue-every-minute');

-- SELECT cron.schedule(
--   'yazipusulasi-eval-queue-every-minute',
--   '* * * * *',
--   $$
--   SELECT net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/process-evaluation-queue',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer <CRON_SECRET>'
--     ),
--     body := jsonb_build_object('source', 'pg_cron', 'triggeredAt', now())
--   );
--   $$
-- );
