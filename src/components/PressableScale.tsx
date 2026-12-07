import type { ComponentProps, PropsWithChildren } from 'react';
import { Pressable, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useAnimationStore } from '../store/animationStore';

type EnteringAnimation = ComponentProps<typeof Animated.View>['entering'];

interface PressableScaleProps {
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  // До какого масштаба сжимать при нажатии
  scaleTo?: number;
  disabled?: boolean;
  entering?: EnteringAnimation;
}

// Нажимаемый блок с мягким сжатием: карточки, плитки, варианты выбора
export function PressableScale({
  onPress,
  style,
  scaleTo = 0.97,
  disabled,
  entering,
  children,
}: PropsWithChildren<PressableScaleProps>) {
  const scale = useSharedValue(1);
  const animationsEnabled = useAnimationStore((s) => s.enabled);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => {
        if (!animationsEnabled) return;
        scale.value = withTiming(scaleTo, { duration: 90 });
      }}
      onPressOut={() => {
        if (!animationsEnabled) return;
        scale.value = withSpring(1, { damping: 14, stiffness: 320 });
      }}
    >
      <Animated.View style={[style, animatedStyle]} entering={entering}>
        {children}
      </Animated.View>
    </Pressable>
  );
}
