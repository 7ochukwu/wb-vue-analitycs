<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {ColorType, createChart, CrosshairMode} from 'lightweight-charts';
import api from '../api';
import {
  createChartInteractionOptions,
  createLinkedChartInteractionController
} from '../utils/lightweightChartInteractions';

const chartContainer = ref(null);
const loading = ref(false);
const errorMessage = ref('');
const rawData = ref([]);
const aggregationMode = ref('1d');
const activeMetric = ref('revenue');
let chart = null;
let areaSeries = null;
let chartInteractionController = null;

const isRevenue = computed(() => activeMetric.value === 'revenue');

const lineColor = computed(() => isRevenue.value ? '#0169cc' : '#d67528');
const areaTop = computed(() => isRevenue.value ? 'rgba(1, 105, 204, 0.18)' : 'rgba(214, 117, 40, 0.18)');
const areaBottom = computed(() => isRevenue.value ? 'rgba(1, 105, 204, 0.02)' : 'rgba(214, 117, 40, 0.02)');

const metricOptions = [
  {id: 'revenue', label: 'Выручка'},
  {id: 'orders', label: 'Продажи'}
];

const getGroupDays = (mode) => {
  if (mode === '3d') return 3;
  if (mode === '7d') return 7;
  return 1;
};

const aggregatedData = computed(() => {
  const groupDays = getGroupDays(aggregationMode.value);
  if (groupDays === 1) {
    return rawData.value.map((item) => ({
      time: item.FlowDate,
      value: Number(item.RealSalesVolume) || 0
    }));
  }

  const sorted = [...rawData.value].sort((a, b) => a.FlowDate.localeCompare(b.FlowDate));
  if (sorted.length === 0) return [];

  const groups = [];
  let currentStart = sorted[0].FlowDate;
  let currentSum = 0;
  let currentCount = 0;

  const addDays = (dateStr, days) => {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const nextStart = (start) => addDays(start, groupDays);

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const groupEnd = nextStart(currentStart);

    if (item.FlowDate < groupEnd) {
      currentSum += Number(item.RealSalesVolume) || 0;
      currentCount++;
    } else {
      if (currentCount > 0) {
        groups.push({time: currentStart, value: Math.round(currentSum)});
      }
      currentStart = item.FlowDate;
      currentSum = Number(item.RealSalesVolume) || 0;
      currentCount = 1;
    }
  }

  if (currentCount > 0) {
    groups.push({time: currentStart, value: Math.round(currentSum)});
  }

  return groups;
});

const hasData = computed(() => rawData.value.length > 0);

const formatValue = (value) => {
  if (value == null || !isFinite(value)) return '\u2014';
  if (isRevenue.value) {
    return Math.round(value).toLocaleString('ru-RU') + '\u00A0\u20BD';
  }
  return Math.round(value).toLocaleString('ru-RU') + '\u00A0\u0448\u0442.';
};

const priceFormatter = (price) => {
  if (isRevenue.value) {
    return Math.round(price).toLocaleString('ru-RU') + '\u00A0\u20BD';
  }
  return Math.round(price).toLocaleString('ru-RU');
};

const totalValue = computed(() => {
  const sum = rawData.value.reduce((acc, r) => acc + (Number(r.RealSalesVolume) || 0), 0);
  return formatValue(sum);
});

const averageValue = computed(() => {
  const agg = aggregatedData.value;
  if (agg.length === 0) return '\u2014';
  const sum = agg.reduce((acc, r) => acc + r.value, 0);
  return formatValue(sum / agg.length);
});

const periodLabel = computed(() => {
  const groupDays = getGroupDays(aggregationMode.value);
  const points = aggregatedData.value.length;
  const raw = rawData.value.length;
  if (groupDays === 1) return `\u0414\u043D\u0435\u0439: ${raw}`;
  return `\u041F\u0435\u0440\u0438\u043E\u0434\u043E\u0432: ${points} (\u043F\u043E ${groupDays} \u0434\u043D.)`;
});

const loadData = async () => {
  loading.value = true;
  errorMessage.value = '';

  try {
    const end = new Date().toISOString().slice(0, 10);
    const startStr = '2024-01-01';

    const response = await api.get('/api/analytics/sales-chart', {
      params: {startDate: startStr, endDate: end, metric: activeMetric.value}
    });

    rawData.value = Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    console.error('FlowReport error:', error);
    rawData.value = [];
    errorMessage.value = '\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435';
  } finally {
    loading.value = false;
  }
};

const buildChart = () => {
  if (!chartContainer.value || !hasData.value) return;

  destroyChart();

  chart = createChart(chartContainer.value, {
    width: chartContainer.value.clientWidth,
    height: Math.max(420, window.innerHeight - 280),
    layout: {
      background: {type: ColorType.Solid, color: 'transparent'},
      textColor: '#b3b9c5',
      fontSize: 13,
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif'
    },
    grid: {
      vertLines: {color: 'rgba(56, 64, 78, 0.12)'},
      horzLines: {color: 'rgba(56, 64, 78, 0.12)'}
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {color: '#6c7383', style: 2, width: 1, labelBackgroundColor: '#6c7383'},
      horzLine: {color: '#6c7383', style: 2, width: 1, labelBackgroundColor: '#6c7383'}
    },
    rightPriceScale: {
      borderColor: 'rgba(56, 64, 78, 0.32)',
      autoScale: true,
      entireTextOnly: true
    },
    ...createChartInteractionOptions({
      timeScale: {
        borderColor: 'rgba(56, 64, 78, 0.32)',
        timeVisible: true,
        secondsVisible: false
      }
    }),
    localization: {
      locale: 'ru-RU',
      priceFormatter
    }
  });

  areaSeries = chart.addAreaSeries({
    lineColor: lineColor.value,
    lineWidth: 2,
    topColor: areaTop.value,
    bottomColor: areaBottom.value,
    priceFormat: {
      type: 'volume',
      precision: 0
    }
  });

  areaSeries.setData(aggregatedData.value);
  chartInteractionController = createLinkedChartInteractionController();
  chartInteractionController.setPointCount(aggregatedData.value.length);
  chartInteractionController.attach({chart, container: chartContainer.value});
  const initialRange = chartInteractionController.getInitialRange();
  if (initialRange) {
    chartInteractionController.setRange(initialRange);
  }
};

