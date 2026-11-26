import { Platform } from 'react-native';
import { supabase } from './supabase';

// Кэш для модуля notifications (динамический импорт)
let NotificationsModule: typeof import('expo-notifications') | null = null;
let moduleLoadAttempted = false;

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

// ============================================
// РЕГИСТРАЦИЯ ТОКЕНА
// ============================================
// Отправкой push занимается только сервер (Edge Function push-send).
// Клиент не читает чужие токены и не зовёт Expo Push API.

// Запрос разрешения и получение Expo Push токена
export const registerForPushNotifications = async (): Promise<string | null> => {
  try {
    const Notifications = await loadNotificationsModule();
    if (!Notifications) return null; // Expo Go — пропускаем

    // Проверяем разрешение
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.log('Push-уведомления не разрешены');
      return null;
    }

    // Получаем Expo Push Token
    const { data } = await Notifications.getExpoPushTokenAsync();
    return data;
  } catch (error) {
    console.error('Ошибка регистрации push-уведомлений:', error);
    return null;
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
