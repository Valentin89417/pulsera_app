import { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router/react-navigation';
import { useTheme } from '../hooks/useTheme';
import { ThemeColors } from '../utils/themeColors';
import { CACHE_KEY, CACHE_TTL, loadWithCache } from '../utils/ttlCache';
import { useAnimationStore } from '../store/animationStore';
import { getSetting } from '../services/api';
import {
  getWeekEvents,
  getWeekDays,
  formatDayHeader,
  formatDayNumber,
  formatEventTime,
  isToday,
  CalendarEvent,
} from '../utils/calendar';

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  calendarCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    marginHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
  },
  daysScroll: {
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  dayPill: {
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    minWidth: 44,
    marginHorizontal: 4,
  },
  dayName: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 4,
    fontWeight: '500',
  },
  dayNumber: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  eventDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 4,
  },
  eventsContainer: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  eventsDate: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 10,
    fontWeight: '500',
  },
  eventItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  eventColorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 5,
    marginRight: 10,
  },
  eventContent: {
    flex: 1,
  },
  eventTime: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
    marginBottom: 2,
  },
  eventTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
  },
  eventLocation: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  emptyDay: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  emptyDayText: {
    fontSize: 13,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  loaderContainer: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  noCalendar: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  noCalendarText: {
    fontSize: 13,
    color: colors.textMuted,
  },
});

interface DayChipProps {
  day: Date;
  selected: boolean;
  today: boolean;
  hasEvents: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPress: () => void;
}

// День недели с «пилюлей»: она пружинно появляется у выбранной даты
function DayChip({ day, selected, today, hasEvents, colors, styles, onPress }: DayChipProps) {
  const selectedProgress = useSharedValue(selected ? 1 : 0);
  const pressed = useSharedValue(1);
  const animationsEnabled = useAnimationStore((s) => s.enabled);

  useEffect(() => {
    // Без анимаций «пилюля» просто переключается
    selectedProgress.value = animationsEnabled
      ? withSpring(selected ? 1 : 0, { damping: 18, stiffness: 220 })
      : selected ? 1 : 0;
  }, [selected, animationsEnabled, selectedProgress]);

  const pillStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      selectedProgress.value,
      [0, 1],
      ['rgba(0,0,0,0)', colors.primary]
    ),
    transform: [{ scale: (0.92 + selectedProgress.value * 0.08) * pressed.value }],
  }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => {
        if (!animationsEnabled) return;
        pressed.value = withTiming(0.94, { duration: 80 });
      }}
      onPressOut={() => {
        if (!animationsEnabled) return;
        pressed.value = withSpring(1, { damping: 14, stiffness: 320 });
      }}
    >
      <Animated.View style={[styles.dayPill, pillStyle]}>
        <Text
          style={[
            styles.dayName,
            selected ? { color: colors.onPrimary } : today ? { color: colors.primary } : null,
          ]}
        >
          {formatDayHeader(day)}
        </Text>
        <Text style={[styles.dayNumber, selected ? { color: colors.onPrimary } : null]}>
          {formatDayNumber(day)}
        </Text>
        {hasEvents && (
          <View
            style={[
              styles.eventDot,
              { backgroundColor: selected ? colors.onPrimary : colors.primary },
            ]}
          />
        )}
      </Animated.View>
    </Pressable>
  );
}

