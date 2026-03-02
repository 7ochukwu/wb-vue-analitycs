<template>
  <AuthScreen v-if="!authChecked || !isAuthenticated"
              :auth-checked="authChecked"
              :auth-loading="authLoading"
              :auth-error="authError"
              @login="handleLogin"/>
  <div v-else class="container">
    <div class="left-container">
      <div class="auth-controls">
        <button class="logout-btn" type="button" @click="handleLogout" aria-label="Выйти" title="Выйти">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 17l1.41-1.41L8.83 13H20v-2H8.83l2.58-2.59L10 7l-5 5 5 5z"></path>
            <path d="M4 4h6V2H4C2.9 2 2 2.9 2 4v16c0 1.1.9 2 2 2h6v-2H4V4z"></path>
          </svg>
        </button>
      </div>
      <div class="prod-btn-cont left-side-widgets">
        <h3>Остатки по складам</h3>
        <div class="prod-buttons">
          <!-- Создание кнопок на основе данных о продуктах -->
          <button v-for="product in products" :key="product.ProductID"
                  @click="handleProductClick(product.ProductID, product.ProductName)"
                  :style="{ backgroundColor: /^(REZ|LIE|SOC|CAP|SUE)/.test(product.ProductName) ? '#ceffae' : 'initial' }">
            {{ product.ProductName }}
          </button>
        </div>
      </div>
      <VueDatePicker class="calendar" v-model="calendarModel" :key="calendarKey"
                     :inline="{ input: true }" text-input auto-apply range multi-calendars vertical/>
      <div class="warehouses-btn-cont left-side-widgets">
        <h3>Регион</h3>
        <div class="prod-buttons warehouse_btn">
          <button @click="toggleWarehouse('48,45', 'Остатки | Центральный регион')">Центр</button>
          <button @click="toggleWarehouse(46, 'Остатки | Казанский регион')">Казань</button>
          <button @click="toggleWarehouse('49,43', 'Остатки | Южный регион')">Юг</button>

        </div>
      </div>
      <div class="warehouses-btn-cont left-side-widgets">
        <h3>Склад</h3>
        <div class="prod-buttons warehouse_btn">
          <button @click="toggleWarehouse('all', 'Остатки | Суммарно')">Все</button>
          <button @click="toggleWarehouse(48, 'Остатки | Тула')">Тула</button>
          <button @click="toggleWarehouse(45, 'Остатки | Электросталь')">Электросталь</button>
          <button @click="toggleWarehouse(46, 'Остатки | Казань')">Казань</button>
        </div>
      </div>
      <div class="warehouses-btn-cont left-side-widgets">
        <h3>Отчеты</h3>
        <div class="prod-buttons warehouse_btn">
          <button @click="handleSalesClick">Продажи</button>
        </div>
      </div>

    </div>
    <div class="main-container">
      <SalesAnalytics v-if="showAnalytics"
                      :start-date="salesStartDate"
                      :end-date="salesEndDate"
                      :products="products"
                      @set-range="handleSalesDate" />
      <div v-else-if="showCharts" class="prod-charts-wrapper">
        <h2 class="title-charts-container">Остатки <span>{{ selectedTitle }}</span></h2>
        <div class="controls-row">
          <div class="aggregation-controls">
            <button :class="{ active: aggregationMode === '1d' }" @click="setAggregation('1d')">1 день</button>
            <button :class="{ active: aggregationMode === '3d' }" @click="setAggregation('3d')">3 дня</button>
            <button :class="{ active: aggregationMode === '7d' }" @click="setAggregation('7d')">Неделя</button>
          </div>
          <div class="range-controls">
            <button v-for="preset in rangePresets" :key="preset.label"
                    :class="{ active: selectedRangePreset === preset.label }"
                    @click="applyRangePreset(preset)">
              {{ preset.label }}
            </button>
          </div>
        </div>
        <!-- Передача параметров в chartjs.vue -->
        <chartjs :productId="selectedProductId" :nmId="selectedProductNmId" :warehouseId="'all'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + chartStartDate + '-' + chartEndDate + '-' + aggregationMode" :label="''" :startDate="chartStartDate"
                 :endDate="chartEndDate"/>
        <chartjs :productId="selectedProductId" :nmId="selectedProductNmId" :warehouseId="'48,45,54,96'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + chartStartDate + '-' + chartEndDate + '-' + aggregationMode" :label="'Центр'" :startDate="chartStartDate"
                 :endDate="chartEndDate"/>
        <chartjs :productId="selectedProductId" :nmId="selectedProductNmId" :warehouseId="46" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + chartStartDate + '-' + chartEndDate + '-' + aggregationMode" :label="'Казань'" :startDate="chartStartDate"
                 :endDate="chartEndDate"/>
        <chartjs :productId="selectedProductId" :nmId="selectedProductNmId" :warehouseId="'43,49'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + chartStartDate + '-' + chartEndDate + '-' + aggregationMode" :label="'Юг'" :startDate="chartStartDate"
                 :endDate="chartEndDate"/>
      </div>
      <div v-else class="warehouse-charts-wrapper">
        <h2 class="title-charts-container">{{ selectedWarehouseTitle }}</h2>
        <chartjs v-for="product in products" :key="selectedProductIdWarehouses+ '-' + product.ProductID + '-' + selectedProductId + '-' + chartStartDate + '-' + chartEndDate + '-' + aggregationMode"
                 :productId="product.ProductID" :nmId="product.nmID" :warehouseId="selectedProductIdWarehouses" :aggregationMode="aggregationMode"
                 :label="product.ProductName" :startDate="chartStartDate" :endDate="chartEndDate"/>
      </div>
    </div>
    <div class="right-container">
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, watch, computed } from 'vue';
import VueDatePicker from '@vuepic/vue-datepicker';
import chartjs from './components/chartjs.vue';
import SalesAnalytics from './components/SalesAnalytics.vue';
import AuthScreen from './components/AuthScreen.vue';
import '@vuepic/vue-datepicker/dist/main.css';
import {subMonths, startOfDay, endOfDay,} from 'date-fns';
import api from './api';
import {useAuth} from './composables/useAuth';

