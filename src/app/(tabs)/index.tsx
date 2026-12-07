import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Image,
  Platform,
  Keyboard,
  ViewInstance,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome } from '@expo/vector-icons';
import { getContent, getCategories } from '../../services/api';
import { ContentItem } from '../../types';
import { AfishaSlider } from '../../components/AfishaSlider';
import { WeekCalendar } from '../../components/WeekCalendar';
import { DailyCard } from '../../components/DailyCard';
import { useTheme } from '../../hooks/useTheme';
import { useAdmin } from '../../hooks/useAuth';
import { ThemeColors } from '../../utils/themeColors';
import { isScheduled } from '../../utils/contentPublish';
import { getContentCoverUrl } from '../../utils/gallery';
import { SCREEN_PADDING, CARD_GAP } from '../../utils/layout';
import { CACHE_KEY, CACHE_TTL, loadWithCache } from '../../utils/ttlCache';

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.text,
    textAlign: 'center',
  },
  headerSubtitle: {
    fontSize: 12,
    letterSpacing: 1.5,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
  },
  list: {
    paddingHorizontal: SCREEN_PADDING,
    paddingBottom: 20,
  },
  row: {
    justifyContent: 'flex-start',
    gap: CARD_GAP,
  },
  // Плитка «Свежее»: без рамки, обложка во всю ширину, текст на фоне страницы
  pin: {
    flex: 1,
    maxWidth: '49%',
    marginBottom: 12,
  },
  pinMedia: {
    width: '100%',
    aspectRatio: 4 / 5,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.primaryAlpha13,
  },
  pinImage: {
    width: '100%',
    height: '100%',
  },
  // Заглушка для материалов без фото: иконка типа и категория
  pinPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  pinPlaceholderText: {
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  pinBadge: {
    position: 'absolute',
    top: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pinBadgeScheduled: {
    left: 8,
  },
  pinBadgePremium: {
    right: 8,
  },
  pinBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#ffffff',
  },
  pinBadgeGold: {
    color: colors.gold,
  },
  pinTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.text,
    marginTop: 8,
    // Три строки — одинаковая высота плиток в ряду
    minHeight: 60,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
  },
  sectionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sectionLinkText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.primary,
  },
  loader: {
    marginTop: 60,
  },
  emptyContainer: {
    alignItems: 'center',
    marginTop: 60,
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
  categoriesSection: {
    marginBottom: 20,
  },
  categoriesSectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 12,
  },
  categoriesList: {
    gap: 8,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryAlpha13,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  categoryChipText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '500',
  },
  categoryChipCount: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '600',
  },
});

