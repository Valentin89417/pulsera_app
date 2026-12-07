import { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Image,
  useWindowDimensions,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FadeInDown } from 'react-native-reanimated';
import { FontAwesome } from '@expo/vector-icons';
import { getContent, getCategories } from '../../services/api';
import { ContentItem, ContentType } from '../../types';
import { DownloadButton } from '../../components/DownloadButton';
import { BookmarkButton } from '../../components/BookmarkButton';
import { PressableScale } from '../../components/PressableScale';
import { AnimatedChip } from '../../components/AnimatedChip';
import { useTheme } from '../../hooks/useTheme';
import { useAdmin } from '../../hooks/useAuth';
import { useAnimationStore } from '../../store/animationStore';
import { ThemeColors } from '../../utils/themeColors';
import { getPublishDate, isScheduled } from '../../utils/contentPublish';
import { getContentCoverUrl } from '../../utils/gallery';
import { SCREEN_PADDING, CARD_GAP } from '../../utils/layout';
import { CACHE_KEY, CACHE_TTL, loadWithCache } from '../../utils/ttlCache';

const FILTERS: { key: ContentType | 'all'; label: string; icon: string }[] = [
  { key: 'all', label: 'Все', icon: 'magic' },
  { key: 'article', label: 'Статьи', icon: 'file-text-o' },
  { key: 'video', label: 'Видео', icon: 'film' },
  { key: 'audio', label: 'Аудио', icon: 'headphones' },
  { key: 'course', label: 'Курсы', icon: 'book' },
];

// «Водопад» как в Pinterest: две колонки, обложка в исходной пропорции
const COLUMNS = 2;
// Пока размеры картинки не пришли — считаем её вертикальной 3:4
const FALLBACK_ASPECT = 3 / 4;
// Карточка без фото — квадрат 1:1
const PLACEHOLDER_ASPECT = 1;
// Панорамы и очень длинные картинки ограничиваем: иначе одна карточка
// займёт весь экран, а соседняя колонка останется пустой
const MIN_ASPECT = 0.5;
const MAX_ASPECT = 2;
// Примерная высота заголовка и мета — нужна, чтобы колонки сходились по высоте
const CARD_TEXT_HEIGHT = 96;

// Размеры обложек кэшируем на время работы приложения: при смене фильтра
// картинки не запрашиваются заново
const coverAspectCache = new Map<string, number>();

const clampAspect = (aspect: number) => Math.min(Math.max(aspect, MIN_ASPECT), MAX_ASPECT);

// Обложка карточки: явная image_url, иначе первое фото галереи
const getCoverUrl = (item: ContentItem): string | null => getContentCoverUrl(item.content_data);

// Пропорция карточки: квадрат без фото, иначе исходная пропорция обложки
const getCardAspect = (item: ContentItem, aspects: Record<string, number>): number => {
  if (!getCoverUrl(item)) return PLACEHOLDER_ASPECT;
  return clampAspect(aspects[item.id] ?? FALLBACK_ASPECT);
};

