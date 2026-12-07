import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal } from 'react-native';
import { useRouter } from 'expo-router';
import { FontAwesome } from '@expo/vector-icons';
import { useTheme } from '../hooks/useTheme';
import { useAnimationStore } from '../store/animationStore';
import { ThemeColors } from '../utils/themeColors';

interface PremiumGateProps {
  children: React.ReactNode;
  requiredTier: 'free' | 'path' | 'awakening';
  contentTitle?: string;
}

const tierNames: Record<string, string> = {
  free: 'Начало',
  path: 'Путь',
  awakening: 'Пробуждение',
};

const tierDescriptions: Record<string, string> = {
  path: 'Доступно участникам с расширенным доступом',
  awakening: 'Доступно участникам уровня «Пробуждение»',
};

export function PremiumGate({ children, requiredTier, contentTitle }: PremiumGateProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const animationsEnabled = useAnimationStore((s) => s.enabled);

  if (requiredTier === 'free') {
    return <>{children}</>;
  }

  const styles = createStyles(colors);

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        {children}
      </View>

      <Modal
        visible={true}
        transparent={true}
        animationType={animationsEnabled ? 'fade' : 'none'}
        statusBarTranslucent
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.closeButton} onPress={() => router.back()}>
            <FontAwesome name="arrow-left" size={16} color={colors.whiteAlpha70} />
            <Text style={styles.closeText}>Назад</Text>
          </TouchableOpacity>
          <View style={styles.lockContainer}>
            <FontAwesome name="lock" size={48} color={colors.primary} />
            <Text style={styles.title}>
              {contentTitle || 'Расширенный контент'}
            </Text>
            <Text style={styles.description}>
              {tierDescriptions[requiredTier] || 'Доступно по запросу'}
            </Text>
            <Text style={styles.tierName}>
              Доступ: «{tierNames[requiredTier]}»
            </Text>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => router.back()}
            >
              <Text style={styles.backButtonText}>Назад</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    position: 'relative',
    minHeight: 200,
  },
  content: {
    opacity: 0.3,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButton: {
    position: 'absolute',
    top: 60,
    left: 20,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    zIndex: 10,
  },
  closeText: {
    color: colors.whiteAlpha70,
    fontSize: 16,
    marginLeft: 6,
  },
  lockContainer: {
    alignItems: 'center',
    padding: 32,
    backgroundColor: colors.surfaceAlpha98,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.primaryAlpha27,
    maxWidth: 320,
    width: '90%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.text,
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  description: {
    fontSize: 14,
    color: colors.whiteAlpha70,
    marginBottom: 4,
    textAlign: 'center',
  },
  tierName: {
    fontSize: 12,
    color: colors.primary,
    marginBottom: 20,
    textAlign: 'center',
  },
  backButton: {
    backgroundColor: colors.primaryAlpha20,
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 12,
    width: '100%',
  },
  backButtonText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
});
