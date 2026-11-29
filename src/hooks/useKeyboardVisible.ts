import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

// Видимость клавиатуры.
// Нужен, чтобы не добавлять отступ под системную навигацию Android,
// когда клавиатура уже отодвинула контент: иначе над ней появится
// лишний зазор высотой с панель навигации.
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSubscription = Keyboard.addListener(showEvent, () => setVisible(true));
    const hideSubscription = Keyboard.addListener(hideEvent, () => setVisible(false));

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  return visible;
}
