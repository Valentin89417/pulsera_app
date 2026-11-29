// ============================================
// push-send — серверная рассылка push-уведомлений
// ============================================
// Вызывается по расписанию (pg_cron + pg_net) раз в 30 секунд.
// Делает две вещи:
//   1. ставит в очередь push о запланированных статьях, у которых
//      наступила дата публикации;
//   2. рассылает накопленную очередь push_queue через Expo Push API.
//
// Работает под service_role: RLS на push_queue и push_tokens его не
// ограничивает, поэтому клиенту эти таблицы читать не нужно.
//
// Секреты функции (supabase secrets set):
//   PUSH_CRON_SECRET   — общий секрет для вызова по cron
//   EXPO_ACCESS_TOKEN  — access token из expo.dev
// SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY Edge Functions получают
// автоматически.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

// Сколько записей очереди разбираем за один запуск
const MAX_QUEUE_ROWS = 500;
// Expo принимает не больше 100 сообщений за запрос
const EXPO_BATCH_SIZE = 100;
// Сколько записей удаляем из очереди после отправки
const QUEUE_RETENTION_DAYS = 7;
// Через сколько профиль считается «не в приложении»
const PRESENCE_TTL_MS = 2 * 60 * 1000;

// Канал Android создаёт клиент (src/services/notifications.ts).
// Без channelId на Android 8+ уведомление может прийти тихо.
const ANDROID_CHANNEL_ID = 'default';

// Ошибки, при которых повтор имеет смысл: неверные ключи Expo/Firebase
// или лимит частоты. Такие записи не помечаем отправленными, иначе после
// починки креденшелов события уже не вернуть.
const RETRYABLE_TICKET_ERRORS = new Set([
  'InvalidCredentials',
  'MismatchSenderId',
  'MessageRateExceeded',
]);

// Дольше этого срока записи с повторяемой ошибкой не держим —
// иначе очередь будет вечно упираться в ту же проблему
const RETRY_WINDOW_MS = 30 * 60 * 1000;

type PushType = 'chat' | 'community' | 'articles' | 'comments' | 'quiet';

interface QueueRow {
  id: string;
  user_id: string;
  type: PushType;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  created_at: string;
}

interface ProfileRow {
  id: string;
  notif_chat: boolean | null;
  notif_community: boolean | null;
  notif_articles: boolean | null;
  notif_comments: boolean | null;
  notif_quiet: boolean | null;
  active_screen: string | null;
  last_active_at: string | null;
}

interface ExpoMessage {
  to: string;
  sound: 'default';
  title: string;
  body: string;
  data?: Record<string, unknown>;
  priority: 'high';
  // Android: канал, созданный клиентом; на iOS Expo поле игнорирует
  channelId?: string;
}

