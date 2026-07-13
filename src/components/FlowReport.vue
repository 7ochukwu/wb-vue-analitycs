<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {ColorType, createChart, CrosshairMode} from 'lightweight-charts';
import api from '../api';

const REVENUE_COLOR = '#0169cc';
const AREA_TOP_COLOR = 'rgba(1, 105, 204, 0.18)';
const AREA_BOTTOM_COLOR = 'rgba(1, 105, 204, 0.02)';

const chartContainer = ref(null);
const loading = ref(false);
const errorMessage = ref('');
const rawData = ref([]);
let chart = null;
let areaSeries = null;

const hasData = computed(() => rawData.value.length > 0);

const chartData = computed(() =>
  rawData.value.map((item) => ({
    time: item.FlowDate,
    value: item.RealSalesVolume
  }))
);

const formatRevenue = (value) => {
  if (value == null || !isFinite(value)) return '—';
  return Math.round(value).toLocaleString('ru-RU') + '\u00A0₽';
};

const formatDateLabel = (dateStr) => {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  return `${d}.${m}.${y}`;
};

const totalRevenue = computed(() => {
  const sum = rawData.value.reduce((acc, r) => acc + (Number(r.RealSalesVolume) || 0), 0);
  return formatRevenue(sum);
});

const averageRevenue = computed(() => {
  if (rawData.value.length === 0) return '—';
  const sum = rawData.value.reduce((acc, r) => acc + (Number(r.RealSalesVolume) || 0), 0);
  return formatRevenue(sum / rawData.value.length);
});

const loadData = async () => {
  loading.value = true;
  errorMessage.value = '';

  try {
    const today = new Date();
    const end = today.toISOString().slice(0, 10);
    const start = new Date(today);
    start.setFullYear(start.getFullYear() - 1);
    const startStr = start.toISOString().slice(0, 10);

    const response = await api.get('/api/analytics/sales-chart', {
      params: {startDate: startStr, endDate: end}
    });

    rawData.value = Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    console.error('FlowReport error:', error);
    errorMessage.value = 'Не удалось загрузить данные о продажах';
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
    timeScale: {
      borderColor: 'rgba(56, 64, 78, 0.32)',
      timeVisible: true,
      secondsVisible: false
    },
    localization: {
      locale: 'ru-RU',
      priceFormatter: (price) => Math.round(price).toLocaleString('ru-RU') + '\u00A0₽'
    }
  });

  areaSeries = chart.addAreaSeries({
    lineColor: REVENUE_COLOR,
    lineWidth: 2,
    topColor: AREA_TOP_COLOR,
    bottomColor: AREA_BOTTOM_COLOR,
    priceFormat: {
      type: 'volume',
      precision: 0
    }
  });

  areaSeries.setData(chartData.value);
  chart.timeScale().fitContent();
};

const destroyChart = () => {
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
</script>

<template>
  <section class="flow-report">
    <div class="flow-report-head">
      <h2 class="title-charts-container">
        Флоу
        <span>Выручка по дням</span>
      </h2>
      <div v-if="hasData" class="flow-report-stats">
        <span class="flow-report-stat">Всего: <strong>{{ totalRevenue }}</strong></span>
        <span class="flow-report-stat">Средняя: <strong>{{ averageRevenue }}</strong></span>
        <span class="flow-report-stat">Дней: <strong>{{ rawData.length }}</strong></span>
      </div>
    </div>

    <div v-if="loading" class="flow-report-state">Загружаем...</div>
    <div v-else-if="errorMessage" class="flow-report-state flow-report-state--error">
      {{ errorMessage }}
    </div>
    <div v-else-if="!hasData" class="flow-report-state">Данные о продажах не найдены</div>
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
  font-size: 13px;
  color: #8b92a3;
}

.flow-report-stat strong {
  color: #e1e4ea;
  font-weight: 600;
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
