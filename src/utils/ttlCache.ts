// Кэш в памяти с TTL на время работы приложения.
//
// Экраны обновляются через useFocusEffect, то есть при каждом возврате на
// вкладку. Без кэша это лишние запросы к Supabase и Google при каждом
// переключении. Логика — stale-while-revalidate: данные из кэша показываем
// сразу, а в сеть идём только когда запись устарела.

interface CacheEntry<T> {
  value: T;
  updatedAt: number;
}

// Сколько данные считаются свежими
export const CACHE_TTL = {
  content: 10 * 60 * 1000,
  categories: 10 * 60 * 1000,
  afisha: 20 * 60 * 1000,
  calendar: 30 * 60 * 1000,
} as const;

// Ключи. Контент на главной и в каталоге разный, поэтому с областью
export const CACHE_KEY = {
  homeContent: 'content:home',
  catalogContent: (type: string, category: string | null) =>
    `content:catalog:${type}:${category ?? 'all'}`,
  categories: 'categories',
  afisha: 'afisha',
  calendar: 'calendar',
} as const;

const store = new Map<string, CacheEntry<unknown>>();

export interface CacheHit<T> {
  value: T;
  fresh: boolean;
}

// Данные из кэша: fresh = false означает «можно показать, но пора обновить»
export const readCache = <T>(key: string, ttlMs: number): CacheHit<T> | null => {
  const entry = store.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;

  return {
    value: entry.value,
    fresh: Date.now() - entry.updatedAt <= ttlMs,
  };
};

export const writeCache = <T>(key: string, value: T): void => {
  store.set(key, { value, updatedAt: Date.now() });
};

// Сброс по префиксу: после правок в админке кэш не должен врать
export const invalidateCache = (keyPrefix?: string): void => {
  if (!keyPrefix) {
    store.clear();
    return;
  }

  for (const key of [...store.keys()]) {
    if (key.startsWith(keyPrefix)) store.delete(key);
  }
};

export interface CachedLoadOptions<T> {
  key: string;
  ttlMs: number;
  // true — игнорировать кэш (pull-to-refresh)
  force?: boolean;
  fetcher: () => Promise<T>;
  // Вызывается, если в кэше есть данные: их можно показать сразу
  onCached?: (value: T) => void;
}

export interface CachedLoadResult<T> {
  value: T | null;
  // true — в кэше были свежие данные, в сеть не ходили
  fromCache: boolean;
}

export const loadWithCache = async <T>({
  key,
  ttlMs,
  force = false,
  fetcher,
  onCached,
}: CachedLoadOptions<T>): Promise<CachedLoadResult<T>> => {
  if (!force) {
    const hit = readCache<T>(key, ttlMs);
    if (hit) {
      onCached?.(hit.value);
      if (hit.fresh) return { value: hit.value, fromCache: true };
      // Устарело: старые данные уже показаны, обновляем в фоне
    }
  }

  const value = await fetcher();
  writeCache(key, value);
  return { value, fromCache: false };
};
