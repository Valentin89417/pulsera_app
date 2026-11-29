import { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FontAwesome } from '@expo/vector-icons';
import Markdown from 'react-native-markdown-display';
import { getContentById } from '../../services/api';
import { ContentItem } from '../../types';
import { AudioPlayer } from '../../components/AudioPlayer';
import { VideoPlayer } from '../../components/VideoPlayer';
import { BookmarkButton } from '../../components/BookmarkButton';
import { DownloadButton } from '../../components/DownloadButton';
import { CommentsSection } from '../../components/CommentsSection';
import { useSubscription, useAdmin } from '../../hooks/useAuth';
import { readDownloadedArticle, getDownloadedMediaUri, getDownloadedGallery } from '../../utils/offlineCache';
import { useDownloadStore } from '../../store/downloadStore';
import { useTheme } from '../../hooks/useTheme';
import { ThemeColors } from '../../utils/themeColors';
import { getMarkdownStyles } from '../../utils/markdownStyles';
import { processCheckboxes } from '../../utils/markdownStyles';
import { MarkdownImage } from '../../components/MarkdownImage';
import { PhotoCarousel } from '../../components/PhotoCarousel';
import { GalleryScope, getVisibleGallery } from '../../utils/gallery';
import { getPublishDate, isScheduled, formatPublishLabel } from '../../utils/contentPublish';

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // SafeAreaView уже отдаёт отступ статусбара — не дублируем его
    paddingTop: Platform.select({ web: 16, default: 4 }),
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
  },
  backText: {
    color: colors.primary,
    fontSize: 16,
    marginLeft: 6,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  premiumBadge: {
    backgroundColor: colors.primaryAlpha13,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  premiumText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  content: {
    flex: 1,
    paddingHorizontal: 20,
  },
  contentContainer: {
    paddingBottom: 20,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  typeIcon: {
    fontSize: 18,
    marginRight: 8,
  },
  typeName: {
    fontSize: 14,
    color: colors.primary,
    fontWeight: '600',
  },
  dot: {
    fontSize: 14,
    color: colors.textMuted,
    marginHorizontal: 8,
  },
  category: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.text,
    marginBottom: 12,
    lineHeight: 36,
  },
  description: {
    fontSize: 16,
    color: colors.textSecondary,
    marginBottom: 12,
    lineHeight: 24,
  },
  date: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: 20,
  },
  scheduledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.gold + '22',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  scheduledBannerText: {
    flex: 1,
    fontSize: 12,
    color: colors.gold,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginBottom: 20,
  },
  bodyContainer: {
    marginBottom: 40,
  },
  noContent: {
    alignItems: 'center',
    marginTop: 40,
    gap: 12,
  },
  noContentText: {
    fontSize: 16,
    color: colors.textMuted,
  },
  premiumBlock: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 20,
    marginTop: 8,
  },
  premiumDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 16,
  },
  premiumDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.primaryAlpha27,
  },
  premiumLockIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryAlpha13,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 12,
  },
  premiumTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 4,
    textAlign: 'center',
  },
  premiumTier: {
    fontSize: 13,
    color: colors.primary,
    marginBottom: 16,
    textAlign: 'center',
  },
  premiumButton: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 40,
  },
  premiumButtonText: {
    color: colors.onPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 18,
    color: colors.text,
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  retryText: {
    color: colors.onPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
});