const destroyChart = () => {
  if (chartInteractionController) {
    chartInteractionController.detach();
    chartInteractionController = null;
  }
  if (chart) {
    chart.remove();
    chart = null;
    areaSeries = null;
  }
};

let resizeTimer = null;
const handleResize = () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (chart && chartContainer.value) {
      chart.applyOptions({
        width: chartContainer.value.clientWidth,
        height: Math.max(420, window.innerHeight - 280)
      });
    }
  }, 100);
};

const setAggregation = (mode) => {
  aggregationMode.value = mode;
};

const setMetric = (id) => {
  activeMetric.value = id;
};

onMounted(async () => {
  await loadData();
  await nextTick();
  buildChart();
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  destroyChart();
  window.removeEventListener('resize', handleResize);
  if (resizeTimer) clearTimeout(resizeTimer);
});

watch(hasData, async (val) => {
  if (val) {
    await nextTick();
    buildChart();
  }
});

watch(aggregationMode, async () => {
  if (!chart || !areaSeries || !hasData.value) return;
  areaSeries.setData(aggregatedData.value);
  chartInteractionController?.setPointCount(aggregatedData.value.length);
  const initialRange = chartInteractionController?.getInitialRange();
  if (initialRange) {
    chartInteractionController.setRange(initialRange);
  }
});

watch(activeMetric, async () => {
  destroyChart();
  await loadData();
  await nextTick();
  buildChart();
});
</script>

<template>
  <section class="flow-report">
    <div class="flow-report-head">
      <h2 class="title-charts-container">
        Флоу
        <span>{{ isRevenue ? 'Выручка по дням' : 'Продажи по дням' }}</span>
      </h2>
      <div v-if="hasData" class="flow-report-stats">
        <span class="flow-report-stat">Всего: <strong>{{ totalValue }}</strong></span>
        <span class="flow-report-stat">Средняя: <strong>{{ averageValue }}</strong></span>
        <span class="flow-report-stat">{{ periodLabel }}</span>
      </div>
    </div>

    <div v-if="hasData" class="controls-row">
      <div class="metric-controls">
        <button
          v-for="m in metricOptions"
          :key="m.id"
          :class="{ active: activeMetric === m.id }"
          @click="setMetric(m.id)"
        >
          {{ m.label }}
        </button>
      </div>
      <div class="aggregation-controls">
        <button :class="{ active: aggregationMode === '1d' }" @click="setAggregation('1d')">1 день</button>
        <button :class="{ active: aggregationMode === '3d' }" @click="setAggregation('3d')">3 дня</button>
        <button :class="{ active: aggregationMode === '7d' }" @click="setAggregation('7d')">Неделя</button>
      </div>
    </div>

    <div v-if="loading" class="flow-report-state">Загружаем...</div>
    <div v-else-if="errorMessage" class="flow-report-state flow-report-state--error">
      {{ errorMessage }}
    </div>
    <div v-else-if="!hasData" class="flow-report-state">Данные не найдены</div>
    <div v-else ref="chartContainer" class="flow-report-chart"></div>
  </section>
</template>

<style scoped>
.flow-report {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 8px 8px;
}

.flow-report-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 0 4px;
}

.flow-report-stats {
  display: flex;
  gap: 16px;
  font-size: 14px;
  color: #a8b0c0;
}

.flow-report-stat strong {
  color: #f0f2f5;
  font-weight: 600;
}

.controls-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 0 8px;
  flex-wrap: wrap;
}

.metric-controls {
  display: flex;
  gap: 4px;
}

.metric-controls button,
.aggregation-controls button {
  padding: 4px 12px;
  border: 1px solid rgba(56, 64, 78, 0.32);
  border-radius: 6px;
  background: transparent;
  color: #8b92a3;
  font-size: 13px;
  cursor: pointer;
  font-family: inherit;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}

.metric-controls button:hover,
.aggregation-controls button:hover {
  border-color: rgba(107, 115, 131, 0.48);
  color: #b3b9c5;
}

.metric-controls button.active {
  background: rgba(214, 117, 40, 0.14);
  border-color: #d67528;
  color: #e89650;
}

.aggregation-controls button.active {
  background: rgba(1, 105, 204, 0.14);
  border-color: #0169cc;
  color: #4da3ff;
}

.aggregation-controls {
  display: flex;
  gap: 4px;
}

.flow-report-chart {
  flex: 1;
  min-height: 420px;
  border-radius: 8px;
  overflow: hidden;
}

.flow-report-state {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 200px;
  font-size: 15px;
  color: #8b92a3;
}

.flow-report-state--error {
  color: #e05a6e;
}
</style>
