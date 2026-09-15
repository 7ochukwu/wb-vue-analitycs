<template>
  <AuthScreen v-if="!authChecked || !isAuthenticated"
              :auth-checked="authChecked"
              :auth-loading="authLoading"
              :auth-error="authError"
              :passkey-supported="passkeySupported"
              @login="handleLogin"
              @passkey-login="handlePasskeyLogin"/>
  <div v-else class="container">
    <div class="left-container">
      <div class="auth-controls">
        <button
          v-if="showPasskeySetupCta && passkeySupported && !hasPasskey"
          class="passkey-btn"
          type="button"
          :disabled="passkeyLoading"
          @click="handleRegisterPasskey"
        >
          {{ passkeyLoading ? 'Подключаем Touch ID...' : 'Подключить Touch ID' }}
        </button>
        <button class="logout-btn" type="button" @click="handleLogout" aria-label="Выйти" title="Выйти">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 17l1.41-1.41L8.83 13H20v-2H8.83l2.58-2.59L10 7l-5 5 5 5z"></path>
            <path d="M4 4h6V2H4C2.9 2 2 2.9 2 4v16c0 1.1.9 2 2 2h6v-2H4V4z"></path>
          </svg>
        </button>
      </div>
      <p v-if="passkeyMessage" class="passkey-status">{{ passkeyMessage }}</p>
      <p v-if="passkeyError" class="passkey-status passkey-status--error">{{ passkeyError }}</p>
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
          <button @click="handleSeasonalityClick">Сезонность</button>
          <button @click="handleFlowClick">Флоу</button>
          <button @click="handleAvitoClick">Авито</button>
          <button @click="handleFbsClick">FBS ПВЗ</button>
          <button @click="handleFeedbackClick">Отзывы</button>
        </div>
      </div>
      <div class="bots-section left-side-widgets">
        <h3>Боты</h3>
        <button class="bots-link" type="button" @click="openLimitsBotModal">Проверка лимитов</button>
      </div>

    </div>
    <div class="main-container">
      <SalesAnalytics v-if="showAnalytics"
                      :start-date="salesStartDate"
                      :end-date="salesEndDate"
                      :products="products"
                      :auto-open-nm-id="pendingDrawerNmId"
                      @set-range="handleSalesDate"
                      @drawer-opened="pendingDrawerNmId = null" />
      <SeasonalityReport v-else-if="showSeasonalityReport" />
      <FlowReport v-else-if="showFlowReport" />
      <AvitoImpressionsChart
        v-else-if="showAvitoAnalytics"
        :start-date="chartStartDate"
        :end-date="chartEndDate"
      />
      <FbsPvzModule
        v-else-if="showFbsCabinet"
        :products="products"
        @product-updated="handleProductUpdated"
      />
      <FeedbackReplies v-else-if="showFeedbackReplies" />
      <div v-else-if="showCharts" class="prod-charts-wrapper">
        <h2 class="title-charts-container">
          Остатки
          <span>{{ selectedTitle }}</span>
          <span v-if="selectedProductNmId !== null" class="title-charts-nmid">({{ selectedProductNmId }})</span>
          <button
            v-if="selectedProductNmId !== null"
            class="title-charts-drawer-btn"
            type="button"
            title="Открыть детализацию продаж"
            aria-label="Открыть детализацию продаж"
            @click="openProductAnalyticsDrawer"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 4h18v16H3V4zm2 2v3h14V6H5zm0 5v3h5v-3H5zm7 0v3h7v-3h-7zm-7 5v2h5v-2H5zm7 0v2h7v-2h-7z"></path>
            </svg>
          </button>
        </h2>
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
          <div class="seasonality-controls">
            <button v-for="days in seasonalityHorizonOptions" :key="`seasonality-${days}`"
                    :class="{ active: seasonalityHorizon === days }"
                    @click="setSeasonalityHorizon(days)">
              {{ days === 0 ? '0' : `+${days}` }}
            </button>
          </div>
        </div>
        <!-- Передача параметров в chartjs.vue -->
        <chartjs :productId="selectedProductId" :nmId="selectedProductNmId" :warehouseId="'all'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + chartStartDate + '-' + chartEndDate + '-' + aggregationMode + '-' + seasonalityHorizon"
                 :label="''" :startDate="chartStartDate" :endDate="chartEndDate" :seasonalityHorizon="seasonalityHorizon"/>
        <chartjs :productId="selectedProductId" :nmId="selectedProductNmId" :warehouseId="'fbs'" :aggregationMode="aggregationMode"
                 :key="selectedProductId + '-' + chartStartDate + '-' + chartEndDate + '-' + aggregationMode + '-fbs'" :label="'FBS'"
                 :startDate="chartStartDate" :endDate="chartEndDate"/>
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

    <AnalyticsDrawer
      :open="chartsDrawerOpen"
      :row="chartsDrawerRow"
      :start-date="chartStartDate || chartsDrawerDate"
      :end-date="chartEndDate || chartsDrawerDate"
      :products="products"
      @close="chartsDrawerOpen = false"
    />

    <div v-if="showLimitsBotModal" class="bot-modal-backdrop" @click.self="closeLimitsBotModal">
      <div class="bot-modal" role="dialog" aria-modal="true" aria-label="Настройки бота Проверка лимитов">
        <button class="bot-modal-close" type="button" aria-label="Закрыть" @click="closeLimitsBotModal">×</button>
        <h3 class="bot-modal-title">Проверка лимитов</h3>
        <p class="bot-modal-note">Настройка уведомлений и включение/выключение бота.</p>
        <div class="bot-modal-row">
          <span class="bot-modal-label">Статус</span>
          <button
            class="bot-modal-toggle"
            type="button"
            :disabled="notificationBotLoading"
            @click="toggleNotificationBot"
          >
            {{ notificationBotLoading ? 'Сохраняем...' : (notificationBotEnabled ? 'Выключить' : 'Включить') }}
          </button>
        </div>
        <p
          class="bot-modal-state"
          :class="notificationBotEnabled ? 'bot-modal-state--enabled' : 'bot-modal-state--disabled'"
        >
          {{ notificationBotEnabled ? 'Включен' : 'Выключен' }}
        </p>
        <p class="bot-modal-note bot-modal-note--sub">
          При выключении cron не запускает SendLimits.php и не делает API-запросы.
        </p>
        <div class="bot-modal-grid">
          <div class="bot-modal-date">
            <h4 class="bot-modal-subtitle">Дата лимитов</h4>
            <p class="bot-modal-note bot-modal-note--sub">
              Ищем и отправляем лимиты только до этой даты включительно.
            </p>
            <label class="bot-modal-date-field">
              <span>До даты</span>
              <input
                type="date"
                v-model="botMaxAllowedDate"
              >
            </label>
          </div>
          <div class="bot-modal-box-types">
            <h4 class="bot-modal-subtitle">Типы поставок</h4>
            <p class="bot-modal-note bot-modal-note--sub">
              Отметьте только те типы поставок, которые вам реально нужны.
            </p>
            <div class="bot-box-type-list">
              <label
                v-for="type in botSupplyTypeOptions"
                :key="`box-type-${type.id}`"
                class="bot-box-type-item"
              >
                <input
                  type="checkbox"
                  :checked="selectedBotSupplyTypeIds.includes(type.id)"
                  @change="toggleBotSupplyType(type.id)"
                >
                <span>{{ type.label }}</span>
              </label>
            </div>
          </div>
          <div class="bot-modal-compatibility">
            <h4 class="bot-modal-subtitle">Совместимость</h4>
            <label class="bot-compat-toggle">
              <input
                type="checkbox"
                v-model="botCompatibilityEnabled"
                @change="handleCompatibilityToggle"
              >
              <span>Проверять совместимость по одному товару (acceptance/options)</span>
            </label>
            <p class="bot-modal-note bot-modal-note--sub">
              Если включено, бот будет уведомлять только по складам, доступным для выбранного товара.
            </p>
            <p v-if="compatibilityProducts.length === 0" class="bot-modal-note bot-modal-note--sub">
              В списке товаров нет barcode. Для режима совместимости нужен товар с заполненным barcode.
            </p>
            <div v-if="botCompatibilityEnabled" class="bot-compat-fields">
              <label class="bot-modal-date-field">
                <span>Товар для проверки</span>
                <select v-model="botCompatibilityProductId">
                  <option value="">Выберите товар</option>
                  <option
                    v-for="product in compatibilityProducts"
                    :key="`compat-${product.ProductID}`"
                    :value="String(product.ProductID)"
                  >
                    {{ product.ProductName }} | {{ getProductBarcode(product) }}
                  </option>
                </select>
              </label>
              <label class="bot-modal-date-field">
                <span>Количество</span>
                <input
                  type="number"
                  min="1"
                  max="999999"
                  step="1"
                  v-model.number="botCompatibilityQuantity"
                >
              </label>
            </div>
          </div>
          <div class="bot-modal-warehouses">
            <h4 class="bot-modal-subtitle">Склады отгрузки</h4>
            <p class="bot-modal-note bot-modal-note--sub">
              Отметьте склады, по которым должны приходить уведомления.
            </p>
            <p v-if="botWarehousesLoading" class="bot-modal-note">Загружаем список складов...</p>
            <div v-else class="bot-warehouses-list">
              <label v-for="warehouseName in availableBotWarehouses" :key="warehouseName" class="bot-warehouse-item">
                <input
                  type="checkbox"
                  :checked="selectedBotWarehouses.includes(warehouseName)"
                  @change="toggleBotWarehouseSelection(warehouseName)"
                >
                <span>{{ warehouseName }}</span>
              </label>
            </div>
            <div class="bot-modal-actions">
              <button
                class="bot-modal-save"
                type="button"
                :disabled="botWarehousesSaving || botWarehousesLoading || selectedBotWarehouses.length === 0 || selectedBotSupplyTypeIds.length === 0"
                @click="saveBotWarehouseSettings"
              >
                {{ botWarehousesSaving ? 'Сохраняем...' : `Сохранить настройки (${selectedBotWarehouses.length} склад.)` }}
              </button>
            </div>
          </div>
        </div>
        <p v-if="notificationBotError" class="bot-modal-error">{{ notificationBotError }}</p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, watch, computed, defineAsyncComponent } from 'vue';
