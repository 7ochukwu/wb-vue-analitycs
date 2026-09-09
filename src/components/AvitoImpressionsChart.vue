<template>
  <div class="avito-chart-wrapper">
    <div class="avito-chart-header">
      <div>
        <h2 class="title-charts-container">Авито</h2>
        <p class="avito-chart-subtitle">Показы объявлений по дням, с разбивкой по товарам</p>
      </div>
      <div class="avito-chart-actions">
        <button class="avito-chart-button" type="button" :disabled="syncing || loading" @click="syncData">
          {{ syncing ? 'Обновляем...' : 'Обновить' }}
        </button>
        <span v-if="loading" class="avito-chart-spinner" role="status" aria-label="Загрузка"></span>
      </div>
    </div>

    <div class="avito-chart-summary">
      <div class="avito-chart-summary-card">
        <span class="avito-chart-summary-label">Показы</span>
        <strong>{{ formatNumber(totalViews) }}</strong>
      </div>
      <div class="avito-chart-summary-card">
        <span class="avito-chart-summary-label">Контакты</span>
        <strong>{{ formatNumber(totalContacts) }}</strong>
      </div>
      <div class="avito-chart-summary-card">
        <span class="avito-chart-summary-label">Избранное</span>
        <strong>{{ formatNumber(totalFavorites) }}</strong>
      </div>
      <div class="avito-chart-summary-card">
        <span class="avito-chart-summary-label">Расходы</span>
        <strong>{{ formatCurrency(totalSpend) }}</strong>
      </div>
      <div class="avito-chart-summary-card">
        <span class="avito-chart-summary-label">Продвижение</span>
        <strong>{{ formatCurrency(totalPromotionSpend) }}</strong>
      </div>
      <div class="avito-chart-summary-card">
        <span class="avito-chart-summary-label">Платные показы</span>
        <strong>{{ formatCurrency(totalPaidViewsSpend) }}</strong>
      </div>
    </div>

    <div v-if="error" class="avito-chart-state avito-chart-state--error">{{ error }}</div>
    <div v-else-if="!loading && rows.length === 0" class="avito-chart-state">Нет данных за выбранный период</div>

    <div v-if="rows.length" class="avito-breakdown-layout">
      <div class="avito-chart-stack">
        <div ref="chartShell" class="avito-chart-shell">
          <div ref="chartContainer" class="avito-chart-canvas"></div>
          <div
            class="avito-chart-tooltip"
            :class="{ 'avito-chart-tooltip--visible': tooltipState.visible }"
            :style="{ left: `${tooltipState.left}px`, top: `${tooltipState.top}px` }"
          >
            <div class="avito-chart-tooltip-title">{{ tooltipState.title }}</div>
            <div v-for="row in tooltipState.rows" :key="row.id" class="avito-chart-tooltip-row">
              <span class="avito-chart-tooltip-name">
                <span class="avito-legend-marker" :style="{ backgroundColor: row.color }"></span>
                {{ row.label }}
              </span>
              <span class="avito-chart-tooltip-value">{{ row.value }}</span>
            </div>
          </div>
        </div>

        <div ref="promotionSpendChartShell" class="avito-chart-shell avito-chart-shell--spend">
          <div class="avito-chart-section-title">Расходы на продвижение</div>
          <div ref="promotionSpendChartContainer" class="avito-chart-canvas avito-chart-canvas--spend"></div>
          <div
            class="avito-chart-tooltip"
            :class="{ 'avito-chart-tooltip--visible': promotionSpendTooltipState.visible }"
            :style="{ left: `${promotionSpendTooltipState.left}px`, top: `${promotionSpendTooltipState.top}px` }"
          >
            <div class="avito-chart-tooltip-title">{{ promotionSpendTooltipState.title }}</div>
            <div v-for="row in promotionSpendTooltipState.rows" :key="row.id" class="avito-chart-tooltip-row">
              <span class="avito-chart-tooltip-name">
                <span class="avito-legend-marker" :style="{ backgroundColor: row.color }"></span>
                {{ row.label }}
              </span>
              <span class="avito-chart-tooltip-value">{{ row.value }}</span>
            </div>
          </div>
        </div>

        <div ref="paidViewsChartShell" class="avito-chart-shell avito-chart-shell--spend">
          <div class="avito-chart-section-title">Платные показы</div>
          <div ref="paidViewsChartContainer" class="avito-chart-canvas avito-chart-canvas--spend"></div>
          <div
            class="avito-chart-tooltip"
            :class="{ 'avito-chart-tooltip--visible': paidViewsTooltipState.visible }"
            :style="{ left: `${paidViewsTooltipState.left}px`, top: `${paidViewsTooltipState.top}px` }"
          >
            <div class="avito-chart-tooltip-title">{{ paidViewsTooltipState.title }}</div>
            <div v-for="row in paidViewsTooltipState.rows" :key="row.id" class="avito-chart-tooltip-row">
              <span class="avito-chart-tooltip-name">
                <span class="avito-legend-marker" :style="{ backgroundColor: row.color }"></span>
                {{ row.label }}
              </span>
              <span class="avito-chart-tooltip-value">{{ row.value }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="avito-legend">
        <button
          v-for="item in itemTotals"
          :key="item.itemId"
          class="avito-legend-item"
          type="button"
          :class="{ 'avito-legend-item--muted': hiddenItemIds.has(item.itemId) }"
          @click="toggleItem(item.itemId)"
        >
          <span class="avito-legend-marker" :style="{ backgroundColor: getItemColor(item.itemId) }"></span>
          <span class="avito-legend-title">{{ item.title }}</span>
          <span class="avito-legend-value">{{ formatNumber(item.uniqViews) }}</span>
          <span class="avito-legend-share">{{ formatPercent(getShare(item.uniqViews, totalViews)) }}</span>
        </button>
      </div>
    </div>

    <div v-if="itemTotals.length" class="avito-chart-table">
      <table>
        <thead>
        <tr>
          <th>Товар</th>
          <th>Доля</th>
          <th>Показы</th>
          <th>Контакты</th>
          <th>Избранное</th>
        </tr>
        </thead>
        <tbody>
        <tr v-for="item in itemTotals" :key="`row-${item.itemId}`">
          <td>
            <a v-if="item.url" :href="item.url" target="_blank" rel="noopener noreferrer">{{ item.title }}</a>
            <span v-else>{{ item.title }}</span>
          </td>
          <td>{{ formatPercent(getShare(item.uniqViews, totalViews)) }}</td>
          <td>{{ formatNumber(item.uniqViews) }}</td>
          <td>{{ formatNumber(item.uniqContacts) }}</td>
          <td>{{ formatNumber(item.uniqFavorites) }}</td>
        </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import {computed, nextTick, onBeforeUnmount, ref, watch} from 'vue';
import {ColorType, createChart, CrosshairMode, LineStyle} from 'lightweight-charts';
import api from '../api';
import {
  createChartInteractionOptions,
  createLinkedChartInteractionController
} from '../utils/lightweightChartInteractions';

const props = defineProps({
  startDate: {
    type: String,
    default: ''
  },
  endDate: {
    type: String,
    default: ''
  }
});

const colors = [
  '#2f80ed',
  '#27ae60',
  '#f2994a',
  '#9b51e0',
  '#eb5757',
  '#00a6a6',
  '#f2c94c',
  '#6fcf97',
  '#56ccf2',
  '#bb6bd9',
  '#ff7a90',
  '#828282'
];
const PROMOTION_SPEND_COLOR = 'rgba(235, 87, 87, 0.62)';
const PAID_VIEWS_COLOR = 'rgba(47, 128, 237, 0.62)';

const rows = ref([]);
const summaryRows = ref([]);
const itemTotals = ref([]);
const loading = ref(false);
const syncing = ref(false);
const error = ref('');
const hiddenItemIds = ref(new Set());
const chartContainer = ref(null);
const chartShell = ref(null);
const promotionSpendChartContainer = ref(null);
const promotionSpendChartShell = ref(null);
const paidViewsChartContainer = ref(null);
const paidViewsChartShell = ref(null);
const tooltipState = ref({
  visible: false,
  left: 0,
  top: 0,
  title: '',
  rows: []
});
const promotionSpendTooltipState = ref({
  visible: false,
  left: 0,
  top: 0,
  title: '',
  rows: []
});
const paidViewsTooltipState = ref({
  visible: false,
  left: 0,
  top: 0,
  title: '',
  rows: []
});

let chartInstance = null;
let promotionSpendChartInstance = null;
let paidViewsChartInstance = null;
let resizeObserver = null;
let promotionSpendResizeObserver = null;
let paidViewsResizeObserver = null;
let chartInteractionController = null;
let chartSeriesMetas = [];
let promotionSpendSeries = null;
let paidViewsSeries = null;

const totalViews = computed(() => itemTotals.value.reduce((sum, item) => sum + toNumber(item.uniqViews), 0));
const totalContacts = computed(() => itemTotals.value.reduce((sum, item) => sum + toNumber(item.uniqContacts), 0));
const totalFavorites = computed(() => itemTotals.value.reduce((sum, item) => sum + toNumber(item.uniqFavorites), 0));
const totalSpend = ref(0);
const totalPromotionSpend = computed(() => summaryRows.value.reduce((sum, row) => sum + toNumber(row.promotionSpend), 0));
const totalPaidViewsSpend = computed(() => summaryRows.value.reduce((sum, row) => sum + toNumber(row.paidViewsSpend), 0));
const chartDates = computed(() => rows.value.map(row => row.date));
const promotionSpendData = computed(() => {
  const spendByDate = new Map(summaryRows.value.map(row => [row.date, toNumber(row.promotionSpend)]));
  return chartDates.value.map(date => ({
    time: date,
    value: spendByDate.get(date) ?? 0
  }));
});
const paidViewsSpendData = computed(() => {
  const spendByDate = new Map(summaryRows.value.map(row => [row.date, toNumber(row.paidViewsSpend)]));
  return chartDates.value.map(date => ({
    time: date,
    value: spendByDate.get(date) ?? 0
  }));
});

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatNumber = (value) => Number(value || 0).toLocaleString('ru-RU');

const formatCurrency = (value) => Number(value || 0).toLocaleString('ru-RU', {
  maximumFractionDigits: 2,
  style: 'currency',
  currency: 'RUB'
});

const formatPercent = (value) => `${Number(value || 0).toLocaleString('ru-RU', {
  maximumFractionDigits: 1
})}%`;

const toTimeKey = (timeValue) => {
  if (typeof timeValue === 'string') return timeValue;
  if (typeof timeValue === 'number') {
    const dateValue = new Date(timeValue * 1000);
    return [
      dateValue.getFullYear(),
      String(dateValue.getMonth() + 1).padStart(2, '0'),
      String(dateValue.getDate()).padStart(2, '0')
    ].join('-');
  }
  if (timeValue && typeof timeValue === 'object') {
    const {year, month, day} = timeValue;
    if (Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return '';
};

const formatDate = (value) => {
  const timeKey = toTimeKey(value);
  const date = new Date(`${timeKey}T00:00:00`);
  if (Number.isNaN(date.getTime())) return timeKey;
  return date.toLocaleDateString('ru-RU', {day: '2-digit', month: '2-digit'});
};

const getShare = (value, total) => {
  const totalNumber = toNumber(total);
  if (totalNumber <= 0) return 0;
  return (toNumber(value) / totalNumber) * 100;
};

const getItemColor = (itemId) => {
  const index = itemTotals.value.findIndex(item => Number(item.itemId) === Number(itemId));
  return colors[index >= 0 ? index % colors.length : colors.length - 1];
};

const toggleItem = (itemId) => {
  const next = new Set(hiddenItemIds.value);
  const normalizedId = Number(itemId);
  if (next.has(normalizedId)) {
    next.delete(normalizedId);
  } else {
    next.add(normalizedId);
  }
  hiddenItemIds.value = next;
  tooltipState.value.visible = false;
  updateStackedSeriesData();
};

const setupResizeObserver = (container, chart) => {
  const observer = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry || !chart) return;

    const width = Math.floor(entry.contentRect.width);
    const height = Math.floor(entry.contentRect.height);
    if (width > 0 && height > 0) {
      chart.resize(width, height);
    }
  });
  observer.observe(container);
  return observer;
};

