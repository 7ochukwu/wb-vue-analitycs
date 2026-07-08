<template>
  <div v-if="open && row" class="analytics-drawer-backdrop" @click.self="$emit('close')">
    <aside class="analytics-drawer" role="dialog" aria-modal="true" aria-labelledby="analytics-drawer-title" :style="drawerStyle">
      <div
        class="analytics-drawer-resizer"
        @pointerdown.stop.prevent="startDrawerResize"
      ></div>
      <button class="analytics-drawer-close" type="button" @click="$emit('close')" aria-label="Закрыть">
        ×
      </button>
      <div class="analytics-drawer-head">
        <div class="analytics-drawer-title" id="analytics-drawer-title">
          Товар: {{ row.vendorCode }}<span v-if="row.nmID"> ({{ row.nmID }})</span>
        </div>
        <div class="analytics-drawer-range-controls">
          <div class="analytics-drawer-range-presets" role="group" aria-label="Диапазон детализации">
            <button
              v-for="preset in ANALYTICS_DRAWER_RANGE_PRESETS"
              :key="`drawer-${preset.key}`"
              type="button"
              :class="{ active: analyticsDrawerRangeDays === preset.days }"
              @click="applyAnalyticsDrawerRangePreset(preset)"
            >
              {{ preset.label }}
            </button>
          </div>
          <div ref="analyticsDrawerColumnsSettingsRef" class="analytics-columns-settings analytics-drawer-columns-settings">
            <button
              class="analytics-columns-settings-toggle"
              type="button"
              aria-label="Настроить столбцы детализации"
              :aria-expanded="analyticsDrawerColumnsSettingsOpen ? 'true' : 'false'"
              @click="toggleAnalyticsDrawerColumnsSettings"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M19.14 12.94a7.49 7.49 0 0 0 .05-.94 7.49 7.49 0 0 0-.05-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.23 7.23 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.49-.42h-3.84a.5.5 0 0 0-.49.42l-.36 2.54c-.58.22-1.13.54-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.68 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.03.31-.05.62-.05.94 0 .32.02.63.05.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54a.5.5 0 0 0 .49.42h3.84a.5.5 0 0 0 .49-.42l.36-2.54c.58-.22 1.13-.54 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/>
              </svg>
            </button>
            <div v-if="analyticsDrawerColumnsSettingsOpen" class="analytics-columns-settings-popover">
              <div class="analytics-columns-settings-title">Столбцы</div>
              <div
                v-for="columnId in analyticsDrawerColumnOrderIds"
                :key="columnId"
                class="analytics-columns-settings-option"
                :class="{ 'analytics-columns-settings-option--drag-over': dragOverAnalyticsDrawerColumnId === columnId && draggedAnalyticsDrawerColumnId !== columnId }"
                draggable="true"
                @dragstart="handleAnalyticsDrawerColumnDragStart(columnId, $event)"
                @dragenter="handleAnalyticsDrawerColumnDragEnter(columnId)"
                @dragover="handleAnalyticsDrawerColumnDragOver(columnId, $event)"
                @drop="handleAnalyticsDrawerColumnDrop(columnId, $event)"
                @dragend="handleAnalyticsDrawerColumnDragEnd"
              >
                <span class="analytics-columns-settings-grip" aria-hidden="true">⋮⋮</span>
                <input v-model="visibleAnalyticsDrawerColumnIds" type="checkbox" :value="columnId">
                <span>{{ getAnalyticsDrawerColumnLabel(columnId) }}</span>
              </div>
              <div class="analytics-columns-settings-actions">
                <button type="button" @click="showAllAnalyticsDrawerColumns">Все</button>
                <button type="button" @click="resetAnalyticsDrawerColumns">Сброс</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="analytics-drawer-subtitle">
        Дневная детализация: {{ formatDateDay(analyticsDrawerRange.startKey) }} — {{ formatDateDay(analyticsDrawerRange.endKey) }}
      </div>
      <div class="analytics-drawer-table-wrap">
        <table v-if="analyticsDrawerDailyRows.length" class="analytics-drawer-table">
          <thead>
          <tr>
            <th class="analytics-drawer-col-date">Дата</th>
            <th
              v-for="columnId in orderedVisibleAnalyticsDrawerColumnIds"
              :key="`drawer-head-${columnId}`"
              class="num"
              :class="getAnalyticsDrawerColumnHeaderClass(columnId)"
            >
              {{ getAnalyticsDrawerColumnLabel(columnId) }}
            </th>
          </tr>
          </thead>
          <tbody>
          <tr v-for="(dayRow, dayIndex) in analyticsDrawerDailyRows" :key="`${dayRow.date}-${dayRow.rowKey ?? dayRow.vendorCode}`">
            <td class="analytics-drawer-col-date">{{ formatDateDay(dayRow.date) }}</td>
            <template v-for="columnId in orderedVisibleAnalyticsDrawerColumnIds" :key="`drawer-row-${dayRow.date}-${columnId}`">
              <td v-if="columnId === 'Orders'" class="num" :style="getAnalyticsDrawerHeatStyle('orders', dayRow.Orders)">{{ formatNumber(dayRow.Orders) }}</td>
              <td v-else-if="columnId === 'openCount'" class="num">{{ formatNumber(dayRow.openCount) }}</td>
              <td v-else-if="columnId === 'cartCount'" class="num">
                {{ formatNumber(dayRow.cartCount) }}
                <span class="analytics-subsum">
                  / <span :class="getAnalyticsDrawerAddToCartPercentHighlightClass(dayRow)">{{ formatPercent(getAddToCartPercentValue(dayRow), 1) }}</span>
                </span>
              </td>
              <td
                v-else-if="columnId === 'avgPrice'"
                class="num analytics-drawer-price-cell"
                :class="getAnalyticsDrawerPriceTrendClass(dayIndex)"
              >
                {{ dayRow.avgPrice === null ? '—' : `${formatNumber(dayRow.avgPrice)} ₽` }}
              </td>
              <td
                v-else-if="columnId === 'adSpend'"
                class="num analytics-ad-spend-col"
                :style="getAnalyticsDrawerHeatStyle('adSpend', getAdSpendValue(dayRow))"
              >
                {{ formatCurrency(getAdSpendValue(dayRow)) }}
              </td>
              <td v-else-if="columnId === 'buyoutOrderSum'" class="num">
                <span v-if="isBuyoutLoading(row)">...</span>
                <span v-else>{{ formatCurrency(getBuyoutOrderSum(dayRow)) }}</span>
              </td>
              <td v-else-if="columnId === 'commission'" class="num">
                <span v-if="isBuyoutLoading(row)">...</span>
                <span v-else>{{ formatCurrency(getDisplayCommissionTotal(dayRow)) }}</span>
              </td>
              <td v-else-if="columnId === 'commissionPercent'" class="num">
                <span v-if="isBuyoutLoading(row)">...</span>
                <span v-else>{{ formatPercent(getCommissionPercentValue(dayRow), 1) }}</span>
              </td>
              <td v-else-if="columnId === 'profit'" class="num" :style="getAnalyticsDrawerHeatStyle('profit', getProfitValue(dayRow))">
                <span v-if="isBuyoutLoading(row)">...</span>
                <span v-else>{{ formatCurrency(getProfitValue(dayRow)) }}</span>
              </td>
              <td v-else-if="columnId === 'profitPerUnit'" class="num" :style="getAnalyticsDrawerHeatStyle('profitPerUnit', getProfitPerUnitValue(dayRow))">
                <span v-if="isBuyoutLoading(row)">...</span>
                <span v-else>{{ formatCurrency(getProfitPerUnitValue(dayRow), 2) }}</span>
              </td>
              <td v-else-if="columnId === 'buyoutPercent'" class="num analytics-drawer-col-buyout">
                <span v-if="isBuyoutLoading(row)">...</span>
                <span v-else :title="getBuyoutError(row)">{{ formatPercent(getBuyoutAverage(dayRow), 1) }}</span>
              </td>
              <td v-else-if="columnId === 'margin'" class="num analytics-drawer-col-margin" :style="getAnalyticsDrawerHeatStyle('margin', getMarginValue(dayRow))">
                <span v-if="isBuyoutLoading(row)">...</span>
                <span v-else>{{ formatPercent(getMarginValue(dayRow), 1) }}</span>
              </td>
            </template>
          </tr>
          </tbody>
        </table>
        <div v-else class="analytics-drawer-empty">
          Нет детализации по товару за выбранный период
        </div>
      </div>
    </aside>
  </div>
