<script setup>
import {onMounted, onBeforeUnmount, defineProps, ref, computed, watch, nextTick} from 'vue';
import {createChart, ColorType, CrosshairMode, LineType, LineStyle, PriceScaleMode} from 'lightweight-charts';
import api from '../api';
import {cachedGet} from '../composables/useApiCache';
import {
  createChartInteractionOptions,
  createLinkedChartInteractionController
} from '../utils/lightweightChartInteractions';

const {
  productId,
  nmId,
  warehouseId,
  label,
  startDate,
  endDate,
  aggregationMode,
  seasonalityHorizon
} = defineProps(['productId', 'nmId', 'warehouseId', 'label', 'startDate', 'endDate', 'aggregationMode', 'seasonalityHorizon']);

const barChartContainer = ref(null);
const ordersChartContainer = ref(null);
const chartStackRef = ref(null);
const sharedTooltipRef = ref(null);
const lastInventoryValue = ref(0);
const quantityDiff = ref(0);
const stocks = ref([]);
const fbsStocks = ref([]);
const agentsData = ref([]);
const currentAvgBasePrice = ref(null);
const currentAvgPrice = ref(null);
const currentAvgDiscount = ref(null);
let mainChartInstance = null;
let ordersChartInstance = null;
let mainResizeObserver = null;
let ordersResizeObserver = null;
let mainSeriesState = null;
let ordersSeriesState = null;
let ordersTimeIndexMap = null;
let mainAnchorSeries = null;
let mainAnchorValues = null;
let ordersAnchorSeries = null;
let ordersAnchorValues = null;
let syncingCrosshair = false;
let chartInteractionController = null;
const legendItems = ref([]);
const sharedTooltipState = ref({
  visible: false,
  left: 0,
  top: 0,
  title: '',
  rows: []
});
const isMainAllChart = computed(() => warehouseId === 'all' && (!label || label === ''));
const showPriceInfo = computed(() => isMainAllChart.value);
const displayedStocks = computed(() => [...stocks.value, ...fbsStocks.value]);
const fbsWarehouseLabels = {
  'Склад WB РФ': 'FBS РФ',
  'Склад WB': 'FBS'
};
const chartTitle = computed(() => {
  const trimmed = typeof label === 'string' ? label.trim() : '';
  if (!trimmed && isMainAllChart.value) return 'Остатки';
  return trimmed || label || '';
});
const isEditingPrice = ref(false);
const editPrice = ref(null);
const editDiscount = ref(null);
const priceUpdateState = ref('idle');
const priceUpdateMessage = ref('');
const priceUpdateApiKey = import.meta.env.VITE_PRICE_UPDATE_API_KEY;
const scriptUpdateToken = import.meta.env.VITE_SCRIPT_TOKEN;
const editDiscountedPrice = computed(() => {
  const price = Number(editPrice.value);
  if (!Number.isFinite(price)) return null;
  const discount = Number(editDiscount.value);
  const safeDiscount = Number.isFinite(discount) ? discount : 0;
  return price * (1 - safeDiscount / 100);
});
const toNumber = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};
const toNumberOrNull = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};
const formatNumber = (value, digits = 0) => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  return Number(value).toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
};
const averageBy = (items, selector, {allowZero = true} = {}) => {
  let sum = 0;
  let count = 0;
  items.forEach(item => {
    const value = selector(item);
    if (value === null || value === undefined || Number.isNaN(value)) return;
    if (!allowZero && value <= 0) return;
    sum += value;
    count += 1;
  });
  return count ? sum / count : null;
};
const getLatestStockEntries = (items) => {
  const latestEntries = {};

  items.forEach(item => {
    const warehouseName = String(item?.WarehouseName ?? '').trim();
    if (!warehouseName) return;

    const currentDate = String(item?.InventoryDate ?? '');
    const previousDate = latestEntries[warehouseName]?.date;
    if (previousDate && new Date(currentDate) <= new Date(previousDate)) return;

    latestEntries[warehouseName] = {
      date: currentDate,
      warehouse: warehouseName,
      stock: toNumber(item?.stock ?? item?.Quantity),
      inTransit: toNumber(item?.inTransit)
    };
  });

  return Object.values(latestEntries);
};
const ALL_CHART_VISIBILITY_KEY = 'wb-front:all-chart:visibility';
const PERSISTED_AXES = new Set([
  'avgPriceAxis',
  'openCardAxis',
  'adsViewsAxis',
  'viewToOrderAxis',
  'buyoutsPercentAxis',
  'turnoverAxis',
  'seasonalityAxis'
]);
const seasonalityByProductCache = new Map();
const getStorage = () => {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch (error) {
    return null;
  }
};
const getVisibilityKey = (item) => {
  const key = item?.visibilityKey;
  return key && PERSISTED_AXES.has(key) ? key : null;
};
const readStoredVisibility = () => {
  const storage = getStorage();
  if (!storage) return null;
  const raw = storage.getItem(ALL_CHART_VISIBILITY_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (parsed.hidden && typeof parsed.hidden === 'object') {
        return parsed.hidden;
      }
      if (!parsed.version) {
        return parsed;
      }
    }
  } catch (error) {
    return null;
  }
  return null;
};
const writeStoredVisibility = (hiddenMap) => {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(ALL_CHART_VISIBILITY_KEY, JSON.stringify({version: 1, hidden: hiddenMap}));
  } catch (error) {
    // noop
  }
};
const clearStoredVisibility = () => {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(ALL_CHART_VISIBILITY_KEY);
  } catch (error) {
    // noop
  }
};
const applyStoredVisibility = (items) => {
  if (!Array.isArray(items)) return;
  const stored = readStoredVisibility();
  if (!stored) return;
  items.forEach(item => {
    const key = getVisibilityKey(item);
    if (!key) return;
    if (Object.prototype.hasOwnProperty.call(stored, key)) {
      item.visible = !stored[key];
    }
  });
};
const persistVisibilityForItem = (item) => {
  if (!isMainAllChart.value) return;
  const key = getVisibilityKey(item);
  if (!key) return;
  const hiddenMap = readStoredVisibility() || {};
  hiddenMap[key] = !item.visible;
  writeStoredVisibility(hiddenMap);
};
const resetAllChartVisibility = () => {
  clearStoredVisibility();
  if (legendItems.value.length) {
    legendItems.value.forEach(item => {
      item.visible = item.defaultVisible;
      if (item.type === 'line' && item.series) {
        item.series.applyOptions({visible: item.visible});
      }
    });
    updateStackedSeriesData(true);
  }
  if (ordersSeriesState) {
    ordersSeriesState.forEach(item => {
      item.visible = item.defaultVisible;
      if (item.series) {
        item.series.applyOptions({visible: item.visible});
      }
    });
  }
  requestAnimationFrame(syncPriceScaleWidths);
};
const toggleLegendItem = (item) => {
  if (item.lockedVisible) return;
  item.visible = !item.visible;
  if (item.type === 'warehouse') {
    updateStackedSeriesData();
  } else if (item.series) {
    item.series.applyOptions({visible: item.visible});
  }
  persistVisibilityForItem(item);
  requestAnimationFrame(syncPriceScaleWidths);
};
const normalizeResponsePayload = (payload) => {
  if (typeof payload !== 'string') return payload;
  try {
    return JSON.parse(payload);
  } catch (error) {
    return {raw: payload};
  }
};
const toMessage = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.map(item => toMessage(item)).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    if (value.message) return value.message;
    const nested = Object.values(value).map(item => toMessage(item)).filter(Boolean);
    if (nested.length) return nested.join(', ');
    try {
      return JSON.stringify(value);
    } catch (error) {
      return '';
    }
  }
  return String(value);
};
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const extractErrorMessage = (payload) => {
  if (!payload || typeof payload !== 'object') return '';
  return toMessage(payload.error) || toMessage(payload.errors);
};
const interpretPriceUpdateResponse = (response) => {
  const status = response?.status;
  const statusOk = Number.isFinite(status) ? status >= 200 && status < 300 : false;
  const payload = normalizeResponsePayload(response?.data);
  const errorMessage = extractErrorMessage(payload);
  if (!statusOk) {
    return {
      ok: false,
      message: errorMessage || payload?.message || (status ? `Ошибка ${status}` : 'Ошибка обновления цены')
    };
  }
  if (errorMessage) {
    return {ok: false, message: errorMessage};
  }
  return {ok: true, message: payload?.message || 'Цена обновлена'};
};
const interpretScriptResponse = (response) => {
  const status = response?.status;
  const statusOk = Number.isFinite(status) ? status >= 200 && status < 300 : false;
  const payload = normalizeResponsePayload(response?.data);
  const errorMessage = extractErrorMessage(payload);
  if (!statusOk) {
    return {
      ok: false,
      message: errorMessage || payload?.message || (status ? `Ошибка ${status}` : 'Ошибка обновления БД')
    };
  }
  if (errorMessage) {
    return {ok: false, message: errorMessage};
  }
  return {ok: true, message: payload?.message || 'БД обновлена'};
};
const setPriceUpdateState = (state, message = '') => {
  priceUpdateState.value = state;
  priceUpdateMessage.value = message;
};
const priceStatusTitle = computed(() => {
  if (priceUpdateState.value === 'loading') return priceUpdateMessage.value || 'Обновление цены...';
  if (priceUpdateState.value === 'sync') return priceUpdateMessage.value || 'Обновление БД...';
  if (priceUpdateState.value === 'success') return priceUpdateMessage.value || 'Цена обновлена';
  if (priceUpdateState.value === 'error') return priceUpdateMessage.value || 'Цена не изменена';
  return '';
});
const triggerWarehouseSync = async () => {
  if (!scriptUpdateToken) {
    return {ok: false, message: 'Не задан VITE_SCRIPT_TOKEN'};
  }
  try {
    const response = await api.get('/api/scripts/WB/UpdataWarehousesData.php', {
      headers: {
        'X-Script-Token': scriptUpdateToken
      }
    });
    return interpretScriptResponse(response);
  } catch (error) {
    const payload = normalizeResponsePayload(error?.response?.data);
    const responseMessage = extractErrorMessage(payload) || payload?.message;
    return {
      ok: false,
      message: responseMessage || error?.message || 'Ошибка обновления БД'
    };
  }
};
const openPriceEditor = () => {
  isEditingPrice.value = !isEditingPrice.value;
  if (isEditingPrice.value) {
    editPrice.value = currentAvgBasePrice.value ?? null;
    editDiscount.value = currentAvgDiscount.value ?? null;
  }
};
const applyPriceChange = async () => {
  const nextDiscounted = Number(editDiscountedPrice.value);
  const currentDiscounted = Number(currentAvgPrice.value);
  const comparableCurrent = Number.isFinite(currentDiscounted) ? Math.round(currentDiscounted) : null;
  const comparableNext = Number.isFinite(nextDiscounted) ? Math.round(nextDiscounted) : null;
  if (comparableNext === null) {
    setPriceUpdateState('error', 'Некорректная цена');
    isEditingPrice.value = false;
    return;
  }
  if (comparableCurrent !== null && comparableNext === comparableCurrent) {
    setPriceUpdateState('error', 'Цена не изменилась');
    isEditingPrice.value = false;
    return;
  }
  if (!nmId) {
    console.warn('Не найден nmID для товара');
    setPriceUpdateState('error', 'Не найден nmID для товара');
    isEditingPrice.value = false;
    return;
  }
  const priceValue = Number(editPrice.value);
  const discountValue = Number(editDiscount.value);
  if (!Number.isFinite(priceValue) || !Number.isFinite(discountValue)) {
    console.warn('Некорректные значения цены или скидки');
    setPriceUpdateState('error', 'Некорректные значения цены или скидки');
    isEditingPrice.value = false;
    return;
  }
  if (!priceUpdateApiKey) {
    console.warn('Не задан VITE_PRICE_UPDATE_API_KEY');
    setPriceUpdateState('error', 'Не задан VITE_PRICE_UPDATE_API_KEY');
    isEditingPrice.value = false;
    return;
  }
  const payload = {
    nmID: Number(nmId),
    price: Math.round(priceValue),
    discount: Math.round(discountValue)
  };
  if (!priceUpdateApiKey) {
    console.warn('Не задан VITE_PRICE_UPDATE_API_KEY');
    setPriceUpdateState('error', 'Не задан VITE_PRICE_UPDATE_API_KEY');
    isEditingPrice.value = false;
    return;
  }
  setPriceUpdateState('loading', 'Обновление цены...');
  isEditingPrice.value = false;
  try {
    const response = await api.post('/api/price-update', payload, {
      headers: {
        'X-API-KEY': priceUpdateApiKey
      }
    });
    const result = interpretPriceUpdateResponse(response);
    if (result.ok) {
      setPriceUpdateState('sync', 'Обновление БД через 4 сек...');
      await sleep(4000);
      setPriceUpdateState('sync', 'Обновляем БД...');
      const syncResult = await triggerWarehouseSync();
      if (syncResult.ok) {
        setPriceUpdateState('success', syncResult.message ? `Цена обновлена. ${syncResult.message}` : 'Цена обновлена');
        if (warehouseId === 'all') {
          setTimeout(() => {
            fetchInventoryData();
          }, 1000);
        }
      } else {
        setPriceUpdateState('error', syncResult.message || 'Цена обновлена, но БД не обновилась');
      }
    } else {
      setPriceUpdateState('error', result.message);
    }
    console.log('Price change', payload);
  } catch (error) {
    const payload = normalizeResponsePayload(error?.response?.data);
    const responseMessage = extractErrorMessage(payload) || payload?.message;
    setPriceUpdateState('error', responseMessage || error?.message || 'Ошибка обновления цены');
    console.error('Ошибка при обновлении цены WB:', error);
  }
};
const DAY_MS = 24 * 60 * 60 * 1000;
const BUYOUT_LAG_START_DAYS = 28;
const BUYOUT_LAG_END_DAYS = 14;
const BUYOUT_PLOT_SHIFT_DAYS = 21;
const BUYOUT_MIN_CLAMP_PERCENT = 30;

const formatDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseLocalDate = (dateStr) => {
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const shiftDateKey = (dateKey, diffDays) => {
  const parsed = parseLocalDate(dateKey);
  if (!parsed) return '';
  const shifted = new Date(parsed.getTime() + diffDays * DAY_MS);
  return formatDate(shifted);
};

const isDateInRange = (dateKey, startKey, endKey) => {
  if (!dateKey || !startKey || !endKey) return false;
  return dateKey >= startKey && dateKey <= endKey;
};

const normalizeMonthDayKey = (value) => {
  if (typeof value !== 'string') return '';
  const normalized = value.trim();
  if (/^\d{2}-\d{2}$/.test(normalized)) {
    return normalized;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return normalized.slice(5, 10);
  }
  return '';
};

const getMonthDayFromDateKey = (dateKey) => (
  typeof dateKey === 'string' && dateKey.length >= 10 ? dateKey.slice(5, 10) : ''
);

const getSeasonalityFromMonthDayMap = (dateKey, monthDayMap) => {
  if (!monthDayMap || typeof monthDayMap !== 'object') return null;
  const monthDay = getMonthDayFromDateKey(dateKey);
  if (!monthDay) return null;
  if (Object.prototype.hasOwnProperty.call(monthDayMap, monthDay)) {
    return monthDayMap[monthDay];
  }
  // В невисокосные источники данных для 29 февраля используем 28 февраля как ближайший день.
  if (monthDay === '02-29' && Object.prototype.hasOwnProperty.call(monthDayMap, '02-28')) {
    return monthDayMap['02-28'];
  }
  return null;
};

const getSeasonalityHorizonDays = () => {
  const parsed = Number(seasonalityHorizon);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.floor(parsed);
};

const extendLabelDataWithFutureDates = (dates, horizonDays, anchorDateKey) => {
  const uniqueSortedDates = Array.from(new Set(Array.isArray(dates) ? dates : [])).sort();
  if (!uniqueSortedDates.length || horizonDays <= 0) {
    return {labelData: uniqueSortedDates, baseDateSet: new Set(uniqueSortedDates)};
  }

  const anchor = parseLocalDate(anchorDateKey) ? anchorDateKey : uniqueSortedDates[uniqueSortedDates.length - 1];
  const extended = [...uniqueSortedDates];
  const knownDates = new Set(uniqueSortedDates);

  for (let offset = 1; offset <= horizonDays; offset += 1) {
    const futureDate = shiftDateKey(anchor, offset);
    if (!futureDate || knownDates.has(futureDate)) continue;
    extended.push(futureDate);
    knownDates.add(futureDate);
  }

  extended.sort();
  return {labelData: extended, baseDateSet: new Set(uniqueSortedDates)};
};

const buildDailyBuyoutAverages = (items) => {
  const buckets = {};
  (Array.isArray(items) ? items : []).forEach(item => {
    const dateKey = item?.date;
    if (!dateKey) return;
    const value = Number(item?.buyoutsPercent);
    if (!Number.isFinite(value)) return;
    if (!buckets[dateKey]) {
      buckets[dateKey] = {sum: 0, count: 0};
    }
    buckets[dateKey].sum += value;
    buckets[dateKey].count += 1;
  });
  const averages = {};
  Object.entries(buckets).forEach(([dateKey, bucket]) => {
    averages[dateKey] = bucket.count ? bucket.sum / bucket.count : 0;
  });
  return averages;
};

const buildRollingBuyoutSeries = (labelData, historyItems) => {
  const historyAveragesByDate = buildDailyBuyoutAverages(historyItems);
  const historyEntries = Object.entries(historyAveragesByDate).sort((a, b) => a[0].localeCompare(b[0]));
  const byAnchorDate = {};
  labelData.forEach(anchorDateKey => {
    const startKey = shiftDateKey(anchorDateKey, -BUYOUT_LAG_START_DAYS);
    const endKey = shiftDateKey(anchorDateKey, -BUYOUT_LAG_END_DAYS);
    if (!startKey || !endKey) return;
    let sum = 0;
    let count = 0;
    historyEntries.forEach(([dateKey, value]) => {
      if (dateKey < startKey || dateKey > endKey) return;
      sum += value;
      count += 1;
    });
    if (!count) return;
    byAnchorDate[anchorDateKey] = sum / count;
  });

  const shiftedByDate = {};
  Object.entries(byAnchorDate).forEach(([anchorDateKey, value]) => {
    const shiftedDateKey = shiftDateKey(anchorDateKey, -BUYOUT_PLOT_SHIFT_DAYS);
    if (!shiftedDateKey) return;
    shiftedByDate[shiftedDateKey] = value;
  });

  const clampBuyoutValue = (value) => {
    if (!Number.isFinite(value)) return null;
    return value < BUYOUT_MIN_CLAMP_PERCENT ? BUYOUT_MIN_CLAMP_PERCENT : value;
  };

  return labelData.map(dateKey => (
    Object.prototype.hasOwnProperty.call(shiftedByDate, dateKey)
      ? clampBuyoutValue(shiftedByDate[dateKey])
      : null
  ));
};

const toTimeKey = (time) => {
  if (typeof time === 'string') return time;
  if (typeof time === 'number') {
    return formatDate(new Date(time * 1000));
  }
  if (time && typeof time === 'object') {
    const {year, month, day} = time;
    if (Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return '';
};

const formatTooltipDate = (timeKey) => {
  const parsed = parseLocalDate(timeKey);
  if (!parsed) return timeKey;
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    weekday: 'short'
  }).format(parsed);
};

const formatTooltipValue = (value) => {
  if (!Number.isFinite(value)) return '—';
  const digits = Number.isInteger(value) ? 0 : 2;
  return formatNumber(value, digits);
};

const normalizeLegendLabel = (labelText) => {
  if (typeof labelText !== 'string') return labelText;
  const trimmed = labelText.trim();
  if (!trimmed) return labelText;
  return trimmed.toLowerCase() === 'overall' ? 'Остатки' : labelText;
};

const getGroupDays = (mode) => {
  if (mode === '3d') return 3;
  if (mode === '7d') return 7;
  return 1;
};

const aggregateInventoryData = (data, mode) => {
  const groupDays = getGroupDays(mode);
  if (groupDays === 1) return data;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const groupedMap = new Map();

  data.forEach(item => {
    const itemDate = parseLocalDate(item.date);
    if (!itemDate) return;

    let diffDays = Math.floor((todayStart - itemDate) / DAY_MS);
    if (diffDays < 0) diffDays = 0;

    const groupIndex = Math.floor(diffDays / groupDays);
    const groupEnd = new Date(todayStart.getTime() - groupIndex * groupDays * DAY_MS);
    const groupLabel = formatDate(groupEnd);

    const key = `${groupLabel}__${item.warehouse}`;
    let agg = groupedMap.get(key);
    if (!agg) {
      agg = {
        date: groupLabel,
        warehouse: item.warehouse,
        warehouseName: item.warehouseName,
        quantitySum: 0,
        quantityCount: 0,
        realPriceSum: 0,
        realPriceCount: 0,
        turnoverSum: 0,
        ordersSum: 0,
        openCardCountSum: 0,
        adsViewsSum: 0,
        viewToOrderSum: 0,
        viewToOrderCount: 0,
        buyoutsPercentSum: 0,
        buyoutsPercentCount: 0,
        seasonRevenueSum: 0,
        seasonRevenueCount: 0,
        seasonSalesSum: 0,
        seasonSalesCount: 0
      };
      groupedMap.set(key, agg);
    }

    agg.quantitySum += item.quantity;
    agg.quantityCount += 1;
    agg.realPriceSum += item.realPrice;
    agg.realPriceCount += 1;
    agg.turnoverSum += item.turnover;
    agg.ordersSum += item.orders;
    agg.openCardCountSum += item.openCardCount;
    agg.adsViewsSum += item.adsViews;
    agg.viewToOrderSum += item.viewToOrder;
    agg.viewToOrderCount += 1;
    agg.buyoutsPercentSum += item.buyoutsPercent;
    agg.buyoutsPercentCount += 1;

    if (Number.isFinite(item.seasonRevenue)) {
      agg.seasonRevenueSum += item.seasonRevenue;
      agg.seasonRevenueCount += 1;
    }
    if (Number.isFinite(item.seasonSales)) {
      agg.seasonSalesSum += item.seasonSales;
      agg.seasonSalesCount += 1;
    }
  });

  const groupedData = [];
  groupedMap.forEach(agg => {
    groupedData.push({
      date: agg.date,
      turnover: agg.turnoverSum,
      quantity: agg.quantityCount ? agg.quantitySum / agg.quantityCount : 0,
      realPrice: agg.realPriceCount ? agg.realPriceSum / agg.realPriceCount : 0,
      openCardCount: agg.openCardCountSum,
      adsViews: agg.adsViewsSum,
      viewToOrder: agg.viewToOrderCount ? agg.viewToOrderSum / agg.viewToOrderCount : 0,
      buyoutsPercent: agg.buyoutsPercentCount ? agg.buyoutsPercentSum / agg.buyoutsPercentCount : 0,
      seasonRevenue: agg.seasonRevenueCount ? agg.seasonRevenueSum / agg.seasonRevenueCount : null,
      seasonSales: agg.seasonSalesCount ? agg.seasonSalesSum / agg.seasonSalesCount : null,
      warehouse: agg.warehouse,
      warehouseName: agg.warehouseName,
      dataFromAgents: [],
      orders: agg.ordersSum
    });
  });

  groupedData.sort((a, b) => a.date.localeCompare(b.date));
  return groupedData;
};

const resolveOrdersByDate = (ordersSumByDate, ordersCountByDate, ordersUniqueByDate) => {
  const resolved = {};
  Object.keys(ordersSumByDate).forEach(date => {
    const count = ordersCountByDate[date] || 0;
    const uniqueSet = ordersUniqueByDate[date];
    if (count > 1 && uniqueSet && uniqueSet.size === 1) {
      resolved[date] = Array.from(uniqueSet)[0] ?? 0;
    } else {
      resolved[date] = ordersSumByDate[date] || 0;
    }
  });
  return resolved;
};

const destroyCharts = () => {
  if (chartInteractionController) {
    chartInteractionController.detach();
    chartInteractionController = null;
  }
  if (mainResizeObserver) {
    mainResizeObserver.disconnect();
    mainResizeObserver = null;
  }
  if (ordersResizeObserver) {
    ordersResizeObserver.disconnect();
    ordersResizeObserver = null;
  }
  if (mainChartInstance) {
    mainChartInstance.remove();
    mainChartInstance = null;
  }
  if (ordersChartInstance) {
    ordersChartInstance.remove();
    ordersChartInstance = null;
  }
  mainSeriesState = null;
  ordersSeriesState = null;
  ordersTimeIndexMap = null;
  mainAnchorSeries = null;
  mainAnchorValues = null;
  ordersAnchorSeries = null;
  ordersAnchorValues = null;
  legendItems.value = [];
  sharedTooltipState.value.visible = false;
};

const createBaseChart = (container, {showGrid, showTimeScale, hideTimeLabels = false}) => {
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  const timeScale = {
    visible: showTimeScale,
    borderVisible: false,
    timeVisible: true,
    secondsVisible: false
  };
  if (hideTimeLabels) {
    timeScale.tickMarkFormatter = () => '';
  }
  return createChart(container, {
    width,
    height,
    layout: {
      background: {type: ColorType.Solid, color: 'transparent'},
      textColor: '#2f2f2f',
      fontFamily: 'inherit',
      fontSize: 11,
      attributionLogo: false
    },
    grid: {
      vertLines: {visible: showGrid, color: 'rgba(0, 0, 0, 0.08)'},
      horzLines: {visible: showGrid, color: 'rgba(0, 0, 0, 0.08)'}
    },
    rightPriceScale: {visible: false},
    leftPriceScale: {
      visible: true,
      borderVisible: false,
      minimumWidth: 50,
      scaleMargins: {top: 0.02, bottom: 0.02}
    },
    overlayPriceScales: {
      scaleMargins: {top: 0.02, bottom: 0.02}
    },
    ...createChartInteractionOptions({
      timeScale
    }),
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {
        visible: true,
        labelVisible: false,
        color: 'rgba(47, 47, 47, 0.35)',
        width: 1,
        style: LineStyle.Dashed
      },
      horzLine: {visible: false, labelVisible: false}
    }
  });
};

