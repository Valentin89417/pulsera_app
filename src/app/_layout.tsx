import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import storage from '../utils/storage';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { useDownloadStore } from '../store/downloadStore';
import { useChatStore } from '../store/chatStore';
import { useChatUnreadStore } from '../store/chatUnreadStore';
import { useAnimationStore } from '../store/animationStore';
import {
  addNotificationTapListener,
  getInitialNotificationRoute,
  setupNotificationListeners,
} from '../services/notifications';
import type { NotificationTarget } from '../services/notifications';
import { getUnreadAuthorMessagesCount, updatePresence } from '../services/api';
import { supabase } from '../services/supabase';

const ONBOARDING_KEY = '@pulsera_onboarding_done';

// Корневой layout с auth и онбординг проверкой
export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const { initialize, user, isInitialized, isLoading, refreshProfile } = useAuthStore();
  const { colors, loadTheme } = useThemeStore();
  const { loadDownloads } = useDownloadStore();
  const setChatUnread = useChatUnreadStore((s) => s.setCount);
  const animationsEnabled = useAnimationStore((s) => s.enabled);
  const loadAnimations = useAnimationStore((s) => s.load);
  const [onboardingDone, setOnboardingDone] = useState<boolean | null>(null);
  const [routerReady, setRouterReady] = useState(false);

  // Текущий маршрут нужен обработчику push: чтобы не открыть второй экземпляр экрана
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  // Инициализация
  useEffect(() => {
    initialize();
    checkOnboarding();
    loadTheme();
    loadDownloads();
    loadAnimations();
    setupNotificationListeners().catch(() => {});
  }, []);

  // Обновление профиля при возвращении из фона (проверка подписки)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && user) {
        refreshProfile();
      }
    });
    return () => subscription.remove();
  }, [user]);

  // Heartbeat присутствия: сервер не шлёт push о сообщении, если
  // человек прямо сейчас на этом экране (см. Edge Function push-send).
  useEffect(() => {
    if (!user) return;

    const syncPresence = () => {
      updatePresence(user.id, useChatStore.getState().activeChatScreen);
    };

    syncPresence();
    const interval = setInterval(syncPresence, 60_000);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') syncPresence();
    });

    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [user?.id]);

  // Непрочитанные ответы автора: бейдж в профиле должен работать, даже если
  // push удалили вместе с другими уведомлениями. Realtime — пока приложение
  // открыто, плюс пересчёт при возврате из фона.
  useEffect(() => {
    if (!user) {
      setChatUnread(0);
      return;
    }

    let active = true;

    const refresh = async () => {
      const count = await getUnreadAuthorMessagesCount(user.id);
      if (active) setChatUnread(count);
    };

    refresh();

    const channel = supabase
      .channel(`chat-unread:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chat_messages',
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          refresh();
        }
      )
      .subscribe();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') refresh();
    });

    return () => {
      active = false;
      subscription.remove();
      supabase.removeChannel(channel);
    };
  }, [user?.id, setChatUnread]);

  const checkOnboarding = async () => {
    try {
      const value = await storage.getItem(ONBOARDING_KEY);
      setOnboardingDone(value === 'true');
    } catch {
      setOnboardingDone(false);
    }
  };

  // Навигация — только при изменении ключевых состояний, БЕЗ segments в зависимостях
  useEffect(() => {
    if (!isInitialized || onboardingDone === null || isLoading) {
      return;
    }

    // Даём роутеру инициализироваться
    if (!routerReady) {
      setRouterReady(true);
      return;
    }

    const currentRoute = segments[0];

    // 1. Онбординг не пройден — на онбординг
    if (!onboardingDone && currentRoute !== 'onboarding') {
      router.replace('/onboarding');
      return;
    }

    // 2. Онбординг пройден, не авторизован — на логин
    if (onboardingDone && !user && currentRoute !== '(auth)') {
      router.replace('/(auth)/login');
      return;
    }

    // 3. Авторизован и на auth экране — на табы
    if (user && currentRoute === '(auth)') {
      router.replace('/(tabs)');
      return;
    }
  }, [isInitialized, user, onboardingDone, isLoading, routerReady]);

  // Переход по тапу на push: «Пожужжим», чат, статья.
  // Холодный старт — getInitialNotificationRoute, приложение уже открыто — слушатель.
  // Ждём инициализации и авторизации: уведомления приходят только своим пользователям.
  useEffect(() => {
    if (!user || !isInitialized || onboardingDone === null) return;

    let active = true;
    let unsubscribe: (() => void) | null = null;

    const openTarget = (target: NotificationTarget | null) => {
      if (!active || !target) return;
      // Уже на этом экране — второй раз не открываем
      if (target.path === pathnameRef.current) {
        // Но если у уведомления есть уточнение (комментарий) — обновляем
        // параметры на месте, экран сам прокрутится
        if (target.updateParams) router.setParams(target.updateParams);
        return;
      }
      router.push(target.href);
    };

    addNotificationTapListener(openTarget).then((remove) => {
      if (active) {
        unsubscribe = remove;
      } else {
        remove();
      }
    });

    getInitialNotificationRoute().then(openTarget);

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [user?.id, isInitialized, onboardingDone]);

  // Загрузка
  if (!isInitialized || onboardingDone === null || isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style={colors.statusBar} />
      <Stack
        screenOptions={{
          headerShown: false,
          // Отключение анимаций в настройках действует и на переходы экранов
          animation: animationsEnabled ? 'default' : 'none',
        }}
      >
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="accountstatus"
          options={{
            headerShown: false,
            presentation: 'modal',
          }}
        />
        <Stack.Screen name="settings" />
        <Stack.Screen name="downloads" />
        <Stack.Screen name="help" />
      </Stack>
    </>
  );
}