import VueDatePicker from '@vuepic/vue-datepicker';
import chartjs from './components/chartjs.vue';
import SalesAnalytics from './components/SalesAnalytics.vue';
import AnalyticsDrawer from './components/AnalyticsDrawer.vue';
import SeasonalityReport from './components/SeasonalityReport.vue';
import FlowReport from './components/FlowReport.vue';
import AvitoImpressionsChart from './components/AvitoImpressionsChart.vue';
import FeedbackReplies from './components/FeedbackReplies.vue';
import AuthScreen from './components/AuthScreen.vue';
import '@vuepic/vue-datepicker/dist/main.css';
import {subMonths, startOfDay, endOfDay,} from 'date-fns';
import api from './api';
import {useAuth} from './composables/useAuth';

const showCharts = ref(true); // Показывать ли диаграммы
const showAnalytics = ref(false);
const pendingDrawerNmId = ref(null);
const chartsDrawerOpen = ref(false);
const chartsDrawerDate = ref('');
const showSeasonalityReport = ref(false);
const showFlowReport = ref(false);
const showAvitoAnalytics = ref(false);
const showFbsCabinet = ref(false);
const showFeedbackReplies = ref(false);
const FbsPvzModule = defineAsyncComponent(() => import('./modules/fbs-pvz'));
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
const notificationBotEnabled = ref(false);
const notificationBotLoading = ref(false);
const notificationBotError = ref('');
const availableBotWarehouses = ref([]);
const selectedBotWarehouses = ref([]);
const botMaxAllowedDate = ref('');
const botSupplyTypeOptions = [
  {id: 1, label: 'Короба (тип 1)'},
  {id: 2, label: 'Короба (тип 2)'},
  {id: 5, label: 'Монопаллеты (тип 5)'},
  {id: 6, label: 'Суперсейф (тип 6)'}
];
const selectedBotSupplyTypeIds = ref([1, 2]);
const botCompatibilityEnabled = ref(false);
const botCompatibilityProductId = ref('');
const botCompatibilityQuantity = ref(1);
const botWarehousesLoading = ref(false);
const botWarehousesSaving = ref(false);
const showLimitsBotModal = ref(false);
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
const compatibilityProducts = computed(() =>
  [...products.value]
    .filter(product => String(product?.barcode ?? '').trim() !== '')
    .sort((a, b) => String(a?.ProductName ?? '').localeCompare(String(b?.ProductName ?? ''), 'ru'))
);