const syncPriceScaleWidths = () => {
  if (!mainChartInstance || !ordersChartInstance) return;
  const mainWidth = mainChartInstance.priceScale('left').width();
  const ordersWidth = ordersChartInstance.priceScale('left').width();
  const targetWidth = Math.max(mainWidth, ordersWidth, 50);
  mainChartInstance.applyOptions({leftPriceScale: {minimumWidth: targetWidth}});
  ordersChartInstance.applyOptions({leftPriceScale: {minimumWidth: targetWidth}});
};

const updateTooltipPosition = (state, tooltipEl, hostEl, chartEl, point) => {
  if (!tooltipEl || !hostEl || !chartEl || !point) return;
  const hostRect = hostEl.getBoundingClientRect();
  const chartRect = chartEl.getBoundingClientRect();
  const tooltipRect = tooltipEl.getBoundingClientRect();
  const offset = 12;
  let left = point.x + (chartRect.left - hostRect.left) + offset;
  let top = point.y + (chartRect.top - hostRect.top) + offset;
  if (left + tooltipRect.width > hostRect.width) {
    left = point.x + (chartRect.left - hostRect.left) - tooltipRect.width - offset;
  }
  if (top + tooltipRect.height > hostRect.height) {
    top = point.y + (chartRect.top - hostRect.top) - tooltipRect.height - offset;
  }
  left = Math.max(0, Math.min(left, hostRect.width - tooltipRect.width));
  top = Math.max(0, Math.min(top, hostRect.height - tooltipRect.height));
  state.left = left;
  state.top = top;
};