const destroyChart = () => {
  if (chartInteractionController) {
    chartInteractionController.detach();
    chartInteractionController = null;
  }
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (promotionSpendResizeObserver) {
    promotionSpendResizeObserver.disconnect();
    promotionSpendResizeObserver = null;
  }
  if (paidViewsResizeObserver) {
    paidViewsResizeObserver.disconnect();
    paidViewsResizeObserver = null;
  }
  if (chartInstance) {
    chartInstance.remove();
    chartInstance = null;
  }
  if (promotionSpendChartInstance) {
    promotionSpendChartInstance.remove();
    promotionSpendChartInstance = null;
  }
  if (paidViewsChartInstance) {
    paidViewsChartInstance.remove();
    paidViewsChartInstance = null;
  }
  chartSeriesMetas = [];
  promotionSpendSeries = null;
  paidViewsSeries = null;
  tooltipState.value.visible = false;
  promotionSpendTooltipState.value.visible = false;
  paidViewsTooltipState.value.visible = false;
};

const getItemViewsByDate = (itemId) => rows.value.map(row => {
  const items = Array.isArray(row.items) ? row.items : [];
  const item = items.find(rowItem => Number(rowItem.itemId) === Number(itemId));
  return toNumber(item?.uniqViews);
});

const buildSeriesMetas = () => itemTotals.value.map(item => ({
  id: Number(item.itemId),
  label: item.title,
  color: getItemColor(item.itemId),
  values: getItemViewsByDate(item.itemId),
  series: null
}));

