import { create } from 'zustand';
import storage from '../utils/storage';

// Глобальный выключатель анимаций: переходы, «попы», появление карточек.
// Настройка в профиле → «Интерфейс». Хранится на устройстве.

const ANIMATIONS_KEY = '@pulsera_animations_enabled';

interface AnimationState {
  enabled: boolean;
  loaded: boolean;
  load: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
}

export const useAnimationStore = create<AnimationState>((set) => ({
  enabled: true,
  loaded: false,

  load: async () => {
    try {
      const value = await storage.getItem(ANIMATIONS_KEY);
      set({ enabled: value !== 'false', loaded: true });
    } catch {
      set({ loaded: true });
    }
  },

  setEnabled: async (enabled) => {
    // Сначала применяем — переключатель должен реагировать мгновенно
    set({ enabled });

    try {
      await storage.setItem(ANIMATIONS_KEY, String(enabled));
    } catch (error) {
      console.error('Ошибка сохранения настройки анимаций:', error);
    }
  },
}));