const buildTooltipRows = (items, index, excludedIds = new Set()) => items
  .filter(item => item.visible && !excludedIds.has(item.id))
  .map(item => ({
    id: item.id,
    label: item.label,
    color: item.color,
    value: formatTooltipValue(item.values?.[index])
  }));

const getTimeIndex = (timeKey) => {
  if (mainSeriesState?.timeIndexMap?.has(timeKey)) {
    return mainSeriesState.timeIndexMap.get(timeKey);
  }
  if (ordersTimeIndexMap?.has(timeKey)) {
    return ordersTimeIndexMap.get(timeKey);
  }
  return undefined;
};

const buildSharedTooltipRows = (index) => [
  ...buildTooltipRows(legendItems.value, index, new Set(['season-revenue'])),
  ...buildTooltipRows(ordersSeriesState || [], index)
];

const getValueAtIndex = (values, index) => {
  if (!Array.isArray(values) || index < 0 || index >= values.length) return 0;
  const value = values[index];
  return Number.isFinite(value) ? value : 0;
};


const clearSyncedCrosshair = (source) => {
  if (!mainChartInstance || !ordersChartInstance) return;
  if (syncingCrosshair) return;
  syncingCrosshair = true;
  try {
    if (source === 'main') {
      ordersChartInstance.clearCrosshairPosition();
    } else {
      mainChartInstance.clearCrosshairPosition();
    }
  } finally {
    syncingCrosshair = false;
  }
};

const syncCrosshair = (source, timeKey, index) => {
  if (!mainChartInstance || !ordersChartInstance) return;
  if (!mainAnchorSeries || !ordersAnchorSeries) return;
  if (syncingCrosshair) return;
  syncingCrosshair = true;
  try {
    if (source === 'main') {
      const value = getValueAtIndex(ordersAnchorValues, index);
      ordersChartInstance.setCrosshairPosition(value, timeKey, ordersAnchorSeries);
    } else {
      const value = getValueAtIndex(mainAnchorValues, index);
      mainChartInstance.setCrosshairPosition(value, timeKey, mainAnchorSeries);
    }
  } finally {
    syncingCrosshair = false;
  }
};

const updateSharedTooltip = (timeKey, index, chartContainer, point) => {
  const rows = buildSharedTooltipRows(index);
  if (!rows.length) {
    sharedTooltipState.value.visible = false;
    return;
  }
  sharedTooltipState.value.title = formatTooltipDate(timeKey);
  sharedTooltipState.value.rows = rows;
  sharedTooltipState.value.visible = true;
  requestAnimationFrame(() => {
    updateTooltipPosition(
      sharedTooltipState.value,
      sharedTooltipRef.value,
      chartStackRef.value,
      chartContainer,
      point
    );
  });
};

const handleCrosshairMove = (source, param) => {
  if (syncingCrosshair) return;
  if (!param || !param.time || !param.point) {
    sharedTooltipState.value.visible = false;
    clearSyncedCrosshair(source);
    return;
  }
  const timeKey = toTimeKey(param.time);
  const index = getTimeIndex(timeKey);
  if (index === undefined) {
    sharedTooltipState.value.visible = false;
    clearSyncedCrosshair(source);
    return;
  }
  const container = source === 'main' ? barChartContainer.value : ordersChartContainer.value;
  updateSharedTooltip(timeKey, index, container, param.point);
  syncCrosshair(source, timeKey, index);
};

const setupResizeObserver = (container, chart) => {
  if (typeof ResizeObserver === 'undefined') return null;
  const observer = new ResizeObserver(entries => {
    entries.forEach(entry => {
      const {width, height} = entry.contentRect;
      if (!width || !height) return;
      chart.resize(Math.floor(width), Math.floor(height));
    });
  });
  observer.observe(container);
  return observer;
};

const mapSeriesData = (dates, values, {whitespaceForNonPositive = false, whitespaceForInvalid = false} = {}) => dates.map((date, index) => {
  const value = values[index];
  if (whitespaceForInvalid && !Number.isFinite(value)) {
    return {time: date};
  }
  if (whitespaceForNonPositive && (!Number.isFinite(value) || value <= 0)) {
    return {time: date};
  }
  return {
    time: date,
    value: Number.isFinite(value) ? value : 0
  };
});

const updateStackedSeriesData = (fitContent = false) => {
  if (!mainSeriesState || !mainChartInstance) return;
  const {times, warehouses} = mainSeriesState;
  const cumulative = new Array(times.length).fill(0);
  warehouses.forEach(warehouse => {
    if (!warehouse.series) return;
    if (!warehouse.visible) {
      warehouse.series.setData([]);
      warehouse.series.applyOptions({visible: false});
      return;
    }
    const seriesData = times.map((time, index) => {
      const value = warehouse.values[index];
      if (!Number.isFinite(value)) {
        return {time};
      }
      cumulative[index] += value;
      return {time, value: cumulative[index]};
    });
    warehouse.series.applyOptions({visible: true});
    warehouse.series.setData(seriesData);
  });
  if (fitContent) {
    const initialRange = chartInteractionController?.getInitialRange();
    if (initialRange) {
      chartInteractionController.setRange(initialRange);
    } else {
      mainChartInstance.timeScale().fitContent();
    }
  }
};

