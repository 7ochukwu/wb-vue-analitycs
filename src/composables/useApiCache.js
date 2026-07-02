import api from '../api';

// Небольшой клиентский кэш GET-запросов по URL (в памяти вкладки).
// Используется для данных диаграмм (/api/inventory). Короткий TTL, чтобы
// свежесть не страдала; сбрасывается при перезагрузке страницы.

const cache = new Map(); // url -> { data, ts }

export const API_CACHE_TTL_MS = 120000; // 120 сек
const MAX_ENTRIES = 80;

export async function cachedGet(url, {ttl = API_CACHE_TTL_MS} = {}) {
  const now = Date.now();
  const entry = cache.get(url);
  if (entry && now - entry.ts <= ttl) {
    return entry.data;
  }

  const response = await api.get(url);
  const data = response.data;
  cache.set(url, {data, ts: now});

  if (cache.size > MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }

  return data;
}

export function clearApiCache() {
  cache.clear();
}