</template>

<script setup>
import {computed, onBeforeUnmount, onMounted, ref, toRef, watch} from 'vue';
import {useAnalyticsEngine} from '../composables/useAnalyticsEngine';

const props = defineProps({
  open: {type: Boolean, default: false},
  row: {type: Object, default: null},
  orders: {type: Array, default: null},
  loading: {type: Boolean, default: false},
  error: {type: String, default: ''},
  startDate: {type: String, default: ''},
  endDate: {type: String, default: ''},
  products: {type: Array, default: () => []}
});

defineEmits(['close']);

const externalMode = props.orders !== null;

const DRAWER_WIDTH_STORAGE_KEY = 'wb-front:analytics:drawer-width';
const DRAWER_MIN_WIDTH = 360;
const DRAWER_DEFAULT_WIDTH = 50; // vw

const loadDrawerWidth = () => {
  try {
    const raw = localStorage.getItem(DRAWER_WIDTH_STORAGE_KEY);
    const value = Number(raw);
    return Number.isFinite(value) && value >= 10 ? value : DRAWER_DEFAULT_WIDTH;
  } catch (e) {
    return DRAWER_DEFAULT_WIDTH;
  }
};

const drawerWidthVw = ref(loadDrawerWidth());
const drawerResize = ref(null); // { startX, startWidth }
const drawerResizePointerId = ref(null);