const setupMainChart = async (labelData, warehouseSeries, lineSeries) => {
  await nextTick();
  const container = barChartContainer.value;
  if (!container) {
    console.error('Элемент контейнера графика не найден');
    return;
  }

  mainChartInstance = createBaseChart(container, {
    showGrid: false,
    showTimeScale: false
  });
  mainResizeObserver = setupResizeObserver(container, mainChartInstance);

  const warehouseMetas = warehouseSeries.map(series => ({
    id: `warehouse-${series.id}`,
    label: series.label,
    color: series.color,
    values: series.values,
    type: 'warehouse',
    visible: true,
    defaultVisible: true,
    series: null
  }));
  [...warehouseMetas].reverse().forEach(meta => {
    meta.series = mainChartInstance.addHistogramSeries({
      color: meta.color,
      priceScaleId: 'left',
      base: 0,
      lastValueVisible: false,
      priceLineVisible: false,
      priceFormat: {type: 'price', precision: 0, minMove: 1}
    });
  });

  const lineMetas = lineSeries.map(series => {
    const commonOptions = {
      lineWidth: series.lineWidth ?? 2,
      priceScaleId: series.priceScaleId,
      priceFormat: {
        type: 'price',
        precision: series.precision ?? 0,
        minMove: series.minMove ?? 1
      },
      lastValueVisible: false,
      priceLineVisible: false
    };

    const line = series.seriesType === 'baseline'
      ? mainChartInstance.addBaselineSeries({
        ...commonOptions,
        baseValue: {
          type: 'price',
          price: Number.isFinite(series.baseValue) ? series.baseValue : 0
        },
        topLineColor: series.topLineColor ?? 'rgba(96, 143, 112, 0.55)',
        bottomLineColor: series.bottomLineColor ?? 'rgba(171, 108, 108, 0.55)',
        topFillColor1: series.topFillColor1 ?? 'rgba(0, 0, 0, 0)',
        topFillColor2: series.topFillColor2 ?? 'rgba(0, 0, 0, 0)',
        bottomFillColor1: series.bottomFillColor1 ?? 'rgba(0, 0, 0, 0)',
        bottomFillColor2: series.bottomFillColor2 ?? 'rgba(0, 0, 0, 0)'
      })
      : mainChartInstance.addLineSeries({
        ...commonOptions,
        color: series.color,
        lineType: series.lineType ?? LineType.Simple
      });
    if (series.priceScaleId === 'turnoverAxis') {
      line.createPriceLine({
        price: 20,
        color: 'rgba(110,110,110,0.38)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false
      });
    }
    return {
      id: series.id,
      label: series.label,
      color: series.color,
      values: series.values,
      type: 'line',
      visibilityKey: series.visibilityKey,
      whitespaceForInvalid: series.whitespaceForInvalid === true,
      lockedVisible: series.lockedVisible === true,
      visible: series.defaultVisible,
      defaultVisible: series.defaultVisible,
      series: line
    };
  });

  const hiddenScales = new Set(lineMetas.map(meta => meta.visibilityKey).filter(Boolean));
  hiddenScales.forEach(scaleId => {
    mainChartInstance.priceScale(scaleId).applyOptions({visible: false});
  });
  if (lineMetas.some(meta => meta.id === 'avg-price')) {
    mainChartInstance.priceScale('avgPriceAxis').applyOptions({mode: PriceScaleMode.Logarithmic});
  }

  lineMetas.forEach(meta => {
    meta.series.setData(mapSeriesData(labelData, meta.values, {
      whitespaceForNonPositive: meta.id === 'avg-price',
      whitespaceForInvalid: meta.whitespaceForInvalid === true
    }));
  });

  const items = [...warehouseMetas, ...lineMetas];
  if (isMainAllChart.value) {
    applyStoredVisibility(items);
  }

  const anchorItem = warehouseMetas[0] ?? lineMetas[0] ?? null;
  mainAnchorSeries = anchorItem?.series || null;
  mainAnchorValues = anchorItem?.values || null;

  const timeIndexMap = new Map(labelData.map((time, index) => [time, index]));
  mainSeriesState = {
    times: labelData,
    timeIndexMap,
    warehouses: warehouseMetas,
    lines: lineMetas
  };

  legendItems.value = items;

  lineMetas.forEach(meta => {
    meta.series.applyOptions({visible: meta.visible});
  });
  updateStackedSeriesData(true);
  mainChartInstance.timeScale().fitContent();

  mainChartInstance.subscribeCrosshairMove(param => {
    handleCrosshairMove('main', param);
  });
};

const renderOrdersChart = async (labelData, ordersByDate, trafficSeries) => {
  await nextTick();
  const container = ordersChartContainer.value;
  if (!container) {
    return;
  }

  ordersChartInstance = createBaseChart(container, {
    showGrid: true,
    showTimeScale: true,
    hideTimeLabels: true
  });
  ordersResizeObserver = setupResizeObserver(container, ordersChartInstance);

  const ordersValues = labelData.map(date => (
    Object.prototype.hasOwnProperty.call(ordersByDate, date) ? ordersByDate[date] : null
  ));
  const ordersSeries = ordersChartInstance.addHistogramSeries({
    color: 'rgba(1, 105, 204, 0.45)',
    priceScaleId: 'left',
    base: 0,
    lastValueVisible: false,
    priceLineVisible: false,
    priceFormat: {type: 'price', precision: 0, minMove: 1}
  });
  ordersSeries.setData(mapSeriesData(labelData, ordersValues, {
    whitespaceForInvalid: true
  }));

  const seriesState = [
    {
      id: 'orders',
      label: 'Заказы',
      color: 'rgba(1, 105, 204, 0.45)',
      type: 'orders',
      visible: true,
      defaultVisible: true,
      series: ordersSeries,
      values: ordersValues
    }
  ];

  if (Array.isArray(trafficSeries)) {
    const trafficLine = ordersChartInstance.addLineSeries({
      color: 'rgba(34, 139, 34, 0.7)',
      lineWidth: 3,
      lineType: LineType.Curved,
      priceScaleId: 'openCardAxis',
      priceFormat: {type: 'price', precision: 0, minMove: 1},
      lastValueVisible: false,
      priceLineVisible: false
    });
    trafficLine.setData(mapSeriesData(labelData, trafficSeries, {
      whitespaceForInvalid: true
    }));
    ordersChartInstance.priceScale('openCardAxis').applyOptions({visible: false});
    seriesState.push({
      id: 'traffic',
      label: 'Трафик',
      color: 'rgba(34, 139, 34, 0.7)',
      type: 'line',
      visibilityKey: 'openCardAxis',
      visible: true,
      defaultVisible: true,
      series: trafficLine,
      values: trafficSeries
    });
  }

  if (isMainAllChart.value) {
    applyStoredVisibility(seriesState);
  }
  seriesState.forEach(item => {
    item.series.applyOptions({visible: item.visible});
  });
  ordersSeriesState = seriesState;
  ordersTimeIndexMap = new Map(labelData.map((time, index) => [time, index]));
  ordersAnchorSeries = ordersSeries;
  ordersAnchorValues = ordersValues;
  ordersChartInstance.timeScale().fitContent();

  ordersChartInstance.subscribeCrosshairMove(param => {
    handleCrosshairMove('orders', param);
  });
};

const loadSeasonalityByMonthDay = async () => {
  if (!isMainAllChart.value || productId === null || productId === undefined || productId === '') {
    return null;
  }

  const cacheKey = String(productId);
  if (seasonalityByProductCache.has(cacheKey)) {
    return seasonalityByProductCache.get(cacheKey);
  }

  try {
    const response = await api.get(`/api/seasons?ProductID=${productId}`);
    const rows = Array.isArray(response?.data) ? response.data : [];
    const monthDayMap = {
      revenueByMonthDay: {},
      salesByMonthDay: {}
    };

    rows.forEach(row => {
      const monthDay = normalizeMonthDayKey(String(row?.SeasonDate ?? row?.seasonDate ?? ''));
      if (!monthDay) return;
      const revenue = toNumberOrNull(row?.SeasonRevenue ?? row?.seasonRevenue ?? row?.season_revenue);
      const sales = toNumberOrNull(row?.SeasonSales ?? row?.seasonSales ?? row?.season_sales);
      if (revenue !== null) {
        monthDayMap.revenueByMonthDay[monthDay] = revenue;
      }
      if (sales !== null) {
        monthDayMap.salesByMonthDay[monthDay] = sales;
      }
    });

    seasonalityByProductCache.set(cacheKey, monthDayMap);
    return monthDayMap;
  } catch (error) {
    console.warn('Не удалось получить данные сезонности:', error);
    return null;
  }
};

