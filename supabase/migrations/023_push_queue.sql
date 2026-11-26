-- ============================================
-- 023: Серверная рассылка push через очередь
-- ============================================
-- До этой миграции push отправлял клиент: читал чужие токены из
-- push_tokens и звал Expo Push API. Под RLS «только свои токены» это
-- не работало, а открывать чтение токенов всем авторизованным —
-- нежелательно.
--
-- Теперь схема такая:
--   триггеры БД → push_queue → Edge Function push-send (service_role)
--   → Expo Push API
--
-- Клиент токены чужих устройств не читает вообще: политика из
-- 012_push_tokens.sql остаётся. Сама очередь закрыта полностью —
-- RLS включён, политик нет, доступ только у service_role.

-- ============================================
-- 1. ОЧЕРЕДЬ УВЕДОМЛЕНИЙ
-- ============================================

CREATE TABLE IF NOT EXISTS push_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Совпадает с profiles.notif_<type>
  type text NOT NULL CHECK (type IN ('chat', 'community', 'articles', 'comments')),
  title text NOT NULL,
  body text NOT NULL,
  -- Куда вести по тапу: { screen: 'content' | 'chat' | 'admin-chat' | 'slet-chat', ... }
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- NULL = ещё не отправлено
  sent_at timestamptz
);

-- Выборка неотправленного для конкретного получателя
CREATE INDEX IF NOT EXISTS push_queue_pending_idx
  ON push_queue (user_id, created_at)
  WHERE sent_at IS NULL;

-- Чистка старых записей
CREATE INDEX IF NOT EXISTS push_queue_created_idx ON push_queue (created_at);

ALTER TABLE push_queue ENABLE ROW LEVEL SECURITY;

-- Политик намеренно нет: читать и писать может только service_role
-- (Edge Function). Триггеры ниже — SECURITY DEFINER, им RLS не мешает.

COMMENT ON TABLE push_queue IS
  'Очередь push-уведомлений. Заполняется триггерами, рассылается Edge Function push-send.';

-- ============================================
-- 2. ПРИСУТСТВИЕ ПОЛЬЗОВАТЕЛЯ
-- ============================================
-- Раньше «получатель в чате?» проверялось по Zustand на устройстве
-- отправителя — то есть всегда неверно. Теперь клиент пишет, какой
-- экран открыт и когда он последний раз был активен, а сервер решает,
-- нужен ли push.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_active_at timestamptz;

-- 'chat' | 'slet-chat' | 'admin-chat:<userId>' | NULL (любой другой экран)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS active_screen text;

-- ============================================
-- 3. ФЛАГ РАССЫЛКИ ДЛЯ КОНТЕНТА
-- ============================================
-- Запланированные статьи раньше выходили молча: push отправлялся
-- только вручную кнопкой. Теперь Edge Function по cron сама находит
-- материалы с наступившей датой публикации и рассылает их.

ALTER TABLE content ADD COLUMN IF NOT EXISTS published_at_notified timestamptz;

-- Всё, что уже опубликовано, считаем разосланным: иначе первый запуск
-- cron отправил бы push обо всех старых статьях. Запланированные на
-- будущее остаются с NULL и уйдут сами в момент публикации.
UPDATE content
SET published_at_notified = now()
WHERE published_at_notified IS NULL
  AND published_at <= now();

CREATE INDEX IF NOT EXISTS content_pending_notify_idx
  ON content (published_at)
  WHERE published_at_notified IS NULL;

-- ============================================
-- 4. ТРИГГЕР: ЧАТ С АВТОРОМ
-- ============================================
-- sender = 'user'   → получатель автор (первый админ), data.screen = 'admin-chat'
-- sender = 'author' → получатель пользователь,            data.screen = 'chat'

CREATE OR REPLACE FUNCTION push_on_chat_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recipient uuid;
  v_name text;
  v_preview text;
  v_title text;
  v_data jsonb;
BEGIN
  IF NEW.sender = 'author' THEN
    v_recipient := NEW.user_id;
    v_title := 'Дина Кануникова';
    v_data := jsonb_build_object('screen', 'chat');
  ELSE
    SELECT p.id INTO v_recipient
    FROM profiles p
    WHERE p.role = 'admin'
    ORDER BY p.created_at
    LIMIT 1;

    SELECT coalesce(nullif(p.display_name, ''), 'Пользователь') INTO v_name
    FROM profiles p
    WHERE p.id = NEW.user_id;

    v_title := coalesce(v_name, 'Пользователь');
    v_data := jsonb_build_object('screen', 'admin-chat', 'userId', NEW.user_id);
  END IF;

  -- Автора может не быть — тогда молчим
  IF v_recipient IS NULL THEN
    RETURN NEW;
  END IF;

  -- Пользователь не должен получать push о своём же сообщении
  IF NEW.sender <> 'author' AND v_recipient = NEW.user_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = v_recipient AND coalesce(notif_chat, true)
  ) THEN
    RETURN NEW;
  END IF;

  v_preview := left(NEW.message, 160);

  INSERT INTO push_queue (user_id, type, title, body, data)
  VALUES (
    v_recipient,
    'chat',
    v_title,
    CASE
      WHEN NEW.sender = 'author' THEN v_preview
      ELSE coalesce(v_name, 'Пользователь') || ': ' || v_preview
    END,
    v_data
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS push_on_chat_message ON chat_messages;
CREATE TRIGGER push_on_chat_message
  AFTER INSERT ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION push_on_chat_message();

-- ============================================
-- 5. ТРИГГЕР: «ПОЖУЖЖИМ»
-- ============================================
-- Получатели — все, кроме отправителя. Пропуск «человек читает чат»
-- решает Edge Function по profiles.active_screen.

CREATE OR REPLACE FUNCTION push_on_community_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text;
BEGIN
  SELECT coalesce(nullif(display_name, ''), 'Пользователь') INTO v_name
  FROM profiles
  WHERE id = NEW.user_id;

  INSERT INTO push_queue (user_id, type, title, body, data)
  SELECT
    p.id,
    'community',
    'Пожужжим',
    coalesce(v_name, 'Пользователь') || ': ' || left(NEW.message, 160),
    jsonb_build_object('screen', 'slet-chat')
  FROM profiles p
  WHERE p.id <> NEW.user_id
    AND coalesce(p.notif_community, true);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS push_on_community_message ON community_messages;
CREATE TRIGGER push_on_community_message
  AFTER INSERT ON community_messages
  FOR EACH ROW EXECUTE FUNCTION push_on_community_message();

-- ============================================
-- 6. ТРИГГЕР: ОТВЕТЫ НА КОММЕНТАРИИ
-- ============================================
-- Push получает только автор родительского комментария и только если
-- это не он сам. Так тумблер notif_comments наконец что-то делает.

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
    jsonb_build_object('screen', 'content', 'contentId', NEW.content_id)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS push_on_comment ON comments;
CREATE TRIGGER push_on_comment
  AFTER INSERT ON comments
  FOR EACH ROW EXECUTE FUNCTION push_on_comment();
