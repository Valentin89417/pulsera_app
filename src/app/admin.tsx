import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, Switch } from 'react-native';
import { useRouter } from 'expo-router';
import { FontAwesome } from '@expo/vector-icons';
import { useAdmin, useSubscription } from '../hooks/useAuth';
import storage from '../utils/storage';
import { useTheme } from '../hooks/useTheme';
import { ThemeColors } from '../utils/themeColors';
import { SCREEN_PADDING } from '../utils/layout';

export default function AdminScreen() {
  const router = useRouter();
  const { isAdmin } = useAdmin();
  const { tier, activateSubscription, deactivateSubscription } = useSubscription();
  const { colors, mode, toggleTheme } = useTheme();

  const createStyles = (colors: ThemeColors) => StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      paddingBottom: 40,
    },
    header: {
      paddingTop: 60,
      paddingHorizontal: 20,
      paddingBottom: 16,
    },
    backButton: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 8,
    },
    backButtonText: {
      color: colors.primary,
      fontSize: 16,
      marginLeft: 6,
    },
    headerTitle: {
      fontSize: 28,
      fontWeight: 'bold',
      color: colors.text,
    },
    menuSection: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      marginHorizontal: SCREEN_PADDING,
      marginTop: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    menuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 18,
      paddingHorizontal: 18,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    menuIcon: {
      fontSize: 24,
      marginRight: 12,
    },
    menuContent: {
      flex: 1,
    },
    menuText: {
      fontSize: 16,
      color: colors.text,
      fontWeight: '500',
    },
    menuHint: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    menuArrow: {
      fontSize: 24,
      color: colors.textMuted,
    },
    sectionHeader: {
      paddingVertical: 14,
      paddingHorizontal: 18,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    sectionTitle: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.gold,
    },
    statusRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 14,
      paddingHorizontal: 18,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    statusLabel: {
      fontSize: 14,
      color: colors.textSecondary,
    },
    statusValue: {
      fontSize: 14,
      color: colors.textMuted,
      fontWeight: '600',
    },
    statusValueActive: {
      color: colors.primary,
    },
    toggleButtons: {
      flexDirection: 'row',
      padding: 12,
      gap: 8,
    },
    toggleButton: {
      flex: 1,
      backgroundColor: colors.primaryAlpha10,
      paddingVertical: 10,
      paddingHorizontal: 8,
      borderRadius: 8,
      alignItems: 'center',
    },
    toggleButtonActive: {
      backgroundColor: colors.primary,
    },
    toggleButtonText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    toggleButtonTextActive: {
      color: colors.onPrimary,
    },
    toggleButtonContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    menuItemActive: {
      backgroundColor: colors.primaryAlpha20,
    },
    activeIndicator: {
      color: colors.primary,
      fontSize: 16,
      fontWeight: 'bold',
    },
    accessDenied: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    accessDeniedIcon: {
      fontSize: 48,
      marginBottom: 16,
    },
    accessDeniedText: {
      fontSize: 20,
      fontWeight: 'bold',
      color: colors.text,
      marginBottom: 8,
    },
    accessDeniedHint: {
      fontSize: 14,
      color: colors.textMuted,
    },
  });

  const styles = createStyles(colors);

  if (!isAdmin) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()}>
            <View style={styles.backButton}>
              <FontAwesome name="arrow-left" size={16} color={colors.primary} />
              <Text style={styles.backButtonText}>Назад</Text>
            </View>
          </TouchableOpacity>
        </View>
        <View style={styles.accessDenied}>
          <FontAwesome name="lock" size={48} color={colors.primary} />
          <Text style={styles.accessDeniedText}>Доступ запрещён</Text>
          <Text style={styles.accessDeniedHint}>Только для администраторов</Text>
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <View style={styles.backButton}>
            <FontAwesome name="arrow-left" size={16} color={colors.primary} />
            <Text style={styles.backButtonText}>Назад</Text>
          </View>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Админ панель</Text>
      </View>

      <View style={styles.menuSection}>
        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/articles')}
        >
          <FontAwesome name="file-text-o" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Управление статьями</Text>
            <Text style={styles.menuHint}>Создание, редактирование, удаление</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/afisha')}
        >
          <FontAwesome name="image" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Афиша</Text>
            <Text style={styles.menuHint}>Баннеры на главной странице</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/calendar-settings')}
        >
          <FontAwesome name="calendar" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Календарь</Text>
            <Text style={styles.menuHint}>Расписание постов и встреч</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/daily-cards')}
        >
          <FontAwesome name="puzzle-piece" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Слово стаи</Text>
            <Text style={styles.menuHint}>Ежедневные карточки для главной</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/mak-decks')}
        >
          <FontAwesome name="clone" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Колоды МАК</Text>
            <Text style={styles.menuHint}>Колоды и карты для «Тихого вопроса»</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/quiet-archive')}
        >
          <FontAwesome name="archive" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Архив вопросов</Text>
            <Text style={styles.menuHint}>Завершённые «Тихие вопросы» и ответы</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/comments')}
        >
          <FontAwesome name="comment-o" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Комментарии</Text>
            <Text style={styles.menuHint}>Просмотр и ответы на комментарии</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/chat')}
        >
          <FontAwesome name="comments-o" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Чат с пользователями</Text>
            <Text style={styles.menuHint}>Личные сообщения и поддержка</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => router.push('/admin/users')}
        >
          <FontAwesome name="users" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Пользователи</Text>
            <Text style={styles.menuHint}>Управление подписками и ролями</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={async () => {
            const { Alert } = require('react-native');
            Alert.alert(
              'Сброс онбординга',
              'При перезапуске снова покажет экран онбординга',
              [
                { text: 'Отмена', style: 'cancel' },
                {
                  text: 'Сбросить',
                  onPress: async () => {
                    await storage.removeItem('@pulsera_onboarding_done');
                    Alert.alert('Готово', 'Перезапустите приложение');
                  },
                },
              ]
            );
          }}
        >
          <FontAwesome name="refresh" size={22} color={colors.primary} style={styles.menuIcon} />
          <View style={styles.menuContent}>
            <Text style={styles.menuText}>Сброс онбординга</Text>
            <Text style={styles.menuHint}>Показать экран онбординга снова</Text>
          </View>
          <Text style={styles.menuArrow}>›</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.menuSection}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Тестирование подписки</Text>
        </View>

        <View style={styles.statusRow}>
          <Text style={styles.statusLabel}>Текущий доступ:</Text>
          <Text style={[styles.statusValue, tier !== 'free' && styles.statusValueActive]}>
            {tier === 'free' ? 'Начало' : tier === 'path' ? 'Путь' : 'Пробуждение'}
          </Text>
        </View>

        <View style={styles.toggleButtons}>
          <TouchableOpacity
            style={[styles.toggleButton, tier === 'path' && styles.toggleButtonActive]}
            onPress={async () => {
              const { error } = await activateSubscription('path');
              if (error) {
                Alert.alert('Ошибка', error);
              } else {
                Alert.alert('Успех', 'Подписка «Путь» активирована');
              }
            }}
          >
            <View style={styles.toggleButtonContent}>
              <FontAwesome name="star" size={14} color={tier === 'path' ? colors.onPrimary : colors.text} />
              <Text style={[styles.toggleButtonText, tier === 'path' && styles.toggleButtonTextActive]}>Путь</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toggleButton, tier === 'awakening' && styles.toggleButtonActive]}
            onPress={async () => {
              const { error } = await activateSubscription('awakening');
              if (error) {
                Alert.alert('Ошибка', error);
              } else {
                Alert.alert('Успех', 'Подписка «Пробуждение» активирована');
              }
            }}
          >
            <View style={styles.toggleButtonContent}>
              <FontAwesome name="star" size={14} color={tier === 'awakening' ? colors.onPrimary : colors.text} />
              <Text style={[styles.toggleButtonText, tier === 'awakening' && styles.toggleButtonTextActive]}>Пробуждение</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toggleButton, tier === 'free' && styles.toggleButtonActive]}
            onPress={async () => {
              const { error } = await deactivateSubscription();
              if (error) {
                Alert.alert('Ошибка', error);
              } else {
                Alert.alert('Успех', 'Подписка отключена');
              }
            }}
          >
            <View style={styles.toggleButtonContent}>
              <FontAwesome name="ban" size={14} color={tier === 'free' ? colors.onPrimary : colors.text} />
              <Text style={[styles.toggleButtonText, tier === 'free' && styles.toggleButtonTextActive]}>Выкл</Text>
            </View>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.menuSection}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Настройки</Text>
        </View>

        <View style={styles.statusRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <FontAwesome name="moon-o" size={18} color={colors.primary} />
            <Text style={styles.statusLabel}>Тёмная тема</Text>
          </View>
          <Switch
            value={mode === 'dark'}
            onValueChange={toggleTheme}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={mode === 'dark' ? colors.text : colors.textSecondary}
          />
        </View>
      </View>
    </ScrollView>
  );
}