interface PendingMessage {
  message: ExpoMessage;
  rowIds: string[];
  token: string;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

// Экран, на котором push этого типа не нужен: человек и так читает чат
const isActiveOnScreen = (profile: ProfileRow, type: PushType): boolean => {
  if (!profile.last_active_at) return false;

  const lastActive = new Date(profile.last_active_at).getTime();
  if (!Number.isFinite(lastActive) || Date.now() - lastActive >= PRESENCE_TTL_MS) {
    return false;
  }

  const screen = profile.active_screen ?? '';

  if (type === 'chat') {
    // 'chat' — пользователь в чате с автором,
    // 'admin-chat:<userId>' — автор открыл диалог с этим пользователем
    return screen === 'chat' || screen.startsWith('admin-chat');
  }

  if (type === 'community') {
    return screen === 'slet-chat';
  }

  return false;
};

// Настройка уведомлений включена? Колонки nullable, по умолчанию true
const isTypeEnabled = (profile: ProfileRow, type: PushType): boolean => {
  switch (type) {
    case 'chat':
      return profile.notif_chat !== false;
    case 'community':
      return profile.notif_community !== false;
    case 'articles':
      return profile.notif_articles !== false;
    case 'comments':
      return profile.notif_comments !== false;
    case 'quiet':
      return profile.notif_quiet !== false;
    default:
      return true;
  }
};

// Проверка секрета: функция задеплоена с --no-verify-jwt,
// поэтому единственная защита — заголовок x-push-secret
const isAuthorized = (req: Request, secret: string): boolean => {
  const header = req.headers.get('x-push-secret');
  return Boolean(header) && header === secret;
};

// Текст батча: одно событие — как есть, несколько — «N новых уведомлений»
const composeBatch = (rows: QueueRow[]): { title: string; body: string; data: Record<string, unknown> } => {
  const newest = rows[rows.length - 1];

  if (rows.length === 1) {
    return {
      title: newest.title,
      body: newest.body,
      data: newest.data ?? {},
    };
  }

  const previews = rows.slice(0, 3).map((row) => row.body).join('\n');
  const rest = rows.length > 3 ? `\n...и ещё ${rows.length - 3}` : '';

  return {
    title: `${rows.length} новых уведомлений`,
    body: `${previews}${rest}`,
    data: newest.data ?? {},
  };
};

// Ставим в очередь push о статьях, у которых наступила дата публикации.
// Раньше это делала только кнопка «Опубликовать и отправить push».
const enqueueScheduledContent = async (
  supabase: ReturnType<typeof createClient>
): Promise<number> => {
  const now = new Date().toISOString();

  // Подписчики — до того, как что-то помечаем: если запрос упал,
  // материал лучше проверить в следующий раз, чем потерять push
  const { data: subscribers, error: subscribersError } = await supabase
    .from('profiles')
    .select('id')
    .or('notif_articles.is.null,notif_articles.eq.true');

  if (subscribersError) {
    console.error('[push-send] Не удалось прочитать подписчиков:', subscribersError.message);
    return 0;
  }

  // Атомарно «забираем» материалы: UPDATE ... RETURNING помечает
  // published_at_notified, поэтому второй запуск cron их уже не увидит
  const { data: pending, error } = await supabase
    .from('content')
    .update({ published_at_notified: now })
    .lte('published_at', now)
    .is('published_at_notified', null)
    .select('id, title');

  if (error) {
    console.error('[push-send] Не удалось прочитать запланированный контент:', error.message);
    return 0;
  }

  if (!pending || pending.length === 0) return 0;

  const recipients = subscribers ?? [];
  let enqueued = 0;

  for (const item of pending) {
    if (recipients.length === 0) continue;

    const rows = recipients.map((subscriber) => ({
      user_id: subscriber.id,
      type: 'articles' as const,
      title: 'Новая публикация',
      body: item.title,
      data: { screen: 'content', contentId: item.id },
    }));

    // Вставляем пачками, чтобы не упереться в размер запроса
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const { error: insertError } = await supabase.from('push_queue').insert(chunk);

      if (insertError) {
        console.error('[push-send] Не удалось поставить статью в очередь:', insertError.message);
        // Возвращаем флаг, чтобы материал попал в следующий запуск
        await supabase
          .from('content')
          .update({ published_at_notified: null })
          .eq('id', item.id);
        break;
      }

      enqueued += chunk.length;
    }
  }

  return enqueued;
};

// Отправка пачки сообщений в Expo. Возвращает тикеты в том же порядке.
const sendExpoBatch = async (
  messages: ExpoMessage[],
  accessToken: string | null
): Promise<ExpoTicket[] | null> => {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/json',
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(messages),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error('[push-send] Expo ответил ошибкой:', response.status, text);
      return null;
    }

    const json = (await response.json()) as { data?: ExpoTicket[] };
    return json.data ?? [];
  } catch (error) {
    console.error('[push-send] Ошибка запроса к Expo:', error);
    return null;
  }
};