const updateStackedSeriesData = () => {
  if (!chartInstance || !chartSeriesMetas.length) return;

  const dates = chartDates.value;
  const cumulative = new Array(dates.length).fill(0);
  chartSeriesMetas.forEach(meta => {
    if (!meta.series) return;
    if (hiddenItemIds.value.has(meta.id)) {
      meta.series.setData([]);
      meta.series.applyOptions({visible: false});
      return;
    }

    const seriesData = dates.map((time, index) => {
      cumulative[index] += toNumber(meta.values[index]);
      return {
        time,
        value: cumulative[index]
      };
    });
    meta.series.applyOptions({visible: true});
    meta.series.setData(seriesData);
  });
};

const updateTooltipPosition = (state, hostEl, point) => {
  const tooltipEl = hostEl?.querySelector?.('.avito-chart-tooltip');
  if (!hostEl || !tooltipEl || !point) return;

  const tooltipRect = tooltipEl.getBoundingClientRect();
  const offset = 12;
  let left = point.x + offset;
  let top = point.y + offset;
  if (left + tooltipRect.width > hostEl.clientWidth) {
    left = point.x - tooltipRect.width - offset;
  }
  if (top + tooltipRect.height > hostEl.clientHeight) {
    top = point.y - tooltipRect.height - offset;
  }
  state.left = Math.max(0, Math.min(left, hostEl.clientWidth - tooltipRect.width));
  state.top = Math.max(0, Math.min(top, hostEl.clientHeight - tooltipRect.height));
};

