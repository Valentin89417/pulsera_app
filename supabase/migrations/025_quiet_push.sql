-- ============================================
-- 025: push о новом «Тихом вопросе» + тумблер
-- ============================================
-- Раньше о новом вопросе узнавали, только открыв ленту. Теперь триггер
-- ставит push всем пользователям, кроме автора; тап ведёт на карточку
-- вопроса. Отключить рассылку можно галочкой в настройках уведомлений.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS notif_quiet boolean DEFAULT true;

-- В очереди появляется новый тип событий
ALTER TABLE push_queue DROP CONSTRAINT IF EXISTS push_queue_type_check;
ALTER TABLE push_queue
  ADD CONSTRAINT push_queue_type_check
  CHECK (type IN ('chat', 'community', 'articles', 'comments', 'quiet'));

CREATE OR REPLACE FUNCTION push_on_quiet_question()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Скрытые вопросы в ленте не показываются — и push о них не нужен
  IF NEW.is_hidden THEN
    RETURN NEW;
  END IF;

  INSERT INTO push_queue (user_id, type, title, body, data)
  SELECT
    p.id,
    'quiet',
    'Тихий вопрос',
    left(NEW.question, 160),
    jsonb_build_object('screen', 'quiet-question', 'questionId', NEW.id)
  FROM profiles p
  WHERE p.id <> NEW.user_id
    AND coalesce(p.notif_quiet, true);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS push_on_quiet_question ON quiet_questions;
CREATE TRIGGER push_on_quiet_question
  AFTER INSERT ON quiet_questions
  FOR EACH ROW EXECUTE FUNCTION push_on_quiet_question();

COMMENT ON FUNCTION push_on_quiet_question() IS
  'Push всем пользователям о новом «Тихом вопросе» (кроме автора и отписавшихся)';