export function WeekCalendar() {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const animationsEnabled = useAnimationStore((s) => s.enabled);

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selectedDay, setSelectedDay] = useState<Date>(new Date());
  const [loading, setLoading] = useState(true);
  const [hasUrl, setHasUrl] = useState(false);

  const weekDays = getWeekDays();

  const loadEvents = useCallback(async () => {
    setLoading(true);

    try {
      // В кэш кладём и URL-признак, и события: фид Google меняется редко,
      // а тянется отдельным запросом при каждом возврате на главную
      const result = await loadWithCache<{ hasUrl: boolean; events: CalendarEvent[] }>({
        key: CACHE_KEY.calendar,
        ttlMs: CACHE_TTL.calendar,
        fetcher: async () => {
          const calendarUrl = await getSetting('calendar_url');

          if (!calendarUrl || !calendarUrl.trim()) {
            return { hasUrl: false, events: [] };
          }

          const weekEvents = await getWeekEvents(calendarUrl);
          return { hasUrl: true, events: weekEvents };
        },
        onCached: (cached) => {
          setHasUrl(cached.hasUrl);
          setEvents(cached.events);
          setLoading(false);
        },
      });

      if (!result.fromCache && result.value) {
        setHasUrl(result.value.hasUrl);
        setEvents(result.value.events);
      }
    } catch (error) {
      console.error('Ошибка загрузки событий:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadEvents();
    }, [loadEvents])
  );

  // Фильтрация событий для выбранного дня
  const getEventsForDay = (day: Date): CalendarEvent[] => {
    return events.filter((event) => {
      const eventDate = new Date(event.startDate);
      return (
        eventDate.getDate() === day.getDate() &&
        eventDate.getMonth() === day.getMonth() &&
        eventDate.getFullYear() === day.getFullYear()
      );
    });
  };

  const selectedDayEvents = getEventsForDay(selectedDay);

  // Формат даты для заголовка
  const formatDateTitle = (date: Date): string => {
    const months = [
      'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
      'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
    ];
    const day = date.getDate();
    const month = months[date.getMonth()];
    const dayName = isToday(date) ? 'Сегодня' : '';
    return `${dayName ? dayName + ', ' : ''}${day} ${month}`;
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <Text style={styles.sectionTitle}>Расписание на неделю</Text>
        <View style={styles.calendarCard}>
          <View style={styles.loaderContainer}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        </View>
      </View>
    );
  }

  if (!hasUrl) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Расписание на неделю</Text>
      <View style={styles.calendarCard}>
        {/* Горизонтальный список дней */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.daysScroll}
        >
          {weekDays.map((day, index) => {
            const dayIsToday = isToday(day);
            const isSelected =
              day.getDate() === selectedDay.getDate() &&
              day.getMonth() === selectedDay.getMonth() &&
              day.getFullYear() === selectedDay.getFullYear();

            return (
              <DayChip
                key={index}
                day={day}
                selected={isSelected}
                today={dayIsToday}
                hasEvents={getEventsForDay(day).length > 0}
                colors={colors}
                styles={styles}
                onPress={() => setSelectedDay(day)}
              />
            );
          })}
        </ScrollView>

        {/* События выбранного дня: при смене дня — кроссфейд */}
        <Animated.View
          key={selectedDay.toDateString()}
          entering={animationsEnabled ? FadeIn.duration(200) : undefined}
          exiting={animationsEnabled ? FadeOut.duration(120) : undefined}
          style={styles.eventsContainer}
        >
          <Text style={styles.eventsDate}>{formatDateTitle(selectedDay)}</Text>

          {selectedDayEvents.length === 0 ? (
            <View style={styles.emptyDay}>
              <Text style={styles.emptyDayText}>Нет событий</Text>
            </View>
          ) : (
            selectedDayEvents.map((event) => (
              <View key={event.id} style={styles.eventItem}>
                <View
                  style={[styles.eventColorDot, { backgroundColor: event.color }]}
                />
                <View style={styles.eventContent}>
                  <Text style={styles.eventTime}>
                    {event.isAllDay ? 'Весь день' : formatEventTime(event.startDate)}
                  </Text>
                  <Text style={styles.eventTitle}>{event.title}</Text>
                  {event.location && (
                    <Text style={styles.eventLocation}>
                      <FontAwesome name="map-marker" size={10} color={colors.textMuted} />{' '}
                      {event.location}
                    </Text>
                  )}
                </View>
              </View>
            ))
          )}
        </Animated.View>
      </View>
    </View>
  );
}
