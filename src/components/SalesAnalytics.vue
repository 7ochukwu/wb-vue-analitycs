<template>
  <div class="analytics-table-wrapper">
    <div class="analytics-header">
      <h2 class="title-charts-container">Продажи</h2>
      <span v-if="loading" class="analytics-spinner" role="status" aria-label="Загрузка"></span>
    </div>
    <div class="controls-row analytics-controls">
      <div class="range-controls">
        <button v-for="preset in rangePresets" :key="preset.key"
                :class="{ active: isPresetActive(preset.key) }"
                @click="applyPreset(preset.key)">
          {{ preset.label }}
        </button>
      </div>
      <div v-if="rows.length" class="analytics-summary">
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Сумма</div>
          <div class="analytics-summary-value">
            {{ formatCurrency(summaryOrderSum) }}
            <span class="analytics-subsum">
              <span v-if="summaryBuyoutLoading">/ ...</span>
              <span v-else-if="summaryOrderSumAfterCommission === null">/ —</span>
              <span v-else>/ {{ formatCurrency(summaryOrderSumAfterCommission) }}</span>
            </span>
          </div>
        </div>
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Заказы</div>
          <div class="analytics-summary-value">
            {{ formatNumber(summaryOrders) }} шт
            <span class="analytics-subsum">
              <span v-if="summaryBuyoutLoading">/ ...</span>
              <span v-else-if="summaryOrdersBuyout === null">/ —</span>
              <span v-else>/ {{ formatNumber(summaryOrdersBuyout, 2) }} шт</span>
            </span>
          </div>
        </div>
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Прибыль</div>
          <div class="analytics-summary-value">
            <span v-if="summaryBuyoutLoading">...</span>
            <span v-else-if="summaryProfit === null">—</span>
            <span v-else>{{ formatCurrency(summaryProfit) }}</span>
          </div>
        </div>
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Марж.</div>
          <div class="analytics-summary-value">
            <span v-if="summaryBuyoutLoading">...</span>
            <span v-else-if="summaryMargin === null">—</span>
            <span v-else>{{ formatPercent(summaryMargin, 1) }}</span>
          </div>
        </div>
      </div>
    </div>
    <div v-if="!loading && error" class="analytics-state analytics-error">{{ error }}</div>
    <div v-else-if="!loading && !rows.length" class="analytics-state">Нет данных за выбранный период</div>
    <div v-else-if="rows.length" class="analytics-table-block">
      <table class="analytics-table">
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
          <th class="num">
            <button class="analytics-sort analytics-sort--num" type="button" @click="toggleSort('buyoutPercent')">
              % выкупа
              <span class="analytics-sort-indicator">{{ getSortIndicator('buyoutPercent') }}</span>
            </button>
          </th>
          <th class="num">
            <button class="analytics-sort analytics-sort--num" type="button" @click="toggleSort('profit')">
              Прибыль
              <span class="analytics-sort-indicator">{{ getSortIndicator('profit') }}</span>
            </button>
          </th>
          <th class="num">
            <button class="analytics-sort analytics-sort--num" type="button" @click="toggleSort('margin')">
              Марж.
              <span class="analytics-sort-indicator">{{ getSortIndicator('margin') }}</span>
            </button>
          </th>
        </tr>
        </thead>
        <tbody>
        <tr v-for="row in sortedRows" :key="row.vendorCode">
          <td><span class="analytics-tag">{{ row.vendorCode }}</span></td>
          <td class="num">
            {{ formatCurrency(row.orderSum) }}
            <span class="analytics-subsum">
              <span v-if="isBuyoutLoading(row)">/ ...</span>
              <span v-else>/ {{ formatCurrency(getBuyoutOrderSumAfterCommission(row)) }}</span>
            </span>
          </td>
          <td class="num">
            {{ formatNumber(row.Orders) }} шт
            <span class="analytics-subsum">
              <span v-if="isBuyoutLoading(row)">/ ...</span>
              <span v-else>/ {{ formatNumber(getBuyoutCount(row), 2) }} шт</span>
            </span>
          </td>
          <td class="num">{{ formatNumber(row.avgPrice) }} ₽</td>
          <td class="num">
            <span v-if="isBuyoutLoading(row)">...</span>
            <span v-else :title="getBuyoutError(row)">{{ formatPercent(getBuyoutAverage(row), 1) }}</span>
          </td>
          <td class="num">
            <a class="analytics-profit-link" href="#" @click.prevent="openProfitModal(row)">
              <span v-if="isBuyoutLoading(row)">...</span>
              <span v-else :title="getBuyoutError(row)">{{ formatCurrency(getProfitValue(row)) }}</span>
            </a>
          </td>
          <td class="num">
            <span v-if="isBuyoutLoading(row)">...</span>
            <span v-else :title="getBuyoutError(row)">{{ formatPercent(getMarginValue(row), 1) }}</span>
          </td>
        </tr>
        </tbody>
      </table>
    </div>
    <div v-if="profitModalRow" class="analytics-modal-backdrop" @click.self="closeProfitModal">
      <div class="analytics-modal" role="dialog" aria-modal="true">
        <button class="analytics-modal-close" type="button" @click="closeProfitModal" aria-label="Закрыть">
          ×
        </button>
        <div class="analytics-modal-title">Прибыль</div>
        <div class="analytics-modal-product">Товар: {{ profitModalRow.vendorCode }}</div>
        <div class="analytics-modal-value">
          Сумма заказов: {{ selectedOrderSumText }}
        </div>
        <div class="analytics-modal-value">
          % выкупа: {{ selectedBuyoutText }}
        </div>
        <div class="analytics-modal-value">
          Налог (6%): {{ selectedTaxText }}
        </div>
        <div class="analytics-modal-value">
          CC: {{ selectedCostText }}
        </div>
        <div class="analytics-modal-value">
          Хранение: {{ selectedKeepingText }}
        </div>
        <div class="analytics-modal-value">
          Комиссия: {{ selectedCommissionText }}
        </div>
        <div class="analytics-modal-value">
          Логистика: {{ selectedLogisticsText }}
        </div>
        <div v-if="selectedLogisticsDetails" class="analytics-modal-note">
          {{ selectedLogisticsDetails }}
        </div>
        <div class="analytics-modal-value analytics-modal-formula">
          Расчет: {{ selectedFormulaText }}
        </div>
        <div class="analytics-modal-value">
          Ожидаемая прибыль: {{ selectedProfitText }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import {computed, ref, watch} from 'vue';
import {subDays, subMonths, startOfDay, endOfDay} from 'date-fns';
import api from '../api';

const props = defineProps({
  startDate: {type: String, default: ''},
  endDate: {type: String, default: ''},
  products: {type: Array, default: () => []}
});
const emit = defineEmits(['set-range']);

const ordersSource = ref([]);
const loading = ref(false);
const error = ref('');
const profitModalRow = ref(null);
const TAX_RATE = 0.06;

const toNumber = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

const toOptionalNumber = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

const formatNumber = (value, digits = 0) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
};