const drawerStyle = computed(() => ({
  width: `${drawerWidthVw.value}vw`,
  minWidth: `${DRAWER_MIN_WIDTH}px`
}));

const saveDrawerWidth = () => {
  try {
    localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(drawerWidthVw.value));
  } catch (e) {
    // ignore
  }
};

const startDrawerResize = (event) => {
  const clientX = event?.clientX;
  if (!Number.isFinite(clientX)) return;
  drawerResizePointerId.value = event?.pointerId ?? null;
  drawerResize.value = {
    startX: clientX,
    startWidth: drawerWidthVw.value
  };
  event?.target?.setPointerCapture?.(event?.pointerId);
};

const moveDrawerResize = (event) => {
  if (!drawerResize.value) return;
  const clientX = event?.clientX;
  if (!Number.isFinite(clientX)) return;
  const deltaX = drawerResize.value.startX - clientX;
  const vw = window.innerWidth / 100;
  if (vw <= 0) return;
  const deltaVw = deltaX / vw;
  const newWidth = drawerResize.value.startWidth + deltaVw;
  drawerWidthVw.value = Math.max(10, Math.min(90, Math.round(newWidth)));
};

const finishDrawerResize = () => {
  if (!drawerResize.value) return;
  drawerResize.value = null;
  drawerResizePointerId.value = null;
  saveDrawerWidth();
};

const handleDrawerResizePointerMove = (event) => {
  if (event?.pointerId !== drawerResizePointerId.value) return;
  moveDrawerResize(event);
};

const handleDrawerResizePointerUp = (event) => {
  if (event?.pointerId !== drawerResizePointerId.value) return;
  finishDrawerResize();
};

