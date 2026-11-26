-- ============================================
-- Расписание рассылки push (pg_cron + pg_net)
-- ============================================
-- Выполнять в Supabase → SQL Editor, когда готово:
--   1. Database → Extensions → включены pg_cron и pg_net
--   2. Секреты функции заданы:
--        supabase secrets set PUSH_CRON_SECRET=<секрет> EXPO_ACCESS_TOKEN=<токен>
--   3. Функция задеплоена:
--        supabase functions deploy push-send --no-verify-jwt
--
-- Значение PUSH_CRON_SECRET здесь должно совпадать с секретом функции.

-- 1. Секрет вызова функции в Vault (выполнить один раз)
select vault.create_secret(
  '<PUSH_CRON_SECRET>',
  'push_cron_secret',
  'Секрет вызова Edge Function push-send'
);

-- Если секрет уже создан — обновить значение:
-- select vault.update_secret(
--   (select id from vault.secrets where name = 'push_cron_secret'),
--   '<PUSH_CRON_SECRET>'
-- );

-- 2. Снять старое расписание, если оно было
select cron.unschedule(jobid)
from cron.job
where jobname = 'push-send';

-- 3. Каждые 30 секунд вызывать функцию
--    (pg_cron поддерживает интервалы меньше минуты начиная с 1.5)
select cron.schedule(
  'push-send',
  '30 seconds',
  $$
  select net.http_post(
    url := 'https://isdvjeygkltlyjzuublq.supabase.co/functions/v1/push-send',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'push_cron_secret'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
  $$
);

-- ============================================
-- ПРОВЕРКА
-- ============================================
-- Расписание создано:
-- select jobid, jobname, schedule, active from cron.job where jobname = 'push-send';
--
-- Последние ответы функции (status_code = 200 — успех):
-- select status_code, content, created
-- from net._http_response
-- order by created desc
-- limit 5;
--
-- Очередь:
-- select count(*) filter (where sent_at is null) as pending,
--        count(*) as total
-- from push_queue;