const STORAGE_KEY = 'wb-front:selection';
const ANALYTICS_STORAGE_KEY = 'wb-front:analytics:selection';
const VIEW_STORAGE_KEY = 'wb-front:view:selection';
const selectedRangePreset = ref('');
const seasonalityHorizonOptions = [0, 60, 120];
const seasonalityHorizon = ref(seasonalityHorizonOptions[0]);
const currentView = computed(() => {
  if (showSeasonalityReport.value) return 'seasonality';
  if (showAnalytics.value) return 'analytics';
  if (showFlowReport.value) return 'flow';
  if (showAvitoAnalytics.value) return 'avito';
  if (showFbsCabinet.value) return 'fbs';
  if (showFeedbackReplies.value) return 'feedback-replies';
  return showCharts.value ? 'product' : 'warehouse';
});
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

const loadViewSelection = () => {
  try {
    const raw = localStorage.getItem(VIEW_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Не удалось прочитать сохраненный раздел:', error);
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
      aggregationMode: aggregationMode.value,
      seasonalityHorizon: seasonalityHorizon.value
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

const saveViewSelection = () => {
  try {
    const payload = {
      view: currentView.value,
      warehouseId: selectedProductIdWarehouses.value,
      warehouseTitle: selectedWarehouseTitle.value
    };
    localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn('Не удалось сохранить активный раздел:', error);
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
  if (Number.isFinite(Number(saved.seasonalityHorizon))) {
    const restored = Math.max(0, Number(saved.seasonalityHorizon));
    seasonalityHorizon.value = seasonalityHorizonOptions.includes(restored)
      ? restored
      : seasonalityHorizonOptions[0];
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

const applyViewSelection = (saved) => {
  if (!saved || typeof saved !== 'object') return;

  const nextView = saved.view;
  showFeedbackReplies.value = false;
  if (nextView === 'seasonality') {
    showSeasonalityReport.value = true;
    showAnalytics.value = false;
    showCharts.value = false;
    showFbsCabinet.value = false;
    showAvitoAnalytics.value = false;
  } else if (nextView === 'analytics') {
    showSeasonalityReport.value = false;
    showAnalytics.value = true;
    showCharts.value = false;
    showFbsCabinet.value = false;
    showAvitoAnalytics.value = false;
  } else if (nextView === 'flow') {
    showSeasonalityReport.value = false;
    showAnalytics.value = false;
    showCharts.value = false;
    showFlowReport.value = true;
    showFbsCabinet.value = false;
    showAvitoAnalytics.value = false;
  } else if (nextView === 'avito') {
    showSeasonalityReport.value = false;
    showAnalytics.value = false;
    showCharts.value = false;
    showFlowReport.value = false;
    showAvitoAnalytics.value = true;
    showFbsCabinet.value = false;
  } else if (nextView === 'fbs') {
    showSeasonalityReport.value = false;
    showAnalytics.value = false;
    showCharts.value = false;
    showFlowReport.value = false;
    showAvitoAnalytics.value = false;
    showFbsCabinet.value = true;
  } else if (nextView === 'feedback-replies') {
    showSeasonalityReport.value = false;
    showAnalytics.value = false;
    showCharts.value = false;
    showFlowReport.value = false;
    showAvitoAnalytics.value = false;
    showFbsCabinet.value = false;
    showFeedbackReplies.value = true;
  } else if (nextView === 'warehouse') {
    showSeasonalityReport.value = false;
    showAnalytics.value = false;
    showCharts.value = false;
    showFlowReport.value = false;
    showAvitoAnalytics.value = false;
    showFbsCabinet.value = false;
  } else {
    showSeasonalityReport.value = false;
    showAnalytics.value = false;
    showCharts.value = true;
    showFlowReport.value = false;
    showAvitoAnalytics.value = false;
    showFbsCabinet.value = false;
  }

  if (saved.warehouseId !== undefined && saved.warehouseId !== null) {
    selectedProductIdWarehouses.value = saved.warehouseId;
  }
  if (saved.warehouseTitle) {
    selectedWarehouseTitle.value = saved.warehouseTitle;
  }
};

const loadProducts = async () => {
  try {
    const response = await api.get('/api/products');
    const filteredProducts = response.data.filter(product => !excludedProducts.includes(product.ProductName));
    products.value = filteredProducts;
    if (savedSelection?.productId) {
      const matched = filteredProducts.find(p => p.ProductID === savedSelection.productId);
      if (matched) {
        selectedTitle.value = matched.ProductName;
      }
    }
  } catch (error) {
    console.error('Ошибка при получении данных о продуктах:', error);
  }
};

const handleProductUpdated = (updatedProduct) => {
  if (!updatedProduct?.ProductID) return;

  products.value = products.value.map(product => (
    Number(product.ProductID) === Number(updatedProduct.ProductID)
      ? {...product, ...updatedProduct}
      : product
  ));
};

const normalizeWarehouseNames = (values) => {
  if (!Array.isArray(values)) return [];
  const normalized = values
    .map(item => String(item ?? '').trim())
    .filter(Boolean);
  return Array.from(new Set(normalized)).sort((a, b) => a.localeCompare(b, 'ru'));
};

const normalizeSupplyTypeIds = (values) => {
  if (!Array.isArray(values)) return [];
  const allowed = new Set(botSupplyTypeOptions.map(option => option.id));

  const normalized = values
    .map(value => Number(value))
    .filter(value => Number.isInteger(value) && allowed.has(value));

  return Array.from(new Set(normalized)).sort((a, b) => a - b);
};

const isValidIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '').trim());
const getProductBarcode = (product) => String(product?.barcode ?? '').trim();
const normalizePositiveInt = (value, fallback = 1) => {
  const resolved = Number(value);
  if (!Number.isFinite(resolved)) return fallback;
  const floored = Math.floor(resolved);
  return floored > 0 ? floored : fallback;
};
const findCompatibilityProductById = (productId) =>
  compatibilityProducts.value.find(product => String(product.ProductID) === String(productId ?? ''));

const applyCompatibilitySettings = (payload) => {
  botCompatibilityEnabled.value = Boolean(payload?.compatibility_enabled);

  const item = payload?.compatibility_item;
  const quantity = normalizePositiveInt(item?.quantity, 1);
  const productId = item?.product_id === null || item?.product_id === undefined ? '' : String(item.product_id);
  const barcode = String(item?.barcode ?? '').trim();

  let resolvedProductId = productId;
  if (resolvedProductId === '' && barcode !== '') {
    const matched = compatibilityProducts.value.find(product => getProductBarcode(product) === barcode);
    if (matched) {
      resolvedProductId = String(matched.ProductID);
    }
  }

  botCompatibilityProductId.value = resolvedProductId;
  botCompatibilityQuantity.value = quantity;
};

const loadNotificationBotSettings = async ({includeWarehouses = false} = {}) => {
  notificationBotError.value = '';
  if (includeWarehouses) {
    botWarehousesLoading.value = true;
  }
  try {
    const response = await api.get('/api/settings/notifications-bot', {
      params: includeWarehouses ? {includeWarehouses: 1} : undefined
    });
    notificationBotEnabled.value = Boolean(response?.data?.enabled);
    botMaxAllowedDate.value = isValidIsoDate(response?.data?.max_allowed_date)
      ? String(response.data.max_allowed_date)
      : '';
    applyCompatibilitySettings(response?.data);
    const selectedBoxTypes = normalizeSupplyTypeIds(response?.data?.selected_box_type_ids);
    selectedBotSupplyTypeIds.value = selectedBoxTypes.length > 0 ? selectedBoxTypes : [1, 2];

    const selected = normalizeWarehouseNames(response?.data?.selected_warehouses);
    if (selected.length > 0) {
      selectedBotWarehouses.value = selected;
    }

    if (includeWarehouses) {
      const available = normalizeWarehouseNames(response?.data?.available_warehouses);
      availableBotWarehouses.value = normalizeWarehouseNames([...available, ...selected]);
      if (selectedBotWarehouses.value.length === 0 && available.length > 0) {
        selectedBotWarehouses.value = [...available];
      }
    }
  } catch (error) {
    notificationBotError.value = 'Не удалось загрузить настройки бота';
  } finally {
    if (includeWarehouses) {
      botWarehousesLoading.value = false;
    }
  }
};

const setNotificationBotEnabled = async (enabled) => {
  notificationBotLoading.value = true;
  notificationBotError.value = '';
  try {
    await api.get('/sanctum/csrf-cookie');
    const response = await api.put('/api/settings/notifications-bot', {
      enabled: Boolean(enabled)
    });
    notificationBotEnabled.value = Boolean(response?.data?.enabled);
  } catch (error) {
    notificationBotError.value = 'Не удалось сохранить настройку';
  } finally {
    notificationBotLoading.value = false;
  }
};

const toggleNotificationBot = async () => {
  await setNotificationBotEnabled(!notificationBotEnabled.value);
};

const toggleBotSupplyType = (boxTypeId) => {
  notificationBotError.value = '';
  const current = [...selectedBotSupplyTypeIds.value];
  if (current.includes(boxTypeId)) {
    selectedBotSupplyTypeIds.value = current.filter(id => id !== boxTypeId);
    return;
  }

  selectedBotSupplyTypeIds.value = normalizeSupplyTypeIds([...current, boxTypeId]);
};

const handleCompatibilityToggle = () => {
  if (!botCompatibilityEnabled.value) {
    return;
  }

  if (!botCompatibilityProductId.value && compatibilityProducts.value.length > 0) {
    botCompatibilityProductId.value = String(compatibilityProducts.value[0].ProductID);
  }

  botCompatibilityQuantity.value = normalizePositiveInt(botCompatibilityQuantity.value, 1);
};

const toggleBotWarehouseSelection = (warehouseName) => {
  notificationBotError.value = '';
  const current = [...selectedBotWarehouses.value];
  if (current.includes(warehouseName)) {
    selectedBotWarehouses.value = current.filter(name => name !== warehouseName);
    return;
  }

  selectedBotWarehouses.value = normalizeWarehouseNames([...current, warehouseName]);
};

const saveBotWarehouseSettings = async () => {
  notificationBotError.value = '';

  if (selectedBotWarehouses.value.length === 0) {
    notificationBotError.value = 'Выберите хотя бы один склад для уведомлений';
    return;
  }

  if (selectedBotSupplyTypeIds.value.length === 0) {
    notificationBotError.value = 'Выберите хотя бы один тип поставки';
    return;
  }

  if (!isValidIsoDate(botMaxAllowedDate.value)) {
    notificationBotError.value = 'Укажите корректную дату в формате YYYY-MM-DD';
    return;
  }

  const selectedCompatibilityProduct = findCompatibilityProductById(botCompatibilityProductId.value);
  const hasCompatibilityProduct = Boolean(selectedCompatibilityProduct);
  const compatibilityQuantity = normalizePositiveInt(botCompatibilityQuantity.value, 1);

  if (botCompatibilityEnabled.value) {
    if (compatibilityProducts.value.length === 0) {
      notificationBotError.value = 'Для совместимости нужен хотя бы один товар с barcode';
      return;
    }

    if (!hasCompatibilityProduct) {
      notificationBotError.value = 'Выберите товар для проверки совместимости';
      return;
    }
  }

  const payload = {
    selected_warehouses: selectedBotWarehouses.value,
    selected_box_type_ids: selectedBotSupplyTypeIds.value,
    max_allowed_date: botMaxAllowedDate.value,
    compatibility_enabled: Boolean(botCompatibilityEnabled.value),
  };

  if (hasCompatibilityProduct) {
    payload.compatibility_item = {
      product_id: Number(selectedCompatibilityProduct.ProductID),
      product_name: String(selectedCompatibilityProduct.ProductName ?? '').trim(),
      barcode: getProductBarcode(selectedCompatibilityProduct),
      quantity: compatibilityQuantity,
    };
  }

  botWarehousesSaving.value = true;
  try {
    await api.get('/sanctum/csrf-cookie');
    const response = await api.put('/api/settings/notifications-bot', payload);

    const selected = normalizeWarehouseNames(response?.data?.selected_warehouses);
    if (selected.length > 0) {
      selectedBotWarehouses.value = selected;
    }

    const selectedBoxTypes = normalizeSupplyTypeIds(response?.data?.selected_box_type_ids);
    if (selectedBoxTypes.length > 0) {
      selectedBotSupplyTypeIds.value = selectedBoxTypes;
    }

    if (isValidIsoDate(response?.data?.max_allowed_date)) {
      botMaxAllowedDate.value = String(response.data.max_allowed_date);
    }

    applyCompatibilitySettings(response?.data);
  } catch (error) {
    notificationBotError.value = error?.response?.data?.message || 'Не удалось сохранить настройки бота';
  } finally {
    botWarehousesSaving.value = false;
  }
};

const openLimitsBotModal = async () => {
  showLimitsBotModal.value = true;
  if (products.value.length === 0) {
    await loadProducts();
  }
  await loadNotificationBotSettings({includeWarehouses: true});
  if (!botMaxAllowedDate.value) {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    botMaxAllowedDate.value = `${year}-${month}-${day}`;
  }
  handleCompatibilityToggle();
};

const closeLimitsBotModal = () => {
  showLimitsBotModal.value = false;
};

const handleAuthenticated = async () => {
  await loadProducts();
  await loadNotificationBotSettings();
};


const {
  authChecked,
  isAuthenticated,
  authLoading,
  authError,
  hasPasskey,
  showPasskeySetupCta,
  passkeySupported,
  passkeyLoading,
  passkeyMessage,
  passkeyError,
  checkAuth,
  login,
  loginWithPasskey,
  registerPasskey,
  logout
} = useAuth({onAuthenticated: handleAuthenticated});

const handleLogin = login;
const handlePasskeyLogin = loginWithPasskey;
const handleRegisterPasskey = registerPasskey;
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
  showSeasonalityReport.value = false;
  showFlowReport.value = false;
  showAvitoAnalytics.value = false;
  showFbsCabinet.value = false;
  showFeedbackReplies.value = false;
};

const toggleWarehouse = (productId, productName) => {
  selectedProductIdWarehouses.value = productId;
  selectedWarehouseTitle.value = productName;
  if (showCharts.value) {
    showCharts.value = false;
  }
  showAnalytics.value = false;
  showSeasonalityReport.value = false;
  showFlowReport.value = false;
  showAvitoAnalytics.value = false;
  showFbsCabinet.value = false;
  showFeedbackReplies.value = false;
};

const handleSalesClick = () => {
  showAnalytics.value = true;
  showCharts.value = false;
  showSeasonalityReport.value = false;
  showFlowReport.value = false;
  showAvitoAnalytics.value = false;
  showFbsCabinet.value = false;
  showFeedbackReplies.value = false;
};

const chartsDrawerRow = computed(() => {
  const product = selectedProduct.value;
  if (!product) return null;
  const productId = product.ProductID ?? null;
  const nmId = product.nmID ?? null;
  return {
    vendorCode: product.ProductName ?? product.vendorCode ?? '',
    nmID: nmId,
    productId,
    rowKey: productId ? `product:${productId}` : (nmId !== null ? `nmid:${nmId}` : '')
  };
});

const openProductAnalyticsDrawer = () => {
  if (!chartsDrawerRow.value) return;
  chartsDrawerDate.value = formatLocalDate(new Date());
  chartsDrawerOpen.value = true;
};

const handleSeasonalityClick = () => {
  showSeasonalityReport.value = true;
  showAnalytics.value = false;
  showCharts.value = false;
  showFlowReport.value = false;
  showAvitoAnalytics.value = false;
  showFbsCabinet.value = false;
  showFeedbackReplies.value = false;
};

const handleFlowClick = () => {
  showFlowReport.value = true;
  showAnalytics.value = false;
  showCharts.value = false;
  showSeasonalityReport.value = false;
  showAvitoAnalytics.value = false;
  showFbsCabinet.value = false;
  showFeedbackReplies.value = false;
};

const handleAvitoClick = () => {
  showAvitoAnalytics.value = true;
  showFlowReport.value = false;
  showAnalytics.value = false;
  showCharts.value = false;
  showSeasonalityReport.value = false;
  showFbsCabinet.value = false;
  showFeedbackReplies.value = false;
};

const handleFbsClick = () => {
  showFbsCabinet.value = true;
  showFlowReport.value = false;
  showAvitoAnalytics.value = false;
  showAnalytics.value = false;
  showCharts.value = false;
  showSeasonalityReport.value = false;
  showFeedbackReplies.value = false;
};

const handleFeedbackClick = () => {
  showFeedbackReplies.value = true;
  showFbsCabinet.value = false;
  showFlowReport.value = false;
  showAvitoAnalytics.value = false;
  showAnalytics.value = false;
  showCharts.value = false;
  showSeasonalityReport.value = false;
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

const setSeasonalityHorizon = (days) => {
  const nextValue = Math.max(0, Number(days) || 0);
  seasonalityHorizon.value = seasonalityHorizonOptions.includes(nextValue)
    ? nextValue
    : seasonalityHorizonOptions[0];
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
const savedViewSelection = loadViewSelection();
applyViewSelection(savedViewSelection);
ensureDefaultChartDateRange();
ensureDefaultSalesDateRange();

watch([selectedProductId, selectedTitle, chartStartDate, chartEndDate, aggregationMode, seasonalityHorizon], saveSelection);
watch([salesStartDate, salesEndDate], saveAnalyticsSelection);
watch([showCharts, showAnalytics, showSeasonalityReport, showFlowReport, showAvitoAnalytics, showFbsCabinet, showFeedbackReplies, selectedProductIdWarehouses, selectedWarehouseTitle], saveViewSelection);
</script>
