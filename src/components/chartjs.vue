<script setup>
import {onMounted, defineProps, ref, computed, watch} from 'vue';
import Chart from 'chart.js/auto';
import api from '../api';
import 'chartjs-adapter-date-fns';
import {ru} from 'date-fns/locale';
import annotationPlugin from 'chartjs-plugin-annotation';
Chart.register(annotationPlugin);

const {
  productId,
  nmId,
  warehouseId,
  label,
  startDate,
  endDate,
  aggregationMode
} = defineProps(['productId', 'nmId', 'warehouseId', 'label', 'startDate', 'endDate', 'aggregationMode']);

const barChartCanvas = ref(null);
const ordersChartCanvas = ref(null);
const lastInventoryValue = ref(0);
const quantityDiff = ref(0);
const stocks = ref([]);
const inTransits = ref([]);
const agentsData = ref([]);
const currentAvgBasePrice = ref(null);
const currentAvgPrice = ref(null);
const currentAvgDiscount = ref(null);
let mainChartInstance = null;
let ordersChartInstance = null;
const isMainAllChart = computed(() => warehouseId === 'all' && (!label || label === ''));
const showPriceInfo = computed(() => isMainAllChart.value);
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
const ALL_CHART_VISIBILITY_KEY = 'wb-front:all-chart:visibility';
const PERSISTED_AXES = new Set([
  'avgPriceAxis',
  'openCardAxis',
  'adsViewsAxis',
  'viewToOrderAxis',
  'buyoutsPercentAxis',
  'turnoverAxis'
]);
const getStorage = () => {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch (error) {
    return null;
  }
};
const getVisibilityKey = (dataset) => {
  if (!dataset || !dataset.yAxisID) return null;
  return PERSISTED_AXES.has(dataset.yAxisID) ? dataset.yAxisID : null;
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
const applyStoredVisibility = (chart) => {
  if (!chart) return;
  const stored = readStoredVisibility();
  if (!stored) return;
  chart.data.datasets.forEach((dataset, index) => {
    const key = getVisibilityKey(dataset);
    if (!key) return;
    if (Object.prototype.hasOwnProperty.call(stored, key)) {
      chart.getDatasetMeta(index).hidden = stored[key];
    } else {
      chart.getDatasetMeta(index).hidden = null;
    }
  });
  chart.update();
};
const persistVisibilityFromChart = (chart) => {
  if (!chart || !isMainAllChart.value) return;
  const hiddenMap = readStoredVisibility() || {};
  chart.data.datasets.forEach((dataset, index) => {
    const key = getVisibilityKey(dataset);
    if (!key) return;
    hiddenMap[key] = !chart.isDatasetVisible(index);
  });
  writeStoredVisibility(hiddenMap);
};
const resetAllChartVisibility = () => {
  clearStoredVisibility();
  if (!mainChartInstance || !isMainAllChart.value) return;
  mainChartInstance.data.datasets.forEach((dataset, index) => {
    const key = getVisibilityKey(dataset);
    if (!key) return;
    mainChartInstance.getDatasetMeta(index).hidden = null;
  });
  mainChartInstance.update();
  if (ordersChartInstance) {
    ordersChartInstance.data.datasets.forEach((dataset, index) => {
      const key = getVisibilityKey(dataset);
      if (!key) return;
      ordersChartInstance.getDatasetMeta(index).hidden = null;
    });
    ordersChartInstance.update();
  }
};
const handleLegendClick = (event, legendItem, legend) => {
  const defaultHandler = Chart.defaults?.plugins?.legend?.onClick;
  if (typeof defaultHandler === 'function') {
    defaultHandler.call(legend, event, legendItem, legend);
  }
  if (isMainAllChart.value) {
    persistVisibilityFromChart(legend.chart);
  }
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
        buyoutsPercentCount: 0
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





onMounted(() => {
  fetchInventoryData();
});

const fetchInventoryData = async () => {
  try {
    const response = await api.get(`/api/inventory?ProductID=${productId}&WarehouseID=${warehouseId}&startDate=${startDate}&endDate=${endDate}`);
    const inventoryData = response.data.map(item => {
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
        warehouse: item.WarehouseID,
        warehouseName: item.WarehouseName,
        dataFromAgents: Array.isArray(item.DataFromAgents) ? item.DataFromAgents : [],
        orders: toNumber(item.Orders), // Присваиваем 0, если Orders равен null/NaN
      };
    });

    const groupedInventoryData = aggregateInventoryData(inventoryData, aggregationMode);

    // Обновленный вызов renderBarChart
    renderBarChart(groupedInventoryData);

    // Остальной код без изменений
    const groupedByDate = inventoryData.reduce((acc, item) => {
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

    const latestDate = inventoryData.reduce((latest, item) => item.date > latest ? item.date : latest, inventoryData[0].date);

    const latestData = inventoryData.filter(item => item.date === latestDate);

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
      const response = await api.get(`/api/inventory?ProductID=${productId}&WarehouseID=home&startDate=${startDate}`);
      const latestEntries = {};
      response.data.forEach(item => {
        if (!latestEntries[item.WarehouseName] || new Date(item.InventoryDate) > new Date(latestEntries[item.WarehouseName].date)) {
          latestEntries[item.WarehouseName] = {
            date: item.InventoryDate,
            warehouse: item.WarehouseName,
            stock: item.stock,
            inTransit: item.inTransit
          };
        }
      });
      if (Object.keys(latestEntries).length > 0) {
        stocks.value = Object.values(latestEntries);
        inTransits.value = Object.values(latestEntries);
      } else {
        console.warn('Данные о запасах на складах не получены.');
      }
    } catch (error) {
      console.error('Ошибка при получении данных о stock и inTransit:', error);
    }
  }
};

watch([currentAvgBasePrice, currentAvgDiscount], () => {
  if (!isEditingPrice.value) {
    editPrice.value = currentAvgBasePrice.value ?? null;
    editDiscount.value = currentAvgDiscount.value ?? null;
  }
});

const renderBarChart = (inventoryData) => {
  const canvas = barChartCanvas.value;
  if (!canvas) {
    console.error('Элемент canvas не найден');
    return;
  }

  const warehouseData = {};
  const labelData = [];
  const avgRealPriceData = []; // Массив для реальной цены
  const openCardCountByDate = {}; // Сумма openCardCount по датам (только для all)
  const adsViewsByDate = {}; // Сумма adsViews по датам (только для all)
  const viewToOrderByDate = {}; // Сумма ViewToOrder по датам (только для all)
  const buyoutsPercentByDate = {}; // Сумма buyoutsPercent по датам (только для all)
  const ordersSumByDate = {}; // Сумма Orders по датам
  const ordersCountByDate = {}; // Кол-во записей Orders по датам
  const ordersUniqueByDate = {}; // Уникальные значения Orders по датам
  const totalQuantityByDate = {}; // Сумма остатков по датам

  inventoryData.forEach(item => {
    const {warehouse, quantity, date, warehouseName, realPrice, openCardCount, adsViews, viewToOrder, buyoutsPercent, orders} = item;

    // Добавляем данные о реальной цене в массив
    avgRealPriceData.push({x: date, y: realPrice});

    if (!warehouseData[warehouse]) {
      warehouseData[warehouse] = {
        warehouseName: warehouseName, // Добавляем название склада
        data: [],
        backgroundColor: `rgba(1, 105, 204, ${(0.6 - Object.keys(warehouseData).length * 0.3)})`,
        stacked: true,
        parsing: false
      };
    }
    warehouseData[warehouse].data.push({x: date, y: quantity}); // Сохраняем дату и значение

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

    if (warehouseId === 'all') {
      const safeOpenCardCount = Number.isFinite(openCardCount) ? openCardCount : 0;
      openCardCountByDate[date] = (openCardCountByDate[date] || 0) + safeOpenCardCount;

      const safeAdsViews = Number.isFinite(adsViews) ? adsViews : 0;
      adsViewsByDate[date] = (adsViewsByDate[date] || 0) + safeAdsViews;

      const safeViewToOrder = Number.isFinite(viewToOrder) ? viewToOrder : 0;
      viewToOrderByDate[date] = (viewToOrderByDate[date] || 0) + safeViewToOrder;

      const safeBuyoutsPercent = Number.isFinite(buyoutsPercent) ? buyoutsPercent : 0;
      buyoutsPercentByDate[date] = (buyoutsPercentByDate[date] || 0) + safeBuyoutsPercent;
    }
  });

  labelData.sort();
  const ordersByDate = resolveOrdersByDate(ordersSumByDate, ordersCountByDate, ordersUniqueByDate);

  // Проверяем наличие значений на каждую дату и устанавливаем 0, если значения нет
  Object.keys(warehouseData).forEach(warehouse => {
    labelData.forEach(date => {
      const dataPoint = warehouseData[warehouse].data.find(data => data.x === date);
      if (!dataPoint) {
        warehouseData[warehouse].data.push({x: date, y: 0});
      }
    });
    // Получаем только значения для графика
    warehouseData[warehouse].data = warehouseData[warehouse].data.map(data => data.y);
  });

  const interpolateColor = (color1, color2, factor) => {
    const c1 = color1.match(/\w\w/g).map((hex) => parseInt(hex, 16));
    const c2 = color2.match(/\w\w/g).map((hex) => parseInt(hex, 16));
    const result = c1.map((c, i) => Math.round(c + (c2[i] - c) * factor));
    return `rgb(${result.join(", ")})`;
  };

  const datasets = Object.keys(warehouseData).map((warehouse, index) => {
    const totalWarehouses = Object.keys(warehouseData).length;

    // Устанавливаем градиент только в пределах синего цвета
    const startColor = "#7aa2cc"; // Светло-голубой
    const endColor = "#2253b4"; // Насыщенно-синий

    // Плавное распределение цвета
    const factor = index / Math.max(totalWarehouses - 1, 1); // Защита от деления на 0
    const color = interpolateColor(startColor, endColor, factor);

    // Минимальная и максимальная прозрачность
    const minAlpha = 0.3; // Достаточная видимость при наложении
    const maxAlpha = 0.5; // Более насыщенные цвета
    const alphaStep = (maxAlpha - minAlpha) / Math.max(totalWarehouses - 1, 1);
    const alpha = minAlpha + index * alphaStep; // Увеличение прозрачности

    return {
      label: warehouseData[warehouse].warehouseName,
      data: warehouseData[warehouse].data,
      backgroundColor: color.replace("rgb", "rgba").replace(")", `, ${alpha.toFixed(2)})`),
      stacked: true,
    };
  });



  // Добавляем новый набор данных для Turnover
  const accumulationSeries = labelData.map(date => {
    if (aggregationMode === '7d') {
      return 0;
    }
    const ordersValue = ordersByDate[date] || 0;
    const qtyValue = totalQuantityByDate[date] || 0;
    return ordersValue !== 0 ? qtyValue / ordersValue : 0;
  });

  datasets.push({
    borderWidth: 3,
    borderColor: 'rgba(255,182,106,0.88)',
    label: 'Накопление',
    yAxisID: 'turnoverAxis',
    pointStyle: false,
    type: 'line', // Указываем тип линейного графика
    data: accumulationSeries,
    stack: 'Stack 1',
    tension: 0.6, // Натяжение кривой
    spanGaps: true,
    pointRadius: 0,
    stepped: 'before',
    hidden: warehouseId === 'all',
  });

  // Аннотация линии на уровне 20 для оси накопления
  const annotations = {
    line20: {
      type: 'line',
      drawTime: 'afterDatasetsDraw',
      scaleID: 'turnoverAxis',
      value: 20,
      borderColor: 'rgba(110,110,110,0.38)',
      borderWidth: 1,
      label: {
        enabled: false,
      },
    },
  };


  const findMinPositiveValue = (data) => {
    let minPositiveValue = Infinity;
    for (const item of data) {
      if (item.y > 0 && item.y < minPositiveValue) {
        minPositiveValue = item.y;
      }
    }
    return minPositiveValue;
  };

  // Находим минимальное положительное значение средней цены, исключая нули
  let minPositiveAvgPrice = findMinPositiveValue(avgRealPriceData);
  // Добавляем к минимальному положительному значению небольшое смещение
  const minAvgPrice = minPositiveAvgPrice === Infinity ? 0 : minPositiveAvgPrice * 0.95; // Можно настроить коэффициент смещения по вашему усмотрению

  if (warehouseId === 'all') {
    // Добавляем новый набор данных для средней цены
    datasets.push({
      label: 'цена',
      data: avgRealPriceData.map(data => data.y),
      fill: false,
      borderColor: 'rgba(0,0,0,0.18)', // Оранжевый цвет линии
      tension: 0.4, // Натяжение кривой
      type: 'line', // Указываем тип линейного графика
      yAxisID: 'avgPriceAxis', // Идентификатор оси Y для средней цены
      pointStyle: false,
      stepped: 'before',
      spanGaps: true,
      pointRadius: 0
    });

    const adsViewsSeries = labelData.map(date => adsViewsByDate[date] || 0);
    datasets.push({
      label: 'РК показы',
      data: adsViewsSeries,
      fill: false,
      borderColor: 'rgba(70, 130, 180, 0.7)',
      tension: 0.4,
      type: 'line',
      yAxisID: 'adsViewsAxis',
      pointStyle: false,
      spanGaps: true,
      pointRadius: 0,
      hidden: true
    });

    const viewToOrderSeries = labelData.map(date => viewToOrderByDate[date] || 0);
    datasets.push({
      label: 'CR',
      data: viewToOrderSeries,
      fill: false,
      borderColor: 'rgba(255, 99, 132, 0.75)',
      tension: 0.4,
      type: 'line',
      yAxisID: 'viewToOrderAxis',
      pointStyle: false,
      stepped: 'before',
      spanGaps: true,
      pointRadius: 0
    });

    const buyoutsPercentSeries = labelData.map(date => buyoutsPercentByDate[date] || 0);
    datasets.push({
      label: '% выкупа',
      data: buyoutsPercentSeries,
      fill: false,
      borderColor: 'rgba(123, 104, 238, 0.7)',
      tension: 0.4,
      type: 'line',
      yAxisID: 'buyoutsPercentAxis',
      pointStyle: false,
      spanGaps: true,
      pointRadius: 0,
      hidden: true
    });
  }

  const data = {
    labels: labelData,
    datasets: datasets,
    parsing: false,
    spanGaps: true
  };

  const options = {
    pointRadius: 0,
    spanGaps: true,
    normalized: true,
    animation: false,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        align: 'start',
        parsing: false,
        onClick: handleLegendClick
      },
      annotation: {
        annotations: annotations
      }
    },
    responsive: true,
    scales: {
      y: {
        display: true,
        type: 'linear',
        stacked: true,
        parsing: false,
        grid: {
          display: false
        },
        ticks: {
          beginAtZero: true
        }
      },
      avgPriceAxis: { // Ось Y для средней цены
        position: 'right', // Позиция оси
        display: false,
        parsing: false,
        grid: {
          display: false // Отключаем отображение сетки для оси средней цены
        },
        min: minAvgPrice,
      },
      openCardAxis: { // Ось Y для openCardCount
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      adsViewsAxis: { // Ось Y для adsViews
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      viewToOrderAxis: { // Ось Y для ViewToOrder
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      buyoutsPercentAxis: { // Ось Y для buyoutsPercent
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      turnoverAxis: { // Ось Y для накопления
        position: 'right',
        display: false,
        min: 0,
        max: 100,
        grid: {
          display: false
        },
        parsing: false,
        responsive: true,
        ticks: {
          beginAtZero: true
        }
      },
      x: {
        display: false,
        align: 'end',
        stacked: true,
        type: 'time',
        parsing: false,
        ticks: {
          beginAtZero: true
        },
        adapters: {
          date: {
            locale: ru
          }
        },
        time: {
          tooltipFormat: 'd MM, y', stepSize: 1, unit: 'month', minUnit: 'month',
          displayFormats: {
            day: 'MMM YYYY'
          },
        },
        scaleLabel: {
          display: false,
        },
        grid: {
          display: false
        }
      }
    },
    interaction: {
      mode: 'x', intersect: false,
    }
  };

  if (mainChartInstance) {
    mainChartInstance.destroy();
  }
  mainChartInstance = new Chart(canvas, {
    type: 'bar',
    data: data,
    parsing: false,
    options: options
  });
  if (isMainAllChart.value) {
    applyStoredVisibility(mainChartInstance);
  }

  const trafficSeries = warehouseId === 'all'
    ? labelData.map(date => openCardCountByDate[date] || 0)
    : null;
  renderOrdersChart(labelData, ordersByDate, trafficSeries);
};

const renderOrdersChart = (labelData, ordersByDate, trafficSeries) => {
  const canvas = ordersChartCanvas.value;
  if (!canvas) {
    return;
  }

  const ordersSeries = labelData.map(date => ({
    x: date,
    y: ordersByDate[date] || 0
  }));
  const hasTraffic = Array.isArray(trafficSeries);
  const trafficPoints = hasTraffic
    ? labelData.map((date, index) => ({
      x: date,
      y: trafficSeries[index] || 0
    }))
    : [];
  const data = {
    datasets: [
      {
        label: 'Orders',
        data: ordersSeries,
        backgroundColor: 'rgba(1, 105, 204, 0.45)',
        borderColor: 'rgba(1, 105, 204, 0.9)',
        borderWidth: 1
      },
      ...(hasTraffic
        ? [
          {
            label: 'Трафик',
            data: trafficPoints,
            borderColor: 'rgba(34, 139, 34, 0.7)',
            backgroundColor: 'rgba(34, 139, 34, 0.12)',
            tension: 0.4,
            type: 'line',
            yAxisID: 'openCardAxis',
            pointStyle: false,
            spanGaps: true,
            pointRadius: 0,
            order: 2
          }
        ]
        : [])
    ]
  };

  const options = {
    animation: false,
    responsive: true,
    normalized: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
        position: 'top',
        align: 'start',
        onClick: handleLegendClick
      }
    },
    scales: {
      y: {
        display: true,
        beginAtZero: true,
        grid: {
          display: true
        }
      },
      openCardAxis: {
        position: 'right',
        display: false,
        beginAtZero: true,
        grid: {
          drawOnChartArea: false
        }
      },
      x: {
        display: true,
        type: 'time',
        parsing: false,
        ticks: {
          display: false
        },
        adapters: {
          date: {
            locale: ru
          }
        },
        time: {
          tooltipFormat: 'd MM, y',
          stepSize: 1,
          unit: 'month',
          minUnit: 'month',
          displayFormats: {
            day: 'MMM YYYY'
          },
        },
        grid: {
          display: true,
          color: 'rgba(0, 0, 0, 0.1)',
        }
      }
    },
    interaction: {
      mode: 'x',
      intersect: false
    }
  };

  if (ordersChartInstance) {
    ordersChartInstance.destroy();
  }
  ordersChartInstance = new Chart(canvas, {
    type: 'bar',
    data,
    parsing: false,
    options
  });
  if (isMainAllChart.value && hasTraffic) {
    applyStoredVisibility(ordersChartInstance);
  }
};


</script>

<template>
  <div class="chart-container">
    <div class="chart-left">
      <div class="chart-header">
        <h3 :style="{ textDecoration: /^(REZ|LIE|SOC)/.test(label) ? 'underline' : 'initial' }">{{ label }}</h3>
      </div>
      <div class="chart-stack">
        <div class="chart-wrap chart-wrap--main" style="width:50vw; height:24vh;">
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
          <canvas ref="barChartCanvas" class="chart-canvas chart-canvas--main"
                  :style="{ background: lastInventoryValue <= 10 ? '#ff00001a' : '' }"
                  style="width:100%; height:100%;"></canvas>
        </div>
        <div class="chart-wrap" style="width:50vw; height:10vh;">
          <canvas ref="ordersChartCanvas" class="chart-canvas chart-canvas--orders"
                  style="width:100%; height:100%;"></canvas>
        </div>
      </div>
    </div>
    <div class="right-side-info">
      <div class="inventory-value">
        wb {{ lastInventoryValue }}
        <span v-if="quantityDiff !== 0">{{ quantityDiff }}</span>
      </div>
      <!-- Отображение информации о складах -->
      <div class="in_row">
        <p class="home-stocks" v-for="(stock, index) in stocks" :key="stock.warehouse">
          {{ stock.warehouse }} {{ stock.stock }}
          <span>{{ stock.inTransit }}</span>
          <!-- Добавляем разделительный элемент только между элементами -->
          <template v-if="index < stocks.length - 1">
            <span class="spacer">|</span>
          </template>
        </p>
      </div>
      <!-- Отображение информации о перемещениях только для последней даты -->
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
