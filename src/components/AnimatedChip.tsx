import { useEffect, type PropsWithChildren } from 'react';
import { Pressable, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useAnimationStore } from '../store/animationStore';

interface AnimatedChipProps {
  active: boolean;
  activeColor: string;
  inactiveColor: string;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}

// Чип-фильтр: фон плавно перетекает между состояниями, касание слегка сжимает
export function AnimatedChip({
  active,
  activeColor,
  inactiveColor,
  style,
  onPress,
  children,
}: PropsWithChildren<AnimatedChipProps>) {
  const progress = useSharedValue(active ? 1 : 0);
  const pressed = useSharedValue(1);
  const animationsEnabled = useAnimationStore((s) => s.enabled);

  useEffect(() => {
    // С выключенными анимациями фон меняется сразу
    progress.value = animationsEnabled
      ? withTiming(active ? 1 : 0, { duration: 180 })
      : active ? 1 : 0;
  }, [active, animationsEnabled, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.value,
      [0, 1],
      [inactiveColor, activeColor]
    ),
    transform: [{ scale: pressed.value }],
  }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => {
        if (!animationsEnabled) return;
        pressed.value = withTiming(0.96, { duration: 80 });
      }}
      onPressOut={() => {
        if (!animationsEnabled) return;
        pressed.value = withSpring(1, { damping: 14, stiffness: 320 });
      }}
    >
      <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}