onMounted(() => {
  fetchInventoryData();
});

onBeforeUnmount(() => {
  destroyCharts();
});

const fetchInventoryData = async () => {
  try {
    let fetchStartDate = startDate;
    const horizonDays = isMainAllChart.value ? getSeasonalityHorizonDays() : 0;
    if (isMainAllChart.value) {
      const lookbackStart = shiftDateKey(startDate, -BUYOUT_LAG_START_DAYS);
      if (lookbackStart) {
        fetchStartDate = lookbackStart;
      }
    }

    const inventoryResponseData = await cachedGet(`/api/inventory?ProductID=${productId}&WarehouseID=${warehouseId}&startDate=${fetchStartDate}&endDate=${endDate}`);
    const inventoryData = inventoryResponseData.map(item => {
      const avgPrice = toNumberOrNull(item.AvgPrice);
      const avgDiscount = toNumberOrNull(item.AvgDiscount);
      const safeDiscount = avgDiscount ?? 0;
      const discountedPrice = avgPrice !== null
        ? avgPrice * (1 - safeDiscount / 100)
        : null;
      return {
        date: item.InventoryDate,
        turnover: toNumber(item.Turnover),
        quantity: toNumber(item.Quantity),
        avgPrice,
        avgDiscount,
        discountedPrice,
        realPrice: avgPrice !== null ? Math.round(avgPrice * (1 - safeDiscount / 100)) : 0,
        openCardCount: toNumber(item.openCardCount ?? item.OpenCardCount),
        adsViews: toNumber(item.adsViews ?? item.AdsViews),
        viewToOrder: toNumber(item.ViewToOrder ?? item.viewToOrder),
        buyoutsPercent: toNumber(item.buyoutsPercent ?? item.BuyoutsPercent),
        seasonRevenue: toNumberOrNull(item.SeasonRevenue ?? item.seasonRevenue),
        seasonSales: toNumberOrNull(item.SeasonSales ?? item.seasonSales ?? item.season_sales),
        warehouse: item.WarehouseID,
        warehouseName: item.WarehouseName,
        dataFromAgents: Array.isArray(item.DataFromAgents) ? item.DataFromAgents : [],
        orders: toNumber(item.Orders),
      };
    });

    const visibleInventoryData = inventoryData.filter(item => isDateInRange(item.date, startDate, endDate));
    const groupedInventoryData = aggregateInventoryData(visibleInventoryData, aggregationMode);
    const seasonalityByMonthDay = horizonDays > 0 ? await loadSeasonalityByMonthDay() : null;

    await renderBarChart(groupedInventoryData, inventoryData, seasonalityByMonthDay);

    if (!visibleInventoryData.length) {
      stocks.value = [];
      fbsStocks.value = [];
      agentsData.value = [];
      lastInventoryValue.value = 0;
      quantityDiff.value = 0;
      currentAvgBasePrice.value = null;
      currentAvgPrice.value = null;
      currentAvgDiscount.value = null;
      return;
    }

    const groupedByDate = visibleInventoryData.reduce((acc, item) => {
      acc[item.date] = acc[item.date] || [];
      acc[item.date].push(item);
      return acc;
    }, {});

    const sumByDate = {};
    Object.keys(groupedByDate).forEach(date => {
      sumByDate[date] = groupedByDate[date].reduce((sum, item) => sum + parseInt(item.quantity, 10), 0);
    });

    const sortedDates = Object.keys(sumByDate).sort();
    const lastDate = sortedDates.pop();
    const previousDate = sortedDates.pop();

    const lastInventoryTotal = sumByDate[lastDate] || 0;
    const previousInventoryTotal = sumByDate[previousDate] || 0;

    const inventoryDifference = lastInventoryTotal - previousInventoryTotal;

    const latestDate = visibleInventoryData.reduce((latest, item) => item.date > latest ? item.date : latest, visibleInventoryData[0].date);

    const latestData = visibleInventoryData.filter(item => item.date === latestDate);

    agentsData.value = latestData.map(data => data.dataFromAgents).flat();

    lastInventoryValue.value = lastInventoryTotal;
    quantityDiff.value = inventoryDifference;
    currentAvgBasePrice.value = averageBy(latestData, item => item.avgPrice, {allowZero: true});
    currentAvgPrice.value = averageBy(latestData, item => item.discountedPrice, {allowZero: true});
    currentAvgDiscount.value = averageBy(latestData, item => item.avgDiscount, {allowZero: true});
  } catch (error) {
    console.error('Ошибка при получении данных о запасах:', error);
  }

  if (warehouseId === 'all') {
    try {
      const homeStocksData = await cachedGet(`/api/inventory?ProductID=${productId}&WarehouseID=home&startDate=${startDate}`);
      const latestEntries = getLatestStockEntries(homeStocksData);
      if (latestEntries.length > 0) {
        stocks.value = latestEntries;
      } else {
        console.warn('Данные о запасах на складах не получены.');
        stocks.value = [];
      }
    } catch (error) {
      console.error('Ошибка при получении данных о stock и inTransit:', error);
      stocks.value = [];
    }

    try {
      const fbsStocksData = await cachedGet(`/api/inventory?ProductID=${productId}&WarehouseID=fbs&startDate=${startDate}`);
      fbsStocks.value = getLatestStockEntries(fbsStocksData).map(item => ({
        ...item,
        warehouse: fbsWarehouseLabels[item.warehouse] ?? item.warehouse
      }));
    } catch (error) {
      console.error('Ошибка при получении данных об остатках FBS:', error);
      fbsStocks.value = [];
    }
  }
};

watch([currentAvgBasePrice, currentAvgDiscount], () => {
  if (!isEditingPrice.value) {
    editPrice.value = currentAvgBasePrice.value ?? null;
    editDiscount.value = currentAvgDiscount.value ?? null;
  }
});

