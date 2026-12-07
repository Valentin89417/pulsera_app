import { TouchableOpacity, View, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { FontAwesome } from '@expo/vector-icons';
import { useDownloadStore } from '../store/downloadStore';
import { useTheme } from '../hooks/useTheme';
import { useAnimationStore } from '../store/animationStore';
import { ThemeColors } from '../utils/themeColors';
import { ContentItem } from '../types';

interface DownloadButtonProps {
  item: ContentItem;
  size?: 'small' | 'medium';
  // Коричневый бордер вокруг кнопки (карточки каталога)
  bordered?: boolean;
}

export function DownloadButton({ item, size = 'medium', bordered }: DownloadButtonProps) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const animationsEnabled = useAnimationStore((s) => s.enabled);
  // Подписываемся напрямую на store — перерендер при изменении downloadedIds/downloadingIds
  const downloadedIds = useDownloadStore((s) => s.downloadedIds);
  const downloadingIds = useDownloadStore((s) => s.downloadingIds);
  const toggleDownload = useDownloadStore((s) => s.toggleDownload);

  const downloaded = downloadedIds.has(item.id);
  const downloading = downloadingIds.has(item.id);

  const handlePress = async () => {
    if (downloading) return;

    // Если уже скачано — спрашиваем удалить ли
    if (downloaded) {
      Alert.alert(
        'Удалить из кэша?',
        `Удалить «${item.title}» из скачанного?`,
        [
          { text: 'Отмена', style: 'cancel' },
          {
            text: 'Удалить',
            style: 'destructive',
            onPress: () => toggleDownload(item),
          },
        ]
      );
      return;
    }

    // Скачиваем
    await toggleDownload(item);
  };

  const iconSize = size === 'small' ? 18 : 22;

  // Ключ состояния: смена иконки идёт кроссфейдом облако → спиннер → галочка
  const stateKey = downloading ? 'downloading' : downloaded ? 'done' : 'idle';

  const icon = downloading ? (
    <ActivityIndicator size="small" color={colors.primary} />
  ) : (
    <FontAwesome
      name={(downloaded ? 'check-circle' : 'cloud-download') as any}
      size={iconSize}
      color={colors.primary}
    />
  );

  return (
    <TouchableOpacity
      style={[styles.button, size === 'small' && styles.buttonSmall, bordered && styles.buttonBordered]}
      onPress={handlePress}
      disabled={downloading}
      activeOpacity={0.8}
    >
      <View style={{ width: iconSize, height: iconSize, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          key={stateKey}
          entering={animationsEnabled ? FadeIn.duration(180) : undefined}
          exiting={animationsEnabled ? FadeOut.duration(120) : undefined}
          style={styles.iconLayer}
        >
          {icon}
        </Animated.View>
      </View>
    </TouchableOpacity>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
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
    iconLayer: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
