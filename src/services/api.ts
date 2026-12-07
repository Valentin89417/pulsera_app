import { supabase, Database } from './supabase';
import {
  CommentWithAuthor,
  AfishaBanner,
  AfishaBannerInsert,
  AfishaBannerUpdate,
  DailyCard,
  DailyCardInsert,
  DailyCardResponse,
  DailyCardResponseInsert,
} from '../types/content';
import {
  MakDeck,
  MakDeckUpdate,
  MakCard,
  MakCardInput,
  AvailableMakDeck,
  QuietQuestionFeedItem,
  QuietQuestionView,
  QuietAnswerView,
  AdminQuietQuestion,
  CreateQuietQuestionResult,
} from '../types/quiet';
import { deleteContentFiles } from '../utils/upload';
import { removeDownload } from '../utils/offlineCache';
import { invalidateCache } from '../utils/ttlCache';

// Типы для таблиц
type Profile = Database['public']['Tables']['profiles']['Row'];
type Content = Database['public']['Tables']['content']['Row'];
type UserContentProgress = Database['public']['Tables']['user_content_progress']['Row'];
type Bookmark = Database['public']['Tables']['bookmarks']['Row'];
type Comment = Database['public']['Tables']['comments']['Row'];
type ChatMessage = Database['public']['Tables']['chat_messages']['Row'];
type Subscription = Database['public']['Tables']['subscriptions']['Row'];

// ============================================
// ПРОФИЛИ
// ============================================

// Получить профиль пользователя
export const getProfile = async (userId: string): Promise<Profile | null> => {
  try {
    // Сначала пытаемся получить профиль
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error('Ошибка получения профиля:', error.message);
      return null;
    }

    // Если профиль есть — возвращаем
    if (data) {
      return data;
    }

    // Если профиля нет — создаём (на случай если триггер не сработал)
    const { data: newProfile, error: insertError } = await supabase
      .from('profiles')
      .insert({ id: userId })
      .select()
      .single();

    if (insertError) {
      console.error('Ошибка создания профиля:', insertError.message);
      return null;
    }

    return newProfile;
  } catch (error) {
    console.error('Неожиданная ошибка при получении профиля:', error);
    return null;
  }
};

// Обновить профиль пользователя
export const updateProfile = async (
  userId: string,
  updates: Partial<Pick<Profile, 'display_name' | 'avatar_url' | 'phone' | 'birthday'>>
): Promise<Profile | null> => {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', userId)
      .select()
      .single();

    if (error) {
      console.error('Ошибка обновления профиля:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении профиля:', error);
    return null;
  }
};

// ============================================
// КОНТЕНТ
// ============================================

// Получить список контента с фильтрацией
export const getContent = async (options?: {
  type?: Content['type'];
  category?: string;
  isPremium?: boolean;
  limit?: number;
  offset?: number;
}): Promise<Content[]> => {
  try {
    let query = supabase.from('content').select('*');

    if (options?.type) {
      query = query.eq('type', options.type);
    }
    if (options?.category) {
      query = query.eq('category', options.category);
    }
    if (options?.isPremium !== undefined) {
      query = query.eq('is_premium', options.isPremium);
    }
    if (options?.limit) {
      query = query.limit(options.limit);
    }
    if (options?.offset) {
      query = query.range(options.offset, options.offset + (options.limit || 10) - 1);
    }

    // Свежие публикации сверху; у админа запланированные материалы
    // (published_at в будущем) оказываются в начале ленты
    const { data, error } = await query.order('published_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения контента:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении контента:', error);
    return [];
  }
};

// Получить категории с количеством использований
export const getCategories = async (): Promise<{ name: string; count: number }[]> => {
  try {
    const { data, error } = await supabase
      .from('content')
      .select('category')
      .not('category', 'is', null);

    if (error) {
      console.error('Ошибка получения категорий:', error.message);
      return [];
    }

    const counts = new Map<string, number>();
    for (const row of data) {
      if (row.category) {
        counts.set(row.category, (counts.get(row.category) || 0) + 1);
      }
    }

    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  } catch (error) {
    console.error('Неожиданная ошибка при получении категорий:', error);
    return [];
  }
};

