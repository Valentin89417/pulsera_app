import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Animated, {
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { CommentWithAuthor } from '../types';
import { useTheme } from '../hooks/useTheme';
import { useAnimationStore } from '../store/animationStore';
import { ThemeColors } from '../utils/themeColors';

interface CommentItemProps {
  comment: CommentWithAuthor;
  currentUserId?: string | null;
  onReply?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  isAdmin?: boolean;
  // Комментарий, к которому привёл push: подсвечиваем фон
  isHighlighted?: boolean;
}

export function CommentItem({ comment, currentUserId, onReply, onEdit, onDelete, isAdmin, isHighlighted }: CommentItemProps) {
  const { colors } = useTheme();
  const authorName = comment.profiles?.display_name || 'Аноним';
  const avatarLetter = authorName.charAt(0).toUpperCase();
  const isReply = !!comment.parent_id;
  const isOwn = currentUserId === comment.user_id;
  const canDelete = isOwn || isAdmin;
  const canEdit = isOwn;

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMin < 1) return 'только что';
    if (diffMin < 60) return `${diffMin} мин. назад`;
    if (diffHours < 24) return `${diffHours} ч. назад`;
    if (diffDays < 7) return `${diffDays} дн. назад`;

    return date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
    });
  };

  const styles = createStyles(colors);
  const animationsEnabled = useAnimationStore((s) => s.enabled);

  // Анимируем только свежие комментарии: при открытии статьи лента не «прыгает»
  const isFresh = Date.now() - new Date(comment.created_at).getTime() < 15_000;

  // Подсветка комментария из push: два-три пульса, затем плавно гаснет
  const highlightOpacity = useSharedValue(0);
  const [highlightVisible, setHighlightVisible] = useState(false);

  useEffect(() => {
    if (!isHighlighted) {
      setHighlightVisible(false);
      highlightOpacity.value = 0;
      return;
    }

    setHighlightVisible(true);

    if (!animationsEnabled) {
      // Без анимаций — статичная подсветка на несколько секунд
      highlightOpacity.value = 1;
      const timer = setTimeout(() => setHighlightVisible(false), 3000);
      return () => clearTimeout(timer);
    }

    highlightOpacity.value = withRepeat(
      withTiming(1, { duration: 520 }),
      3,
      true,
      (finished) => {
        if (finished) {
          highlightOpacity.value = withTiming(0, { duration: 1400 });
        }
      }
    );
  }, [isHighlighted, animationsEnabled, highlightOpacity]);

  const highlightStyle = useAnimatedStyle(() => ({
    // Максимум — примерно как primaryAlpha13: текст остаётся читаемым
    opacity: highlightOpacity.value * 0.14,
  }));

  return (
    <Animated.View
      style={[styles.wrapper, isReply && styles.replyWrapper]}
      entering={isFresh && animationsEnabled ? FadeInUp.duration(180) : undefined}
    >
      {isReply && <View style={styles.replyLine} />}

      <View style={styles.container}>
        {highlightVisible && (
          <Animated.View
            pointerEvents="none"
            style={[styles.highlight, highlightStyle]}
          />
        )}

        <View style={[styles.avatar, isReply && styles.replyAvatar]}>
          <Text style={[styles.avatarText, isReply && styles.replyAvatarText]}>
            {avatarLetter}
          </Text>
        </View>

        <View style={styles.content}>
          <View style={styles.header}>
            <Text style={styles.author}>{authorName}</Text>
            <Text style={styles.date}>{formatDate(comment.created_at)}</Text>
          </View>

          {isReply && comment.parent_text && (
            <View style={styles.replyTo}>
              <Text style={styles.replyToText} numberOfLines={1}>
                ↳ {comment.parent_text}
              </Text>
            </View>
          )}

          <Text style={styles.text}>{comment.text}</Text>

          <View style={styles.actions}>
            {onReply && (
              <TouchableOpacity style={styles.actionButton} onPress={onReply}>
                <Text style={styles.replyButtonText}>Ответить</Text>
              </TouchableOpacity>
            )}
            {canEdit && onEdit && (
              <TouchableOpacity style={styles.actionButton} onPress={onEdit}>
                <Text style={styles.editButtonText}>Редактировать</Text>
              </TouchableOpacity>
            )}
            {canDelete && onDelete && (
              <TouchableOpacity style={styles.actionButton} onPress={onDelete}>
                <Text style={styles.deleteButtonText}>Удалить</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  wrapper: {
    marginBottom: 16,
  },
  replyWrapper: {
    marginLeft: 20,
  },
  replyLine: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: colors.primaryAlpha27,
    borderRadius: 1,
  },
  container: {
    flexDirection: 'row',
  },
  // Подсветка лежит поверх, не сдвигая текст и аватар
  highlight: {
    position: 'absolute',
    left: -8,
    right: -8,
    top: -4,
    bottom: -4,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryAlpha20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  replyAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
  },
  replyAvatarText: {
    fontSize: 11,
  },
  content: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  author: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  date: {
    fontSize: 12,
    color: colors.textMuted,
  },
  replyTo: {
    backgroundColor: colors.primaryAlpha10,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 6,
  },
  replyToText: {
    fontSize: 12,
    color: colors.primary,
    fontStyle: 'italic',
  },
  text: {
    fontSize: 15,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  actionButton: {
    alignSelf: 'flex-start',
  },
  replyButtonText: {
    fontSize: 13,
    color: colors.primary,
    fontWeight: '500',
  },
  editButtonText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  deleteButtonText: {
    fontSize: 13,
    color: colors.error,
    fontWeight: '500',
  },
});