const handleCrosshairMove = (param) => {
  if (!param?.time || !param?.point || !chartContainer.value) {
    tooltipState.value.visible = false;
    return;
  }

  const date = toTimeKey(param.time);
  const dateIndex = chartDates.value.indexOf(date);
  if (dateIndex < 0) {
    tooltipState.value.visible = false;
    return;
  }

  const rowsForTooltip = chartSeriesMetas
    .filter(meta => !hiddenItemIds.value.has(meta.id))
    .map(meta => ({
      id: meta.id,
      label: meta.label,
      color: meta.color,
      rawValue: toNumber(meta.values[dateIndex])
    }))
    .filter(row => row.rawValue > 0)
    .sort((a, b) => b.rawValue - a.rawValue)
    .map(row => ({
      ...row,
      value: formatNumber(row.rawValue)
    }));

  tooltipState.value = {
    ...tooltipState.value,
    visible: rowsForTooltip.length > 0,
    title: formatDate(date),
    rows: rowsForTooltip
  };
  updateTooltipPosition(tooltipState.value, chartShell.value, param.point);
};

const handlePromotionSpendCrosshairMove = (param) => {
  if (!param?.time || !param?.point || !promotionSpendChartContainer.value) {
    promotionSpendTooltipState.value.visible = false;
    return;
  }

  const date = toTimeKey(param.time);
  const spendByDate = new Map(summaryRows.value.map(row => [row.date, toNumber(row.promotionSpend)]));
  const value = spendByDate.get(date);
  if (value === undefined) {
    promotionSpendTooltipState.value.visible = false;
    return;
  }

  promotionSpendTooltipState.value = {
    ...promotionSpendTooltipState.value,
    visible: true,
    title: formatDate(date),
    rows: [
      {
        id: 'promotion-spend',
        label: 'Продвижение',
        color: PROMOTION_SPEND_COLOR,
        value: formatCurrency(value)
      }
    ]
  };
  updateTooltipPosition(promotionSpendTooltipState.value, promotionSpendChartShell.value, param.point);
};