const formatPercent = (value, digits = 1) => {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${formatNumber(value, digits)}%`;
};

const formatCurrency = (value, digits = 0) => {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${formatNumber(value, digits)} ₽`;
};

const toMoneyInt = (value) => {
  if (!Number.isFinite(value)) return null;
  return Math.floor(value);
};

const formatStatusValue = (value, formatter, {loading, error} = {}) => {
  if (loading) return 'Загрузка...';
  if (error) return '—';
  return formatter(value);
};

const resolveProductId = (item) => {
  const candidate = item?.ProductID ?? item?.productId ?? item?.ProductId ?? item?.productID;
  const value = toOptionalNumber(candidate);
  return value === null ? null : value;
};

const productsByName = computed(() => {
  const map = new Map();
  props.products.forEach(product => {
    const key = product?.ProductName ?? product?.vendorCode ?? product?.VendorCode;
    const productId = resolveProductId(product);
    if (!key || !productId || map.has(key)) return;
    map.set(key, productId);
  });
  return map;
});

const getOrdersCountFromItem = (item) => {
  if (Array.isArray(item?.Orders)) {
    return item.Orders.reduce((sum, entry) => sum + toNumber(entry?.Orders), 0);
  }
  return toNumber(item?.Orders ?? item?.orderCount);
};

