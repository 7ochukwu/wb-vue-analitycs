// Небольшой клиентский кэш ответов /api/analytics/orders-by-product.
// Цель — мгновенно отдавать уже загруженные диапазоны при переключении дней,
// не гоняя запрос заново. TTL короткий, чтобы свежесть данных не страдала
// (данные добавляются кронами/импортами).

const cache = new Map(); // key -> { data, ts }

// Короткий TTL: изменения в данных подхватятся максимум через это время.
export const ORDERS_CACHE_TTL_MS = 120000; // 120 сек
const MAX_ENTRIES = 40;

const buildKey = (params) => {
  const start = params?.startDate ?? '';
  const end = params?.endDate ?? '';
  const product = params?.ProductID ?? params?.productId ?? 'all';
  return `${start}|${end}|${product}`;
};

export function getCachedOrders(params, ttl = ORDERS_CACHE_TTL_MS) {
  const key = buildKey(params);
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > ttl) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

export function setCachedOrders(params, data) {
  if (!Array.isArray(data)) return;
  const key = buildKey(params);
  cache.set(key, {data, ts: Date.now()});
  // Ограничиваем размер кэша (удаляем самые старые).
  if (cache.size > MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
}

export function clearOrdersCache() {
  cache.clear();
}
