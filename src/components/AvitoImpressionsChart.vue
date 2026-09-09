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
    </div>

    <div v-if="error" class="avito-chart-state avito-chart-state--error">{{ error }}</div>
    <div v-else-if="!loading && rows.length === 0" class="avito-chart-state">Нет данных за выбранный период</div>

    <div v-if="rows.length" class="avito-breakdown-layout">
      <div class="avito-stacked-chart" :style="{ '--max-views': Math.max(maxDailyViews, 1) }">
        <div class="avito-stacked-scale">
          <span>{{ formatNumber(maxDailyViews) }}</span>
          <span>{{ formatNumber(Math.round(maxDailyViews / 2)) }}</span>
          <span>0</span>
        </div>
        <div class="avito-stacked-plot">
          <div class="avito-stacked-grid-line avito-stacked-grid-line--top"></div>
          <div class="avito-stacked-grid-line avito-stacked-grid-line--middle"></div>
          <div class="avito-stacked-bars">
            <div
              v-for="row in rows"
              :key="row.date"
              class="avito-stacked-day"
              :title="`${formatDate(row.date)}: ${formatNumber(row.uniqViews)} показов`"
            >
              <div class="avito-stacked-bar-shell">
                <div class="avito-stacked-bar" :style="{ height: getBarHeight(row.uniqViews) }">
                  <div
                    v-for="segment in getVisibleSegments(row)"
                    :key="`${row.date}-${segment.itemId}`"
                    class="avito-stacked-segment"
                    :style="{
                      height: getSegmentHeight(segment.uniqViews, row.uniqViews),
                      backgroundColor: getItemColor(segment.itemId)
                    }"
                    :title="`${segment.title}: ${formatNumber(segment.uniqViews)} показов (${formatPercent(getShare(segment.uniqViews, row.uniqViews))})`"
                  ></div>
                </div>
              </div>
              <span class="avito-stacked-value">{{ formatCompactNumber(row.uniqViews) }}</span>
              <span class="avito-stacked-date">{{ formatDate(row.date) }}</span>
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
import {computed, ref, watch} from 'vue';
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

const rows = ref([]);
const itemTotals = ref([]);
const loading = ref(false);
const syncing = ref(false);
const error = ref('');
const hiddenItemIds = ref(new Set());

const totalViews = computed(() => itemTotals.value.reduce((sum, item) => sum + toNumber(item.uniqViews), 0));
const totalContacts = computed(() => itemTotals.value.reduce((sum, item) => sum + toNumber(item.uniqContacts), 0));
const totalFavorites = computed(() => itemTotals.value.reduce((sum, item) => sum + toNumber(item.uniqFavorites), 0));
const totalSpend = ref(0);
const maxDailyViews = computed(() => rows.value.reduce((max, row) => Math.max(max, toNumber(row.uniqViews)), 0));

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatNumber = (value) => Number(value || 0).toLocaleString('ru-RU');

const formatCompactNumber = (value) => {
  const number = Number(value || 0);
  if (number >= 1000) return `${Math.round(number / 100) / 10}к`;
  return String(number);
};

const formatCurrency = (value) => Number(value || 0).toLocaleString('ru-RU', {
  maximumFractionDigits: 2,
  style: 'currency',
  currency: 'RUB'
});

const formatPercent = (value) => `${Number(value || 0).toLocaleString('ru-RU', {
  maximumFractionDigits: 1
})}%`;

const formatDate = (value) => {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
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

const getBarHeight = (value) => {
  if (maxDailyViews.value <= 0) return '0%';
  return `${Math.max((toNumber(value) / maxDailyViews.value) * 100, toNumber(value) > 0 ? 2 : 0)}%`;
};

const getSegmentHeight = (value, total) => {
  const totalNumber = toNumber(total);
  if (totalNumber <= 0) return '0%';
  return `${Math.max((toNumber(value) / totalNumber) * 100, toNumber(value) > 0 ? 3 : 0)}%`;
};

const getVisibleSegments = (row) => {
  const items = Array.isArray(row.items) ? row.items : [];
  return items
    .filter(item => !hiddenItemIds.value.has(Number(item.itemId)))
    .filter(item => toNumber(item.uniqViews) > 0)
    .sort((a, b) => toNumber(a.uniqViews) - toNumber(b.uniqViews));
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
    totalSpend.value = (Array.isArray(summaryResponse.data) ? summaryResponse.data : [])
      .reduce((sum, row) => sum + toNumber(row.spend), 0);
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

.avito-breakdown-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 14px;
  align-items: stretch;
}

.avito-stacked-chart {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  min-height: 420px;
  border: 1px solid #e4e9f1;
  border-radius: 10px;
  background: #ffffff;
  padding: 16px 14px 12px;
}

.avito-stacked-scale {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 0 8px 42px 0;
  color: #7b8794;
  font-size: 11px;
  text-align: right;
}

.avito-stacked-plot {
  position: relative;
  min-width: 0;
}

.avito-stacked-grid-line {
  position: absolute;
  right: 0;
  left: 0;
  height: 1px;
  background: #eef1f6;
  pointer-events: none;
}

.avito-stacked-grid-line--top {
  top: 0;
}

.avito-stacked-grid-line--middle {
  top: 50%;
}

.avito-stacked-bars {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 360px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.avito-stacked-day {
  display: grid;
  grid-template-rows: 1fr 18px 20px;
  min-width: 32px;
  height: 100%;
  text-align: center;
}

.avito-stacked-bar-shell {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  min-height: 0;
}

.avito-stacked-bar {
  display: flex;
  flex-direction: column-reverse;
  width: 100%;
  max-width: 44px;
  min-height: 0;
  border-radius: 5px 5px 0 0;
  overflow: hidden;
  background: #f0f4fa;
  transition: height 0.2s ease;
}

.avito-stacked-segment {
  min-height: 1px;
}

.avito-stacked-value {
  align-self: end;
  color: #4f5f72;
  font-size: 11px;
  line-height: 18px;
}

.avito-stacked-date {
  color: #7b8794;
  font-size: 10px;
  line-height: 20px;
  white-space: nowrap;
  transform: rotate(-35deg);
  transform-origin: top center;
}

.avito-legend {
  max-height: 420px;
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