const getLogisticsTotalsFromItem = (item) => {
  if (!Array.isArray(item?.Orders)) {
    return {delivered: 0, cancelBase: 0};
  }
  let delivered = 0;
  let cancelBase = 0;
  item.Orders.forEach(entry => {
    const count = toNumber(entry?.Orders);
    delivered += count * toNumber(entry?.CostToCustomerSale);
    cancelBase += count * toNumber(entry?.CostFromCustomerCancel);
  });
  return {delivered, cancelBase};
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
        productId: resolveProductId(item),
        OrdersSum: 0,
        avgPriceWeightedSum: 0,
        avgPriceBaseSum: 0,
        orderSum: 0,
        costSum: 0,
        keepingSum: 0,
        commissionWeightedSum: 0,
        commissionBaseSum: 0,
        logisticsDeliveredSum: 0,
        logisticsReturnBaseSum: 0
      };
      groupedMap.set(vendorCode, agg);
    }
    if (!agg.productId) {
      agg.productId = resolveProductId(item);
    }
    const orderCount = getOrdersCountFromItem(item);
    const itemOrderSum = toNumber(item.orderSum ?? item.OrderSum);
    agg.OrdersSum += orderCount;
    agg.orderSum += itemOrderSum;
    const itemAvgPrice = toOptionalNumber(item.avgPrice ?? item.AvgPrice);
    if (itemAvgPrice !== null) {
      agg.avgPriceWeightedSum += itemAvgPrice * orderCount;
      agg.avgPriceBaseSum += orderCount;
    }
    const costPerOrder = toNumber(item.Cost ?? item.cost);
    agg.costSum += costPerOrder * orderCount;
    agg.keepingSum += toNumber(item.Keeping ?? item.keeping);
    const commissionPercent = toOptionalNumber(item.Commission ?? item.commission);
    if (commissionPercent !== null) {
      agg.commissionWeightedSum += itemOrderSum * commissionPercent;
      agg.commissionBaseSum += itemOrderSum;
    }
    const logistics = getLogisticsTotalsFromItem(item);
    agg.logisticsDeliveredSum += logistics.delivered;
    agg.logisticsReturnBaseSum += logistics.cancelBase;
  });

  const groupedData = [];
  groupedMap.forEach(agg => {
    groupedData.push({
      vendorCode: agg.vendorCode,
      productId: agg.productId,
      orderSum: agg.orderSum,
      Orders: agg.OrdersSum,
      avgPrice: agg.avgPriceBaseSum ? agg.avgPriceWeightedSum / agg.avgPriceBaseSum : null,
      cost: agg.costSum,
      keeping: agg.keepingSum,
      commissionPercent: agg.commissionBaseSum ? agg.commissionWeightedSum / agg.commissionBaseSum : null,
      logisticsDelivered: agg.logisticsDeliveredSum,
      logisticsReturnBase: agg.logisticsReturnBaseSum,
      profit: 0
    });
  });
  return groupedData;
};

const ordersForRange = computed(() => {
  if (!props.startDate || !props.endDate) return [];
  const startKey = props.startDate;
  const endKey = props.endDate;
  return ordersSource.value.filter(item => {
    const dateKey = getItemDateKey(item);
    if (!dateKey) return false;
    return dateKey >= startKey && dateKey <= endKey;
  });
});

const rows = computed(() => aggregateOrdersByProduct(ordersForRange.value));
const sortKey = ref('orderSum');
const sortDir = ref('desc');

const getSortValue = (row) => {
  if (sortKey.value === 'vendorCode') {
    return {type: 'string', value: String(row.vendorCode ?? '')};
  }
  if (sortKey.value === 'buyoutPercent') {
    const value = getBuyoutAverage(row);
    return {type: 'number', value};
  }
  if (sortKey.value === 'profit') {
    const value = getProfitValue(row);
    return {type: 'number', value};
  }
  if (sortKey.value === 'margin') {
    const value = getMarginValue(row);
    return {type: 'number', value};
  }
  const value = row?.[sortKey.value];
  return {type: 'number', value};
};

