<template>
  <div class="avito-chart-wrapper">
    <div class="avito-chart-header">
      <div>
        <h2 class="title-charts-container">Авито</h2>
        <p class="avito-chart-subtitle">Показы объявлений по дням</p>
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
    </div>

    <div v-if="error" class="avito-chart-state avito-chart-state--error">{{ error }}</div>
    <div v-else-if="!loading && rows.length === 0" class="avito-chart-state">Нет данных за выбранный период</div>

    <div ref="chartContainer" class="avito-chart"></div>

    <div v-if="rows.length" class="avito-chart-table">
      <table>
        <thead>
        <tr>
          <th>Дата</th>
          <th>Показы</th>
          <th>Контакты</th>
          <th>Избранное</th>
        </tr>
        </thead>
        <tbody>
        <tr v-for="row in latestRows" :key="row.date">
          <td>{{ formatDate(row.date) }}</td>
          <td>{{ formatNumber(row.uniqViews) }}</td>
          <td>{{ formatNumber(row.uniqContacts) }}</td>
          <td>{{ formatNumber(row.uniqFavorites) }}</td>
        </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {ColorType, createChart} from 'lightweight-charts';
import api from '../api';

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

const chartContainer = ref(null);
const rows = ref([]);
const loading = ref(false);
const syncing = ref(false);
const error = ref('');

let chart = null;
let viewsSeries = null;
let resizeObserver = null;

const totalViews = computed(() => rows.value.reduce((sum, row) => sum + toNumber(row.uniqViews), 0));
const totalContacts = computed(() => rows.value.reduce((sum, row) => sum + toNumber(row.uniqContacts), 0));
const totalFavorites = computed(() => rows.value.reduce((sum, row) => sum + toNumber(row.uniqFavorites), 0));
const totalSpend = computed(() => rows.value.reduce((sum, row) => sum + toNumber(row.spend), 0));
const latestRows = computed(() => [...rows.value].slice(-14).reverse());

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

const formatDate = (value) => {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('ru-RU', {day: '2-digit', month: '2-digit'});
};

const ensureChart = () => {
  if (chart || !chartContainer.value) return;

  chart = createChart(chartContainer.value, {
    height: 360,
    layout: {
      background: {type: ColorType.Solid, color: '#ffffff'},
      textColor: '#2f2f2f'
    },
    grid: {
      vertLines: {color: '#eef1f6'},
      horzLines: {color: '#eef1f6'}
    },
    rightPriceScale: {
      borderVisible: false
    },
    timeScale: {
      borderVisible: false,
      timeVisible: false
    },
    localization: {
      locale: 'ru-RU'
    }
  });

  viewsSeries = chart.addHistogramSeries({
    priceFormat: {
      type: 'volume'
    },
    color: '#2f80ed'
  });

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(entries => {
      const entry = entries[0];
      if (!entry || !chart) return;
      chart.applyOptions({width: Math.floor(entry.contentRect.width)});
    });
    resizeObserver.observe(chartContainer.value);
  }
};

const renderChart = async () => {
  await nextTick();
  ensureChart();
  if (!viewsSeries) return;

  const data = rows.value.map(row => ({
    time: row.date,
    value: toNumber(row.uniqViews),
    color: toNumber(row.uniqViews) > 0 ? '#2f80ed' : '#d9e7fb'
  }));

  viewsSeries.setData(data);

  if (chart) {
    chart.timeScale().fitContent();
  }
};

const loadData = async () => {
  if (!props.startDate || !props.endDate) return;

  loading.value = true;
  error.value = '';

  try {
    const response = await api.get('/api/avito/analytics/summary', {
      params: {
        startDate: props.startDate,
        endDate: props.endDate
      }
    });
    rows.value = Array.isArray(response.data) ? response.data : [];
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

onMounted(async () => {
  await loadData();
  await renderChart();
});

onBeforeUnmount(() => {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (chart) {
    chart.remove();
    chart = null;
    viewsSeries = null;
  }
});

watch(() => [props.startDate, props.endDate], loadData);
watch(rows, renderChart);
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
  grid-template-columns: repeat(4, minmax(0, 1fr));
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

.avito-chart {
  min-height: 360px;
  border: 1px solid #e4e9f1;
  border-radius: 10px;
  overflow: hidden;
  background: #ffffff;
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

@media (max-width: 960px) {
  .avito-chart-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