const renderBarChart = async (inventoryData, buyoutHistoryData = inventoryData, seasonalityByMonthDay = null) => {
  const container = barChartContainer.value;
  if (!container) {
    console.error('Элемент контейнера графика не найден');
    return;
  }

  const warehouseData = {};
  const labelData = [];
  const avgRealPriceSumByDate = {};
  const avgRealPriceCountByDate = {};
  const openCardCountByDate = {};
  const adsViewsByDate = {};
  const viewToOrderByDate = {};
  const ordersSumByDate = {};
  const ordersCountByDate = {};
  const ordersUniqueByDate = {};
  const totalQuantityByDate = {};
  const seasonRevenueSumByDate = {};
  const seasonRevenueCountByDate = {};
  const seasonSalesSumByDate = {};
  const seasonSalesCountByDate = {};

  inventoryData.forEach(item => {
    const {warehouse, quantity, date, warehouseName, realPrice, openCardCount, adsViews, viewToOrder, orders} = item;

    avgRealPriceSumByDate[date] = (avgRealPriceSumByDate[date] || 0) + toNumber(realPrice);
    avgRealPriceCountByDate[date] = (avgRealPriceCountByDate[date] || 0) + 1;

    if (!warehouseData[warehouse]) {
      warehouseData[warehouse] = {
        warehouseName: warehouseName,
        data: []
      };
    }
    warehouseData[warehouse].data.push({x: date, y: quantity});

    if (!labelData.includes(date)) {
      labelData.push(date);
    }

    const safeOrders = Number.isFinite(orders) ? orders : 0;
    ordersSumByDate[date] = (ordersSumByDate[date] || 0) + safeOrders;
    ordersCountByDate[date] = (ordersCountByDate[date] || 0) + 1;
    if (!ordersUniqueByDate[date]) {
      ordersUniqueByDate[date] = new Set();
    }
    ordersUniqueByDate[date].add(safeOrders);

    totalQuantityByDate[date] = (totalQuantityByDate[date] || 0) + (Number.isFinite(quantity) ? quantity : 0);

    if (Number.isFinite(item.seasonRevenue)) {
      seasonRevenueSumByDate[date] = (seasonRevenueSumByDate[date] || 0) + item.seasonRevenue;
      seasonRevenueCountByDate[date] = (seasonRevenueCountByDate[date] || 0) + 1;
    }
    if (Number.isFinite(item.seasonSales)) {
      seasonSalesSumByDate[date] = (seasonSalesSumByDate[date] || 0) + item.seasonSales;
      seasonSalesCountByDate[date] = (seasonSalesCountByDate[date] || 0) + 1;
    }

    if (warehouseId === 'all') {
      const safeOpenCardCount = Number.isFinite(openCardCount) ? openCardCount : 0;
      openCardCountByDate[date] = (openCardCountByDate[date] || 0) + safeOpenCardCount;

      const safeAdsViews = Number.isFinite(adsViews) ? adsViews : 0;
      adsViewsByDate[date] = (adsViewsByDate[date] || 0) + safeAdsViews;

      const safeViewToOrder = Number.isFinite(viewToOrder) ? viewToOrder : 0;
      viewToOrderByDate[date] = (viewToOrderByDate[date] || 0) + safeViewToOrder;
    }
  });

  labelData.sort();
  const horizonDays = isMainAllChart.value ? getSeasonalityHorizonDays() : 0;
  const {labelData: extendedLabelData, baseDateSet} = extendLabelDataWithFutureDates(labelData, horizonDays, endDate);
  const isFutureDate = (dateKey) => !baseDateSet.has(dateKey);
  const ordersByDate = resolveOrdersByDate(ordersSumByDate, ordersCountByDate, ordersUniqueByDate);

  const mergedSeasonRevenueByMonthDay = {};
  const seasonalityRevenueSource = seasonalityByMonthDay?.revenueByMonthDay ?? {};
  if (seasonalityRevenueSource && typeof seasonalityRevenueSource === 'object') {
    Object.entries(seasonalityRevenueSource).forEach(([key, value]) => {
      const monthDay = normalizeMonthDayKey(String(key));
      if (!monthDay) return;
      mergedSeasonRevenueByMonthDay[monthDay] = toNumberOrNull(value);
    });
  }
  Object.keys(seasonRevenueCountByDate).forEach(dateKey => {
    const count = seasonRevenueCountByDate[dateKey] || 0;
    if (!count) return;
    const monthDay = getMonthDayFromDateKey(dateKey);
    if (!monthDay || Object.prototype.hasOwnProperty.call(mergedSeasonRevenueByMonthDay, monthDay)) return;
    mergedSeasonRevenueByMonthDay[monthDay] = (seasonRevenueSumByDate[dateKey] || 0) / count;
  });

  const mergedSeasonSalesByMonthDay = {};
  const seasonalitySalesSource = seasonalityByMonthDay?.salesByMonthDay ?? {};
  if (seasonalitySalesSource && typeof seasonalitySalesSource === 'object') {
    Object.entries(seasonalitySalesSource).forEach(([key, value]) => {
      const monthDay = normalizeMonthDayKey(String(key));
      if (!monthDay) return;
      mergedSeasonSalesByMonthDay[monthDay] = toNumberOrNull(value);
    });
  }
  Object.keys(seasonSalesCountByDate).forEach(dateKey => {
    const count = seasonSalesCountByDate[dateKey] || 0;
    if (!count) return;
    const monthDay = getMonthDayFromDateKey(dateKey);
    if (!monthDay || Object.prototype.hasOwnProperty.call(mergedSeasonSalesByMonthDay, monthDay)) return;
    mergedSeasonSalesByMonthDay[monthDay] = (seasonSalesSumByDate[dateKey] || 0) / count;
  });

  const interpolateColor = (color1, color2, factor) => {
    const c1 = color1.match(/\w\w/g).map((hex) => parseInt(hex, 16));
    const c2 = color2.match(/\w\w/g).map((hex) => parseInt(hex, 16));
    const result = c1.map((c, i) => Math.round(c + (c2[i] - c) * factor));
    return `rgb(${result.join(", ")})`;
  };

  const warehouseKeys = Object.keys(warehouseData);
  const warehouseSeries = warehouseKeys.map((warehouse, index) => {
    const totalWarehouses = warehouseKeys.length;
    const startColor = "#7aa2cc";
    const endColor = "#2253b4";
    const factor = index / Math.max(totalWarehouses - 1, 1);
    const color = interpolateColor(startColor, endColor, factor);
    const minAlpha = 0.3;
    const maxAlpha = 0.5;
    const alphaStep = (maxAlpha - minAlpha) / Math.max(totalWarehouses - 1, 1);
    const alpha = minAlpha + index * alphaStep;
    const colorWithAlpha = color.replace("rgb", "rgba").replace(")", `, ${alpha.toFixed(2)})`);

    const valueByDate = new Map(warehouseData[warehouse].data.map(item => [item.x, item.y]));
    const values = extendedLabelData.map(date => (
      isFutureDate(date) ? null : (valueByDate.get(date) ?? 0)
    ));

    return {
      id: warehouse,
      label: normalizeLegendLabel(warehouseData[warehouse].warehouseName),
      values,
      color: colorWithAlpha
    };
  });

  const accumulationSeries = extendedLabelData.map(date => {
    if (isFutureDate(date)) {
      return null;
    }
    if (aggregationMode === '7d') {
      return 0;
    }
    const ordersValue = ordersByDate[date] || 0;
    const qtyValue = totalQuantityByDate[date] || 0;
    return ordersValue !== 0 ? qtyValue / ordersValue : 0;
  });

  const lineSeries = [
    {
      id: 'turnover',
      label: 'Накопление',
      values: accumulationSeries,
      color: 'rgba(255,182,106,0.88)',
      priceScaleId: 'turnoverAxis',
      lineType: LineType.WithSteps,
      lineWidth: 2,
      defaultVisible: warehouseId !== 'all',
      visibilityKey: 'turnoverAxis',
      whitespaceForInvalid: true
    }
  ];

  if (warehouseId === 'all') {
    const avgRealPriceSeries = extendedLabelData.map(date => {
      if (isFutureDate(date)) return null;
      const sum = avgRealPriceSumByDate[date] || 0;
      const count = avgRealPriceCountByDate[date] || 0;
      return count ? sum / count : 0;
    });
    lineSeries.push({
      id: 'avg-price',
      label: 'Цена',
      values: avgRealPriceSeries,
      color: 'rgba(0,0,0,0.18)',
      priceScaleId: 'avgPriceAxis',
      lineType: LineType.WithSteps,
      defaultVisible: true,
      visibilityKey: 'avgPriceAxis',
      whitespaceForInvalid: true
    });

    const adsViewsSeries = extendedLabelData.map(date => (
      isFutureDate(date) ? null : (adsViewsByDate[date] || 0)
    ));
    lineSeries.push({
      id: 'ads-views',
      label: 'РК показы',
      values: adsViewsSeries,
      color: 'rgba(70, 130, 180, 0.7)',
      priceScaleId: 'adsViewsAxis',
      defaultVisible: false,
      visibilityKey: 'adsViewsAxis',
      whitespaceForInvalid: true
    });

    const viewToOrderSeries = extendedLabelData.map(date => (
      isFutureDate(date) ? null : (viewToOrderByDate[date] || 0)
    ));
    lineSeries.push({
      id: 'view-to-order',
      label: 'CR',
      values: viewToOrderSeries,
      color: 'rgba(255, 99, 132, 0.75)',
      priceScaleId: 'viewToOrderAxis',
      lineType: LineType.WithSteps,
      defaultVisible: true,
      visibilityKey: 'viewToOrderAxis',
      whitespaceForInvalid: true
    });

    const buyoutsPercentBaseSeries = buildRollingBuyoutSeries(extendedLabelData, buyoutHistoryData);
    const buyoutsPercentSeries = extendedLabelData.map((date, index) => (
      isFutureDate(date) ? null : buyoutsPercentBaseSeries[index]
    ));
    lineSeries.push({
      id: 'buyouts-percent',
      label: '% выкупа',
      values: buyoutsPercentSeries,
      color: 'rgba(123, 104, 238, 0.7)',
      priceScaleId: 'buyoutsPercentAxis',
      defaultVisible: false,
      visibilityKey: 'buyoutsPercentAxis',
      whitespaceForInvalid: true
    });

    const seasonRevenueSeries = extendedLabelData.map(date => {
      if (!isFutureDate(date)) {
        const count = seasonRevenueCountByDate[date] || 0;
        if (count) {
          return (seasonRevenueSumByDate[date] || 0) / count;
        }
      }
      return getSeasonalityFromMonthDayMap(date, mergedSeasonRevenueByMonthDay);
    });
    lineSeries.push({
      id: 'season-revenue',
      label: 'Сезонность',
      values: seasonRevenueSeries,
      color: 'rgba(96, 143, 112, 0.35)',
      priceScaleId: 'seasonalityAxis',
      seriesType: 'baseline',
      baseValue: 0,
      topLineColor: 'rgba(96, 143, 112, 0.48)',
      bottomLineColor: 'rgba(171, 108, 108, 0.48)',
      topFillColor1: 'rgba(0, 0, 0, 0)',
      topFillColor2: 'rgba(0, 0, 0, 0)',
      bottomFillColor1: 'rgba(0, 0, 0, 0)',
      bottomFillColor2: 'rgba(0, 0, 0, 0)',
      lineWidth: 1,
      defaultVisible: true,
      visibilityKey: 'seasonalityAxis',
      whitespaceForInvalid: true,
      precision: 2,
      minMove: 0.01
    });
  }

  destroyCharts();
  await setupMainChart(extendedLabelData, warehouseSeries, lineSeries);

  const trafficSeries = warehouseId === 'all'
    ? extendedLabelData.map(date => (isFutureDate(date) ? null : (openCardCountByDate[date] || 0)))
    : null;
  await renderOrdersChart(extendedLabelData, ordersByDate, trafficSeries);
  chartInteractionController = createLinkedChartInteractionController({
    groupKey: `inventory:${startDate}:${endDate}:${aggregationMode}`
  });
  chartInteractionController.setPointCount(extendedLabelData.length);
  chartInteractionController.attach({chart: mainChartInstance, container: barChartContainer.value});
  chartInteractionController.attach({chart: ordersChartInstance, container: ordersChartContainer.value});
  const initialRange = chartInteractionController.getInitialRange();
  if (initialRange) {
    chartInteractionController.setRange(initialRange, {broadcast: false});
  }
  requestAnimationFrame(syncPriceScaleWidths);
};
</script>

