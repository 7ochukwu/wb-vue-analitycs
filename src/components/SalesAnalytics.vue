<template>
  <div class="analytics-table-wrapper">
    <div class="analytics-header">
      <h2 class="title-charts-container">Продажи</h2>
      <span v-if="loading" class="analytics-spinner" role="status" aria-label="Загрузка"></span>
    </div>
    <div class="controls-row">
      <div class="range-controls">
        <button v-for="preset in rangePresets" :key="preset.key"
                :class="{ active: isPresetActive(preset.key) }"
                @click="applyPreset(preset.key)">
          {{ preset.label }}
        </button>
      </div>
    </div>
    <div v-if="!loading && error" class="analytics-state analytics-error">{{ error }}</div>
    <div v-else-if="!loading && !rows.length" class="analytics-state">Нет данных за выбранный период</div>
    <table v-else-if="rows.length" class="analytics-table">
      <thead>
      <tr>
        <th>
          <button class="analytics-sort" type="button" @click="toggleSort('vendorCode')">
            Товар
            <span class="analytics-sort-indicator">{{ getSortIndicator('vendorCode') }}</span>
          </button>
        </th>
        <th class="num">
          <button class="analytics-sort analytics-sort--num" type="button" @click="toggleSort('orderSum')">
            Сумма
            <span class="analytics-sort-indicator">{{ getSortIndicator('orderSum') }}</span>
          </button>
        </th>
        <th class="num">
          <button class="analytics-sort analytics-sort--num" type="button" @click="toggleSort('Orders')">
            Заказы
            <span class="analytics-sort-indicator">{{ getSortIndicator('Orders') }}</span>
          </button>
        </th>
        <th class="num">
          <button class="analytics-sort analytics-sort--num" type="button" @click="toggleSort('avgPrice')">
            Ср. цена
            <span class="analytics-sort-indicator">{{ getSortIndicator('avgPrice') }}</span>
          </button>
        </th>
      </tr>
      </thead>
      <tbody>
      <tr v-for="row in sortedRows" :key="row.vendorCode">
        <td>{{ row.vendorCode }}</td>
        <td class="num">{{ formatNumber(row.orderSum) }} ₽</td>
        <td class="num">{{ formatNumber(row.Orders) }} шт</td>
        <td class="num">{{ formatNumber(row.avgPrice) }} ₽</td>
      </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import {computed, ref, watch} from 'vue';
import {subDays, subMonths, startOfDay, endOfDay} from 'date-fns';
import api from '../api';

const props = defineProps({
  startDate: {type: String, default: ''},
  endDate: {type: String, default: ''}
});
const emit = defineEmits(['set-range']);

const ordersByProduct = ref([]);
const loading = ref(false);
const error = ref('');

const toNumber = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

const formatNumber = (value, digits = 0) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
};

const aggregateOrdersByProduct = (data) => {
  const normalized = Array.isArray(data) ? data : [];
  const groupedMap = new Map();
  normalized.forEach(item => {
    const vendorCode = item.vendorCode ?? item.VendorCode ?? item.ProductName;
    if (!vendorCode) return;
    let agg = groupedMap.get(vendorCode);
    if (!agg) {
      agg = {
        vendorCode,
        OrdersSum: 0,
        orderSum: 0
      };
      groupedMap.set(vendorCode, agg);
    }
    agg.OrdersSum += toNumber(item.Orders ?? item.orderCount);
    agg.orderSum += toNumber(item.orderSum ?? item.OrderSum);
  });

  const groupedData = [];
  groupedMap.forEach(agg => {
    groupedData.push({
      vendorCode: agg.vendorCode,
      orderSum: agg.orderSum,
      Orders: agg.OrdersSum,
      avgPrice: agg.OrdersSum ? agg.orderSum / agg.OrdersSum : 0
    });
  });
  return groupedData;
};

const rows = computed(() => aggregateOrdersByProduct(ordersByProduct.value));
const sortKey = ref('orderSum');
const sortDir = ref('desc');

const compareValues = (a, b) => {
  if (sortKey.value === 'vendorCode') {
    return String(a.vendorCode ?? '').localeCompare(String(b.vendorCode ?? ''), 'ru');
  }
  const aValue = toNumber(a[sortKey.value]);
  const bValue = toNumber(b[sortKey.value]);
  return aValue - bValue;
};

const sortedRows = computed(() => {
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...rows.value].sort((a, b) => {
    const primary = compareValues(a, b) * dir;
    if (primary !== 0) return primary;
    return String(a.vendorCode ?? '').localeCompare(String(b.vendorCode ?? ''), 'ru');
  });
});

const getDefaultDirForKey = (key) => (key === 'vendorCode' ? 'asc' : 'desc');

const toggleSort = (key) => {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
    return;
  }
  sortKey.value = key;
  sortDir.value = getDefaultDirForKey(key);
};

const getSortIndicator = (key) => {
  if (sortKey.value !== key) return '';
  return sortDir.value === 'asc' ? '▲' : '▼';
};

const rangePresets = [
  {key: 'today', label: 'Сегодня'},
  {key: 'yesterday', label: 'Вчера'},
  {key: 'dayBefore', label: 'Позавчера'},
  {key: 'week', label: 'Неделя'},
  {key: 'month', label: 'Месяц'}
];

const toDateKey = (value) => {
  if (!value) return '';
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getPresetRange = (key) => {
  const todayStart = startOfDay(new Date());
  const todayEnd = endOfDay(new Date());
  if (key === 'yesterday') {
    const day = startOfDay(subDays(todayStart, 1));
    return [day, day];
  }
  if (key === 'dayBefore') {
    const day = startOfDay(subDays(todayStart, 2));
    return [day, day];
  }
  if (key === 'week') {
    return [startOfDay(subDays(todayStart, 6)), todayEnd];
  }
  if (key === 'month') {
    return [startOfDay(subMonths(todayStart, 1)), todayEnd];
  }
  return [todayStart, todayStart];
};

const applyPreset = (key) => {
  const range = getPresetRange(key);
  emit('set-range', range);
};

const isPresetActive = (key) => {
  if (!props.startDate || !props.endDate) return false;
  const [start, end] = getPresetRange(key);
  return props.startDate === toDateKey(start) && props.endDate === toDateKey(end);
};

const fetchOrdersByProduct = async () => {
  if (!props.startDate || !props.endDate) {
    ordersByProduct.value = [];
    error.value = '';
    loading.value = false;
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const response = await api.get('https://rest.well-good.ru/api/analytics/orders-by-product', {
      params: {
        startDate: props.startDate,
        endDate: props.endDate
      }
    });
    ordersByProduct.value = Array.isArray(response.data) ? response.data : [];
  } catch (err) {
    error.value = 'Не удалось загрузить данные продаж';
    console.error('Ошибка при получении данных о продажах:', err);
  } finally {
    loading.value = false;
  }
};

watch(() => [props.startDate, props.endDate], fetchOrdersByProduct, {immediate: true});
</script>
