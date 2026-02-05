<template>
  <div class="container">
    <div class="left-container">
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
      <VueDatePicker class="calendar" v-model="date" :inline="{ input: true }" text-input auto-apply range multi-calendars vertical :model-value="date" @update:model-value="handleDate"/>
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

    </div>
    <div class="main-container">
      <div v-if="showCharts" class="prod-charts-wrapper">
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
        <chartjs :productId="selectedProductId" :warehouseId="'all'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + startDate + '-' + endDate + '-' + aggregationMode" :label="''" :startDate="startDate"
                 :endDate="endDate"/>
        <chartjs :productId="selectedProductId" :warehouseId="'48,45,54,96'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + startDate + '-' + endDate + '-' + aggregationMode" :label="'Центр'" :startDate="startDate"
                 :endDate="endDate"/>
        <chartjs :productId="selectedProductId" :warehouseId="46" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + startDate + '-' + endDate + '-' + aggregationMode" :label="'Казань'" :startDate="startDate"
                 :endDate="endDate"/>
        <chartjs :productId="selectedProductId" :warehouseId="'43,49'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + startDate + '-' + endDate + '-' + aggregationMode" :label="'Юг'" :startDate="startDate"
                 :endDate="endDate"/>
      </div>
      <div v-else class="warehouse-charts-wrapper">
        <h2 class="title-charts-container">{{ selectedWarehouseTitle }}</h2>
        <chartjs v-for="product in products" :key="selectedProductIdWarehouses+ '-' + product.ProductID + '-' + selectedProductId + '-' + startDate + '-' + endDate + '-' + aggregationMode"
                 :productId="product.ProductID" :warehouseId="selectedProductIdWarehouses" :aggregationMode="aggregationMode"
                 :label="product.ProductName" :startDate="startDate" :endDate="endDate"/>
      </div>
    </div>
    <div class="right-container">
    </div>
  </div>
</template>

<script setup>
import axios from 'axios';
import { ref, onMounted, watch } from 'vue';
import VueDatePicker from '@vuepic/vue-datepicker';
import chartjs from './components/chartjs.vue';
import '@vuepic/vue-datepicker/dist/main.css';
import {subMonths, startOfDay, endOfDay,} from 'date-fns';

const showCharts = ref(true); // Показывать ли диаграммы
const selectedProductId = ref(51); // Изначальное значение ProductID
const selectedProductIdWarehouses = ref(46);
const selectedTitle = ref('REZ-black'); // Реактивная переменная для заголовка
const selectedWarehouseTitle = ref('Центр'); // Реактивная переменная для заголовка
const aggregationMode = ref('1d');
const date = ref('');
const startDate = ref('');
const endDate = ref('');
const products = ref([]);
const excludedProducts = ['CRA-blue', 'pink-rose', 'CRA-pink', 'CRAF-pink', 'CRAF-blue', 'BIG-sclown', 'BIG-sblack', 'CRAF-yellow', 'CRAF-white', 'BIG-sunicorn', 'BIG-semo', 'BIG-spink']; // Массив исключений
const rangePresets = [
  {label: '3 мес', months: 3},
  {label: '6 мес', months: 6},
  {label: '1 год', months: 12},
  {label: '2 года', months: 24},
  {label: '3 года', months: 36}
];

const STORAGE_KEY = 'wb-front:selection';
const selectedRangePreset = ref('');

const loadSelection = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Не удалось прочитать сохраненный выбор:', error);
    return null;
  }
};

const saveSelection = () => {
  try {
    const payload = {
      productId: selectedProductId.value,
      productName: selectedTitle.value,
      startDate: startDate.value,
      endDate: endDate.value,
      aggregationMode: aggregationMode.value
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn('Не удалось сохранить выбор:', error);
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
    const start = new Date(saved.startDate);
    const end = new Date(saved.endDate);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      startDate.value = saved.startDate;
      endDate.value = saved.endDate;
      date.value = [start, end];
      selectedRangePreset.value = getPresetLabelByDates([start, end]);
    }
  }
  if (saved.aggregationMode) {
    aggregationMode.value = saved.aggregationMode;
  }
};

// Выполнение запроса к серверу при монтировании компонента
onMounted(() => {
  axios.get('https://rest.well-good.ru/api/public/api/products')
      .then(response => {
        // Фильтруем данные, исключая продукты из массива excludedProducts
        const filteredProducts = response.data.filter(product => !excludedProducts.includes(product.ProductName));
        // Обновление данных о продуктах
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
});

// Метод для изменения выбранного ProductID и обновления данных для всех диаграмм
const handleProductClick = (productId, productName) => {
  selectedProductId.value = productId;
  selectedTitle.value = productName; // Устанавливаем заголовок выбранного продукта
  showCharts.value = true; // Показываем диаграммы при выборе продукта
};

const toggleWarehouse = (productId, productName) => {
  selectedProductIdWarehouses.value = productId;
  selectedWarehouseTitle.value = productName;
  if (showCharts.value) {
    showCharts.value = false;
  }
};

const handleDate = (selectedDates) => {
  // Преобразование даты начала периода
  startDate.value = new Date(selectedDates[0]).toISOString().split('T')[0];

  // Преобразование даты конца периода
  endDate.value = new Date(selectedDates[1]).toISOString().split('T')[0];

  selectedRangePreset.value = getPresetLabelByDates(selectedDates);
};

const setAggregation = (mode) => {
  aggregationMode.value = mode;
};

const toIsoDateKey = (value) => {
  if (!value) return '';
  const dateValue = value instanceof Date ? value : new Date(value);
  return Number.isNaN(dateValue.getTime()) ? '' : dateValue.toISOString().split('T')[0];
};

const buildPresetValue = (months) => [
  startOfDay(subMonths(new Date(), months)),
  endOfDay(new Date())
];

const getPresetLabelByDates = (selectedDates) => {
  if (!selectedDates || !Array.isArray(selectedDates) || selectedDates.length < 2) {
    return '';
  }
  const startKey = toIsoDateKey(selectedDates[0]);
  const endKey = toIsoDateKey(selectedDates[1]);
  for (const preset of rangePresets) {
    const [presetStart, presetEnd] = buildPresetValue(preset.months);
    if (toIsoDateKey(presetStart) === startKey && toIsoDateKey(presetEnd) === endKey) {
      return preset.label;
    }
  }
  return '';
};

const applyRangePreset = (preset) => {
  const value = buildPresetValue(preset.months);
  date.value = value;
  handleDate(value);
};

const savedSelection = loadSelection();
applySelection(savedSelection);

watch([selectedProductId, selectedTitle, startDate, endDate, aggregationMode], saveSelection);
</script>
