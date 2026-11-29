import { Platform } from 'react-native';
import type { Href } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { supabase } from './supabase';

// Кэш для модуля notifications (динамический импорт)
let NotificationsModule: typeof import('expo-notifications') | null = null;
let moduleLoadAttempted = false;

// Канал Android: без него на Android 8+ уведомление может прийти тихо
// или не показаться вовсе. Имя канала совпадает с channelId в push-send.
const ANDROID_CHANNEL_ID = 'default';

// Ключ, под которым храним последнюю попытку регистрации:
// в release-APK иначе не видно, почему токен не появился
const PUSH_DIAGNOSTICS_KEY = '@pulsera_push_diagnostics';

export interface PushDiagnostics {
  updatedAt: string;
  platform: string;
  permission: string | null;
  projectId: string | null;
  token: string | null;
  error: string | null;
}

// Попытка загрузить expo-notifications (динамически, чтобы не падать в Expo Go)
const loadNotificationsModule = async (): Promise<typeof import('expo-notifications') | null> => {
  if (moduleLoadAttempted) return NotificationsModule;
  moduleLoadAttempted = true;

  try {
    // Проверяем, работаем ли мы в Expo Go (нативные модули ограничены)
    const { isRunningInExpoGo } = await import('expo');

    if (isRunningInExpoGo()) {
      // Expo Go — push не работают, возвращаем null
      console.log('[Notifications] Expo Go detected — push disabled');
      return null;
    }

    // Development build или production — загружаем модуль
    NotificationsModule = await import('expo-notifications');

    // Защита от частично загруженного модуля (старый нативный билд без нужных модулей):
    // Metro может зарезолвить импорт объектом с undefined-полями вместо throw
    if (typeof NotificationsModule?.setNotificationHandler !== 'function') {
      console.log('[Notifications] Module loaded partially (outdated native build) — push disabled');
      NotificationsModule = null;
    }

    return NotificationsModule;
  } catch (error) {
    console.log('[Notifications] Module not available:', error);
    return null;
  }
};

// projectId из app.json (extra.eas.projectId) или из EAS-конфига билда
const getProjectId = (): string | null =>
  Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;

// Сохраняем итог попытки регистрации для экрана диагностики
const saveDiagnostics = async (diagnostics: PushDiagnostics): Promise<void> => {
  try {
    await AsyncStorage.setItem(PUSH_DIAGNOSTICS_KEY, JSON.stringify(diagnostics));
  } catch {
    // диагностика не должна ломать регистрацию
  }
};

export const getPushDiagnostics = async (): Promise<PushDiagnostics | null> => {
  try {
    const raw = await AsyncStorage.getItem(PUSH_DIAGNOSTICS_KEY);
    return raw ? (JSON.parse(raw) as PushDiagnostics) : null;
  } catch {
    return null;
  }
};

// ============================================
// РЕГИСТРАЦИЯ ТОКЕНА
// ============================================
// Отправкой push занимается только сервер (Edge Function push-send).
// Клиент не читает чужие токены и не зовёт Expo Push API.

export interface PushRegistrationResult {
  token: string | null;
  error: string | null;
}

// Запрос разрешения и получение Expo Push токена.
// Возвращает и причину отказа: без этого в release-сборке не видно,
// на чём именно споткнулись (разрешение, FCM, сеть).
export const registerForPushNotifications = async (): Promise<PushRegistrationResult> => {
  let permission: string | null = null;

  try {
    const Notifications = await loadNotificationsModule();
    if (!Notifications) {
      // Expo Go или старый нативный билд — причина известна
      const error = 'expo-notifications недоступен (Expo Go или устаревшая сборка)';
      await saveDiagnostics({
        updatedAt: new Date().toISOString(),
        platform: Platform.OS,
        permission: null,
        projectId: getProjectId(),
        token: null,
        error,
      });
      return { token: null, error };
    }

    // Канал нужен до первого уведомления, иначе Android 8+ его отбросит
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
        name: 'Уведомления',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#fcb900',
      });
    }

    // Проверяем разрешение
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    permission = finalStatus;

    if (finalStatus !== 'granted') {
      console.log('Push-уведомления не разрешены');
      await saveDiagnostics({
        updatedAt: new Date().toISOString(),
        platform: Platform.OS,
        permission,
        projectId: getProjectId(),
        token: null,
        error: 'Нет разрешения на уведомления',
      });
      return { token: null, error: 'Нет разрешения на уведомления' };
    }

    // Получаем Expo Push Token.
    // На Android перед этим берётся FCM-токен: без google-services.json
    // и настроек Firebase он не выдаётся, ошибка уйдёт в catch.
    const { data } = await Notifications.getExpoPushTokenAsync({
      projectId: getProjectId() ?? undefined,
    });

    await saveDiagnostics({
      updatedAt: new Date().toISOString(),
      platform: Platform.OS,
      permission,
      projectId: getProjectId(),
      token: data,
      error: null,
    });

    return { token: data, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Ошибка регистрации push-уведомлений:', message);

    await saveDiagnostics({
      updatedAt: new Date().toISOString(),
      platform: Platform.OS,
      permission,
      projectId: getProjectId(),
      token: null,
      error: message,
    });

    return { token: null, error: message };
  }
};