// Исходная пропорция картинки (ширина / высота)
const loadImageAspect = (url: string): Promise<number | null> =>
  new Promise((resolve) => {
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    // На медленной сети не ждём картинку дольше 3 секунд
    const timer = setTimeout(() => finish(null), 3000);
    Image.getSize(
      url,
      (width, height) => {
        clearTimeout(timer);
        finish(width > 0 && height > 0 ? width / height : null);
      },
      () => {
        clearTimeout(timer);
        finish(null);
      }
    );
  });

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.text,
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  filtersContainer: {
    marginBottom: 16,
  },
  filtersList: {
    paddingHorizontal: SCREEN_PADDING,
    gap: CARD_GAP,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 6,
  },
  filterText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  filterTextActive: {
    color: colors.onPrimary,
  },
  categoryFiltersContainer: {
    marginBottom: 16,
  },
  categoryFiltersList: {
    paddingHorizontal: SCREEN_PADDING,
    gap: CARD_GAP,
  },
  categoryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryAlpha13,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 6,
  },
  categoryText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '500',
  },
  categoryTextActive: {
    color: colors.onPrimary,
  },
  categoryCount: {
    fontSize: 11,
    fontWeight: '600',
  },
  categoryCountActive: {
    color: colors.onPrimary,
  },
  list: {
    paddingHorizontal: SCREEN_PADDING,
    paddingBottom: 20,
    flexGrow: 1,
  },
  // Две независимые колонки: карточки в них не выравниваются по рядам
  grid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: CARD_GAP,
  },
  column: {
    flex: 1,
    gap: CARD_GAP + 15,
  },
  card: {
    width: '100%',
  },
  media: {
    width: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.primaryAlpha13,
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  // Заглушка для материалов без фото: иконка типа и категория
  mediaPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  mediaPlaceholderText: {
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  typeBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: colors.cardIconBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mediaActions: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    gap: 4,
  },
  cardTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: colors.text,
    marginTop: 6,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  cardCategory: {
    fontSize: 11,
    color: colors.textMuted,
    flexShrink: 1,
  },
  premiumBadge: {
    backgroundColor: colors.primaryAlpha13,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  premiumText: {
    color: colors.primary,
    fontSize: 9,
    fontWeight: '600',
  },
  scheduledBadge: {
    backgroundColor: colors.gold + '22',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  scheduledText: {
    color: colors.gold,
    fontSize: 9,
    fontWeight: '600',
  },
  cardDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  cardDate: {
    fontSize: 10,
    color: colors.textMuted,
  },
  loader: {
    marginTop: 40,
  },
  emptyContainer: {
    alignItems: 'center',
    marginTop: 40,
  },
  emptyText: {
    fontSize: 18,
    color: colors.text,
    marginBottom: 4,
  },
  emptyHint: {
    fontSize: 14,
    color: colors.textMuted,
  },
  retryButton: {
    marginTop: 16,
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  retryText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
});

export default function CatalogScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string }>();
  const { colors } = useTheme();
  const { isAdmin } = useAdmin();
  const animationsEnabled = useAnimationStore((s) => s.enabled);
  const insets = useSafeAreaInsets();
  const styles = createStyles(colors);
  const { width: screenWidth } = useWindowDimensions();

  const [content, setContent] = useState<ContentItem[]>([]);
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<ContentType | 'all'>('all');
  const [activeCategory, setActiveCategory] = useState<string | null>(params.category || null);
  const [categories, setCategories] = useState<{ name: string; count: number }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadCategories = async () => {
    try {
      const result = await loadWithCache({
        key: CACHE_KEY.categories,
        ttlMs: CACHE_TTL.categories,
        fetcher: getCategories,
        onCached: (cached) => setCategories(cached.slice(0, 25)),
      });

      if (!result.fromCache && result.value) {
        setCategories(result.value.slice(0, 25));
      }
    } catch (err) {
      console.error('Ошибка загрузки категорий:', err);
    }
  };

  // Пропорции обложек: сначала из кэша, недостающие — запросом
  const resolveAspects = async (items: ContentItem[]): Promise<Record<string, number>> => {
    const result: Record<string, number> = {};
    const pending: { id: string; url: string }[] = [];

    for (const item of items) {
      const url = getCoverUrl(item);
      if (!url) continue;

      const cached = coverAspectCache.get(url);
      if (cached) {
        result[item.id] = cached;
      } else {
        pending.push({ id: item.id, url });
      }
    }

    const loaded = await Promise.all(pending.map(({ url }) => loadImageAspect(url)));
    loaded.forEach((aspect, index) => {
      if (!aspect) return;
      const { id, url } = pending[index];
      coverAspectCache.set(url, aspect);
      result[id] = aspect;
    });

    return result;
  };

  const loadContent = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    const options: Parameters<typeof getContent>[0] = { limit: 50 };
    if (activeFilter !== 'all') {
      options.type = activeFilter;
    }
    if (activeCategory) {
      options.category = activeCategory;
    }

    try {
      // Кэш на фильтр: возврат к уже открытому фильтру показывается мгновенно
      const result = await loadWithCache<{
        items: ContentItem[];
        sizes: Record<string, number>;
      }>({
        key: CACHE_KEY.catalogContent(activeFilter, activeCategory),
        ttlMs: CACHE_TTL.content,
        force: isRefresh,
        fetcher: async () => {
          const data = await getContent(options);
          // Ждём размеры картинок: иначе колонки перестроятся уже после показа
          const sizes = await resolveAspects(data);
          return { items: data, sizes };
        },
        onCached: (cached) => {
          setContent(cached.items);
          setAspects(cached.sizes);
          setError(null);
          setLoading(false);
        },
      });

      if (!result.fromCache && result.value) {
        setContent(result.value.items);
        setAspects(result.value.sizes);
        setError(null);
      }
    } catch (err) {
      console.error('Ошибка загрузки каталога:', err);
      setError('Не удалось загрузить контент');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (params.category) {
        setActiveCategory(params.category);
      }
      loadCategories();
    }, [params.category])
  );

  useFocusEffect(
    useCallback(() => {
      loadContent();
    }, [activeFilter, activeCategory])
  );

  const getTypeIcon = (type: ContentItem['type']) => {
    switch (type) {
      case 'article': return 'file-text-o';
      case 'video': return 'film';
      case 'audio': return 'headphones';
      case 'course': return 'book';
      default: return 'file-o';
    }
  };

  // Раскладываем материалы по двум колонкам: каждый следующий — в ту,
  // что короче. Высота карточки известна заранее из пропорции обложки.
  const columnWidth = Math.max((screenWidth - SCREEN_PADDING * 2 - CARD_GAP * (COLUMNS - 1)) / COLUMNS, 1);

  const columns = useMemo(() => {
    const buckets: ContentItem[][] = Array.from({ length: COLUMNS }, () => []);
    const heights = new Array<number>(COLUMNS).fill(0);

    for (const item of content) {
      const aspect = getCardAspect(item, aspects);
      const estimatedHeight = columnWidth / aspect + CARD_TEXT_HEIGHT;

      const target = heights[0] <= heights[1] ? 0 : 1;
      buckets[target].push(item);
      heights[target] += estimatedHeight + CARD_GAP;
    }

    return buckets;
  }, [content, aspects, columnWidth]);

  // Порядок карточки — для каскадного появления
  const orderById = useMemo(() => {
    const map = new Map<string, number>();
    content.forEach((item, index) => map.set(item.id, index));
    return map;
  }, [content]);

  const renderCard = (item: ContentItem) => {
    const cover = getCoverUrl(item);
    const aspect = getCardAspect(item, aspects);
    const order = orderById.get(item.id) ?? 0;

    return (
      <PressableScale
        key={item.id}
        style={styles.card}
        onPress={() => router.push(`/content/${item.id}`)}
        entering={
          animationsEnabled
            ? FadeInDown.duration(220).delay(Math.min(order, 10) * 25)
            : undefined
        }
      >
        <View style={[styles.media, { aspectRatio: aspect }]}>
          {cover ? (
            <Image source={{ uri: cover }} style={styles.mediaImage} resizeMode="cover" />
          ) : (
            <View style={styles.mediaPlaceholder}>
              <FontAwesome name={getTypeIcon(item.type) as any} size={24} color={colors.primary} />
              {item.category ? (
                <Text style={styles.mediaPlaceholderText} numberOfLines={2}>{item.category}</Text>
              ) : null}
            </View>
          )}

          <View style={styles.typeBadge}>
            <FontAwesome name={getTypeIcon(item.type) as any} size={12} color={colors.cardIconColor} />
          </View>

          <View style={styles.mediaActions}>
            <DownloadButton item={item} size="small" bordered />
            <BookmarkButton contentId={item.id} size="small" bordered />
          </View>
        </View>

        <Text style={styles.cardTitle} numberOfLines={3}>{item.title}</Text>

        <View style={styles.cardMeta}>
          <Text style={styles.cardCategory} numberOfLines={1}>{item.category}</Text>
          {item.is_premium && (
            <View style={styles.premiumBadge}>
              <Text style={styles.premiumText}>Премиум</Text>
            </View>
          )}
          {isAdmin && isScheduled(item) && (
            <View style={styles.scheduledBadge}>
              <Text style={styles.scheduledText}>Запланировано</Text>
            </View>
          )}
        </View>

        <View style={styles.cardDateRow}>
          <FontAwesome name="calendar" size={10} color={colors.textMuted} />
          <Text style={styles.cardDate}>
            {new Date(getPublishDate(item)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
          </Text>
        </View>
      </PressableScale>
    );
  };

  const renderEmpty = () => {
    if (loading) {
      return <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />;
    }
    if (error) {
      return (
        <View style={styles.emptyContainer}>
          <FontAwesome name="exclamation-triangle" size={48} color={colors.primary} />
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => loadContent()}>
            <Text style={styles.retryText}>Повторить</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View style={styles.emptyContainer}>
        <FontAwesome name="search" size={48} color={colors.primary} />
        <Text style={styles.emptyText}>Ничего не найдено</Text>
        <Text style={styles.emptyHint}>Попробуйте изменить фильтр</Text>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.headerTitle}>Каталог</Text>
        <Text style={styles.headerSubtitle}>Практики, медитации, курсы</Text>
      </View>

      <View style={styles.filtersContainer}>
        <FlatList
          data={FILTERS}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersList}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) => (
            <AnimatedChip
              active={activeFilter === item.key}
              activeColor={colors.primary}
              inactiveColor={colors.surface}
              style={styles.filterButton}
              onPress={() => setActiveFilter(item.key)}
            >
              <FontAwesome name={item.icon as any} size={14} color={activeFilter === item.key ? colors.onPrimary : colors.textSecondary} />
              <Text
                style={[
                  styles.filterText,
                  activeFilter === item.key && styles.filterTextActive,
                ]}
              >
                {item.label}
              </Text>
            </AnimatedChip>
          )}
        />
      </View>

      {categories.length > 0 && (
        <View style={styles.categoryFiltersContainer}>
          <FlatList
            data={[{ name: null, count: 0 }, ...categories]}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryFiltersList}
            keyExtractor={(item) => item.name || 'all'}
            renderItem={({ item }) => {
              const isActive = item.name === activeCategory;
              return (
                <AnimatedChip
                  active={isActive}
                  activeColor={colors.primary}
                  inactiveColor={colors.primaryAlpha13}
                  style={styles.categoryButton}
                  onPress={() => setActiveCategory(isActive ? null : item.name)}
                >
                  <FontAwesome
                    name={item.name ? 'tag' : 'times'}
                    size={12}
                    color={isActive ? colors.onPrimary : colors.primary}
                  />
                  <Text
                    style={[
                      styles.categoryText,
                      isActive && styles.categoryTextActive,
                    ]}
                  >
                    {item.name || 'Все категории'}
                  </Text>
                  {item.name && (
                    <Text
                      style={[
                        styles.categoryCount,
                        isActive && styles.categoryCountActive,
                        { color: isActive ? colors.onPrimary : colors.primary },
                      ]}
                    >
                      {item.count}
                    </Text>
                  )}
                </AnimatedChip>
              );
            }}
          />
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadContent(true)}
            tintColor={colors.primary}
          />
        }
      >
        {content.length === 0 ? (
          renderEmpty()
        ) : (
          <View style={styles.grid}>
            {columns.map((column, index) => (
              <View key={`column-${index}`} style={styles.column}>
                {column.map(renderCard)}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
