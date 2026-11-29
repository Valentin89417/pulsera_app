import { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Image,
  ActivityIndicator,
  Switch,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router/react-navigation';
import { FontAwesome } from '@expo/vector-icons';
import { useAdmin } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { ThemeColors } from '../../utils/themeColors';
import { SCREEN_PADDING } from '../../utils/layout';
import {
  getAllBanners,
  createAfishaBanner,
  updateAfishaBanner,
  deleteAfishaBanner,
  reorderAfishaBanners,
  getContent,
} from '../../services/api';
import { AfishaBanner, ContentItem } from '../../types/content';
import { pickFile, uploadFile, deleteFile, UploadResult } from '../../utils/upload';
import { formatPublishLabel, getPublishDate, isScheduled } from '../../utils/contentPublish';

// Готовые ссылки на разделы приложения — чтобы не набирать путь вручную
const SECTION_LINKS: { label: string; path: string }[] = [
  { label: 'Каталог', path: '/catalog' },
  { label: 'Тихий вопрос', path: '/slet/quiet-question' },
  { label: 'Пожужжим', path: '/slet/chat' },
  { label: 'Закладки', path: '/bookmarks' },
  { label: 'Загрузки', path: '/downloads' },
  { label: 'Дневник', path: '/diary' },
];

const CONTENT_TYPE_LABELS: Record<ContentItem['type'], string> = {
  article: 'Статья',
  video: 'Видео',
  audio: 'Аудио',
  course: 'Курс',
};

// Человекочитаемое описание ссылки — админ видит, куда приведёт баннер
const describeLink = (link: string, articles: ContentItem[], loading: boolean): string => {
  const value = link.trim();
  if (!value) return 'Без перехода — баннер показывается, но не кликается';

  if (/^https?:\/\//i.test(value)) return 'Внешний сайт — откроется в браузере';

  if (value.startsWith('/content/')) {
    const id = value.slice('/content/'.length).split(/[?#]/)[0];
    const found = articles.find((item) => item.id === id);
    if (found) return `Статья: «${found.title}»`;
    return loading ? 'Статья — проверяем ссылку…' : 'Статья не найдена — проверьте ID';
  }

  const section = SECTION_LINKS.find((item) => item.path === value);
  if (section) return `Раздел: «${section.label}»`;

  return 'Внутренний путь — проверьте, что раздел существует';
};

// Ссылка выглядит нерабочей: неизвестный раздел или несуществующий ID статьи
const isLinkInvalid = (link: string, articles: ContentItem[], loading: boolean): boolean => {
  const value = link.trim();
  if (!value || /^https?:\/\//i.test(value)) return false;

  if (value.startsWith('/content/')) {
    if (loading) return false;
    const id = value.slice('/content/'.length).split(/[?#]/)[0];
    return !articles.some((item) => item.id === id);
  }

  return !SECTION_LINKS.some((item) => item.path === value);
};

// Приводим ввод к рабочему виду: убираем пробелы, ссылку на свой сайт
// превращаем во внутренний путь, относительный путь дополняем ведущим «/»
const normalizeLink = (raw: string): string => {
  const value = raw.trim();
  if (!value) return '';

  const appPath = value.match(/^https?:\/\/(?:www\.)?pulsera\.ru(\/.*)?$/i);
  if (appPath) return appPath[1] || '/';

  if (/^https?:\/\//i.test(value)) return value;
  return value.startsWith('/') ? value : `/${value}`;
};

export default function AfishaAdminScreen() {
  const router = useRouter();
  const { isAdmin } = useAdmin();
  const { colors } = useTheme();
  const styles = createStyles(colors);

  const [banners, setBanners] = useState<AfishaBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [editingBanner, setEditingBanner] = useState<AfishaBanner | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editLink, setEditLink] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  // Выбор статьи для ссылки баннера
  const [articles, setArticles] = useState<ContentItem[]>([]);
  const [articlesLoading, setArticlesLoading] = useState(false);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [articleQuery, setArticleQuery] = useState('');

  const loadBanners = async () => {
    setLoading(true);
    const data = await getAllBanners();
    setBanners(data);
    setLoading(false);
  };

  useFocusEffect(
    useCallback(() => {
      loadBanners();
    }, [])
  );

  // Статьи подгружаем один раз при первом открытии модалки редактирования
  const loadArticles = async () => {
    if (articles.length > 0 || articlesLoading) return;
    setArticlesLoading(true);
    try {
      const data = await getContent();
      setArticles(data);
    } catch (err) {
      console.error('Ошибка загрузки статей:', err);
    } finally {
      setArticlesLoading(false);
    }
  };

  const filteredArticles = articles.filter((article) =>
    article.title.toLowerCase().includes(articleQuery.trim().toLowerCase())
  );

  const handleUpload = async () => {
    try {
      const file = await pickFile('image');
      if (!file) return;
      setUploading(true);
      setUploadProgress(0);
      const result: UploadResult = await uploadFile(file, 'image', setUploadProgress);

      const newBanner = await createAfishaBanner({
        image_url: result.url,
        image_filename: result.filename,
        sort_order: banners.length,
      });

      if (newBanner) {
        setBanners([...banners, newBanner]);
        Alert.alert('Готово', 'Баннер добавлен');
      }
    } catch (err) {
      console.error('Ошибка загрузки:', err);
      Alert.alert('Ошибка', 'Не удалось загрузить изображение');
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDelete = (banner: AfishaBanner) => {
    Alert.alert(
      'Удалить баннер?',
      'Это действие нельзя отменить',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            // Удаляем файл из WP
            if (banner.image_filename) {
              await deleteFile(banner.image_filename).catch(() => {});
            }
            const ok = await deleteAfishaBanner(banner.id);
            if (ok) {
              setBanners(banners.filter((b) => b.id !== banner.id));
            }
          },
        },
      ]
    );
  };

  const handleToggleActive = async (banner: AfishaBanner) => {
    const ok = await updateAfishaBanner(banner.id, { is_active: !banner.is_active });
    if (ok) {
      setBanners(banners.map((b) =>
        b.id === banner.id ? { ...b, is_active: !b.is_active } : b
      ));
    }
  };

  const handleMoveUp = async (index: number) => {
    if (index === 0) return;
    const newBanners = [...banners];
    [newBanners[index - 1], newBanners[index]] = [newBanners[index], newBanners[index - 1]];
    setBanners(newBanners);
    await reorderAfishaBanners(newBanners.map((b) => b.id));
  };

  const handleMoveDown = async (index: number) => {
    if (index === banners.length - 1) return;
    const newBanners = [...banners];
    [newBanners[index], newBanners[index + 1]] = [newBanners[index + 1], newBanners[index]];
    setBanners(newBanners);
    await reorderAfishaBanners(newBanners.map((b) => b.id));
  };

  const handleEdit = (banner: AfishaBanner) => {
    setEditingBanner(banner);
    setEditTitle(banner.title || '');
    setEditLink(banner.link_url || '');
    setPickerVisible(false);
    setArticleQuery('');
    setShowEditModal(true);
    // Список статей нужен для выбора ссылки и для подписи «Статья: …»
    loadArticles();
  };

  const closeEditModal = () => {
    setShowEditModal(false);
    setEditingBanner(null);
    setPickerVisible(false);
    setArticleQuery('');
  };

  const handleSaveEdit = async () => {
    if (!editingBanner) return;
    const link = normalizeLink(editLink);
    const ok = await updateAfishaBanner(editingBanner.id, {
      title: editTitle.trim() || null,
      link_url: link || null,
    });
    if (ok) {
      setBanners(banners.map((b) =>
        b.id === editingBanner.id
          ? { ...b, title: editTitle.trim() || null, link_url: link || null }
          : b
      ));
      closeEditModal();
    }
  };

  if (!isAdmin) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()}>
            <View style={styles.backButton}>
              <FontAwesome name="arrow-left" size={16} color={colors.primary} />
              <Text style={styles.backButtonText}>Назад</Text>
            </View>
          </TouchableOpacity>
        </View>
        <View style={styles.accessDenied}>
          <FontAwesome name="lock" size={48} color={colors.primary} />
          <Text style={styles.accessDeniedText}>Доступ запрещён</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <View style={styles.backButton}>
            <FontAwesome name="arrow-left" size={16} color={colors.primary} />
            <Text style={styles.backButtonText}>Назад</Text>
          </View>
        </TouchableOpacity>
        <View style={styles.headerRow}>
          <Text style={styles.headerTitle}>Афиша</Text>
          <TouchableOpacity
            style={[styles.addButton, uploading && styles.addButtonDisabled]}
            onPress={handleUpload}
            disabled={uploading}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <FontAwesome name="plus" size={14} color={colors.onPrimary} />
            )}
          </TouchableOpacity>
        </View>
      </View>

      {uploading && (
        <View style={styles.progressContainer}>
          <View style={[styles.progressBar, { width: `${uploadProgress}%` }]} />
          <Text style={styles.progressText}>{uploadProgress}%</Text>
        </View>
      )}

      <ScrollView contentContainerStyle={styles.list}>
        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
        ) : banners.length === 0 ? (
          <View style={styles.emptyContainer}>
            <FontAwesome name="image" size={48} color={colors.primary} />
            <Text style={styles.emptyText}>Нет баннеров</Text>
            <Text style={styles.emptyHint}>Нажмите + чтобы добавить</Text>
          </View>
        ) : (
          banners.map((banner, index) => (
            <View key={banner.id} style={[styles.bannerCard, !banner.is_active && styles.bannerCardInactive]}>
              <Image source={{ uri: banner.image_url }} style={styles.bannerPreview} />

              <View style={styles.bannerInfo}>
                <Text style={styles.bannerOrder}>#{index + 1}</Text>
                {banner.title ? (
                  <Text style={styles.bannerTitle} numberOfLines={1}>{banner.title}</Text>
                ) : null}
                {banner.link_url ? (
                  <Text style={styles.bannerLink} numberOfLines={1}>{banner.link_url}</Text>
                ) : null}
              </View>

              <View style={styles.bannerActions}>
                <Switch
                  value={banner.is_active}
                  onValueChange={() => handleToggleActive(banner)}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={banner.is_active ? colors.textSecondary : colors.textSecondary}
                />

                <View style={styles.orderButtons}>
                  <TouchableOpacity
                    onPress={() => handleMoveUp(index)}
                    disabled={index === 0}
                    style={[styles.orderButton, index === 0 && styles.orderButtonDisabled]}
                  >
                    <FontAwesome name="chevron-up" size={12} color={index === 0 ? colors.border : colors.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleMoveDown(index)}
                    disabled={index === banners.length - 1}
                    style={[styles.orderButton, index === banners.length - 1 && styles.orderButtonDisabled]}
                  >
                    <FontAwesome name="chevron-down" size={12} color={index === banners.length - 1 ? colors.border : colors.primary} />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity onPress={() => handleEdit(banner)} style={styles.actionButton}>
                  <FontAwesome name="pencil" size={14} color={colors.primary} />
                </TouchableOpacity>

                <TouchableOpacity onPress={() => handleDelete(banner)} style={styles.actionButton}>
                  <FontAwesome name="trash-o" size={14} color="#e74c3c" />
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Модалка редактирования */}
      {showEditModal && (
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            {pickerVisible ? (
              /* Второй шаг: выбор статьи для ссылки */
              <>
                <TouchableOpacity style={styles.pickerBack} onPress={() => setPickerVisible(false)}>
                  <FontAwesome name="arrow-left" size={14} color={colors.primary} />
                  <Text style={styles.pickerBackText}>Назад к ссылке</Text>
                </TouchableOpacity>

                <Text style={styles.modalTitle}>Выбрать статью</Text>

                <TextInput
                  style={styles.modalInput}
                  value={articleQuery}
                  onChangeText={setArticleQuery}
                  placeholder="Поиск по названию"
                  placeholderTextColor={colors.textMuted}
                  autoCorrect={false}
                />

                {articlesLoading ? (
                  <ActivityIndicator size="small" color={colors.primary} style={styles.pickerLoader} />
                ) : filteredArticles.length === 0 ? (
                  <Text style={styles.pickerEmpty}>
                    {articles.length === 0 ? 'Статей пока нет' : 'Ничего не найдено'}
                  </Text>
                ) : (
                  <ScrollView style={styles.articleList} keyboardShouldPersistTaps="handled">
                    {filteredArticles.map((article) => {
                      const isSelected = editLink.trim() === `/content/${article.id}`;
                      return (
                        <TouchableOpacity
                          key={article.id}
                          style={styles.articleRow}
                          onPress={() => {
                            setEditLink(`/content/${article.id}`);
                            setPickerVisible(false);
                          }}
                        >
                          <View style={styles.articleRowText}>
                            <Text style={styles.articleTitle} numberOfLines={2}>{article.title}</Text>
                            <Text style={styles.articleMeta}>
                              {CONTENT_TYPE_LABELS[article.type]} · {formatPublishLabel(getPublishDate(article))}
                              {isScheduled(article) ? ' · Запланировано' : ''}
                            </Text>
                          </View>
                          {isSelected && (
                            <FontAwesome name="check" size={14} color={colors.primary} />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </>
            ) : (
              /* Основной шаг: заголовок + ссылка с подсказками */
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalTitle}>Редактировать баннер</Text>

                <Text style={styles.modalLabel}>Заголовок</Text>
                <TextInput
                  style={styles.modalInput}
                  value={editTitle}
                  onChangeText={setEditTitle}
                  placeholder="Без заголовка"
                  placeholderTextColor={colors.textMuted}
                />

                <Text style={styles.modalLabel}>Ссылка</Text>
                <TextInput
                  style={styles.modalInput}
                  value={editLink}
                  onChangeText={setEditLink}
                  placeholder="/content/… /slet/quiet-question или https://…"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                {/* Что откроется при нажатии на баннер */}
                <Text style={[styles.linkPreview, isLinkInvalid(editLink, articles, articlesLoading) && styles.linkPreviewError]}>
                  {describeLink(editLink, articles, articlesLoading)}
                </Text>

                <Text style={styles.modalLabel}>Разделы приложения</Text>
                <View style={styles.chipRow}>
                  {SECTION_LINKS.map((section) => {
                    const isActive = editLink.trim() === section.path;
                    return (
                      <TouchableOpacity
                        key={section.path}
                        style={[styles.chip, isActive && styles.chipActive]}
                        onPress={() => setEditLink(section.path)}
                      >
                        <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                          {section.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={[styles.chip, !editLink.trim() && styles.chipActive]}
                    onPress={() => setEditLink('')}
                  >
                    <Text style={[styles.chipText, !editLink.trim() && styles.chipTextActive]}>
                      Без ссылки
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.pickArticleButton}
                  onPress={() => setPickerVisible(true)}
                >
                  <FontAwesome name="book" size={14} color={colors.primary} />
                  <Text style={styles.pickArticleText}>Выбрать статью из списка</Text>
                </TouchableOpacity>

                <View style={styles.hintBox}>
                  <Text style={styles.hintTitle}>Как заполнить ссылку</Text>
                  <Text style={styles.hintLine}>
                    • Статья — нажмите «Выбрать статью», путь /content/… подставится сам.
                  </Text>
                  <Text style={styles.hintLine}>
                    • Раздел — выберите кнопку выше (Тихий вопрос, Пожужжим и др.).
                  </Text>
                  <Text style={styles.hintLine}>
                    • Внешний сайт — полная ссылка, например https://pulsera.ru
                  </Text>
                  <Text style={styles.hintLine}>
                    • Пусто — баннер виден, но не открывает ничего.
                  </Text>
                </View>

                <View style={styles.modalButtons}>
                  <TouchableOpacity style={styles.modalCancelButton} onPress={closeEditModal}>
                    <Text style={styles.modalCancelText}>Отмена</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.modalSaveButton} onPress={handleSaveEdit}>
                    <Text style={styles.modalSaveText}>Сохранить</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  backButtonText: {
    color: colors.primary,
    fontSize: 16,
    marginLeft: 6,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.text,
  },
  addButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addButtonDisabled: {
    opacity: 0.6,
  },
  progressContainer: {
    height: 4,
    backgroundColor: colors.border,
    position: 'relative',
  },
  progressBar: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  progressText: {
    position: 'absolute',
    right: 8,
    top: 6,
    fontSize: 12,
    color: colors.textMuted,
  },
  list: {
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: SCREEN_PADDING,
    paddingBottom: 40,
  },
  loader: {
    marginTop: 40,
  },
  emptyContainer: {
    alignItems: 'center',
    marginTop: 60,
  },
  emptyText: {
    fontSize: 18,
    color: colors.text,
    marginTop: 12,
  },
  emptyHint: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop: 4,
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  bannerCardInactive: {
    opacity: 0.5,
  },
  bannerPreview: {
    width: 80,
    height: 45,
    borderRadius: 8,
    backgroundColor: colors.border,
  },
  bannerInfo: {
    flex: 1,
    marginLeft: 10,
  },
  bannerOrder: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
    marginBottom: 2,
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
  },
  bannerLink: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },
  bannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  orderButtons: {
    flexDirection: 'column',
    gap: 2,
  },
  orderButton: {
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 4,
    backgroundColor: colors.primaryAlpha10,
  },
  orderButtonDisabled: {
    backgroundColor: 'transparent',
  },
  actionButton: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: colors.primaryAlpha10,
  },
  accessDenied: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accessDeniedText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.text,
    marginTop: 16,
  },
  // Модалка
  modalOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  modal: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 24,
    width: '85%',
    maxHeight: '85%',
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 16,
  },
  modalLabel: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 6,
  },
  modalInput: {
    backgroundColor: colors.inputBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
    fontSize: 15,
    color: colors.text,
  },
  modalInputText: {
    fontSize: 15,
    color: colors.text,
  },
  // Подсказка под полем «Ссылка»: что откроется
  linkPreview: {
    fontSize: 12,
    color: colors.primary,
    marginTop: -6,
    marginBottom: 14,
  },
  linkPreviewError: {
    color: colors.error,
  },
  // Кнопки-заготовки разделов
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
    marginBottom: 14,
  },
  chip: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.onPrimary,
    fontWeight: '600',
  },
  pickArticleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  pickArticleText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  hintBox: {
    backgroundColor: colors.primaryAlpha10,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  hintTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 6,
  },
  hintLine: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  // Выбор статьи
  pickerBack: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 4,
    marginBottom: 4,
  },
  pickerBackText: {
    fontSize: 13,
    color: colors.primary,
    marginLeft: 6,
  },
  pickerLoader: {
    marginVertical: 24,
  },
  pickerEmpty: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 24,
  },
  articleList: {
    maxHeight: 300,
  },
  articleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  articleRowText: {
    flex: 1,
  },
  articleTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
  },
  articleMeta: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 8,
  },
  modalCancelButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.primaryAlpha10,
  },
  modalCancelText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '500',
  },
  modalSaveButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.primary,
  },
  modalSaveText: {
    color: colors.onPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
});