const showCharts = ref(true); // Показывать ли диаграммы
const showAnalytics = ref(false);
const selectedProductId = ref(51); // Изначальное значение ProductID
const selectedProductIdWarehouses = ref(46);
const selectedTitle = ref('REZ-black'); // Реактивная переменная для заголовка
const selectedWarehouseTitle = ref('Центр'); // Реактивная переменная для заголовка
const aggregationMode = ref('1d');
const chartDate = ref([]);
const chartStartDate = ref('');
const chartEndDate = ref('');
const salesDate = ref([]);
const salesStartDate = ref('');
const salesEndDate = ref('');
const products = ref([]);
const excludedProducts = ['CRA-blue', 'pink-rose', 'CRA-pink', 'CRAF-pink', 'CRAF-blue', 'BIG-sclown', 'BIG-sblack', 'CRAF-yellow', 'CRAF-white', 'BIG-sunicorn', 'BIG-semo', 'BIG-spink']; // Массив исключений
const rangePresets = [
  {label: '3 мес', months: 3},
  {label: '6 мес', months: 6},
  {label: '1 год', months: 12},
  {label: '2 года', months: 24},
  {label: '3 года', months: 36}
];
const selectedProduct = computed(() => products.value.find(product => product.ProductID === selectedProductId.value) || null);
const selectedProductNmId = computed(() => selectedProduct.value?.nmID ?? null);

const STORAGE_KEY = 'wb-front:selection';
const ANALYTICS_STORAGE_KEY = 'wb-front:analytics:selection';
const selectedRangePreset = ref('');
const calendarModel = computed({
  get() {
    return showAnalytics.value ? salesDate.value : chartDate.value;
  },
  set(value) {
    if (showAnalytics.value) {
      handleSalesDate(value);
    } else {
      handleChartDate(value);
    }
  }
});
const calendarKey = computed(() => (showAnalytics.value ? 'sales' : 'charts'));


const loadSelection = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Не удалось прочитать сохраненный выбор:', error);
    return null;
  }
};