// Сохранение токена в Supabase (UPSERT)
export const savePushToken = async (userId: string, token: string): Promise<void> => {
  try {
    const platform = Platform.OS === 'android' ? 'android' : 'ios';

    const { error } = await supabase
      .from('push_tokens')
      .upsert(
        { user_id: userId, token, platform },
        { onConflict: 'user_id,token' }
      );

    if (error) {
      console.error('Ошибка сохранения push-токена:', error.message);
    }
  } catch (error) {
    console.error('Неожиданная ошибка при сохранении токена:', error);
  }
};

// Удаление токена при logout
export const removePushToken = async (userId: string): Promise<void> => {
  try {
    const { error } = await supabase
      .from('push_tokens')
      .delete()
      .eq('user_id', userId);

    if (error) {
      console.error('Ошибка удаления push-токена:', error.message);
    }
  } catch (error) {
    console.error('Неожиданная ошибка при удалении токена:', error);
  }
};

// ============================================
// ОБРАБОТКА УВЕДОМЛЕНИЙ
// ============================================

// Настройка обработчика foreground-уведомлений
export const setupNotificationListeners = async () => {
  try {
    const Notifications = await loadNotificationsModule();
    if (!Notifications) return; // Expo Go — пропускаем

    // Когда приложение открыто — показываем уведомление в-app.
    // Нужен ли push, решает сервер: он знает, на каком экране получатель.
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
  } catch (error) {
    console.log('[Notifications] Failed to setup listeners:', error);
  }
};

// ============================================
// ПЕРЕХОД ПО ТАПУ НА УВЕДОМЛЕНИЕ
// ============================================
// data уведомления задают триггеры БД (023_push_queue.sql, 025_quiet_push.sql)
// и push-send:
//   { screen: 'slet-chat' }                      — новое сообщение в «Пожужжим»
//   { screen: 'chat' }                           — сообщение от автора
//   { screen: 'admin-chat', userId }             — сообщение автору от пользователя
//   { screen: 'content', contentId }             — новая статья или комментарий
//   { screen: 'quiet-question', questionId }     — новый «Тихий вопрос»

export interface NotificationTarget {
  // Куда переходить
  href: Href;
  // Тот же маршрут строкой — чтобы не открывать второй экземпляр экрана
  path: string;
  // Если экран уже открыт: параметры, которые нужно обновить на месте
  // (например, commentId, чтобы статья прокрутилась к комментарию)
  updateParams?: Record<string, string>;
}

// Разбор data уведомления в маршрут приложения
export const getNotificationRoute = (data: unknown): NotificationTarget | null => {
  if (!data || typeof data !== 'object') return null;

  const payload = data as Record<string, unknown>;

  switch (payload.screen) {
    case 'slet-chat':
      return { href: '/slet/chat', path: '/slet/chat' };

    case 'chat':
      return { href: '/chat', path: '/chat' };

    case 'admin-chat': {
      const userId = payload.userId;
      if (typeof userId !== 'string' || !userId) return null;

      return {
        href: { pathname: '/admin/chat/[userId]', params: { userId } },
        path: `/admin/chat/${userId}`,
      };
    }

    case 'content': {
      const contentId = payload.contentId;
      if (typeof contentId !== 'string' && typeof contentId !== 'number') return null;

      const id = String(contentId);

      // У комментария есть commentId: по нему статья прокручивается
      // к блоку комментариев и подсвечивает нужный
      const params: Record<string, string> = { id };
      if (typeof payload.commentId === 'string' && payload.commentId) {
        params.commentId = payload.commentId;
      }

      return {
        href: { pathname: '/content/[id]', params },
        path: `/content/${id}`,
        updateParams: params.commentId ? { commentId: params.commentId } : undefined,
      };
    }

    case 'quiet-question': {
      const questionId = payload.questionId;
      if (typeof questionId !== 'string' && typeof questionId !== 'number') return null;

      const id = String(questionId);

      return {
        href: { pathname: '/slet/quiet-question/[id]', params: { id } },
        path: `/slet/quiet-question/${id}`,
      };
    }

    default:
      return null;
  }
};

// Идентификаторы уже обработанных ответов: холодный старт и слушатель
// могут сообщить об одном и том же тапе
const handledResponseIds = new Set<string>();

// Тап, которым запустили приложение (холодный старт).
// Ответ очищается, чтобы при следующем запуске не переходить снова.
export const getInitialNotificationRoute = async (): Promise<NotificationTarget | null> => {
  try {
    const Notifications = await loadNotificationsModule();
    if (!Notifications) return null;

    const response = Notifications.getLastNotificationResponse();
    if (!response) return null;

    const id = response.notification.request.identifier;
    Notifications.clearLastNotificationResponse();

    if (handledResponseIds.has(id)) return null;
    handledResponseIds.add(id);

    // Реагируем только на обычный тап, не на кнопки действий
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;

    return getNotificationRoute(response.notification.request.content.data);
  } catch (error) {
    console.log('[Notifications] Failed to read initial response:', error);
    return null;
  }
};

// Тап по уведомлению, когда приложение уже открыто.
// Возвращает функцию отписки.
export const addNotificationTapListener = async (
  onRoute: (target: NotificationTarget) => void
): Promise<() => void> => {
  try {
    const Notifications = await loadNotificationsModule();
    if (!Notifications) return () => {};

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const id = response.notification.request.identifier;
      if (handledResponseIds.has(id)) return;
      handledResponseIds.add(id);

      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;

      const target = getNotificationRoute(response.notification.request.content.data);
      if (target) onRoute(target);
    });

    return () => subscription.remove();
  } catch (error) {
    console.log('[Notifications] Failed to add response listener:', error);
    return () => {};
  }
};