const sortedRows = computed(() => {
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...rows.value].sort((a, b) => {
    const aSort = getSortValue(a);
    const bSort = getSortValue(b);
    if (aSort.type === 'string' && bSort.type === 'string') {
      const primary = aSort.value.localeCompare(bSort.value, 'ru') * dir;
      if (primary !== 0) return primary;
    } else {
      const aValue = toOptionalNumber(aSort.value);
      const bValue = toOptionalNumber(bSort.value);
      const aMissing = aValue === null;
      const bMissing = bValue === null;
      if (aMissing && bMissing) {
        // keep stable
      } else if (aMissing) {
        return 1;
      } else if (bMissing) {
        return -1;
      } else {
        const primary = (aValue - bValue) * dir;
        if (primary !== 0) return primary;
      }
    }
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

const openProfitModal = (row) => {
  profitModalRow.value = row;
};

const closeProfitModal = () => {
  profitModalRow.value = null;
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

const toDateKeyFromAny = (value) => {
  if (!value) return '';
  if (value instanceof Date) return toDateKey(value);
  if (typeof value === 'string') {
    const iso = value.includes('T') ? value : `${value}T00:00:00`;
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return '';
    return toDateKey(parsed);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return toDateKey(parsed);
};

const getBuyoutWindow = () => {
  if (!props.endDate) {
    return {startKey: '', endKey: ''};
  }
  const anchorKey = toDateKeyFromAny(props.endDate);
  const anchorDate = anchorKey ? new Date(`${anchorKey}T00:00:00`) : new Date();
  const safeAnchor = Number.isNaN(anchorDate.getTime()) ? new Date() : anchorDate;
  const end = startOfDay(subDays(safeAnchor, 14));
  const start = startOfDay(subDays(safeAnchor, 28));
  return {startKey: toDateKey(start), endKey: toDateKey(end)};
};

const buyoutWindow = computed(() => getBuyoutWindow());
const resolveRowProductId = (row) => {
  const direct = resolveProductId(row);
  if (direct) return direct;
  const vendorCode = row?.vendorCode;
  if (!vendorCode) return null;
  return productsByName.value.get(vendorCode) ?? null;
};

const extractBuyoutPercent = (item) => {
  return toOptionalNumber(
    item?.buyoutPercent ?? item?.BuyoutPercent ?? item?.buyoutsPercent ?? item?.BuyoutsPercent
  );
};

const getItemDateKey = (item) => {
  return toDateKeyFromAny(
    item?.SalesDate ??
    item?.salesDate ??
    item?.InventoryDate ??
    item?.inventoryDate ??
    item?.date
  );
};

const computeBuyoutByProduct = (items, startKey, endKey) => {
  const map = new Map();
  if (!Array.isArray(items) || !startKey || !endKey) return map;
  items.forEach(item => {
    const productId = resolveProductId(item);
    if (!productId) return;
    const dateKey = getItemDateKey(item);
    if (!dateKey) return;
    if (dateKey < startKey || dateKey > endKey) return;
    const value = extractBuyoutPercent(item);
    if (value === null) return;
    const entry = map.get(productId) ?? {sum: 0, count: 0};
    entry.sum += value;
    entry.count += 1;
    map.set(productId, entry);
  });
  const result = new Map();
  map.forEach((entry, productId) => {
    result.set(productId, entry.count ? entry.sum / entry.count : null);
  });
  return result;
};

const buyoutByProduct = computed(() => {
  const {startKey, endKey} = buyoutWindow.value;
  return computeBuyoutByProduct(ordersSource.value, startKey, endKey);
});

const getBuyoutEntry = (row) => {
  const productId = resolveRowProductId(row);
  if (!productId) {
    return {status: 'error', average: null, error: 'Нет данных для выбранного периода'};
  }
  if (loading.value) {
    return {status: 'loading', average: null, error: ''};
  }
  if (error.value) {
    return {status: 'error', average: null, error: error.value};
  }
  if (!buyoutByProduct.value.has(productId)) {
    return {status: 'error', average: null, error: 'Нет данных для выбранного периода'};
  }
  return {
    status: 'ready',
    average: buyoutByProduct.value.get(productId),
    error: ''
  };
};

const getBuyoutAverage = (row) => getBuyoutEntry(row)?.average ?? null;

const getOrderSumValue = (row) => toOptionalNumber(row?.orderSum);
const getOrderCountValue = (row) => toOptionalNumber(row?.Orders);
const getCostValue = (row) => toOptionalNumber(row?.cost);
const getKeepingValue = (row) => toOptionalNumber(row?.keeping);
const getCommissionPercentValue = (row) => toOptionalNumber(row?.commissionPercent);

const getIntermediateProfit = (row) => {
  const orderSum = getOrderSumValue(row);
  const buyoutPercent = toOptionalNumber(getBuyoutAverage(row));
  if (orderSum === null || buyoutPercent === null) return null;
  return orderSum * buyoutPercent / 100;
};

const getBuyoutOrderSum = (row) => {
  const amount = getIntermediateProfit(row);
  if (amount === null) return null;
  return toMoneyInt(amount);
};

const getBuyoutOrderSumAfterCommission = (row) => {
  const buyoutAmount = getIntermediateProfit(row);
  const commissionAmount = getCommissionAmount(row);
  if (buyoutAmount === null || commissionAmount === null) return null;
  return toMoneyInt(buyoutAmount - commissionAmount);
};

const getBuyoutCount = (row) => {
  const orders = getOrderCountValue(row);
  const buyoutPercent = toOptionalNumber(getBuyoutAverage(row));
  if (orders === null || buyoutPercent === null) return null;
  return orders * buyoutPercent / 100;
};

const getNonBuyoutAmount = (row) => {
  const orderSum = getOrderSumValue(row);
  const intermediate = getIntermediateProfit(row);
  if (orderSum === null || intermediate === null) return null;
  return orderSum - intermediate;
};

const getTaxAmount = (row) => {
  const buyoutAmount = getIntermediateProfit(row);
  if (buyoutAmount === null) return null;
  return buyoutAmount * TAX_RATE;
};

const getDisplayOrderSum = (row) => toMoneyInt(getOrderSumValue(row));

const getDisplayNonBuyout = (row) => toMoneyInt(getNonBuyoutAmount(row));

const getDisplayTax = (row) => toMoneyInt(getTaxAmount(row));

const getCostPerOrderValue = (row) => {
  const totalCost = getCostValue(row);
  const orders = getOrderCountValue(row);
  if (totalCost === null || orders === null || orders === 0) return null;
  return totalCost / orders;
};

const getDisplayCostPerOrder = (row) => toMoneyInt(getCostPerOrderValue(row));

const getDisplayCostTotal = (row) => {
  const perOrder = getDisplayCostPerOrder(row);
  const buyoutCount = getBuyoutCount(row);
  if (perOrder === null || buyoutCount === null) return null;
  return toMoneyInt(perOrder * buyoutCount);
};

const getDisplayKeepingTotal = (row) => {
  const keeping = getKeepingValue(row);
  if (keeping === null) return null;
  return toMoneyInt(keeping);
};

const getCommissionAmount = (row) => {
  const buyoutAmount = getIntermediateProfit(row);
  const commissionPercent = getCommissionPercentValue(row);
  if (buyoutAmount === null || commissionPercent === null) return null;
  return buyoutAmount * commissionPercent / 100;
};

const getDisplayCommissionTotal = (row) => {
  const commission = getCommissionAmount(row);
  if (commission === null) return null;
  return toMoneyInt(commission);
};

const getLogisticsDeliveredValue = (row) => toOptionalNumber(row?.logisticsDelivered);
const getLogisticsReturnBaseValue = (row) => toOptionalNumber(row?.logisticsReturnBase);

const getLogisticsReturnExpected = (row) => {
  const base = getLogisticsReturnBaseValue(row);
  const buyoutPercent = toOptionalNumber(getBuyoutAverage(row));
  if (base === null || buyoutPercent === null) return null;
  const nonBuyoutPercent = Math.max(0, 100 - buyoutPercent);
  return base * nonBuyoutPercent / 100;
};

const getLogisticsTotal = (row) => {
  const delivered = getLogisticsDeliveredValue(row);
  const returns = getLogisticsReturnExpected(row);
  if (delivered === null || returns === null) return null;
  return delivered + returns;
};

const getDisplayLogisticsTotal = (row) => {
  const total = getLogisticsTotal(row);
  if (total === null) return null;
  return toMoneyInt(total);
};

const getProfitValue = (row) => {
  const orderSum = getDisplayOrderSum(row);
  const nonBuyout = getDisplayNonBuyout(row);
  const tax = getDisplayTax(row);
  const cost = getDisplayCostTotal(row);
  const keeping = getDisplayKeepingTotal(row);
  const commission = getDisplayCommissionTotal(row);
  const logistics = getDisplayLogisticsTotal(row);
  if (orderSum === null || nonBuyout === null || tax === null || cost === null || keeping === null || commission === null || logistics === null) {
    return null;
  }
  return orderSum - nonBuyout - tax - cost - keeping - commission - logistics;
};

const getMarginValue = (row) => {
  const profit = getProfitValue(row);
  const buyoutAmount = getIntermediateProfit(row);
  if (profit === null || buyoutAmount === null || buyoutAmount === 0) return null;
  return (profit / buyoutAmount) * 100;
};

const getBuyoutError = (row) => getBuyoutEntry(row)?.error ?? '';

const isBuyoutLoading = (row) => getBuyoutEntry(row)?.status === 'loading';

const selectedBuyoutEntry = computed(() => {
  if (!profitModalRow.value) return null;
  return getBuyoutEntry(profitModalRow.value);
});

const selectedBuyoutAverage = computed(() => selectedBuyoutEntry.value?.average ?? null);
const selectedBuyoutError = computed(() => selectedBuyoutEntry.value?.error ?? '');
const selectedBuyoutLoading = computed(() => selectedBuyoutEntry.value?.status === 'loading');
const selectedProfit = computed(() => {
  if (!profitModalRow.value) return null;
  return getProfitValue(profitModalRow.value);
});
const selectedOrderSum = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayOrderSum(profitModalRow.value);
});
const selectedOrderCount = computed(() => {
  if (!profitModalRow.value) return null;
  return getOrderCountValue(profitModalRow.value);
});
const selectedNonBuyout = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayNonBuyout(profitModalRow.value);
});
const selectedTaxAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayTax(profitModalRow.value);
});
const selectedCostPerOrder = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayCostPerOrder(profitModalRow.value);
});
const selectedBuyoutCount = computed(() => {
  if (!profitModalRow.value) return null;
  return getBuyoutCount(profitModalRow.value);
});
const selectedCostAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayCostTotal(profitModalRow.value);
});
const selectedKeepingAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayKeepingTotal(profitModalRow.value);
});
const selectedCommissionAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayCommissionTotal(profitModalRow.value);
});
const selectedLogisticsAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayLogisticsTotal(profitModalRow.value);
});
const selectedLogisticsDelivered = computed(() => {
  if (!profitModalRow.value) return null;
  return getLogisticsDeliveredValue(profitModalRow.value);
});
const selectedLogisticsReturnBase = computed(() => {
  if (!profitModalRow.value) return null;
  return getLogisticsReturnBaseValue(profitModalRow.value);
});
const selectedLogisticsReturnExpected = computed(() => {
  if (!profitModalRow.value) return null;
  return getLogisticsReturnExpected(profitModalRow.value);
});
const selectedOrderSumText = computed(() => formatCurrency(selectedOrderSum.value));
const selectedBuyoutText = computed(() => {
  if (selectedBuyoutLoading.value) return 'Загрузка...';
  if (selectedBuyoutError.value) return '—';
  const percentText = formatPercent(selectedBuyoutAverage.value, 1);
  if (selectedNonBuyout.value === null) return percentText;
  return `${percentText} (минус ${formatCurrency(selectedNonBuyout.value)})`;
});
const selectedTaxText = computed(() => {
  if (selectedOrderSum.value === null) return '—';
  return formatCurrency(selectedTaxAmount.value);
});
const selectedCostText = computed(() => {
  if (selectedCostAmount.value === null || selectedCostPerOrder.value === null || selectedBuyoutCount.value === null) {
    return '—';
  }
  return `${formatCurrency(selectedCostPerOrder.value)} × ${formatNumber(selectedBuyoutCount.value, 2)} = ${formatCurrency(selectedCostAmount.value)}`;
});
const selectedKeepingText = computed(() => formatCurrency(selectedKeepingAmount.value));
const selectedCommissionText = computed(() => formatCurrency(selectedCommissionAmount.value));
const selectedLogisticsText = computed(() => formatCurrency(selectedLogisticsAmount.value));
const selectedLogisticsDetails = computed(() => {
  if (selectedBuyoutLoading.value || selectedBuyoutError.value) return '';
  const delivered = selectedLogisticsDelivered.value;
  const returnBase = selectedLogisticsReturnBase.value;
  const returnExpected = selectedLogisticsReturnExpected.value;
  const buyoutPercent = selectedBuyoutAverage.value;
  if (delivered === null || returnBase === null || returnExpected === null || buyoutPercent === null) return '';
  const nonBuyoutPercent = Math.max(0, 100 - buyoutPercent);
  return `${formatCurrency(delivered, 2)} + ${formatCurrency(returnBase, 2)} × ${formatNumber(nonBuyoutPercent, 1)}% = ${formatCurrency(delivered + returnExpected, 2)}`;
});
const selectedProfitText = computed(() => formatStatusValue(
  selectedProfit.value,
  (value) => formatCurrency(value),
  {loading: selectedBuyoutLoading.value, error: selectedBuyoutError.value}
));
const selectedFormulaText = computed(() => {
  if (selectedBuyoutLoading.value) return 'Загрузка...';
  if (selectedBuyoutError.value) return '—';
  const orderSum = selectedOrderSum.value;
  const nonBuyout = selectedNonBuyout.value;
  const tax = selectedTaxAmount.value;
  const cost = selectedCostAmount.value;
  const keeping = selectedKeepingAmount.value;
  const commission = selectedCommissionAmount.value;
  const logistics = selectedLogisticsAmount.value;
  const profit = selectedProfit.value;
  if (orderSum === null || nonBuyout === null || tax === null || cost === null || keeping === null || commission === null || logistics === null || profit === null) {
    return '—';
  }
  return `${formatNumber(orderSum)} - ${formatNumber(nonBuyout)} - ${formatNumber(tax)} - ${formatNumber(cost)} - ${formatNumber(keeping)} - ${formatNumber(commission)} - ${formatNumber(logistics)} = ${formatCurrency(profit)}`;
});

