import { create } from 'zustand';

// Сколько ответов автора пользователь ещё не открыл.
// Бейдж показывается на табе «Профиль» и в пункте «Чат с автором»,
// чтобы ответ не терялся, если push удалили вместе с другими уведомлениями.
interface ChatUnreadState {
  count: number;
  setCount: (count: number) => void;
}

export const useChatUnreadStore = create<ChatUnreadState>((set) => ({
  count: 0,
  setCount: (count) => set({ count }),
}));
