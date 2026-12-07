import { useState, useEffect, useRef } from 'react';
import { TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { FontAwesome } from '@expo/vector-icons';
import { useAuthStore } from '../store/authStore';
import { addBookmark, removeBookmark, isBookmarked } from '../services/api';
import { useTheme } from '../hooks/useTheme';
import { useAnimationStore } from '../store/animationStore';
import { ThemeColors } from '../utils/themeColors';

interface BookmarkButtonProps {
  contentId: string;
  size?: 'small' | 'medium';
  // Коричневый бордер вокруг кнопки (карточки каталога)
  bordered?: boolean;
}

export function BookmarkButton({ contentId, size = 'medium', bordered }: BookmarkButtonProps) {
  const { user } = useAuthStore();
  const { colors } = useTheme();
  const [bookmarked, setBookmarked] = useState(false);
  const [loading, setLoading] = useState(false);
  // Готово ли первичное состояние закладки (чтобы не «попать» при открытии)
  const [checked, setChecked] = useState(false);

  // Пружинный «поп» в момент добавления/снятия закладки
  const scale = useSharedValue(1);
  const prevBookmarked = useRef<boolean | null>(null);
  const animationsEnabled = useAnimationStore((s) => s.enabled);

  useEffect(() => {
    prevBookmarked.current = null;
    setChecked(false);
    checkBookmark();
  }, [contentId, user?.id]);

  useEffect(() => {
    if (!checked) return;

    // Первое известное состояние только запоминаем — без анимации
    if (prevBookmarked.current === null) {
      prevBookmarked.current = bookmarked;
      return;
    }

    if (prevBookmarked.current === bookmarked) return;
    prevBookmarked.current = bookmarked;

    if (!animationsEnabled) {
      scale.value = 1;
      return;
    }

    if (bookmarked) {
      scale.value = withSequence(
        withTiming(1.3, { duration: 100 }),
        withSpring(1, { damping: 7, stiffness: 240 })
      );
    } else {
      scale.value = withSequence(
        withTiming(0.85, { duration: 90 }),
        withSpring(1, { damping: 14, stiffness: 260 })
      );
    }
  }, [bookmarked, checked, animationsEnabled, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const checkBookmark = async () => {
    if (!user) {
      setChecked(true);
      return;
    }

    try {
      const result = await isBookmarked(user.id, contentId);
      setBookmarked(result);
    } catch (error) {
      console.error('Ошибка проверки закладки:', error);
    } finally {
      setChecked(true);
    }
  };

  const toggleBookmark = async () => {
    if (!user || loading) return;
    
    try {
      setLoading(true);
      
      if (bookmarked) {
        const success = await removeBookmark(user.id, contentId);
        if (success) setBookmarked(false);
      } else {
        const success = await addBookmark(user.id, contentId);
        if (success) setBookmarked(true);
      }
    } catch (error) {
      console.error('Ошибка переключения закладки:', error);
    } finally {
      setLoading(false);
    }
  };

  const styles = createStyles(colors);

  if (loading) {
    return (
      <TouchableOpacity style={[styles.button, size === 'small' && styles.buttonSmall, bordered && styles.buttonBordered]} disabled>
        <ActivityIndicator size="small" color={colors.primary} />
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity onPress={toggleBookmark} activeOpacity={0.8}>
      <Animated.View
        style={[
          styles.button,
          size === 'small' && styles.buttonSmall,
          bordered && styles.buttonBordered,
          animatedStyle,
        ]}
      >
        <FontAwesome
          name={bookmarked ? 'heart' : 'heart-o'}
          size={size === 'small' ? 18 : 22}
          color={colors.primary}
        />
      </Animated.View>
    </TouchableOpacity>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  button: {
    padding: 10,
    borderRadius: 20,
    backgroundColor: '#ffffffba',
  },
  buttonSmall: {
    padding: 6,
  },
  buttonBordered: {
    borderWidth: 1,
    borderColor: colors.copper,
  },
  icon: {
    fontSize: 22,
  },
  iconSmall: {
    fontSize: 18,
  },
});