const summaryBuyoutLoading = computed(() => {
  if (!rows.value.length) return false;
  return rows.value.some(row => isBuyoutLoading(row));
});

const sumFinite = (items, getter) => {
  let sum = 0;
  let hasValue = false;
  items.forEach(item => {
    const value = getter(item);
    if (Number.isFinite(value)) {
      sum += value;
      hasValue = true;
    }
  });
  return hasValue ? sum : null;
};

const summaryOrderSum = computed(() => rows.value.reduce((sum, row) => sum + toNumber(getOrderSumValue(row)), 0));

const summaryOrders = computed(() => rows.value.reduce((sum, row) => sum + toNumber(getOrderCountValue(row)), 0));

const summaryProfitRaw = computed(() => {
  if (!rows.value.length || summaryBuyoutLoading.value) return null;
  return sumFinite(rows.value, row => getProfitValue(row));
});

const summaryBuyoutBase = computed(() => {
  if (!rows.value.length || summaryBuyoutLoading.value) return null;
  return sumFinite(rows.value, row => getIntermediateProfit(row));
});

const summaryOrderSumAfterCommission = computed(() => {
  if (!rows.value.length || summaryBuyoutLoading.value) return null;
  const sum = sumFinite(rows.value, row => getBuyoutOrderSumAfterCommission(row));
  return sum === null ? null : toMoneyInt(sum);
});