// Главный экран — лента контента
export default function HomeScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isAdmin } = useAdmin();
  const insets = useSafeAreaInsets();
  const styles = createStyles(colors);

  const [content, setContent] = useState<ContentItem[]>([]);
  const [categories, setCategories] = useState<{ name: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Прокрутка ленты к сфокусированному полю ввода (DailyCard в футере)
  const listRef = useRef<FlatList<ContentItem>>(null);
  const containerRef = useRef<ViewInstance>(null);
  const focusedNodeRef = useRef<ViewInstance | null>(null);
  const keyboardTopRef = useRef<number | null>(null);
  const contentOffsetRef = useRef(0);

  // Прокрутить ленту так, чтобы блок с полем ввода был виден над клавиатурой
  const scrollFocusedInputIntoView = useCallback(() => {
    const node = focusedNodeRef.current;
    const container = containerRef.current;
    if (!node || !container) return;

    node.measureInWindow((_nx, nodeY, _nw, nodeH) => {
      container.measureInWindow((_cx, containerY, _cw, containerH) => {
        // Нижняя граница видимой области: дно экрана или верх клавиатуры
        let visibleBottom = containerY + containerH;
        if (keyboardTopRef.current != null) {
          visibleBottom = Math.min(visibleBottom, keyboardTopRef.current);
        }
        const MARGIN = 24;
        const delta = nodeY + nodeH + MARGIN - visibleBottom;
        if (delta > 0) {
          listRef.current?.scrollToOffset({
            offset: contentOffsetRef.current + delta,
            animated: true,
          });
        }
      });
    });
  }, []);

  // Фокус на поле ввода внутри DailyCard: запоминаем блок и прокручиваем
  const handleInputFocus = useCallback(
    (node: ViewInstance | null) => {
      focusedNodeRef.current = node;
      if (node) scrollFocusedInputIntoView();
    },
    [scrollFocusedInputIntoView]
  );

  // После показа клавиатуры — прокрутка с учётом её верхней границы
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      keyboardTopRef.current = event.endCoordinates.screenY;
      // Даём кадр на ресайз окна (Android adjustResize) перед замером
      requestAnimationFrame(() => scrollFocusedInputIntoView());
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardTopRef.current = null;
      focusedNodeRef.current = null;
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [scrollFocusedInputIntoView]);

  // Загрузка контента
  const loadContent = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      // Последние 4 материала — остальное в каталоге
      const result = await loadWithCache({
        key: CACHE_KEY.homeContent,
        ttlMs: CACHE_TTL.content,
        force: isRefresh,
        fetcher: () => getContent({ limit: 4 }),
        // Кэш есть: показываем сразу, спиннер не нужен
        onCached: (cached) => {
          setContent(cached);
          setError(null);
          setLoading(false);
        },
      });

      if (!result.fromCache && result.value) {
        setContent(result.value);
        setError(null);
      }
    } catch (err) {
      console.error('Ошибка загрузки контента:', err);
      setError('Не удалось загрузить контент');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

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

  useFocusEffect(
    useCallback(() => {
      loadContent();
      loadCategories();
    }, [])
  );

  // Иконка типа контента
  const getTypeIcon = (type: ContentItem['type']) => {
    switch (type) {
      case 'article': return 'file-text-o';
      case 'video': return 'film';
      case 'audio': return 'headphones';
      case 'course': return 'book';
      default: return 'file-o';
    }
  };

  // Рендер плитки контента: обложка и заголовок
  const renderContentCard = ({ item }: { item: ContentItem }) => {
    const cover = getContentCoverUrl(item.content_data);
    const typeIcon = getTypeIcon(item.type) as any;

    return (
      <TouchableOpacity
        style={styles.pin}
        onPress={() => router.push(`/content/${item.id}`)}
        activeOpacity={0.8}
      >
        <View style={styles.pinMedia}>
          {cover ? (
            <Image source={{ uri: cover }} style={styles.pinImage} resizeMode="cover" />
          ) : (
            <View style={styles.pinPlaceholder}>
              <FontAwesome name={typeIcon} size={26} color={colors.primary} />
              {item.category ? (
                <Text style={styles.pinPlaceholderText} numberOfLines={2}>{item.category}</Text>
              ) : null}
            </View>
          )}

          {isAdmin && isScheduled(item) && (
            <View style={[styles.pinBadge, styles.pinBadgeScheduled]}>
              <Text style={styles.pinBadgeText}>Запланировано</Text>
            </View>
          )}
          {item.is_premium && (
            <View style={[styles.pinBadge, styles.pinBadgePremium]}>
              <Text style={[styles.pinBadgeText, styles.pinBadgeGold]}>Премиум</Text>
            </View>
          )}
        </View>

        <Text style={styles.pinTitle} numberOfLines={3}>{item.title}</Text>
      </TouchableOpacity>
    );
  };

  // Рендер заголовка: афиша + категории + заголовок раздела «Свежее»
  const renderHeader = () => (
    <>
      <AfishaSlider />
      {categories.length > 0 && (
        <View style={styles.categoriesSection}>
          <Text style={styles.categoriesSectionTitle}>Популярные категории</Text>
          <FlatList
            data={categories}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoriesList}
            keyExtractor={(item) => item.name}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.categoryChip}
                onPress={() => router.push({ pathname: '/(tabs)/catalog', params: { category: item.name } })}
                activeOpacity={0.7}
              >
                <FontAwesome name="tag" size={12} color={colors.primary} />
                <Text style={styles.categoryChipText}>{item.name}</Text>
                <Text style={styles.categoryChipCount}>{item.count}</Text>
              </TouchableOpacity>
            )}
          />
        </View>
      )}

      {content.length > 0 && (
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Свежее</Text>
          <TouchableOpacity
            style={styles.sectionLink}
            onPress={() => router.push('/(tabs)/catalog')}
            activeOpacity={0.7}
          >
            <Text style={styles.sectionLinkText}>Весь каталог</Text>
            <FontAwesome name="chevron-right" size={10} color={colors.primary} />
          </TouchableOpacity>
        </View>
      )}
    </>
  );

  // Пустой список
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
          <FontAwesome name="leaf" size={48} color={colors.primary} />
        <Text style={styles.emptyText}>Пока нет контента</Text>
        <Text style={styles.emptyHint}>Скоро здесь появятся практики и медитации</Text>
      </View>
    );
  };

  return (
    <View style={styles.container} ref={containerRef}>
      {/* Заголовок */}
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.headerTitle}>PULSERA | Стая</Text>
        <Text style={styles.headerSubtitle}>Путь к себе, среди своих.</Text>
      </View>

      {/* Лента */}
      <FlatList
        ref={listRef}
        data={content}
        renderItem={renderContentCard}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.list}
        ListHeaderComponent={renderHeader}
        ListFooterComponent={() => (
          <>
            <WeekCalendar />
            <DailyCard onInputFocus={handleInputFocus} />
          </>
        )}
        ListEmptyComponent={renderEmpty}
        keyboardShouldPersistTaps="handled"
        onScroll={(event) => {
          contentOffsetRef.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadContent(true)}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}