const engine = useAnalyticsEngine({
  startDate: () => props.startDate,
  endDate: () => props.endDate,
  products: () => props.products,
  productId: () => (externalMode ? null : (props.row?.productId ?? null)),
  orders: externalMode ? toRef(props, 'orders') : undefined,
  loading: externalMode ? toRef(props, 'loading') : undefined,
  error: externalMode ? toRef(props, 'error') : undefined
});

const {
  ANALYTICS_DRAWER_RANGE_PRESETS,
  ordersSource,
  fetchOrdersByProduct,
  formatNumber,
  formatPercent,
  formatCurrency,
  formatDateDay,
  toDateKey,
  toOptionalNumber,
  getAnalyticsDrawerRangeStartKey,
  aggregateOrdersByDateForProduct,
  resolveRowProductId,
  buildAddToCartPercentHighlightMap,
  getColumnHeatStats,
  getAdSpendValue,
  getAddToCartPercentValue,
  getBuyoutOrderSum,
  getProfitValue,
  getProfitPerUnitValue,
  getMarginValue,
  getDisplayCommissionTotal,
  getCommissionPercentValue,
  getBuyoutAverage,
  getBuyoutError,
  isBuyoutLoading
} = engine;

const ANALYTICS_DRAWER_COLUMNS_STORAGE_KEY = 'wb-front:analytics:drawer-columns:v2';
const analyticsDrawerColumnsOptions = [
  {id: 'Orders', label: 'Заказы'},
  {id: 'openCount', label: 'Трафик'},
  {id: 'cartCount', label: 'Корзины'},
  {id: 'avgPrice', label: 'Цена'},
  {id: 'adSpend', label: 'Реклама'},
  {id: 'buyoutOrderSum', label: 'Оборот'},
  {id: 'commission', label: 'Комиссия'},
  {id: 'commissionPercent', label: '% Комиссия'},
  {id: 'profit', label: 'Прибыль'},
  {id: 'profitPerUnit', label: 'Прибыль за ед.'},
  {id: 'buyoutPercent', label: '% выкупа'},
  {id: 'margin', label: 'Маржа'}
];
const analyticsDrawerDefaultColumnIds = analyticsDrawerColumnsOptions.map(column => column.id);
const analyticsDrawerColumnsById = new Map(analyticsDrawerColumnsOptions.map(column => [column.id, column]));

const analyticsDrawerRangeDays = ref(30);
const analyticsDrawerColumnOrderIds = ref([...analyticsDrawerDefaultColumnIds]);
const visibleAnalyticsDrawerColumnIds = ref([...analyticsDrawerDefaultColumnIds]);
const draggedAnalyticsDrawerColumnId = ref('');
const dragOverAnalyticsDrawerColumnId = ref('');
const analyticsDrawerColumnsSettingsOpen = ref(false);
const analyticsDrawerColumnsSettingsRef = ref(null);

const normalizeVisibleAnalyticsDrawerColumnIds = (value) => {
  const selectedIds = Array.isArray(value) ? value : [];
  const allowed = new Set(analyticsDrawerDefaultColumnIds);
  const selected = new Set(selectedIds.filter((id) => allowed.has(id)));
  return analyticsDrawerDefaultColumnIds.filter((id) => selected.has(id));
};

const normalizeAnalyticsDrawerColumnOrderIds = (value) => {
  const source = Array.isArray(value) ? value : [];
  const allowed = new Set(analyticsDrawerDefaultColumnIds);
  const unique = [];
  source.forEach((id) => {
    if (!allowed.has(id) || unique.includes(id)) return;
    unique.push(id);
  });
  analyticsDrawerDefaultColumnIds.forEach((id) => {
    if (!unique.includes(id)) unique.push(id);
  });
  return unique;
};

const areSameColumnIds = (left, right) => {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
};