Deno.serve(async (req: Request) => {
  const cronSecret = Deno.env.get('PUSH_CRON_SECRET');
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN') ?? null;

  if (!cronSecret) {
    console.error('[push-send] Не задан PUSH_CRON_SECRET');
    return new Response(JSON.stringify({ error: 'PUSH_CRON_SECRET is not set' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!isAuthorized(req, cronSecret)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } }
  );

  const contentEnqueued = await enqueueScheduledContent(supabase);

  // 1. Забираем очередь
  const { data: queue, error: queueError } = await supabase
    .from('push_queue')
    .select('id, user_id, type, title, body, data, created_at')
    .is('sent_at', null)
    .order('created_at', { ascending: true })
    .limit(MAX_QUEUE_ROWS);

  if (queueError) {
    console.error('[push-send] Не удалось прочитать очередь:', queueError.message);
    return new Response(JSON.stringify({ error: queueError.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rows = (queue ?? []) as QueueRow[];

  // Возраст записи нужен, чтобы решить, повторять ли отправку
  const createdById = new Map<string, number>(
    rows.map((row) => [row.id, new Date(row.created_at).getTime()])
  );

  if (rows.length === 0) {
    return new Response(
      JSON.stringify({ ok: true, contentEnqueued, processed: 0, messages: 0, skippedGroups: 0 }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  // 2. Профили получателей одним запросом
  const userIds = [...new Set(rows.map((row) => row.user_id))];

  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, notif_chat, notif_community, notif_articles, notif_comments, notif_quiet, active_screen, last_active_at')
    .in('id', userIds);

  const profilesById = new Map<string, ProfileRow>();
  for (const profile of (profiles ?? []) as ProfileRow[]) {
    profilesById.set(profile.id, profile);
  }

  // 3. Группируем по получателю и типу: одно уведомление на группу
  const groups = new Map<string, QueueRow[]>();
  for (const row of rows) {
    const key = `${row.user_id}:${row.type}`;
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  // 4. Токены всех получателей одним запросом
  const { data: tokenRows } = await supabase
    .from('push_tokens')
    .select('user_id, token')
    .in('user_id', userIds);

  const tokensByUser = new Map<string, string[]>();
  for (const row of (tokenRows ?? []) as Array<{ user_id: string; token: string }>) {
    const list = tokensByUser.get(row.user_id);
    if (list) {
      list.push(row.token);
    } else {
      tokensByUser.set(row.user_id, [row.token]);
    }
  }

  const pending: PendingMessage[] = [];
  const handledRowIds = new Set<string>();
  let skippedGroups = 0;

  for (const group of groups.values()) {
    const sample = group[0];
    const profile = profilesById.get(sample.user_id);

    // Записи без профиля или с отключённой настройкой больше не нужны
    if (!profile || !isTypeEnabled(profile, sample.type)) {
      group.forEach((row) => handledRowIds.add(row.id));
      skippedGroups += 1;
      continue;
    }

    if (isActiveOnScreen(profile, sample.type)) {
      group.forEach((row) => handledRowIds.add(row.id));
      skippedGroups += 1;
      continue;
    }

    const tokens = tokensByUser.get(sample.user_id) ?? [];
    if (tokens.length === 0) {
      // Устройство ещё не зарегистрировано (или вышло из аккаунта):
      // хранить запись незачем, иначе она будет висеть вечно
      group.forEach((row) => handledRowIds.add(row.id));
      skippedGroups += 1;
      continue;
    }

    const payload = composeBatch(group);
    const rowIds = group.map((row) => row.id);

    for (const token of tokens) {
      pending.push({
        message: {
          to: token,
          sound: 'default',
          title: payload.title,
          body: payload.body,
          data: payload.data,
          priority: 'high',
          channelId: ANDROID_CHANNEL_ID,
        },
        rowIds,
        token,
      });
    }
  }

  // 5. Отправляем пачками по 100
  let delivered = 0;
  let failed = 0;
  const deadTokens = new Set<string>();
  const sentRowIds = new Set<string>(handledRowIds);

  for (let i = 0; i < pending.length; i += EXPO_BATCH_SIZE) {
    const chunk = pending.slice(i, i + EXPO_BATCH_SIZE);
    const tickets = await sendExpoBatch(
      chunk.map((item) => item.message),
      accessToken
    );

    // Запрос не прошёл — оставляем записи в очереди до следующего запуска
    if (!tickets) {
      failed += chunk.length;
      continue;
    }

    chunk.forEach((item, index) => {
      const ticket = tickets[index];

      if (!ticket) {
        failed += 1;
        return;
      }

      if (ticket.status === 'ok') {
        delivered += 1;
        item.rowIds.forEach((id) => sentRowIds.add(id));
        return;
      }

      failed += 1;

      const errorCode = ticket.details?.error;

      // Токен от удалённой сборки или после переустановки — вычищаем
      if (errorCode === 'DeviceNotRegistered') {
        deadTokens.add(item.token);
      }

      // Неверные ключи Expo/Firebase и лимит частоты — не вина события:
      // пока запись моложе окна повтора, оставляем её в очереди
      const retryable = errorCode ? RETRYABLE_TICKET_ERRORS.has(errorCode) : false;
      const now = Date.now();

      item.rowIds.forEach((id) => {
        const created = createdById.get(id) ?? 0;
        const tooOld = !created || now - created > RETRY_WINDOW_MS;

        if (!retryable || tooOld) {
          sentRowIds.add(id);
        }
      });

      console.error(
        '[push-send] Expo ticket error:',
        ticket.message,
        errorCode,
        retryable ? '(повторим позже)' : ''
      );
    });
  }

  // 6. Удаляем мёртвые токены
  if (deadTokens.size > 0) {
    const { error: deleteTokensError } = await supabase
      .from('push_tokens')
      .delete()
      .in('token', [...deadTokens]);

    if (deleteTokensError) {
      console.error('[push-send] Не удалось удалить мёртвые токены:', deleteTokensError.message);
    }
  }

  // 7. Отмечаем обработанные записи
  const rowIdsToMark = [...sentRowIds];

  for (let i = 0; i < rowIdsToMark.length; i += 200) {
    const { error: markError } = await supabase
      .from('push_queue')
      .update({ sent_at: new Date().toISOString() })
      .in('id', rowIdsToMark.slice(i, i + 200));

    if (markError) {
      console.error('[push-send] Не удалось отметить записи отправленными:', markError.message);
    }
  }

  // 8. Чистим старую очередь
  const retentionCutoff = new Date(
    Date.now() - QUEUE_RETENTION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  await supabase.from('push_queue').delete().lt('created_at', retentionCutoff);

  return new Response(
    JSON.stringify({
      ok: true,
      contentEnqueued,
      processed: rows.length,
      messages: pending.length,
      delivered,
      failed,
      skippedGroups,
      deadTokens: deadTokens.size,
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