<template>
  <div class="chart-container">
    <div class="chart-left">
      <div class="chart-header">
        <h3 :style="{ textDecoration: /^(REZ|LIE|SOC)/.test(chartTitle) ? 'underline' : 'initial' }">
          {{ chartTitle }}
        </h3>
      </div>
      <div v-if="legendItems.length" class="chart-legend">
        <button v-for="item in legendItems" :key="item.id" class="chart-legend-item"
                :class="{ 'chart-legend-item--hidden': !item.visible, 'chart-legend-item--locked': item.lockedVisible }"
                type="button" :disabled="item.lockedVisible"
                :aria-pressed="item.visible" :aria-disabled="item.lockedVisible"
                @click="toggleLegendItem(item)">
          <span class="chart-legend-swatch" :style="{ backgroundColor: item.color }"></span>
          <span class="chart-legend-label">{{ item.label }}</span>
        </button>
      </div>
      <div class="chart-stack" ref="chartStackRef">
        <div class="chart-wrap chart-wrap--main" style="width:42vw; height:24vh;">
          <button v-if="isMainAllChart" class="chart-reset" type="button" @click="resetAllChartVisibility"
                  aria-label="Сбросить видимость графиков" title="Сбросить видимость графиков">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 12a9 9 0 0 1 15.3-6.36" fill="none" stroke="currentColor" stroke-width="2"
                    stroke-linecap="round"/>
              <path d="M19 3v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
                    stroke-linejoin="round"/>
              <path d="M21 12a9 9 0 0 1-15.3 6.36" fill="none" stroke="currentColor" stroke-width="2"
                    stroke-linecap="round"/>
              <path d="M5 21v-5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
                    stroke-linejoin="round"/>
            </svg>
          </button>
          <div ref="barChartContainer" class="chart-canvas chart-canvas--main"
               style="width:100%; height:100%;"></div>
        </div>
        <div class="chart-wrap" style="width:42vw; height:10vh;">
          <div ref="ordersChartContainer" class="chart-canvas chart-canvas--orders"
               style="width:100%; height:100%;"></div>
        </div>
        <div ref="sharedTooltipRef" class="chart-tooltip"
             :class="{ 'chart-tooltip--visible': sharedTooltipState.visible }"
             :style="{ left: `${sharedTooltipState.left}px`, top: `${sharedTooltipState.top}px` }">
          <div class="chart-tooltip-title">{{ sharedTooltipState.title }}</div>
          <div v-for="row in sharedTooltipState.rows" :key="row.id" class="chart-tooltip-row">
            <span class="chart-tooltip-name">
              <span class="chart-tooltip-swatch" :style="{ backgroundColor: row.color }"></span>
              {{ row.label }}
            </span>
            <span class="chart-tooltip-value">{{ row.value }}</span>
          </div>
        </div>
      </div>
    </div>
    <div class="right-side-info">
      <div class="inventory-value">
        wb {{ lastInventoryValue }}
        <span v-if="quantityDiff !== 0">{{ quantityDiff }}</span>
      </div>
      <div class="in_row">
        <p class="home-stocks" v-for="(stock, index) in displayedStocks" :key="`${stock.warehouse}-${index}`">
          {{ stock.warehouse }} {{ stock.stock }}
          <span v-if="stock.inTransit">{{ stock.inTransit }}</span>
          <template v-if="index < displayedStocks.length - 1">
            <span class="spacer">|</span>
          </template>
        </p>
      </div>
      <div class="home-stocks" v-for="agent in agentsData" :key="agent.FromWarehouseName">
        <p>{{ agent.QuantityFrom }} ← {{ agent.FromWarehouseName }}</p>
      </div>
      <div v-if="showPriceInfo" class="price-info">
        <div class="price-line">
          Цена {{ formatNumber(currentAvgPrice, 0) }}
          <button class="price-edit" type="button" @click="openPriceEditor" :disabled="priceUpdateState === 'loading'"
                  aria-label="Изменить цену и скидку">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 17.25V21h3.75L19.81 7.94l-3.75-3.75L3 17.25z"></path>
              <path d="M20.71 6.04a1.003 1.003 0 0 0 0-1.42L19.37 3.29a1.003 1.003 0 0 0-1.42 0l-1.13 1.13 3.75 3.75 1.14-1.13z"></path>
            </svg>
          </button>
          <span v-if="priceUpdateState !== 'idle'" class="price-status" :class="`price-status--${priceUpdateState}`"
                :title="priceStatusTitle">
            <svg v-if="priceUpdateState === 'loading'" class="price-spinner" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" opacity="0.25"/>
              <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" stroke-width="2"
                    stroke-linecap="round"/>
            </svg>
            <svg v-else-if="priceUpdateState === 'sync'" class="price-sync" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12a8 8 0 0 1 13.66-5.66" fill="none" stroke="currentColor" stroke-width="2"
                    stroke-linecap="round"/>
              <path d="M18 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
                    stroke-linejoin="round"/>
              <path d="M20 12a8 8 0 0 1-13.66 5.66" fill="none" stroke="currentColor" stroke-width="2"
                    stroke-linecap="round"/>
              <path d="M6 20v-5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
                    stroke-linejoin="round"/>
            </svg>
            <svg v-else-if="priceUpdateState === 'success'" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9.2 16.2 5.5 12.5l-1.4 1.4 5.1 5.1 10.2-10.2-1.4-1.4z"></path>
            </svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3.5 4.5 20.5h15L12 3.5zm1 12h-2v-4h2v4zm0 4h-2v-2h2v2z"></path>
            </svg>
          </span>
        </div>
        <div class="price-line">
          Скидка {{ formatNumber(currentAvgDiscount, 0) }}%
        </div>
      </div>
      <div v-if="showPriceInfo && isEditingPrice" class="price-editor">
        <div class="price-editor-total">Цена со скидкой {{ formatNumber(editDiscountedPrice, 0) }}</div>
        <label class="price-editor-row">
          <span>Цена</span>
          <input v-model.number="editPrice" type="number" inputmode="decimal" placeholder="Цена" />
        </label>
        <label class="price-editor-row">
          <span>Скидка, %</span>
          <input v-model.number="editDiscount" type="number" inputmode="decimal" placeholder="Скидка" />
        </label>
        <button class="price-editor-apply" type="button" @click="applyPriceChange">Принять</button>
      </div>

    </div>
  </div>
</template>