const loadAnalyticsSelection = () => {
  try {
    const raw = localStorage.getItem(ANALYTICS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Не удалось прочитать сохраненный выбор продаж:', error);
    return null;
  }
};

const saveSelection = () => {
  try {
    const payload = {
      productId: selectedProductId.value,
      productName: selectedTitle.value,
      startDate: chartStartDate.value,
      endDate: chartEndDate.value,
      aggregationMode: aggregationMode.value
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn('Не удалось сохранить выбор:', error);
  }
};

const saveAnalyticsSelection = () => {
  try {
    const payload = {
      startDate: salesStartDate.value,
      endDate: salesEndDate.value
    };
    localStorage.setItem(ANALYTICS_STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn('Не удалось сохранить выбор продаж:', error);
  }
};

const applySelection = (saved) => {
  if (!saved) return;
  if (saved.productId) {
    selectedProductId.value = saved.productId;
  }
  if (saved.productName) {
    selectedTitle.value = saved.productName;
  }
  if (saved.startDate && saved.endDate) {
    const start = parseLocalDate(saved.startDate);
    const end = parseLocalDate(saved.endDate);
    if (start && end) {
      chartStartDate.value = saved.startDate;
      chartEndDate.value = saved.endDate;
      chartDate.value = [start, end];
      selectedRangePreset.value = getPresetLabelByDates([start, end]);
    }
  }
  if (saved.aggregationMode) {
    aggregationMode.value = saved.aggregationMode;
  }
};

const applyAnalyticsSelection = (saved) => {
  if (!saved) return;
  if (saved.startDate && saved.endDate) {
    const start = parseLocalDate(saved.startDate);
    const end = parseLocalDate(saved.endDate);
    if (start && end) {
      salesStartDate.value = saved.startDate;
      salesEndDate.value = saved.endDate;
      salesDate.value = [start, end];
    }
  }
};

const loadProducts = () => {
  api.get('/api/products')
      .then(response => {
        const filteredProducts = response.data.filter(product => !excludedProducts.includes(product.ProductName));
        products.value = filteredProducts;
        if (savedSelection?.productId) {
          const matched = filteredProducts.find(p => p.ProductID === savedSelection.productId);
          if (matched) {
            selectedTitle.value = matched.ProductName;
          }
        }
      })
      .catch(error => {
        console.error('Ошибка при получении данных о продуктах:', error);
      });
};


const {
  authChecked,
  isAuthenticated,
  authLoading,
  authError,
  checkAuth,
  login,
  logout
} = useAuth({onAuthenticated: loadProducts});

const handleLogin = login;
const handleLogout = logout;

onMounted(() => {
  checkAuth();
});

// Метод для изменения выбранного ProductID и обновления данных для всех диаграмм
const handleProductClick = (productId, productName) => {
  selectedProductId.value = productId;
  selectedTitle.value = productName; // Устанавливаем заголовок выбранного продукта
  showCharts.value = true; // Показываем диаграммы при выборе продукта
  showAnalytics.value = false;
};

const toggleWarehouse = (productId, productName) => {
  selectedProductIdWarehouses.value = productId;
  selectedWarehouseTitle.value = productName;
  if (showCharts.value) {
    showCharts.value = false;
  }
  showAnalytics.value = false;
};

const handleSalesClick = () => {
  showAnalytics.value = true;
  showCharts.value = false;
};

const handleChartDate = (selectedDates) => {
  if (!selectedDates || !Array.isArray(selectedDates) || selectedDates.length < 2) return;
  chartDate.value = selectedDates;
  // Преобразование даты начала периода
  chartStartDate.value = formatLocalDate(selectedDates[0]);

  // Преобразование даты конца периода
  chartEndDate.value = formatLocalDate(selectedDates[1]);

  selectedRangePreset.value = getPresetLabelByDates(selectedDates);
};

const handleSalesDate = (selectedDates) => {
  if (!selectedDates || !Array.isArray(selectedDates) || selectedDates.length < 2) return;
  salesDate.value = selectedDates;
  salesStartDate.value = formatLocalDate(selectedDates[0]);
  salesEndDate.value = formatLocalDate(selectedDates[1]);
};

const setAggregation = (mode) => {
  aggregationMode.value = mode;
};

const formatLocalDate = (value) => {
  if (!value) return '';
  const dateValue = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dateValue.getTime())) return '';
  const year = dateValue.getFullYear();
  const month = String(dateValue.getMonth() + 1).padStart(2, '0');
  const day = String(dateValue.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseLocalDate = (value) => {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const toDateKey = (value) => formatLocalDate(value);

const buildPresetValue = (months) => [
  startOfDay(subMonths(new Date(), months)),
  endOfDay(new Date())
];

const getPresetLabelByDates = (selectedDates) => {
  if (!selectedDates || !Array.isArray(selectedDates) || selectedDates.length < 2) {
    return '';
  }
  const startKey = toDateKey(selectedDates[0]);
  const endKey = toDateKey(selectedDates[1]);
  for (const preset of rangePresets) {
    const [presetStart, presetEnd] = buildPresetValue(preset.months);
    if (toDateKey(presetStart) === startKey && toDateKey(presetEnd) === endKey) {
      return preset.label;
    }
  }
  return '';
};

const applyRangePreset = (preset) => {
  const value = buildPresetValue(preset.months);
  handleChartDate(value);
};

const ensureDefaultChartDateRange = () => {
  if (chartStartDate.value && chartEndDate.value) return;
  applyRangePreset(rangePresets[0]);
};

const ensureDefaultSalesDateRange = () => {
  if (salesStartDate.value && salesEndDate.value) return;
  const today = new Date();
  const value = [today, today];
  handleSalesDate(value);
};

const savedSelection = loadSelection();
applySelection(savedSelection);
const savedAnalyticsSelection = loadAnalyticsSelection();
applyAnalyticsSelection(savedAnalyticsSelection);
ensureDefaultChartDateRange();
ensureDefaultSalesDateRange();

watch([selectedProductId, selectedTitle, chartStartDate, chartEndDate, aggregationMode], saveSelection);
watch([salesStartDate, salesEndDate], saveAnalyticsSelection);
</script>
