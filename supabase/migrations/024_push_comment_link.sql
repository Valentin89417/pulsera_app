-- ============================================
-- 024: ссылка на комментарий в push
-- ============================================
-- Раньше push об ответе на комментарий вёл только на статью.
-- Теперь в data есть commentId — клиент прокручивает статью к блоку
-- комментариев и подсвечивает нужный комментарий.
--
-- Функция повторяет push_on_comment() из 023, добавлено только поле
-- commentId в data (id нового комментария).

CREATE OR REPLACE FUNCTION push_on_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_parent_author uuid;
  v_name text;
BEGIN
  -- Корневые комментарии не уведомляем: push только на ответы
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT user_id INTO v_parent_author
  FROM comments
  WHERE id = NEW.parent_id;

  IF v_parent_author IS NULL OR v_parent_author = NEW.user_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = v_parent_author AND coalesce(notif_comments, true)
  ) THEN
    RETURN NEW;
  END IF;

  SELECT coalesce(nullif(display_name, ''), 'Пользователь') INTO v_name
  FROM profiles
  WHERE id = NEW.user_id;

  INSERT INTO push_queue (user_id, type, title, body, data)
  VALUES (
    v_parent_author,
    'comments',
    'Ответ на ваш комментарий',
    coalesce(v_name, 'Пользователь') || ': ' || left(NEW.text, 160),
    jsonb_build_object(
      'screen', 'content',
      'contentId', NEW.content_id,
      'commentId', NEW.id
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS push_on_comment ON comments;
CREATE TRIGGER push_on_comment
  AFTER INSERT ON comments
  FOR EACH ROW EXECUTE FUNCTION push_on_comment();