// Получить контент по ID
export const getContentById = async (contentId: string): Promise<Content | null> => {
  try {
    const { data, error } = await supabase
      .from('content')
      .select('*')
      .eq('id', contentId)
      .single();

    if (error) {
      console.error('Ошибка получения контента:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при получении контента:', error);
    return null;
  }
};

// Проверить какие ID контента существуют в Supabase
export const getExistingContentIds = async (ids: string[]): Promise<Set<string>> => {
  if (ids.length === 0) return new Set();
  try {
    const { data, error } = await supabase
      .from('content')
      .select('id')
      .in('id', ids);

    if (error) {
      console.error('Ошибка проверки контента:', error.message);
      return new Set(ids); // при ошибке считаем все существующими
    }

    return new Set(data.map(c => c.id));
  } catch {
    return new Set(ids);
  }
};

// Создать контент
export const createContent = async (data: {
  title: string;
  description?: string;
  type: Content['type'];
  category: string;
  content_data?: Record<string, unknown>;
  is_premium?: boolean;
  subscription_tier?: Content['subscription_tier'];
  published_at?: string;
}): Promise<Content | null> => {
  try {
    const { data: newContent, error } = await supabase
      .from('content')
      .insert(data)
      .select()
      .single();

    if (error) {
      console.error('Ошибка создания контента:', error.message);
      return null;
    }

    // Главная и каталог закэшированы: после публикации показываем сразу
    invalidateCache('content');
    invalidateCache('categories');

    return newContent;
  } catch (error) {
    console.error('Неожиданная ошибка при создании контента:', error);
    return null;
  }
};

// Обновить контент
export const updateContent = async (
  contentId: string,
  updates: Partial<Pick<Content, 'title' | 'description' | 'type' | 'category' | 'content_data' | 'is_premium' | 'subscription_tier' | 'published_at'>>
): Promise<Content | null> => {
  try {
    const { data, error } = await supabase
      .from('content')
      .update(updates)
      .eq('id', contentId)
      .select()
      .single();

    if (error) {
      console.error('Ошибка обновления контента:', error.message);
      return null;
    }

    invalidateCache('content');
    invalidateCache('categories');

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении контента:', error);
    return null;
  }
};

// Удалить контент
export const deleteContent = async (contentId: string): Promise<boolean> => {
  try {
    // Получаем контент перед удалением (нужны данные о файлах)
    const { data: content, error: fetchError } = await supabase
      .from('content')
      .select('content_data')
      .eq('id', contentId)
      .single();

    if (fetchError) {
      console.error('Ошибка получения контента для удаления файлов:', fetchError.message);
    }

    // Удаляем связанные файлы из WordPress Media Library
    if (content?.content_data) {
      await deleteContentFiles(content.content_data as Record<string, unknown>);
    }

    // Удаляем запись из Supabase
    const { error } = await supabase
      .from('content')
      .delete()
      .eq('id', contentId);

    if (error) {
      console.error('Ошибка удаления контента:', error.message);
      return false;
    }

    // Удаляем локальный кэш (скачанные файлы)
    await removeDownload(contentId);

    invalidateCache('content');
    invalidateCache('categories');

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении контента:', error);
    return false;
  }
};

// ============================================
// ПРОГРЕСС ПОЛЬЗОВАТЕЛЯ
// ============================================

// Получить прогресс пользователя по контенту
export const getUserProgress = async (
  userId: string,
  contentId: string
): Promise<UserContentProgress | null> => {
  try {
    const { data, error } = await supabase
      .from('user_content_progress')
      .select('*')
      .eq('user_id', userId)
      .eq('content_id', contentId)
      .single();

    if (error) {
      console.error('Ошибка получения прогресса:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при получении прогресса:', error);
    return null;
  }
};

// Обновить прогресс пользователя
export const updateUserProgress = async (
  userId: string,
  contentId: string,
  progress: number,
  lastPosition?: number
): Promise<UserContentProgress | null> => {
  try {
    const { data, error } = await supabase
      .from('user_content_progress')
      .upsert({
        user_id: userId,
        content_id: contentId,
        progress,
        last_position: lastPosition || 0,
      })
      .select()
      .single();

    if (error) {
      console.error('Ошибка обновления прогресса:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении прогресса:', error);
    return null;
  }
};

// ============================================
// ЗАКЛАДКИ
// ============================================

// Добавить закладку
export const addBookmark = async (userId: string, contentId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('bookmarks')
      .insert({ user_id: userId, content_id: contentId });

    if (error) {
      console.error('Ошибка добавления закладки:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при добавлении закладки:', error);
    return false;
  }
};

// Удалить закладку
export const removeBookmark = async (userId: string, contentId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('bookmarks')
      .delete()
      .eq('user_id', userId)
      .eq('content_id', contentId);

    if (error) {
      console.error('Ошибка удаления закладки:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении закладки:', error);
    return false;
  }
};

// Проверить, есть ли закладка
export const isBookmarked = async (userId: string, contentId: string): Promise<boolean> => {
  try {
    const { count, error } = await supabase
      .from('bookmarks')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('content_id', contentId);

    if (error) {
      console.error('Ошибка проверки закладки:', error.message);
      return false;
    }

    return (count || 0) > 0;
  } catch (error) {
    console.error('Неожиданная ошибка при проверке закладки:', error);
    return false;
  }
};

// Получить все закладки пользователя
export const getUserBookmarks = async (userId: string): Promise<Bookmark[]> => {
  try {
    const { data, error } = await supabase
      .from('bookmarks')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения закладок:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении закладок:', error);
    return [];
  }
};

// ============================================
// КОММЕНТАРИИ
// ============================================

// Получить комментарии к контенту (с именем автора)
export const getContentComments = async (contentId: string): Promise<CommentWithAuthor[]> => {
  try {
    // Получаем комментарии
    const { data: comments, error } = await supabase
      .from('comments')
      .select('*')
      .eq('content_id', contentId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Ошибка получения комментариев:', error.message);
      return [];
    }

    if (!comments || comments.length === 0) return [];

    // Получаем уникальные user_id и parent_id
    const userIds = [...new Set(comments.map(c => c.user_id))];
    const parentIds = [...new Set(comments.filter(c => c.parent_id).map(c => c.parent_id!))];

    // Получаем профили авторов
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, display_name')
      .in('id', userIds);

    // Получаем родительские комментарии
    const { data: parentComments } = parentIds.length > 0
      ? await supabase
          .from('comments')
          .select('id, text')
          .in('id', parentIds)
      : { data: [] };

    // Создаём мапы
    const profilesMap = new Map(profiles?.map(p => [p.id, p]) || []);
    const parentsMap = new Map(parentComments?.map(c => [c.id, c]) || []);

    // Объединяем данные
    return comments.map(comment => ({
      ...comment,
      profiles: profilesMap.get(comment.user_id) || null,
      parent_text: comment.parent_id ? parentsMap.get(comment.parent_id)?.text || null : null,
    })) as CommentWithAuthor[];
  } catch (error) {
    console.error('Неожиданная ошибка при получении комментариев:', error);
    return [];
  }
};

// Добавить комментарий
export const addComment = async (
  userId: string,
  contentId: string,
  text: string,
  parentId?: string
): Promise<Comment | null> => {
  try {
    const { data, error } = await supabase
      .from('comments')
      .insert({
        user_id: userId,
        content_id: contentId,
        text,
        parent_id: parentId || null,
      })
      .select()
      .single();

    if (error) {
      console.error('Ошибка добавления комментария:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при добавлении комментария:', error);
    return null;
  }
};

// ============================================
// КОММЕНТАРИИ (АДМИН)
// ============================================

// Тип комментария с автором и названием контента
export interface AdminComment {
  id: string;
  user_id: string;
  content_id: string;
  text: string;
  parent_id: string | null;
  created_at: string;
  author_name: string | null;
  content_title: string | null;
  content_type: string | null;
}

// Получить все комментарии (для админа)
export const getAllComments = async (): Promise<AdminComment[]> => {
  try {
    // Получаем все комментарии
    const { data: comments, error } = await supabase
      .from('comments')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения комментариев:', error.message);
      return [];
    }

    if (!comments || comments.length === 0) return [];

    // Получаем уникальные user_id и content_id
    const userIds = [...new Set(comments.map(c => c.user_id))];
    const contentIds = [...new Set(comments.map(c => c.content_id))];

    // Получаем профили авторов
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, display_name')
      .in('id', userIds);

    // Получаем контент
    const { data: contents } = await supabase
      .from('content')
      .select('id, title, type')
      .in('id', contentIds);

    // Создаём мапы
    const profilesMap = new Map(profiles?.map(p => [p.id, p]) || []);
    const contentsMap = new Map(contents?.map(c => [c.id, c]) || []);

    // Объединяем данные
    return comments.map(comment => ({
      ...comment,
      author_name: profilesMap.get(comment.user_id)?.display_name || null,
      content_title: contentsMap.get(comment.content_id)?.title || null,
      content_type: contentsMap.get(comment.content_id)?.type || null,
    }));
  } catch (error) {
    console.error('Неожиданная ошибка при получении комментариев:', error);
    return [];
  }
};

// Удалить комментарий (для админа)
export const deleteComment = async (commentId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('comments')
      .delete()
      .eq('id', commentId);

    if (error) {
      console.error('Ошибка удаления комментария:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении комментария:', error);
    return false;
  }
};

// Обновить комментарий
export const updateComment = async (commentId: string, text: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('comments')
      .update({ text })
      .eq('id', commentId);

    if (error) {
      console.error('Ошибка обновления комментария:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении комментария:', error);
    return false;
  }
};

// ============================================
// ЧАТ
// ============================================

// Получить сообщения чата пользователя
export const getChatMessages = async (userId: string): Promise<ChatMessage[]> => {
  try {
    const { data, error } = await supabase
      .from('chat_messages')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Ошибка получения сообщений чата:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении сообщений чата:', error);
    return [];
  }
};

// Отправить сообщение в чат
export const sendChatMessage = async (
  userId: string,
  message: string,
  sender: 'user' | 'author' = 'user'
): Promise<ChatMessage | null> => {
  try {
    const { data, error } = await supabase
      .from('chat_messages')
      .insert({ user_id: userId, message, sender })
      .select()
      .single();

    if (error) {
      console.error('Ошибка отправки сообщения:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при отправке сообщения:', error);
    return null;
  }
};

// Редактировать сообщение
export const editChatMessage = async (messageId: string, newMessage: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('chat_messages')
      .update({ message: newMessage, edited: true })
      .eq('id', messageId);

    if (error) {
      console.error('Ошибка редактирования сообщения:', error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при редактировании:', error);
    return false;
  }
};

// Удалить сообщение
export const deleteChatMessage = async (messageId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('chat_messages')
      .delete()
      .eq('id', messageId);

    if (error) {
      console.error('Ошибка удаления сообщения:', error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении:', error);
    return false;
  }
};

// Тип: пользователь чата с последним сообщением (для админа)
export interface AdminChatUser {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  last_message: string;
  last_message_at: string;
  unread_count: number;
}

// Получить список пользователей чата (для админа)
export const getAdminChatUsers = async (): Promise<AdminChatUser[]> => {
  try {
    // Получаем все уникальные user_id из чата
    const { data: chatData, error: chatError } = await supabase
      .from('chat_messages')
      .select('user_id')
      .order('created_at', { ascending: false });

    if (chatError) {
      console.error('Ошибка получения пользователей чата:', chatError.message);
      return [];
    }

    if (!chatData || chatData.length === 0) return [];

    const uniqueUserIds = [...new Set(chatData.map(c => c.user_id))];

    // Получаем профили
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, display_name, avatar_url')
      .in('id', uniqueUserIds);

    const profilesMap = new Map(profiles?.map(p => [p.id, p]) || []);

    // Для каждого пользователя получаем последнее сообщение и непрочитанные
    const result: AdminChatUser[] = [];

    for (const userId of uniqueUserIds) {
      // Последнее сообщение
      const { data: lastMsg } = await supabase
        .from('chat_messages')
        .select('message, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      // Непрочитанные сообщения (от пользователя, которые автор ещё не видел)
      const { count } = await supabase
        .from('chat_messages')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('sender', 'user')
        .eq('read', false);

      const profile = profilesMap.get(userId);
      result.push({
        user_id: userId,
        display_name: profile?.display_name || null,
        avatar_url: profile?.avatar_url || null,
        last_message: lastMsg?.message || '',
        last_message_at: lastMsg?.created_at || '',
        unread_count: count || 0,
      });
    }

    // Сортируем по дате последнего сообщения
    result.sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());

    return result;
  } catch (error) {
    console.error('Неожиданная ошибка при получении пользователей чата:', error);
    return [];
  }
};

// Получить сообщения чата для админа (все сообщения диалога)
export const getAdminChatMessages = async (userId: string): Promise<ChatMessage[]> => {
  try {
    const { data, error } = await supabase
      .from('chat_messages')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Ошибка получения сообщений чата (админ):', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении сообщений чата (админ):', error);
    return [];
  }
};

// Отметить сообщения пользователя как прочитанные
export const markChatAsRead = async (userId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('chat_messages')
      .update({ read: true })
      .eq('user_id', userId)
      .eq('sender', 'user')
      .eq('read', false);

    if (error) {
      console.error('Ошибка отметки сообщений как прочитанных:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при отметке сообщений:', error);
    return false;
  }
};

// Пользователь отмечает сообщения автора как прочитанные
export const markAuthorMessagesAsRead = async (userId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('chat_messages')
      .update({ read: true })
      .eq('user_id', userId)
      .eq('sender', 'author')
      .eq('read', false);

    if (error) {
      console.error('Ошибка отметки сообщений автора как прочитанных:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при отметке сообщений автора:', error);
    return false;
  }
};

// Сколько ответов автора пользователь ещё не открыл: бейдж в профиле и на табе
export const getUnreadAuthorMessagesCount = async (userId: string): Promise<number> => {
  try {
    const { count, error } = await supabase
      .from('chat_messages')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('sender', 'author')
      .eq('read', false);

    if (error) {
      console.error('Ошибка подсчёта непрочитанных сообщений:', error.message);
      return 0;
    }

    return count ?? 0;
  } catch (error) {
    console.error('Неожиданная ошибка при подсчёте непрочитанных:', error);
    return 0;
  }
};

// Удалить чат с пользователем (все сообщения)
export const deleteChat = async (userId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('chat_messages')
      .delete()
      .eq('user_id', userId);

    if (error) {
      console.error('Ошибка удаления чата:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении чата:', error);
    return false;
  }
};

// ============================================
// ЧАТ СООБЩЕСТВА
// ============================================

// Тип сообщения чата сообщества с профилем автора
export type CommunityMessage = Database['public']['Tables']['community_messages']['Row'];

export interface CommunityMessageWithProfile extends CommunityMessage {
  profiles: { display_name: string | null; avatar_url: string | null } | null;
}

// Получить сообщения чата сообщества (пагинация)
export const getCommunityMessages = async (limit: number = 50, before?: string): Promise<CommunityMessageWithProfile[]> => {
  try {
    let query = supabase
      .from('community_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (before) {
      query = query.lt('created_at', before);
    }

    const { data: messages, error } = await query;

    if (error) {
      console.error('Ошибка получения сообщений сообщества:', error.message);
      return [];
    }

    if (!messages || messages.length === 0) return [];

    // Получаем уникальные user_id
    const uniqueUserIds = [...new Set(messages.map(m => m.user_id))];

    // Загружаем профили отдельно (нет FK в schema cache)
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, display_name, avatar_url')
      .in('id', uniqueUserIds);

    // Создаём мапу профилей
    const profilesMap = new Map<string, { display_name: string | null; avatar_url: string | null }>();
    if (profiles) {
      profiles.forEach(p => profilesMap.set(p.id, { display_name: p.display_name, avatar_url: p.avatar_url }));
    }

    // Связываем сообщения с профилями
    const result: CommunityMessageWithProfile[] = messages.map(m => ({
      ...m,
      profiles: profilesMap.get(m.user_id) || null,
    })).reverse();

    return result;
  } catch (error) {
    console.error('Неожиданная ошибка при получении сообщений сообщества:', error);
    return [];
  }
};

// Отправить сообщение в чат сообщества
export const sendCommunityMessage = async (userId: string, message: string): Promise<CommunityMessage | null> => {
  try {
    const { data, error } = await supabase
      .from('community_messages')
      .insert({ user_id: userId, message })
      .select()
      .single();

    if (error) {
      console.error('Ошибка отправки сообщения в сообщество:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при отправке сообщения в сообщество:', error);
    return null;
  }
};

// Редактировать сообщение сообщества
export const editCommunityMessage = async (messageId: string, newMessage: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('community_messages')
      .update({ message: newMessage, edited: true })
      .eq('id', messageId);

    if (error) {
      console.error('Ошибка редактирования сообщения сообщества:', error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при редактировании сообщения сообщества:', error);
    return false;
  }
};

// Удалить сообщение сообщества
export const deleteCommunityMessage = async (messageId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('community_messages')
      .delete()
      .eq('id', messageId);

    if (error) {
      console.error('Ошибка удаления сообщения сообщества:', error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении сообщения сообщества:', error);
    return false;
  }
};

// ============================================
// СТАТЬИ ДЛЯ АВТОДОПОЛНЕНИЯ @ В ЧАТЕ
// ============================================

// Тип статьи для автодополнения
export interface ArticleMention {
  id: string;
  title: string;
  type: Content['type'];
}

// Получить последние N статей для автодополнения
export const getPopularArticles = async (limit: number = 5): Promise<ArticleMention[]> => {
  try {
    const { data, error } = await supabase
      .from('content')
      .select('id, title, type')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Ошибка получения статей:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении статей:', error);
    return [];
  }
};

// Поиск статей по началу названия
export const searchArticles = async (query: string): Promise<ArticleMention[]> => {
  try {
    const { data, error } = await supabase
      .from('content')
      .select('id, title, type')
      .ilike('title', `${query}%`)
      .order('created_at', { ascending: false })
      .limit(5);

    if (error) {
      console.error('Ошибка поиска статей:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при поиске статей:', error);
    return [];
  }
};

// ============================================
// ПОДПИСКИ
// ============================================

// Получить подписку пользователя
export const getUserSubscription = async (userId: string): Promise<Subscription | null> => {
  try {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (error) {
      console.error('Ошибка получения подписки:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при получении подписки:', error);
    return null;
  }
};

// Проверить, активна ли подписка
export const isSubscriptionActive = async (userId: string): Promise<boolean> => {
  try {
    const subscription = await getUserSubscription(userId);
    
    if (!subscription) {
      return false;
    }

    return subscription.status === 'active' && new Date(subscription.expires_at) > new Date();
  } catch (error) {
    console.error('Неожиданная ошибка при проверке подписки:', error);
    return false;
  }
};

// ============================================
// УПРАВЛЕНИЕ ПОЛЬЗОВАТЕЛЯМИ (АДМИН)
// ============================================

// Тип: пользователь для админ-панели
export interface AdminUser {
  id: string;
  email: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: string | null;
  subscription_tier: string | null;
  subscription_expires_at: string | null;
  created_at: string | null;
}

// Получить всех пользователей (для админа)
export const getAllUsers = async (): Promise<AdminUser[]> => {
  try {
    // Получаем все профили
    const { data: profiles, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения пользователей:', error.message);
      return [];
    }

    if (!profiles || profiles.length === 0) return [];

    return profiles.map(p => ({
      id: p.id,
      email: null, // email хранится в auth.users, не в profiles
      display_name: p.display_name,
      avatar_url: p.avatar_url,
      role: p.role,
      subscription_tier: p.subscription_tier,
      subscription_expires_at: p.subscription_expires_at,
      created_at: p.created_at,
    }));
  } catch (error) {
    console.error('Неожиданная ошибка при получении пользователей:', error);
    return [];
  }
};

// Обновить роль пользователя (admin/user)
export const updateUserRole = async (
  userId: string,
  role: 'admin' | 'user'
): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('profiles')
      .update({ role })
      .eq('id', userId);

    if (error) {
      console.error('Ошибка обновления роли:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении роли:', error);
    return false;
  }
};

// Обновить подписку пользователя
export const updateUserSubscription = async (
  userId: string,
  tier: 'free' | 'path' | 'awakening',
  expiresAt?: string | null
): Promise<boolean> => {
  try {
    const updateData: { subscription_tier: string; subscription_expires_at?: string | null } = {
      subscription_tier: tier,
    };
    if (expiresAt !== undefined) {
      updateData.subscription_expires_at = expiresAt;
    }

    const { error } = await supabase
      .from('profiles')
      .update(updateData)
      .eq('id', userId);

    if (error) {
      console.error('Ошибка обновления подписки:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении подписки:', error);
    return false;
  }
};

// ============================================
// ЭКСПОРТ ЧАТА В MARKDOWN
// ============================================

// Форматирование даты для экспорта: [DD.MM.YYYY HH:MM]
const formatDateForExport = (dateStr: string): string => {
  const date = new Date(dateStr);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}.${month}.${year} ${hours}:${minutes}`;
};

// Обработка ссылок на статьи в тексте для экспорта
const formatMessageForExport = (text: string): string => {
  // Заменяем [{title|uuid}] на «Название статьи»
  return text.replace(/\[\{([^\]|]+)\|([a-f0-9-]+)\}\]/g, '«$1»');
};

// Получить имя текущего пользователя (автора/админа)
const getCurrentUserName = async (): Promise<string> => {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 'Автор';

    const profile = await getProfile(user.id);
    return profile?.display_name || 'Автор';
  } catch {
    return 'Автор';
  }
};

// Генерация Markdown содержимого чата
export const exportChatToMarkdown = async (userId: string): Promise<string | null> => {
  try {
    const [messages, userProfile, authorName] = await Promise.all([
      getAdminChatMessages(userId),
      getProfile(userId),
      getCurrentUserName(),
    ]);

    const userName = userProfile?.display_name || 'Пользователь';
    const now = new Date().toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    let md = `### Чат с ${userName}\n`;
    md += `*Экспортировано: ${now}*\n\n`;
    md += `---\n\n`;

    for (const msg of messages) {
      const senderName = msg.sender === 'author' ? authorName : userName;
      const date = formatDateForExport(msg.created_at);
      const text = formatMessageForExport(msg.message);
      const edited = msg.edited ? ' *(ред.)*' : '';

      md += `**[${date}] ${senderName}:**\n`;
      md += `${text}${edited}\n\n`;
    }

    return md;
  } catch (error) {
    console.error('Ошибка экспорта чата:', error);
    return null;
  }
};

// Шаринг чата как .md файл
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

export const shareChatAsMarkdown = async (userId: string, userName: string): Promise<boolean> => {
  try {
    const mdContent = await exportChatToMarkdown(userId);
    if (!mdContent) return false;

    // Безопасное имя файла
    const safeName = (userName || 'user').replace(/[^a-zA-Zа-яА-Я0-9]/g, '_').slice(0, 30);
    const timestamp = new Date().toISOString().slice(0, 10);
    const fileName = `chat_${safeName}_${timestamp}.md`;
    const filePath = `${FileSystem.cacheDirectory}${fileName}`;

    // Записываем во временную папку
    await FileSystem.writeAsStringAsync(filePath, mdContent, {
      encoding: FileSystem.EncodingType.UTF8,
    });

    // Проверяем доступность шаринга
    if (!(await Sharing.isAvailableAsync())) {
      console.error('Шаринг недоступен на этом устройстве');
      return false;
    }

    // Шарим файл
    await Sharing.shareAsync(filePath, {
      mimeType: 'text/markdown',
      dialogTitle: `Экспорт чата с ${userName}`,
      UTI: 'net.daringfireball.markdown',
    });

    return true;
  } catch (error) {
    console.error('Ошибка шаринга чата:', error);
    return false;
  }
};

// ============================================
// ПРИСУТСТВИЕ (для серверной фильтрации push)
// ============================================
// Сервер (Edge Function push-send) не присылает push о сообщении,
// если получатель прямо сейчас на этом экране. Раньше это проверялось
// по Zustand на устройстве отправителя и не работало.

// screen: 'chat' | 'slet-chat' | 'admin-chat:<userId>' | null — любой другой экран
export const updatePresence = async (
  userId: string,
  screen: string | null
): Promise<void> => {
  try {
    const { error } = await supabase
      .from('profiles')
      .update({
        active_screen: screen,
        last_active_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (error) {
      console.error('Ошибка обновления присутствия:', error.message);
    }
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении присутствия:', error);
  }
};

// ==================== АФИША ====================

// Получить активные баннеры афиши (для главной)
export const getActiveBanners = async (): Promise<AfishaBanner[]> => {
  try {
    const { data, error } = await supabase
      .from('afisha_banners')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Ошибка получения баннеров афиши:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении баннеров афиши:', error);
    return [];
  }
};

// Получить все баннеры афиши (для админки)
export const getAllBanners = async (): Promise<AfishaBanner[]> => {
  try {
    const { data, error } = await supabase
      .from('afisha_banners')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Ошибка получения баннеров:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении баннеров:', error);
    return [];
  }
};

// Создать баннер афиши
export const createAfishaBanner = async (
  banner: AfishaBannerInsert
): Promise<AfishaBanner | null> => {
  try {
    const { data, error } = await supabase
      .from('afisha_banners')
      .insert(banner)
      .select()
      .single();

    if (error) {
      console.error('Ошибка создания баннера:', error.message);
      return null;
    }

    invalidateCache('afisha');

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при создании баннера:', error);
    return null;
  }
};

// Обновить баннер афиши
export const updateAfishaBanner = async (
  id: string,
  updates: AfishaBannerUpdate
): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('afisha_banners')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('Ошибка обновления баннера:', error.message);
      return false;
    }

    invalidateCache('afisha');

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении баннера:', error);
    return false;
  }
};

// Удалить баннер афиши
export const deleteAfishaBanner = async (id: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('afisha_banners')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Ошибка удаления баннера:', error.message);
      return false;
    }

    invalidateCache('afisha');

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении баннера:', error);
    return false;
  }
};

// Обновить порядок баннеров
export const reorderAfishaBanners = async (ids: string[]): Promise<boolean> => {
  try {
    const updates = ids.map((id, index) =>
      supabase
        .from('afisha_banners')
        .update({ sort_order: index })
        .eq('id', id)
    );

    await Promise.all(updates);
    invalidateCache('afisha');
    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при сортировке баннеров:', error);
    return false;
  }
};

// ============================================
// НАСТРОЙКИ ПРИЛОЖЕНИЯ
// ============================================

// Получить настройку по ключу
export const getSetting = async (key: string): Promise<string | null> => {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();

    if (error) {
      console.error('Ошибка получения настройки:', error.message);
      return null;
    }

    return data?.value ?? null;
  } catch (error) {
    console.error('Неожиданная ошибка при получении настройки:', error);
    return null;
  }
};

// Установить настройку (admin only)
export const setSetting = async (key: string, value: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });

    if (error) {
      console.error('Ошибка сохранения настройки:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при сохранении настройки:', error);
    return false;
  }
};

// ============================================
// СЛОВО СТАИ — ежедневные карточки
// ============================================

// Получить карточку дня (по месяцу+дню, цикличность по годам)
export const getTodaysCard = async (): Promise<DailyCard | null> => {
  try {
    const now = new Date();
    const targetMonth = now.getMonth() + 1; // 1-12
    const targetDay = now.getDate(); // 1-31

    // Загружаем все карточки и фильтруем на клиенте
    // (PostgREST не поддерживает EXTRACT в фильтрах)
    const { data, error } = await supabase
      .from('daily_cards')
      .select('*')
      .order('card_date', { ascending: false });

    if (error) {
      console.error('Ошибка получения карточки дня:', error.message);
      return null;
    }

    if (!data || data.length === 0) return null;

    // Находим карточку с совпадающим месяцом+днём
    const match = data.find((card) => {
      const [y, m, d] = card.card_date.split('-').map(Number);
      return m === targetMonth && d === targetDay;
    });

    return match || null;
  } catch (error) {
    console.error('Неожиданная ошибка при получении карточки дня:', error);
    return null;
  }
};

// Получить все карточки (для админки)
export const getAllDailyCards = async (): Promise<DailyCard[]> => {
  try {
    const { data, error } = await supabase
      .from('daily_cards')
      .select('*')
      .order('card_date', { ascending: false });

    if (error) {
      console.error('Ошибка получения карточек:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении карточек:', error);
    return [];
  }
};

// Создать карточку
export const createDailyCard = async (card: DailyCardInsert): Promise<DailyCard | null> => {
  try {
    const { data, error } = await supabase
      .from('daily_cards')
      .insert(card)
      .select()
      .single();

    if (error) {
      console.error('Ошибка создания карточки:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при создании карточки:', error);
    return null;
  }
};

// Обновить карточку
export const updateDailyCard = async (
  id: string,
  updates: Partial<Pick<DailyCard, 'title' | 'image_url' | 'image_filename' | 'photo_question' | 'summary_questions' | 'audio_url' | 'audio_filename' | 'card_date'>>
): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('daily_cards')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('Ошибка обновления карточки:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении карточки:', error);
    return false;
  }
};

// Удалить карточку
export const deleteDailyCard = async (id: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('daily_cards')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Ошибка удаления карточки:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении карточки:', error);
    return false;
  }
};

// ============================================
// ОТВЕТЫ НА КАРТОЧКИ
// ============================================

// Проверить, отвечал ли пользователь
export const getUserCardResponse = async (
  userId: string,
  cardId: string,
  responseType: 'photo' | 'summary',
  questionIndex?: number
): Promise<DailyCardResponse | null> => {
  try {
    let query = supabase
      .from('daily_card_responses')
      .select('*')
      .eq('user_id', userId)
      .eq('card_id', cardId)
      .eq('response_type', responseType);

    if (responseType === 'summary' && questionIndex !== undefined) {
      query = query.eq('question_index', questionIndex);
    } else if (responseType === 'photo') {
      query = query.is('question_index', null);
    }

    const { data, error } = await query.maybeSingle();

    if (error) {
      console.error('Ошибка проверки ответа:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при проверке ответа:', error);
    return null;
  }
};

// Создать ответ
export const createDailyCardResponse = async (
  response: DailyCardResponseInsert
): Promise<DailyCardResponse | null> => {
  try {
    const { data, error } = await supabase
      .from('daily_card_responses')
      .insert(response)
      .select()
      .single();

    if (error) {
      console.error('Ошибка создания ответа:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при создании ответа:', error);
    return null;
  }
};

// Получить записи дневника пользователя
export const getUserDiaryEntries = async (
  userId: string
): Promise<{ card: DailyCard; responses: DailyCardResponse[] }[]> => {
  try {
    // Получаем все ответы пользователя с карточками
    const { data: responses, error } = await supabase
      .from('daily_card_responses')
      .select('*, daily_cards(*)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения дневника:', error.message);
      return [];
    }

    if (!responses || responses.length === 0) {
      return [];
    }

    // Группируем по card_id
    const grouped = new Map<string, { card: DailyCard; responses: DailyCardResponse[] }>();

    for (const response of responses) {
      const card = response.daily_cards as unknown as DailyCard;
      const cardId = response.card_id;

      if (!grouped.has(cardId)) {
        grouped.set(cardId, { card, responses: [] });
      }
      grouped.get(cardId)!.responses.push({
        id: response.id,
        user_id: response.user_id,
        card_id: response.card_id,
        response_type: response.response_type,
        question_index: response.question_index,
        answer: response.answer,
        created_at: response.created_at,
      });
    }

    // Сортируем по дате карточки (новые сверху)
    return Array.from(grouped.values()).sort(
      (a, b) => new Date(b.card.card_date).getTime() - new Date(a.card.card_date).getTime()
    );
  } catch (error) {
    console.error('Неожиданная ошибка при получении дневника:', error);
    return [];
  }
};

// ============================================
// ТИХИЙ ВОПРОС («Слёт»)
// ============================================

// Доступные колоды: активные и только те, где уже есть карты
export const getAvailableMakDecks = async (): Promise<AvailableMakDeck[]> => {
  try {
    const { data, error } = await supabase
      .from('mak_decks_available')
      .select('*')
      .order('title', { ascending: true });

    if (error) {
      console.error('Ошибка получения колод МАК:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении колод МАК:', error);
    return [];
  }
};

// Публикация вопроса: карту выбирает сервер, клиент её не видит заранее
export const createQuietQuestion = async (
  deckId: string,
  question: string
): Promise<CreateQuietQuestionResult> => {
  try {
    const { data, error } = await supabase.rpc('create_quiet_question', {
      p_deck_id: deckId,
      p_question: question,
    });

    if (error) {
      console.error('Ошибка публикации вопроса:', error.message);
      return { id: null, error: error.message };
    }

    return { id: data ?? null, error: null };
  } catch (error) {
    console.error('Неожиданная ошибка при публикации вопроса:', error);
    return { id: null, error: 'Не удалось опубликовать вопрос' };
  }
};

// Лента активных вопросов
export const getQuietQuestions = async (limit = 50): Promise<QuietQuestionFeedItem[]> => {
  try {
    const { data, error } = await supabase
      .from('quiet_questions_feed')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Ошибка получения вопросов:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении вопросов:', error);
    return [];
  }
};

// Детальная вопроса: без user_id, с признаком «свой»
export const getQuietQuestion = async (
  questionId: string,
  userId: string
): Promise<QuietQuestionView | null> => {
  try {
    const { data, error } = await supabase
      .from('quiet_questions')
      .select('id, card_image_url, question, created_at, expires_at')
      .eq('id', questionId)
      .maybeSingle();

    if (error) {
      console.error('Ошибка получения вопроса:', error.message);
      return null;
    }

    if (!data) return null;

    // Отдельный запрос: RLS вернёт строку только если вопрос принадлежит пользователю
    const { data: own } = await supabase
      .from('quiet_questions')
      .select('id')
      .eq('id', questionId)
      .eq('user_id', userId)
      .maybeSingle();

    return { ...data, is_own: !!own };
  } catch (error) {
    console.error('Неожиданная ошибка при получении вопроса:', error);
    return null;
  }
};

// Ответы на вопрос: без user_id, свой помечается отдельно
export const getQuietAnswers = async (
  questionId: string,
  userId: string
): Promise<QuietAnswerView[]> => {
  try {
    const { data, error } = await supabase
      .from('quiet_answers')
      .select('id, body, created_at, updated_at')
      .eq('question_id', questionId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Ошибка получения ответов:', error.message);
      return [];
    }

    if (!data || data.length === 0) return [];

    const { data: own } = await supabase
      .from('quiet_answers')
      .select('id')
      .eq('question_id', questionId)
      .eq('user_id', userId)
      .maybeSingle();

    const ownId = own?.id ?? null;

    return data.map((answer) => ({ ...answer, is_own: answer.id === ownId }));
  } catch (error) {
    console.error('Неожиданная ошибка при получении ответов:', error);
    return [];
  }
};

// Общее число ответов на вопрос (для админки)
export const createQuietAnswer = async (
  questionId: string,
  userId: string,
  body: string
): Promise<{ ok: boolean; error: string | null }> => {
  try {
    const { error } = await supabase
      .from('quiet_answers')
      .insert({ question_id: questionId, user_id: userId, body });

    if (error) {
      console.error('Ошибка отправки ответа:', error.message);
      // Нарушение уникальности — пользователь уже отвечал
      if (error.code === '23505') {
        return { ok: false, error: 'Вы уже ответили на этот вопрос' };
      }
      return { ok: false, error: 'Не удалось отправить ответ' };
    }

    return { ok: true, error: null };
  } catch (error) {
    console.error('Неожиданная ошибка при отправке ответа:', error);
    return { ok: false, error: 'Не удалось отправить ответ' };
  }
};

// Правка своего ответа (RLS разрешает только 2 часа от создания вопроса)
export const updateQuietAnswer = async (answerId: string, body: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('quiet_answers')
      .update({ body })
      .eq('id', answerId);

    if (error) {
      console.error('Ошибка обновления ответа:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении ответа:', error);
    return false;
  }
};

// Удаление вопроса автором (в первые 2 часа или из архива)
export const deleteQuietQuestion = async (questionId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('quiet_questions')
      .delete()
      .eq('id', questionId);

    if (error) {
      console.error('Ошибка удаления вопроса:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении вопроса:', error);
    return false;
  }
};

// Архив автора: вопросы, у которых истёк срок
export const getMyArchivedQuestions = async (userId: string): Promise<QuietQuestionView[]> => {
  try {
    const { data, error } = await supabase
      .from('quiet_questions')
      .select('id, card_image_url, question, created_at, expires_at')
      .eq('user_id', userId)
      .lte('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения архива вопросов:', error.message);
      return [];
    }

    return (data || []).map((item) => ({ ...item, is_own: true }));
  } catch (error) {
    console.error('Неожиданная ошибка при получении архива вопросов:', error);
    return [];
  }
};

// Архив для админки: все завершённые вопросы с авторами и ответами
export const getAdminQuietArchive = async (): Promise<AdminQuietQuestion[]> => {
  try {
    const { data, error } = await supabase
      .from('quiet_questions')
      .select('*')
      .lte('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения архива вопросов:', error.message);
      return [];
    }

    if (!data || data.length === 0) return [];

    const questionIds = data.map((q) => q.id);
    const userIds = [...new Set(data.map((q) => q.user_id))];

    // Два запроса: user_id ссылается на auth.users, связи с profiles нет
    const [answersResult, profilesResult] = await Promise.all([
      supabase
        .from('quiet_answers')
        .select('id, question_id, body, created_at, is_hidden')
        .in('question_id', questionIds)
        .order('created_at', { ascending: true }),
      supabase
        .from('profiles')
        .select('id, display_name')
        .in('id', userIds),
    ]);

    const profileMap = new Map(
      (profilesResult.data || []).map((p) => [p.id, p.display_name])
    );

    const answersMap = new Map<string, AdminQuietQuestion['answers']>();
    for (const answer of answersResult.data || []) {
      const list = answersMap.get(answer.question_id) || [];
      list.push({
        id: answer.id,
        body: answer.body,
        created_at: answer.created_at,
        is_hidden: answer.is_hidden,
      });
      answersMap.set(answer.question_id, list);
    }

    return data.map((q) => ({
      id: q.id,
      user_id: q.user_id,
      author_name: profileMap.get(q.user_id) ?? null,
      card_image_url: q.card_image_url,
      question: q.question,
      created_at: q.created_at,
      expires_at: q.expires_at,
      is_hidden: q.is_hidden,
      answers: answersMap.get(q.id) || [],
    }));
  } catch (error) {
    console.error('Неожиданная ошибка при получении архива вопросов:', error);
    return [];
  }
};

// Скрыть/раскрыть вопрос (админ)
export const setQuietQuestionHidden = async (
  questionId: string,
  hidden: boolean
): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('quiet_questions')
      .update({ is_hidden: hidden })
      .eq('id', questionId);

    if (error) {
      console.error('Ошибка изменения видимости вопроса:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при изменении видимости вопроса:', error);
    return false;
  }
};

