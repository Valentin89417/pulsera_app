import { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  useWindowDimensions,
  Platform,
  Image,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router/react-navigation';
import { FontAwesome } from '@expo/vector-icons';
import { getActiveBanners } from '../services/api';
import { AfishaBanner } from '../types/content';
import { useTheme } from '../hooks/useTheme';
import { ThemeColors } from '../utils/themeColors';
import { CACHE_KEY, CACHE_TTL, loadWithCache } from '../utils/ttlCache';

// Баннер выходит за горизонтальные отступы ленты главной — на всю ширину экрана
const CONTENT_PADDING = 8;
// Пропорция баннера 16:9 (такую же рекомендуется загружать в админке)
const BANNER_ASPECT_RATIO = 16 / 9;

export function AfishaSlider() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  // На широких экранах (веб) не даём баннеру съесть пол-экрана по высоте
  const bannerHeight = Platform.OS === 'web'
    ? Math.min(Math.round(screenWidth / BANNER_ASPECT_RATIO), Math.round(screenHeight * 0.5))
    : Math.round(screenWidth / BANNER_ASPECT_RATIO);

  const [banners, setBanners] = useState<AfishaBanner[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const flatListRef = useRef<FlatList>(null);

  const loadBanners = async () => {
    try {
      const result = await loadWithCache({
        key: CACHE_KEY.afisha,
        ttlMs: CACHE_TTL.afisha,
        fetcher: getActiveBanners,
        onCached: setBanners,
      });

      if (!result.fromCache && result.value) {
        setBanners(result.value);
      }
    } catch (error) {
      console.error('Ошибка загрузки афиши:', error);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadBanners();
    }, [])
  );

  const handleScroll = useCallback((event: any) => {
    const contentOffset = event.nativeEvent.contentOffset.x;
    const index = Math.round(contentOffset / screenWidth);
    setActiveIndex(index);
  }, [screenWidth]);

  const handleBannerPress = (banner: AfishaBanner) => {
    if (!banner.link_url) return;

    // Внутренняя ссылка на контент
    if (banner.link_url.startsWith('/content/')) {
      router.push(banner.link_url as any);
    } else if (banner.link_url.startsWith('http')) {
      Linking.openURL(banner.link_url);
    } else {
      router.push(banner.link_url as any);
    }
  };

  if (banners.length === 0) return null;

  return (
    <View style={styles.container}>
      <FlatList
        ref={flatListRef}
        data={banners}
        horizontal
        snapToInterval={screenWidth}
        decelerationRate="fast"
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScroll}
        keyExtractor={(item) => item.id}
        getItemLayout={(_, index) => ({
          length: screenWidth,
          offset: screenWidth * index,
          index,
        })}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.bannerWrapper, { width: screenWidth, height: bannerHeight }]}
            onPress={() => handleBannerPress(item)}
            activeOpacity={item.link_url ? 0.8 : 1}
          >
            <Image
              source={{ uri: item.image_url }}
              style={styles.bannerImage}
              resizeMode="cover"
            />
            {item.title ? (
              <View style={styles.titleOverlay}>
                <Text style={styles.bannerTitle} numberOfLines={2}>
                  {item.title}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        )}
      />

      {/* Точки-индикаторы */}
      {banners.length > 1 && (
        <View style={styles.dotsContainer}>
          {banners.map((_, index) => (
            <View
              key={index}
              style={[
                styles.dot,
                index === activeIndex && styles.dotActive,
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    marginBottom: 20,
    // Выходим за отступы ленты главной — баннер на всю ширину экрана
    marginHorizontal: -CONTENT_PADDING,
  },
  bannerWrapper: {
    overflow: 'hidden',
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  titleOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 12,
    paddingTop: 32,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  bannerTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
  },
  dotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.border,
  },
  dotActive: {
    backgroundColor: colors.primary,
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