const loadAnalyticsDrawerColumnsSettings = () => {
  try {
    const raw = localStorage.getItem(ANALYTICS_DRAWER_COLUMNS_STORAGE_KEY);
    if (!raw) {
      return {
        visible: [...analyticsDrawerDefaultColumnIds],
        order: [...analyticsDrawerDefaultColumnIds]
      };
    }
    const parsed = JSON.parse(raw);
    const visibleSource = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed?.visible) ? parsed.visible : (Array.isArray(parsed?.columns) ? parsed.columns : []));
    const orderSource = Array.isArray(parsed?.order) ? parsed.order : analyticsDrawerDefaultColumnIds;
    const visible = normalizeVisibleAnalyticsDrawerColumnIds(visibleSource);
    const order = normalizeAnalyticsDrawerColumnOrderIds(orderSource);
    return {
      visible: visible.length ? visible : [...analyticsDrawerDefaultColumnIds],
      order
    };
  } catch (err) {
    console.warn('Не удалось прочитать настройки колонок детализации:', err);
    return {
      visible: [...analyticsDrawerDefaultColumnIds],
      order: [...analyticsDrawerDefaultColumnIds]
    };
  }
};

const saveAnalyticsDrawerColumnsSettings = () => {
  try {
    localStorage.setItem(ANALYTICS_DRAWER_COLUMNS_STORAGE_KEY, JSON.stringify({
      visible: visibleAnalyticsDrawerColumnIds.value,
      order: analyticsDrawerColumnOrderIds.value
    }));
  } catch (err) {
    console.warn('Не удалось сохранить настройки колонок детализации:', err);
  }
};

const visibleAnalyticsDrawerColumnIdsSet = computed(() => new Set(visibleAnalyticsDrawerColumnIds.value));
const orderedVisibleAnalyticsDrawerColumnIds = computed(() => {
  return analyticsDrawerColumnOrderIds.value.filter((columnId) => visibleAnalyticsDrawerColumnIdsSet.value.has(columnId));
});
const getAnalyticsDrawerColumnLabel = (columnId) => analyticsDrawerColumnsById.get(columnId)?.label ?? String(columnId);
const getAnalyticsDrawerColumnHeaderClass = (columnId) => {
  if (columnId === 'adSpend') return 'analytics-ad-spend-col';
  if (columnId === 'buyoutPercent') return 'analytics-drawer-col-buyout';
  if (columnId === 'margin') return 'analytics-drawer-col-margin';
  return '';
};

const toggleAnalyticsDrawerColumnsSettings = () => {
  analyticsDrawerColumnsSettingsOpen.value = !analyticsDrawerColumnsSettingsOpen.value;
};

const showAllAnalyticsDrawerColumns = () => {
  visibleAnalyticsDrawerColumnIds.value = [...analyticsDrawerDefaultColumnIds];
};

const resetAnalyticsDrawerColumns = () => {
  analyticsDrawerColumnOrderIds.value = [...analyticsDrawerDefaultColumnIds];
  visibleAnalyticsDrawerColumnIds.value = [...analyticsDrawerDefaultColumnIds];
};

const moveAnalyticsDrawerColumnBefore = (draggedId, targetId) => {
  const source = [...analyticsDrawerColumnOrderIds.value];
  const fromIndex = source.indexOf(draggedId);
  const targetIndex = source.indexOf(targetId);
  if (fromIndex < 0 || targetIndex < 0 || fromIndex === targetIndex) return;
  const [moved] = source.splice(fromIndex, 1);
  const nextTargetIndex = source.indexOf(targetId);
  source.splice(nextTargetIndex, 0, moved);
  analyticsDrawerColumnOrderIds.value = source;
};

const handleAnalyticsDrawerColumnDragStart = (columnId, event) => {
  draggedAnalyticsDrawerColumnId.value = columnId;
  dragOverAnalyticsDrawerColumnId.value = '';
  if (event?.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', columnId);
  }
};

const handleAnalyticsDrawerColumnDragEnter = (columnId) => {
  if (!draggedAnalyticsDrawerColumnId.value || draggedAnalyticsDrawerColumnId.value === columnId) return;
  dragOverAnalyticsDrawerColumnId.value = columnId;
};

