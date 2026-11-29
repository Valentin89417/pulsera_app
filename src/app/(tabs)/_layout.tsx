import { Tabs } from 'expo-router';
import { View, Text, StyleSheet } from 'react-native';
import { FontAwesome } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { useChatUnreadStore } from '../../store/chatUnreadStore';

// Простой layout для табов
export default function TabsLayout() {
  const { colors } = useTheme();
  const unreadAnswers = useChatUnreadStore((s) => s.count);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.border,
          borderTopWidth: 1,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '500',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Главная',
          tabBarIcon: ({ color }) => (
            <FontAwesome name="home" size={22} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="catalog"
        options={{
          title: 'Каталог',
          tabBarIcon: ({ color }) => (
            <FontAwesome name="book" size={22} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="slet"
        options={{
          title: 'Слёт',
          tabBarIcon: ({ color }) => (
            <FontAwesome name="fire" size={22} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Профиль',
          tabBarIcon: ({ color }) => (
            <FontAwesome name="user" size={22} color={color as string} />
          ),
          // Непрочитанный ответ автора: видно с любой вкладки
          tabBarBadge: unreadAnswers > 0 ? (unreadAnswers > 9 ? '9+' : unreadAnswers) : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.primary,
            color: colors.onPrimary,
            fontSize: 10,
            fontWeight: '600',
          },
        }}
      />
    </Tabs>
  );
}