// ============================================
// КОЛОДЫ МАК (админка)
// ============================================

// Все колоды, включая выключенные и пустые
export const getAllMakDecks = async (): Promise<MakDeck[]> => {
  try {
    const { data, error } = await supabase
      .from('mak_decks')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Ошибка получения колод:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении колод:', error);
    return [];
  }
};

export const createMakDeck = async (deck: {
  title: string;
  description?: string | null;
  cover_url?: string | null;
}): Promise<MakDeck | null> => {
  try {
    const { data, error } = await supabase
      .from('mak_decks')
      .insert(deck)
      .select()
      .single();

    if (error) {
      console.error('Ошибка создания колоды:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Неожиданная ошибка при создании колоды:', error);
    return null;
  }
};

export const updateMakDeck = async (
  deckId: string,
  updates: MakDeckUpdate
): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('mak_decks')
      .update(updates)
      .eq('id', deckId);

    if (error) {
      console.error('Ошибка обновления колоды:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при обновлении колоды:', error);
    return false;
  }
};

export const deleteMakDeck = async (deckId: string): Promise<boolean> => {
  try {
    const { error } = await supabase.from('mak_decks').delete().eq('id', deckId);

    if (error) {
      console.error('Ошибка удаления колоды:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении колоды:', error);
    return false;
  }
};

// Карты колоды (только админ)
export const getMakCards = async (deckId: string): Promise<MakCard[]> => {
  try {
    const { data, error } = await supabase
      .from('mak_cards')
      .select('*')
      .eq('deck_id', deckId)
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Ошибка получения карт колоды:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении карт колоды:', error);
    return [];
  }
};

// Все карты всех колод — для счётчиков в админке
export const getAllMakCards = async (): Promise<MakCard[]> => {
  try {
    const { data, error } = await supabase
      .from('mak_cards')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Ошибка получения карт:', error.message);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Неожиданная ошибка при получении карт:', error);
    return [];
  }
};

// Массовое добавление карт в колоду
export const addMakCards = async (
  deckId: string,
  cards: MakCardInput[]
): Promise<number> => {
  try {
    if (cards.length === 0) return 0;

    const { data: last } = await supabase
      .from('mak_cards')
      .select('sort_order')
      .eq('deck_id', deckId)
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle();

    const baseOrder = (last?.sort_order ?? 0) + 1;

    const rows = cards.map((card, index) => ({
      deck_id: deckId,
      image_url: card.image_url,
      title: card.title ?? null,
      sort_order: baseOrder + index,
    }));

    const { data, error } = await supabase.from('mak_cards').insert(rows).select('id');

    if (error) {
      console.error('Ошибка добавления карт:', error.message);
      return 0;
    }

    return data?.length ?? 0;
  } catch (error) {
    console.error('Неожиданная ошибка при добавлении карт:', error);
    return 0;
  }
};

export const deleteMakCard = async (cardId: string): Promise<boolean> => {
  try {
    const { error } = await supabase.from('mak_cards').delete().eq('id', cardId);

    if (error) {
      console.error('Ошибка удаления карты:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Неожиданная ошибка при удалении карты:', error);
    return false;
  }
};