const handleAnalyticsDrawerColumnDragOver = (columnId, event) => {
  if (!draggedAnalyticsDrawerColumnId.value || draggedAnalyticsDrawerColumnId.value === columnId) return;
  event.preventDefault();
  dragOverAnalyticsDrawerColumnId.value = columnId;
  if (event?.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
};

const handleAnalyticsDrawerColumnDrop = (columnId, event) => {
  event.preventDefault();
  const dragged = draggedAnalyticsDrawerColumnId.value
    || event?.dataTransfer?.getData('text/plain')
    || '';
  if (dragged && dragged !== columnId) {
    moveAnalyticsDrawerColumnBefore(dragged, columnId);
  }
  draggedAnalyticsDrawerColumnId.value = '';
  dragOverAnalyticsDrawerColumnId.value = '';
};

const handleAnalyticsDrawerColumnDragEnd = () => {
  draggedAnalyticsDrawerColumnId.value = '';
  dragOverAnalyticsDrawerColumnId.value = '';
};

const analyticsDrawerRange = computed(() => {
  const endKey = engine.currentPeriodRange.value.endKey || toDateKey(new Date());
  const days = toOptionalNumber(analyticsDrawerRangeDays.value) ?? 30;
  return {
    startKey: getAnalyticsDrawerRangeStartKey(endKey, days),
    endKey
  };
});

const applyAnalyticsDrawerRangePreset = (preset) => {
  const days = Number(preset?.days);
  if (!Number.isFinite(days) || days <= 0) return;
  analyticsDrawerRangeDays.value = Math.trunc(days);
};

const analyticsDrawerDailyRows = computed(() => {
  if (!props.row) return [];
  const {startKey, endKey} = analyticsDrawerRange.value;
  if (!startKey || !endKey) return [];
  const productId = resolveRowProductId(props.row);
  const vendorCode = props.row.vendorCode ?? '';
  const rowKey = props.row.rowKey ?? '';
  const nmId = props.row.nmID ?? null;
  return aggregateOrdersByDateForProduct(ordersSource.value ? ordersSource.value : [], productId, vendorCode, startKey, endKey, rowKey, nmId);
});

const analyticsDrawerHeatStats = computed(() => {
  const adSpendValues = [];
  const ordersValues = [];
  const profitValues = [];
  const profitPerUnitValues = [];
  const marginValues = [];

  analyticsDrawerDailyRows.value.forEach((dayRow) => {
    adSpendValues.push(getAdSpendValue(dayRow));
    ordersValues.push(dayRow?.Orders);
    profitValues.push(getProfitValue(dayRow));
    profitPerUnitValues.push(getProfitPerUnitValue(dayRow));
    marginValues.push(getMarginValue(dayRow));
  });

  return {
    adSpend: getColumnHeatStats(adSpendValues),
    orders: getColumnHeatStats(ordersValues),
    profit: getColumnHeatStats(profitValues),
    profitPerUnit: getColumnHeatStats(profitPerUnitValues),
    margin: getColumnHeatStats(marginValues)
  };
});

const getAnalyticsDrawerHeatStyle = (columnKey, value) => {
  const num = toOptionalNumber(value);
  if (num === null || num === 0) return null;

  const stats = analyticsDrawerHeatStats.value?.[columnKey];
  if (!stats) return null;

  if (num > 0) {
    if (stats.maxPositive <= 0) return null;
    const ratio = Math.min(1, Math.max(0, num / stats.maxPositive));
    const alpha = 0.12 + (0.50 * ratio);
    return {backgroundColor: `rgba(21, 128, 61, ${alpha.toFixed(3)})`};
  }

  if (stats.minNegative >= 0) return null;
  const ratio = Math.min(1, Math.max(0, Math.abs(num / stats.minNegative)));
  const alpha = 0.12 + (0.50 * ratio);
  return {backgroundColor: `rgba(185, 28, 28, ${alpha.toFixed(3)})`};
};

const analyticsDrawerAddToCartPercentHighlightMap = computed(() => {
  return buildAddToCartPercentHighlightMap(analyticsDrawerDailyRows.value, (dayRow) => dayRow?.date);
});

const getAnalyticsDrawerAddToCartPercentHighlightClass = (dayRow) => {
  const key = String(dayRow?.date ?? '');
  if (!key) return '';
  return analyticsDrawerAddToCartPercentHighlightMap.value.get(key) ?? '';
};

const getAnalyticsDrawerPriceForTrend = (value) => {
  const price = toOptionalNumber(value);
  if (price === null || price < 1) return null;
  return price;
};

const getAnalyticsDrawerPriceTrendClass = (rowIndex) => {
  const drawerRows = analyticsDrawerDailyRows.value;
  const currentPrice = getAnalyticsDrawerPriceForTrend(drawerRows[rowIndex]?.avgPrice);
  if (currentPrice === null) return '';

  let previousPrice = null;
  for (let index = rowIndex + 1; index < drawerRows.length; index += 1) {
    const candidate = getAnalyticsDrawerPriceForTrend(drawerRows[index]?.avgPrice);
    if (candidate !== null) {
      previousPrice = candidate;
      break;
    }
  }

  if (previousPrice === null) return '';
  if (currentPrice > previousPrice) return 'analytics-drawer-price-trend-up';
  if (currentPrice < previousPrice) return 'analytics-drawer-price-trend-down';
  return '';
};

const isPointerInside = (root, event) => {
  if (!root || !(event?.target instanceof Node)) return false;
  return root.contains(event.target);
};

const handleColumnsSettingsOutsidePointerDown = (event) => {
  if (analyticsDrawerColumnsSettingsOpen.value) {
    const root = analyticsDrawerColumnsSettingsRef.value;
    if (!isPointerInside(root, event)) {
      analyticsDrawerColumnsSettingsOpen.value = false;
    }
  }
};

watch(visibleAnalyticsDrawerColumnIds, (nextValue) => {
  const normalized = normalizeVisibleAnalyticsDrawerColumnIds(nextValue);
  if (!areSameColumnIds(normalized, nextValue)) {
    visibleAnalyticsDrawerColumnIds.value = normalized;
    return;
  }
  saveAnalyticsDrawerColumnsSettings();
}, {deep: true});

watch(analyticsDrawerColumnOrderIds, (nextValue) => {
  const normalized = normalizeAnalyticsDrawerColumnOrderIds(nextValue);
  if (!areSameColumnIds(normalized, nextValue)) {
    analyticsDrawerColumnOrderIds.value = normalized;
    return;
  }
  saveAnalyticsDrawerColumnsSettings();
}, {deep: true});

if (!externalMode) {
  watch(() => [props.startDate, props.endDate, props.open], () => {
    if (props.open) {
      fetchOrdersByProduct();
    }
  }, {immediate: true});
}

watch(() => props.open, (isOpen) => {
  if (!isOpen) {
    analyticsDrawerColumnsSettingsOpen.value = false;
  }
});

onMounted(() => {
  const saved = loadAnalyticsDrawerColumnsSettings();
  analyticsDrawerColumnOrderIds.value = saved.order;
  visibleAnalyticsDrawerColumnIds.value = saved.visible;
  document.addEventListener('pointerdown', handleColumnsSettingsOutsidePointerDown);
  window.addEventListener('pointermove', handleDrawerResizePointerMove);
  window.addEventListener('pointerup', handleDrawerResizePointerUp);
  window.addEventListener('pointercancel', finishDrawerResize);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleColumnsSettingsOutsidePointerDown);
  window.removeEventListener('pointermove', handleDrawerResizePointerMove);
  window.removeEventListener('pointerup', handleDrawerResizePointerUp);
  window.removeEventListener('pointercancel', finishDrawerResize);
});
</script>