const handlePaidViewsCrosshairMove = (param) => {
  if (!param?.time || !param?.point || !paidViewsChartContainer.value) {
    paidViewsTooltipState.value.visible = false;
    return;
  }

  const date = toTimeKey(param.time);
  const spendByDate = new Map(summaryRows.value.map(row => [row.date, toNumber(row.paidViewsSpend)]));
  const value = spendByDate.get(date);
  if (value === undefined) {
    paidViewsTooltipState.value.visible = false;
    return;
  }

  paidViewsTooltipState.value = {
    ...paidViewsTooltipState.value,
    visible: true,
    title: formatDate(date),
    rows: [
      {
        id: 'paid-views',
        label: 'Платные показы',
        color: PAID_VIEWS_COLOR,
        value: formatCurrency(value)
      }
    ]
  };
  updateTooltipPosition(paidViewsTooltipState.value, paidViewsChartShell.value, param.point);
};

const renderChart = async () => {
  await nextTick();
  destroyChart();

  const container = chartContainer.value;
  if (!container || !rows.value.length) return;

  chartInstance = createChart(container, {
    width: Math.max(container.clientWidth, 1),
    height: Math.max(container.clientHeight, 1),
    layout: {
      background: {type: ColorType.Solid, color: 'transparent'},
      textColor: '#2f2f2f',
      fontFamily: 'inherit',
      fontSize: 11,
      attributionLogo: false
    },
    grid: {
      vertLines: {visible: false},
      horzLines: {visible: false}
    },
    rightPriceScale: {visible: false},
    leftPriceScale: {
      visible: true,
      borderVisible: false,
      minimumWidth: 50,
      scaleMargins: {top: 0.04, bottom: 0.02}
    },
    ...createChartInteractionOptions({
      timeScale: {
        visible: false,
        borderVisible: false,
        timeVisible: false,
        secondsVisible: false,
        tickMarkFormatter: formatDate
      }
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
    },
    localization: {
      locale: 'ru-RU',
      priceFormatter: value => formatNumber(value)
    }
  });

  chartSeriesMetas = buildSeriesMetas();
  [...chartSeriesMetas].reverse().forEach(meta => {
    meta.series = chartInstance.addHistogramSeries({
      color: meta.color,
      priceScaleId: 'left',
      base: 0,
      lastValueVisible: false,
      priceLineVisible: false,
      priceFormat: {type: 'price', precision: 0, minMove: 1}
    });
  });
  updateStackedSeriesData();
  chartInstance.subscribeCrosshairMove(handleCrosshairMove);

  const promotionSpendContainer = promotionSpendChartContainer.value;
  if (promotionSpendContainer) {
    promotionSpendChartInstance = createChart(promotionSpendContainer, {
      width: Math.max(promotionSpendContainer.clientWidth, 1),
      height: Math.max(promotionSpendContainer.clientHeight, 1),
      layout: {
        background: {type: ColorType.Solid, color: 'transparent'},
        textColor: '#2f2f2f',
        fontFamily: 'inherit',
        fontSize: 11,
        attributionLogo: false
      },
      grid: {
        vertLines: {visible: false},
        horzLines: {visible: false}
      },
      rightPriceScale: {visible: false},
      leftPriceScale: {
        visible: true,
        borderVisible: false,
        minimumWidth: 50,
        scaleMargins: {top: 0.08, bottom: 0.04}
      },
      ...createChartInteractionOptions({
        timeScale: {
          visible: false,
          borderVisible: false,
          timeVisible: false,
          secondsVisible: false,
          tickMarkFormatter: formatDate
        }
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
      },
      localization: {
        locale: 'ru-RU',
        priceFormatter: value => formatCurrency(value)
      }
    });

    promotionSpendSeries = promotionSpendChartInstance.addHistogramSeries({
      color: PROMOTION_SPEND_COLOR,
      priceScaleId: 'left',
      base: 0,
      lastValueVisible: false,
      priceLineVisible: false,
      priceFormat: {type: 'price', precision: 2, minMove: 0.01}
    });
    promotionSpendSeries.setData(promotionSpendData.value);
    promotionSpendChartInstance.subscribeCrosshairMove(handlePromotionSpendCrosshairMove);
    promotionSpendResizeObserver = setupResizeObserver(promotionSpendContainer, promotionSpendChartInstance);
  }

  const paidViewsContainer = paidViewsChartContainer.value;
  if (paidViewsContainer) {
    paidViewsChartInstance = createChart(paidViewsContainer, {
      width: Math.max(paidViewsContainer.clientWidth, 1),
      height: Math.max(paidViewsContainer.clientHeight, 1),
      layout: {
        background: {type: ColorType.Solid, color: 'transparent'},
        textColor: '#2f2f2f',
        fontFamily: 'inherit',
        fontSize: 11,
        attributionLogo: false
      },
      grid: {
        vertLines: {visible: false},
        horzLines: {visible: false}
      },
      rightPriceScale: {visible: false},
      leftPriceScale: {
        visible: true,
        borderVisible: false,
        minimumWidth: 50,
        scaleMargins: {top: 0.08, bottom: 0.04}
      },
      ...createChartInteractionOptions({
        timeScale: {
          visible: true,
          borderVisible: false,
          timeVisible: false,
          secondsVisible: false,
          tickMarkFormatter: formatDate
        }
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
      },
      localization: {
        locale: 'ru-RU',
        priceFormatter: value => formatCurrency(value)
      }
    });

    paidViewsSeries = paidViewsChartInstance.addHistogramSeries({
      color: PAID_VIEWS_COLOR,
      priceScaleId: 'left',
      base: 0,
      lastValueVisible: false,
      priceLineVisible: false,
      priceFormat: {type: 'price', precision: 2, minMove: 0.01}
    });
    paidViewsSeries.setData(paidViewsSpendData.value);
    paidViewsChartInstance.subscribeCrosshairMove(handlePaidViewsCrosshairMove);
    paidViewsResizeObserver = setupResizeObserver(paidViewsContainer, paidViewsChartInstance);
  }

  resizeObserver = setupResizeObserver(container, chartInstance);
  chartInteractionController = createLinkedChartInteractionController();
  chartInteractionController.setPointCount(chartDates.value.length);
  chartInteractionController.attach({chart: chartInstance, container});
  if (promotionSpendChartInstance && promotionSpendContainer) {
    chartInteractionController.attach({chart: promotionSpendChartInstance, container: promotionSpendContainer});
  }
  if (paidViewsChartInstance && paidViewsContainer) {
    chartInteractionController.attach({chart: paidViewsChartInstance, container: paidViewsContainer});
  }
  const initialRange = chartInteractionController.getInitialRange();
  if (initialRange) {
    chartInteractionController.setRange(initialRange);
  }
};

const loadData = async () => {
  if (!props.startDate || !props.endDate) return;

  loading.value = true;
  error.value = '';

  try {
    const [breakdownResponse, summaryResponse] = await Promise.all([
      api.get('/api/avito/analytics/impressions-breakdown', {
        params: {
          startDate: props.startDate,
          endDate: props.endDate,
          limit: 12
        }
      }),
      api.get('/api/avito/analytics/summary', {
        params: {
          startDate: props.startDate,
          endDate: props.endDate
        }
      })
    ]);

    rows.value = Array.isArray(breakdownResponse.data?.dates) ? breakdownResponse.data.dates : [];
    itemTotals.value = Array.isArray(breakdownResponse.data?.items) ? breakdownResponse.data.items : [];
    summaryRows.value = Array.isArray(summaryResponse.data) ? summaryResponse.data : [];
    totalSpend.value = summaryRows.value
      .reduce((sum, row) => sum + toNumber(row.spend), 0);
    await renderChart();
  } catch (requestError) {
    error.value = requestError?.response?.data?.message
      || requestError?.response?.data?.error
      || 'Не удалось загрузить аналитику Авито';
  } finally {
    loading.value = false;
  }
};

const syncData = async () => {
  if (!props.startDate || !props.endDate) return;

  syncing.value = true;
  error.value = '';

  try {
    await api.get('/sanctum/csrf-cookie');
    await api.post('/api/avito/analytics/sync', {
      startDate: props.startDate,
      endDate: props.endDate
    });
    await loadData();
  } catch (requestError) {
    error.value = requestError?.response?.data?.message
      || requestError?.response?.data?.error
      || 'Не удалось обновить аналитику Авито';
  } finally {
    syncing.value = false;
  }
};

watch(() => [props.startDate, props.endDate], loadData, {immediate: true});
onBeforeUnmount(destroyChart);
</script>

<style scoped>
.avito-chart-wrapper {
  padding: 20px 0 40px;
}

.avito-chart-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.avito-chart-subtitle {
  margin: -6px 0 0;
  color: #667085;
  font-size: 13px;
}

.avito-chart-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.avito-chart-button {
  border: 1px solid #b8d4f3;
  border-radius: 6px;
  background: #eef6ff;
  color: #0a4d8f;
  cursor: pointer;
  font-size: 13px;
  padding: 7px 12px;
}

.avito-chart-button:disabled {
  cursor: default;
  opacity: 0.65;
}

.avito-chart-spinner {
  width: 18px;
  height: 18px;
  border: 2px solid #d6e6fb;
  border-top-color: #2f80ed;
  border-radius: 50%;
  animation: avito-chart-spin 0.75s linear infinite;
}

.avito-chart-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.avito-chart-summary-card {
  border: 1px solid #e4e9f1;
  border-radius: 8px;
  background: #ffffff;
  padding: 10px 12px;
}

.avito-chart-summary-label {
  display: block;
  margin-bottom: 4px;
  color: #667085;
  font-size: 12px;
}

.avito-chart-summary-card strong {
  color: #202b3c;
  font-size: 20px;
  font-weight: 700;
}

.avito-breakdown-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 14px;
  align-items: stretch;
}

.avito-chart-stack {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.avito-chart-shell {
  position: relative;
  min-height: 420px;
  border: 1px solid #e4e9f1;
  border-radius: 10px;
  background: #ffffff;
  overflow: hidden;
}

.avito-chart-shell--spend {
  min-height: 190px;
}

.avito-chart-section-title {
  position: absolute;
  top: 10px;
  left: 12px;
  z-index: 2;
  color: #526070;
  font-size: 12px;
  font-weight: 600;
  pointer-events: none;
}

.avito-chart-canvas {
  height: 420px;
  min-height: 420px;
}

.avito-chart-canvas--spend {
  height: 190px;
  min-height: 190px;
}

.avito-chart-tooltip {
  position: absolute;
  z-index: 4;
  min-width: 190px;
  max-width: 320px;
  border: 1px solid rgba(123, 135, 148, 0.22);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 12px 28px rgba(31, 41, 55, 0.14);
  color: #202b3c;
  font-size: 12px;
  opacity: 0;
  padding: 8px 10px;
  pointer-events: none;
  transform: translateY(2px);
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.avito-chart-tooltip--visible {
  opacity: 1;
  transform: translateY(0);
}

.avito-chart-tooltip-title {
  margin-bottom: 6px;
  color: #526070;
  font-weight: 600;
}

.avito-chart-tooltip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  line-height: 1.5;
}

.avito-chart-tooltip-name {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  gap: 6px;
}

.avito-chart-tooltip-value {
  font-weight: 700;
}

.avito-legend {
  max-height: 820px;
  overflow-y: auto;
  border: 1px solid #e4e9f1;
  border-radius: 10px;
  background: #ffffff;
  padding: 8px;
}

.avito-legend-item {
  display: grid;
  grid-template-columns: 12px minmax(0, 1fr) auto;
  grid-template-areas:
    'marker title value'
    'marker title share';
  gap: 2px 8px;
  width: 100%;
  border: none;
  border-radius: 7px;
  background: transparent;
  cursor: pointer;
  padding: 8px;
  text-align: left;
}

.avito-legend-item:hover {
  background: #f6f9fd;
}

.avito-legend-item--muted {
  opacity: 0.45;
}

.avito-legend-marker {
  grid-area: marker;
  align-self: center;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.avito-legend-title {
  grid-area: title;
  min-width: 0;
  overflow: hidden;
  color: #202b3c;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.avito-legend-value {
  grid-area: value;
  color: #202b3c;
  font-size: 12px;
  font-weight: 700;
}

.avito-legend-share {
  grid-area: share;
  color: #667085;
  font-size: 11px;
  text-align: right;
}

.avito-chart-state {
  margin-bottom: 12px;
  border: 1px solid #d7e4f5;
  border-radius: 8px;
  background: #f6f9fd;
  color: #526070;
  font-size: 13px;
  padding: 10px 12px;
}

.avito-chart-state--error {
  border-color: #f0c7c7;
  background: #fff7f7;
  color: #a33a3a;
}

.avito-chart-table {
  margin-top: 14px;
  border: 1px solid #e4e9f1;
  border-radius: 10px;
  overflow: hidden;
  background: #ffffff;
}

.avito-chart-table table {
  width: 100%;
  border-collapse: collapse;
}

.avito-chart-table th,
.avito-chart-table td {
  border-bottom: 1px solid #edf1f7;
  padding: 8px 10px;
  text-align: right;
  font-size: 12px;
}

.avito-chart-table th:first-child,
.avito-chart-table td:first-child {
  text-align: left;
}

.avito-chart-table a {
  color: #0a4d8f;
  text-decoration: none;
}

.avito-chart-table a:hover {
  text-decoration: underline;
}

.avito-chart-table th {
  background: #f7f9fc;
  color: #526070;
  font-weight: 600;
}

.avito-chart-table tr:last-child td {
  border-bottom: none;
}

@keyframes avito-chart-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1180px) {
  .avito-breakdown-layout {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 960px) {
  .avito-chart-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
