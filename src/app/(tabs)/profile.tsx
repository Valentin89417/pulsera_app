import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome } from '@expo/vector-icons';
import { useAuthStore } from '../../store/authStore';
import { useSubscription, useAdmin } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { getPushDiagnostics } from '../../services/notifications';
import { useChatUnreadStore } from '../../store/chatUnreadStore';
import { ThemeColors } from '../../utils/themeColors';
import { SCREEN_PADDING } from '../../utils/layout';

// Экран профиля
export default function ProfileScreen() {
  const router = useRouter();
  const { profile, user, signOut } = useAuthStore();
  const { tier, isPremium } = useSubscription();
  const { isAdmin } = useAdmin();
  const { mode, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const unreadAnswers = useChatUnreadStore((s) => s.count);
  const styles = createStyles(colors);

  // Выход из аккаунта
  const handleSignOut = async () => {
    Alert.alert(
      'Выход',
      'Вы уверены, что хотите выйти?',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Выйти',
          style: 'destructive',
          onPress: async () => {
            await signOut();
            router.replace('/(auth)/login');
          },
        },
      ]
    );
  };

  // Диагностика push: долгое нажатие на версию внизу профиля.
  // В release-APK иначе не видно, почему не появился токен устройства.
  const handleVersionLongPress = async () => {
    const diagnostics = await getPushDiagnostics();

    if (!diagnostics) {
      Alert.alert('Push-диагностика', 'Регистрация токена ещё не запускалась');
      return;
    }

    const token = diagnostics.token
      ? `${diagnostics.token.slice(0, 24)}…${diagnostics.token.slice(-6)}`
      : 'нет';

    Alert.alert(
      'Push-диагностика',
      [
        `Платформа: ${diagnostics.platform}`,
        `Разрешение: ${diagnostics.permission ?? '—'}`,
        `projectId: ${diagnostics.projectId ?? '—'}`,
        `Токен: ${token}`,
        `Ошибка: ${diagnostics.error ?? 'нет'}`,
        `Обновлено: ${new Date(diagnostics.updatedAt).toLocaleString('ru-RU')}`,
      ].join('\n')
    );
  };

  // Уровень подписки для отображения
  const getTierLabel = () => {
    switch (tier) {
      case 'awakening': return 'Пробуждение';
      case 'path': return 'Путь';
      default: return 'Начало';
    }
  };

  const getTierColor = () => {
    switch (tier) {
      case 'awakening': return colors.gold;
      case 'path': return colors.primary;
      default: return colors.textMuted;
    }
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={styles.content}>
      {/* Заголовок */}
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Профиль</Text>
      </View>

      {/* Аватар и имя */}
      <View style={styles.profileSection}>
        {profile?.avatar_url ? (
          <Image source={{ uri: profile.avatar_url }} style={styles.avatarImage} />
        ) : (
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
            <Text style={[styles.avatarText, { color: colors.onPrimary }]}>
              {profile?.display_name?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || '?'}
            </Text>
          </View>
        )}
        <Text style={[styles.name, { color: colors.text }]}>{profile?.display_name || 'Путник'}</Text>
        <Text style={[styles.email, { color: colors.textSecondary }]}>{user?.email}</Text>
      </View>

      {/* Статус подписки */}
      <View style={[styles.subscriptionCard, { backgroundColor: colors.surface, borderColor: colors.cardBorder }]}>
        <View style={styles.subscriptionHeader}>
          <Text style={[styles.subscriptionLabel, { color: colors.textSecondary }]}>Доступ</Text>
          <View style={[styles.tierBadge, { backgroundColor: getTierColor() + '22' }]}>
            <Text style={[styles.tierText, { color: getTierColor() }]}>{getTierLabel()}</Text>
          </View>
        </View>
        {isPremium && (
          <View style={styles.expiryRow}>
            <Text style={[styles.expiryLabel, { color: colors.textSecondary }]}>Действует до</Text>
            <Text style={[styles.expiryValue, { color: colors.text }]}>
              {profile?.subscription_expires_at
                ? new Date(profile.subscription_expires_at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
                : 'Бессрочно'}
            </Text>
          </View>
        )}
      </View>

      {/* Админ — только для админов, выше основных настроек */}
      {isAdmin && (
        <View style={[styles.menuSection, { backgroundColor: colors.surface }]}>
          <TouchableOpacity
            style={[styles.menuItem, { borderBottomColor: colors.border }]}
            onPress={() => router.push('/admin')}
          >
            <FontAwesome name="shield" size={20} color={colors.primary} style={styles.menuIcon} />
            <Text style={[styles.menuText, { color: colors.text }]}>Админ панель</Text>
            <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Меню */}
      <View style={[styles.menuSection, { backgroundColor: colors.surface }]}>
        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/settings')}
        >
          <FontAwesome name="cog" size={20} color={colors.primary} style={styles.menuIcon} />
          <Text style={[styles.menuText, { color: colors.text }]}>Настройки</Text>
          <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/bookmarks')}
        >
          <FontAwesome name="heart" size={20} color={colors.primary} style={styles.menuIcon} />
          <Text style={[styles.menuText, { color: colors.text }]}>Закладки</Text>
          <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/downloads')}
        >
          <FontAwesome name="download" size={20} color={colors.primary} style={styles.menuIcon} />
          <Text style={[styles.menuText, { color: colors.text }]}>Скачанное</Text>
          <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/diary')}
        >
          <FontAwesome name="book" size={20} color={colors.primary} style={styles.menuIcon} />
          <Text style={[styles.menuText, { color: colors.text }]}>Мой дневник</Text>
          <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/my-questions')}
        >
          <FontAwesome name="archive" size={20} color={colors.primary} style={styles.menuIcon} />
          <Text style={[styles.menuText, { color: colors.text }]}>Архив вопросов</Text>
          <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/chat')}
        >
          <FontAwesome name="comment-o" size={20} color={colors.primary} style={styles.menuIcon} />
          <Text style={[styles.menuText, { color: colors.text }]}>Чат с автором</Text>
          {unreadAnswers > 0 && (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.unreadBadgeText, { color: colors.onPrimary }]}>
                {unreadAnswers > 9 ? '9+' : unreadAnswers}
              </Text>
            </View>
          )}
          <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/help')}
        >
          <FontAwesome name="question-circle" size={20} color={colors.primary} style={styles.menuIcon} />
          <Text style={[styles.menuText, { color: colors.text }]}>Помощь</Text>
          <Text style={[styles.menuArrow, { color: colors.textMuted }]}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Кнопка выхода */}
      <TouchableOpacity style={styles.signOutButton} onPress={handleSignOut}>
        <Text style={[styles.signOutText, { color: colors.error }]}>Выйти из аккаунта</Text>
      </TouchableOpacity>

      {/* Версия. Долгое нажатие — Push-диагностика */}
      <TouchableOpacity onLongPress={handleVersionLongPress} activeOpacity={0.6}>
        <Text style={[styles.version, { color: colors.textMuted }]}>Pulsera v1.0.2</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingBottom: 40,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: 24,
    paddingHorizontal: 20,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarImage: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: 12,
  },
  avatarText: {
    fontSize: 32,
    fontWeight: 'bold',
  },
  name: {
    fontSize: 22,
    fontWeight: '600',
    marginBottom: 4,
  },
  email: {
    fontSize: 14,
  },
  subscriptionCard: {
    borderRadius: 16,
    padding: 16,
    marginHorizontal: SCREEN_PADDING,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  subscriptionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  subscriptionLabel: {
    fontSize: 14,
  },
  tierBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tierText: {
    fontSize: 14,
    fontWeight: '600',
  },
  expiryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  expiryLabel: {
    fontSize: 13,
  },
  expiryValue: {
    fontSize: 13,
    fontWeight: '600',
  },
  menuSection: {
    borderRadius: 16,
    marginHorizontal: SCREEN_PADDING,
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  menuIcon: {
    fontSize: 20,
    marginRight: 12,
  },
  menuText: {
    flex: 1,
    fontSize: 16,
  },
  menuArrow: {
    fontSize: 24,
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  unreadBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  signOutButton: {
    marginHorizontal: SCREEN_PADDING,
    paddingVertical: 16,
    alignItems: 'center',
  },
  signOutText: {
    fontSize: 16,
  },
  version: {
    textAlign: 'center',
    fontSize: 12,
    marginTop: 20,
  },
});