export default function ContentDetailScreen() {
  const { id, replyTo, commentId } = useLocalSearchParams<{
    id: string;
    replyTo?: string;
    commentId?: string;
  }>();
  const router = useRouter();
  const [content, setContent] = useState<ContentItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offlineBody, setOfflineBody] = useState<string | null>(null);
  const [offlineMediaUri, setOfflineMediaUri] = useState<string | null>(null);
  // Локальная галерея статьи (если скачана)
  const [offlineGallery, setOfflineGallery] = useState<{
    uris: string[];
    scope: GalleryScope;
  } | null>(null);
  const { hasAccess } = useSubscription();
  const { isAdmin } = useAdmin();
  // Подписка на скачанное: обновляем локальный медиа-файл после скачивания прямо на экране
  const downloadedIds = useDownloadStore((s) => s.downloadedIds);
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const markdownStyles = getMarkdownStyles(colors);

  // Переход по push об ответе на комментарий: прокручиваем статью к комментариям
  const scrollViewRef = useRef<KeyboardAwareScrollView>(null);
  const commentsOffsetRef = useRef<number | null>(null);
  const pendingCommentsScrollRef = useRef(false);

  // Кастомное правило для images — используем MarkdownImage с определением пропорций
  const markdownRules = {
    image: (node: any) => {
      const { src, alt } = node.attributes;
      return (
        <MarkdownImage key={node.key} uri={src} alt={alt} />
      );
    },
  };

  // Текст показывается для любого типа контента (статья, видео, аудио)
  const renderBody = (text: string) => (
    <View style={styles.bodyContainer}>
      <Markdown style={markdownStyles} rules={markdownRules}>{processCheckboxes(text)}</Markdown>
    </View>
  );

  useEffect(() => {
    loadContent();
  }, [id]);

  // Push об ответе на комментарий: ждём, пока статья разложится,
  // и прокручиваем к блоку комментариев. Окно ожидания ограничено,
  // чтобы не дёргать экран, если человек уже листает сам.
  useEffect(() => {
    if (!commentId) return;

    pendingCommentsScrollRef.current = true;

    // Статья уже открыта (тап по push на ней же) — блок комментариев измерен,
    // прокручиваем сразу, не дожидаясь onLayout
    const knownOffset = commentsOffsetRef.current;
    if (knownOffset !== null) {
      scrollViewRef.current?.scrollToPosition(0, Math.max(knownOffset - 12, 0), true);
    }

    const timeout = setTimeout(() => {
      pendingCommentsScrollRef.current = false;
    }, 4000);

    return () => {
      clearTimeout(timeout);
      pendingCommentsScrollRef.current = false;
    };
  }, [commentId]);

  // Положение блока комментариев меняется, пока грузятся картинки статьи:
  // прокручиваем при каждом заметном изменении, пока не истекло окно ожидания
  const handleCommentsLayout = (event: LayoutChangeEvent) => {
    const offset = event.nativeEvent.layout.y;
    const previous = commentsOffsetRef.current;
    commentsOffsetRef.current = offset;

    if (!pendingCommentsScrollRef.current) return;
    // Мелкие сдвиги не считаем — иначе экран будет дрожать
    if (previous !== null && Math.abs(previous - offset) < 16) return;

    scrollViewRef.current?.scrollToPosition(0, Math.max(offset - 12, 0), previous !== null);
  };

  // Пользователь сам начал листать — больше не перехватываем прокрутку
  const handleScrollBeginDrag = () => {
    pendingCommentsScrollRef.current = false;
  };

  // После скачивания/удаления прямо на экране — обновляем локальный медиа-файл
  useEffect(() => {
    if (!id || !content) return;
    const refreshOfflineMedia = async () => {
      if (downloadedIds.has(id) && (content.type === 'video' || content.type === 'audio')) {
        const localUri = await getDownloadedMediaUri(id, content.type);
        setOfflineMediaUri(localUri);
      } else if (!downloadedIds.has(id)) {
        setOfflineMediaUri(null);
      }

      // Галерея статьи: локальные фото после скачивания, сетевые после удаления
      if (content.type === 'article') {
        if (downloadedIds.has(id)) {
          const localGallery = await getDownloadedGallery(id);
          setOfflineGallery(localGallery);
        } else {
          setOfflineGallery(null);
        }
      }
    };
    refreshOfflineMedia();
  }, [downloadedIds, id, content?.type]);

  const loadContent = async () => {
    if (!id) return;
    try {
      setLoading(true);
      // Сбрасываем офлайн-данные предыдущего контента
      setOfflineBody(null);
      setOfflineMediaUri(null);
      setOfflineGallery(null);

      const data = await getContentById(id);
      if (data) {
        setContent(data);

        // Текст кэшируется для любого типа контента
        const cached = await readDownloadedArticle(data.id);
        if (cached) setOfflineBody(cached);

        // Проверяем офлайн-кэш: если файл скачан — используем локальный

        if (data.type === 'audio') {
          const localUri = await getDownloadedMediaUri(data.id, 'audio');
          if (localUri) {
            setOfflineMediaUri(localUri);
          }
        }

        if (data.type === 'video') {
          const localUri = await getDownloadedMediaUri(data.id, 'video');
          if (localUri) {
            setOfflineMediaUri(localUri);
          }
        }

        // Галерея статьи: если фото скачаны — показываем локальные файлы
        if (data.type === 'article') {
          const localGallery = await getDownloadedGallery(data.id);
          if (localGallery) {
            setOfflineGallery(localGallery);
          }
        }
      } else {
        setError('Контент не найден');
      }
    } catch (err) {
      console.error('Ошибка загрузки контента:', err);
      // Пробуем загрузить из кэша
      if (id) {
        const cachedText = await readDownloadedArticle(id);
        if (cachedText) {
          setOfflineBody(cachedText);
          setError(null);
        } else {
          setError('Не удалось загрузить контент');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const getTypeIcon = (type: ContentItem['type']) => {
    switch (type) {
      case 'article': return 'file-text-o';
      case 'video': return 'film';
      case 'audio': return 'headphones';
      case 'course': return 'book';
      default: return 'file-o';
    }
  };

  const getTypeName = (type: ContentItem['type']) => {
    switch (type) {
      case 'article': return 'Статья';
      case 'video': return 'Видео';
      case 'audio': return 'Аудио';
      case 'course': return 'Курс';
      default: return 'Контент';
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !content) {
    return (
        <View style={styles.centered}>
          <FontAwesome name="exclamation-triangle" size={48} color={colors.primary} />
        <Text style={styles.errorText}>{error || 'Контент не найден'}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={loadContent}>
          <Text style={styles.retryText}>Повторить</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const body = offlineBody || (content.content_data as { body?: string })?.body || '';

  // Локальный файл недоступен для премиум-поста без подписки (защита полной версии)
  const hasAccessToPremium = content.is_premium && hasAccess(content.subscription_tier || 'path');
  const effectiveOfflineUri = content.is_premium && !hasAccessToPremium ? null : offlineMediaUri;

  const audioUrl = effectiveOfflineUri || (content.content_data as { audio_url?: string })?.audio_url;
  const videoUrl = effectiveOfflineUri || (content.content_data as { video_url?: string })?.video_url;

  // Премиум-контент (с офлайн-поддержкой: локальный файл приоритетнее онлайн-URL)
  const cd = content.content_data as Record<string, any>;
  const premiumBody = cd?.premium_body || '';
  const premiumAudioUrl = effectiveOfflineUri || cd?.premium_audio_url || '';
  const premiumVideoUrl = effectiveOfflineUri || cd?.premium_video_url || '';

  const isAudioContent = content.type === 'audio' && audioUrl;
  const isVideoContent = content.type === 'video' && videoUrl;
  const hasPremiumContent = content.is_premium && !hasAccessToPremium;

  // Фотокарусель — только для статей. Подписчик видит платный набор, если он заполнен
  const visibleGallery =
    content.type === 'article'
      ? getVisibleGallery(cd, hasAccessToPremium)
      : { images: [], scope: 'public' as GalleryScope };
  // Локальный кэш используем только для того же набора, что видит пользователь
  const galleryUris =
    offlineGallery && offlineGallery.scope === visibleGallery.scope
      ? offlineGallery.uris
      : visibleGallery.images.map((image) => image.url);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <FontAwesome name="arrow-left" size={16} color={colors.primary} />
            <Text style={styles.backText}>Назад</Text>
          </TouchableOpacity>
          <View style={styles.headerRight}>
            {content.is_premium && (
              <View style={styles.premiumBadge}>
                <Text style={styles.premiumText}>Премиум</Text>
              </View>
            )}
            <DownloadButton item={content} bordered />
            <BookmarkButton contentId={content.id} bordered />
          </View>
        </View>

        <KeyboardAwareScrollView
          ref={scrollViewRef}
          style={styles.content}
          contentContainerStyle={styles.contentContainer}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          enableOnAndroid={true}
          extraScrollHeight={20}
          onScrollBeginDrag={handleScrollBeginDrag}
        >
          <View style={styles.meta}>
            <FontAwesome name={getTypeIcon(content.type) as any} size={18} color={colors.primary} style={styles.typeIcon} />
            <Text style={styles.typeName}>{getTypeName(content.type)}</Text>
            <Text style={styles.dot}>·</Text>
            <Text style={styles.category}>{content.category}</Text>
          </View>

          <Text style={styles.title}>{content.title}</Text>

          {content.description && (
            <Text style={styles.description}>{content.description}</Text>
          )}

          {isAdmin && isScheduled(content) && (
            <View style={styles.scheduledBanner}>
              <FontAwesome name="clock-o" size={14} color={colors.gold} />
              <Text style={styles.scheduledBannerText}>
                Запланировано на {formatPublishLabel(content.published_at)} — материал видят только админы
              </Text>
            </View>
          )}

          <Text style={styles.date}>{formatDate(getPublishDate(content))}</Text>

          <View style={styles.divider} />

          {/* Фотокарусель статьи: под датой, перед текстом */}
          {galleryUris.length > 0 && <PhotoCarousel uris={galleryUris} />}

          {/* Контент: премиум-пользователь видит ТОЛЬКО полную версию */}
          {content.is_premium && hasAccessToPremium ? (
            <>
              {content.type === 'video' && premiumVideoUrl ? (
                <VideoPlayer uri={premiumVideoUrl} title={content.title} />
              ) : null}
              {content.type === 'audio' && premiumAudioUrl ? (
                <AudioPlayer uri={premiumAudioUrl} title={content.title} />
              ) : null}
              {/* Платный текст приоритетнее, иначе показываем общий текст */}
              {premiumBody || body ? renderBody(premiumBody || body) : null}
              {!premiumBody && !body && !premiumVideoUrl && !premiumAudioUrl && galleryUris.length === 0 && (
                <View style={styles.noContent}>
                  <FontAwesome name="envelope-o" size={48} color={colors.primary} />
                  <Text style={styles.noContentText}>Контент пока не добавлен</Text>
                </View>
              )}
            </>
          ) : (
            /* Бесплатный контент (или премиум-превью без доступа) */
            <>
              {isVideoContent ? (
                <VideoPlayer uri={videoUrl!} title={content.title} />
              ) : null}
              {!isVideoContent && isAudioContent ? (
                <AudioPlayer uri={audioUrl!} title={content.title} />
              ) : null}
              {body ? renderBody(body) : null}
              {!isVideoContent && !isAudioContent && !body && galleryUris.length === 0 && (
                <View style={styles.noContent}>
                  <FontAwesome name="envelope-o" size={48} color={colors.primary} />
                  <Text style={styles.noContentText}>Контент пока не добавлен</Text>
                </View>
              )}
            </>
          )}

          {/* Блок "Расширенный доступ" для премиум-контента без доступа */}
          {hasPremiumContent && (
            <View style={styles.premiumBlock}>
              <View style={styles.premiumDivider}>
                <View style={styles.premiumDividerLine} />
                <View style={styles.premiumLockIcon}>
                  <FontAwesome name="lock" size={18} color={colors.primary} />
                </View>
                <View style={styles.premiumDividerLine} />
              </View>
              <Text style={styles.premiumTitle}>Полная версия доступна участникам с расширенным доступом</Text>
              <Text style={styles.premiumTier}>
                Доступ: «{content.subscription_tier === 'awakening' ? 'Пробуждение' : 'Путь'}»
              </Text>
            </View>
          )}

        <View style={styles.divider} />

        <View onLayout={handleCommentsLayout}>
          <CommentsSection
            contentId={content.id}
            replyTo={replyTo}
            highlightId={commentId}
          />
        </View>

        <View style={{ height: 20 }} />
        </KeyboardAwareScrollView>
      </View>
    </SafeAreaView>
  );
}