const summaryOrdersBuyout = computed(() => {
  if (!rows.value.length || summaryBuyoutLoading.value) return null;
  return sumFinite(rows.value, row => getBuyoutCount(row));
});

const summaryProfit = computed(() => {
  if (summaryProfitRaw.value === null) return null;
  return toMoneyInt(summaryProfitRaw.value);
});

const summaryMargin = computed(() => {
  const profit = summaryProfitRaw.value;
  const base = summaryBuyoutBase.value;
  if (profit === null || base === null || base === 0) return null;
  return (profit / base) * 100;
});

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

const getCombinedRange = () => {
  if (!props.startDate || !props.endDate) return null;
  const {startKey: buyoutStartKey} = buyoutWindow.value;
  const startKey = buyoutStartKey && buyoutStartKey < props.startDate ? buyoutStartKey : props.startDate;
  return {startKey, endKey: props.endDate};
};

const fetchOrdersByProduct = async () => {
  if (!props.startDate || !props.endDate) {
    ordersSource.value = [];
    error.value = '';
    loading.value = false;
    return;
  }
  const combined = getCombinedRange();
  if (!combined) {
    ordersSource.value = [];
    error.value = '';
    loading.value = false;
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const response = await api.get('https://rest.well-good.ru/api/analytics/orders-by-product', {
      params: {
        startDate: combined.startKey,
        endDate: combined.endKey
      }
    });
    ordersSource.value = Array.isArray(response.data) ? response.data : [];
  } catch (err) {
    error.value = 'Не удалось загрузить данные продаж';
    ordersSource.value = [];
    console.error('Ошибка при получении данных о продажах:', err);
  } finally {
    loading.value = false;
  }
};

watch(() => [props.startDate, props.endDate], fetchOrdersByProduct, {immediate: true});
</script>
