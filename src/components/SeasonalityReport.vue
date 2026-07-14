<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {ColorType, createChart, CrosshairMode, LineStyle, LineType} from 'lightweight-charts';
import api from '../api';

const CHART_YEAR = 2024;
const CHART_YEARS = [2024, 2025, 2026];
const TARGET_BAR_SPACING = 8;
const MIN_TIME_BAR_SPACING = 2;
const MIN_ZOOM_VISIBLE_POINTS = 4;
const MAX_ZOOM_VISIBLE_POINTS = 420;
const HORIZONTAL_WHEEL_SCROLL_SPEED = 3.5;
const VERTICAL_WHEEL_ZOOM_SPEED = 0.002;
const INITIAL_FORECAST_VISIBLE_RATIO = 0.28;
const CATEGORY_COLORS = [
  '#0169cc',
  '#d67528',
  '#34895d',
  '#8a63be',
  '#b44d61',
  '#637d92',
  '#8c7a35',
  '#2f8d93',
  '#925f43'
];
const ZERO_AXIS_COLOR = 'rgba(56, 64, 78, 0.42)';
const metricOptions = [
  {id: 'pws', label: 'PWS', fieldSuffix: 'Pws'},
  {id: 'revenue', label: 'Выручка', fieldSuffix: 'Revenue'},
  {id: 'sales', label: 'Продажи', fieldSuffix: 'Sales'}
];

const layerOptions = [
  {
    id: 'yearly',
    label: 'Годовой тренд',
    fieldPrefix: 'Yearly',
    lineWidth: 1,
    lineStyle: LineStyle.Dotted,
    colorAlpha: 0.74
  },
  {
    id: 'season',
    label: 'Сезонность',
    fieldPrefix: 'Season',
    lineWidth: 2,
    lineStyle: LineStyle.Solid,
    colorAlpha: 0.92
  },
  {
    id: 'holidays',
    label: 'Праздники',
    fieldPrefix: 'Holidays',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    colorAlpha: 0.66
  }
];

const REPORT_STORAGE_KEY = 'wb-front:seasonality-report:selection';

const getStorage = () => {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch (error) {
    return null;
  }
};

const normalizeStoredVisibility = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  return Object.entries(value).reduce((acc, [key, isVisible]) => {
    if (typeof key === 'string' && typeof isVisible === 'boolean') {
      acc[key] = isVisible;
    }
    return acc;
  }, {});
};

const loadReportSelection = () => {
  const storage = getStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(REPORT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
};

const savedReportSelection = loadReportSelection();
const resolveSavedMetric = (metricId) => (
  metricOptions.some(metric => metric.id === metricId) ? metricId : metricOptions[0].id
);
const resolveSavedLayer = (layerId) => (
  layerOptions.some(layer => layer.id === layerId) ? layerId : layerOptions[0].id
);

const loading = ref(false);
const errorMessage = ref('');
const seasonGroups = ref([]);
const activeMetric = ref(resolveSavedMetric(savedReportSelection?.activeMetric));
const activeLayer = ref(resolveSavedLayer(savedReportSelection?.activeLayer));
const visibleBySeriesId = ref(normalizeStoredVisibility(savedReportSelection?.visibleBySeriesId));
const aggregationMode = ref('1d');
const seriesDefinitions = ref([]);
const chartContainer = ref(null);
const stocksChartContainer = ref(null);
const chartShell = ref(null);
const stocksChartShell = ref(null);
const crosshairAxisState = ref({
  visible: false,
  left: 0,
  title: ''
});
const tooltipState = ref({
  visible: false,
  left: 0,
  top: 0,
  title: '',
  rows: []
});

let chartInstance = null;
let stocksChartInstance = null;
let resizeObserver = null;
let stocksResizeObserver = null;
let chartTimeRangeHandler = null;
let stocksTimeRangeHandler = null;
let chartWheelHandler = null;
let stocksWheelHandler = null;
let chartLogicalPointCount = 0;
let syncingTimeRange = false;
let syncingCrosshair = false;
let chartCrosshairAnchorSeries = null;
let chartCrosshairAnchorValues = new Map();
let stocksCrosshairAnchorSeries = null;
let stocksCrosshairAnchorValues = new Map();

const activeMetricLabel = computed(() => (
  metricOptions.find(metric => metric.id === activeMetric.value)?.label ?? ''
));

const hasReportData = computed(() => seasonGroups.value.length > 0);

const toNumberOrNull = (value) => {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
};

const normalizeMonthDayKey = (value) => {
  const normalized = String(value ?? '').trim();
  if (/^\d{2}-\d{2}$/.test(normalized)) return normalized;
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized.slice(5, 10);
  return '';
};

const toChartDate = (monthDay) => {
  const normalized = normalizeMonthDayKey(monthDay);
  return normalized ? `${CHART_YEAR}-${normalized}` : '';
};

const toChartDateForYear = (monthDay, year) => {
  const normalized = normalizeMonthDayKey(monthDay);
  return normalized ? `${year}-${normalized}` : '';
};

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

const formatDateLabel = (timeValue) => {
  const timeKey = toTimeKey(timeValue);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(timeKey)) return timeKey;
  return `${timeKey.slice(8, 10)}.${timeKey.slice(5, 7)}.${timeKey.slice(0, 4)}`;
};

const formatNumber = (value) => {
  if (!Number.isFinite(value)) return '—';
  return Number(value).toLocaleString('ru-RU', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2
  });
};

const toSnakeField = (layerId, metricId) => `${layerId}_${metricId}`;

const getPointValue = (point, layer, metric) => {
  const camelField = `${layer.fieldPrefix}${metric.fieldSuffix}`;
  const snakeField = toSnakeField(layer.id, metric.id);
  return toNumberOrNull(point?.[camelField] ?? point?.[snakeField]);
};

const formatCategoryLabel = (category) => {
  const label = String(category ?? '').trim();
  return label ? label.replace(/_/g, ' ') : 'Без категории';
};

const hexToRgba = (hex, alpha = 1) => {
  const normalized = String(hex).replace('#', '');
  const full = normalized.length === 3
    ? normalized.split('').map(char => `${char}${char}`).join('')
    : normalized;
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value)) return hex;
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
};

const normalizePoint = (row) => ({
  SeasonDate: String(row?.SeasonDate ?? row?.seasonDate ?? row?.season_date ?? ''),
  YearlyRevenue: toNumberOrNull(row?.YearlyRevenue ?? row?.yearlyRevenue ?? row?.yearly_revenue),
  YearlySales: toNumberOrNull(row?.YearlySales ?? row?.yearlySales ?? row?.yearly_sales),
  YearlyPws: toNumberOrNull(row?.YearlyPws ?? row?.yearlyPws ?? row?.yearly_pws),
  HolidaysRevenue: toNumberOrNull(row?.HolidaysRevenue ?? row?.holidaysRevenue ?? row?.holidays_revenue),
  HolidaysSales: toNumberOrNull(row?.HolidaysSales ?? row?.holidaysSales ?? row?.holidays_sales),
  HolidaysPws: toNumberOrNull(row?.HolidaysPws ?? row?.holidaysPws ?? row?.holidays_pws),
  HolidayName: row?.HolidayName ?? row?.holidayName ?? row?.holiday_name ?? '',
  SeasonRevenue: toNumberOrNull(row?.SeasonRevenue ?? row?.seasonRevenue ?? row?.season_revenue),
  SeasonSales: toNumberOrNull(row?.SeasonSales ?? row?.seasonSales ?? row?.season_sales),
  SeasonPws: toNumberOrNull(row?.SeasonPws ?? row?.seasonPws ?? row?.season_pws)
});

const normalizeReportPayload = (payload) => {
  const rows = Array.isArray(payload) ? payload : [];
  if (rows.length === 0) return [];

  const groupedRows = new Map();
  rows.forEach(item => {
    const category = String(item?.Category ?? item?.category ?? '').trim();
    const points = Array.isArray(item?.Points ?? item?.points)
      ? (item.Points ?? item.points)
      : [item];

    const targetCategory = category || 'Без категории';
    if (!groupedRows.has(targetCategory)) {
      groupedRows.set(targetCategory, []);
    }

    points.forEach(point => {
      const normalized = normalizePoint(point);
      if (normalizeMonthDayKey(normalized.SeasonDate)) {
        groupedRows.get(targetCategory).push(normalized);
      }
    });
  });

  return Array.from(groupedRows.entries())
    .map(([category, points]) => ({
      category,
      label: formatCategoryLabel(category),
      points: points.sort((a, b) => normalizeMonthDayKey(a.SeasonDate).localeCompare(normalizeMonthDayKey(b.SeasonDate)))
    }))
    .filter(group => group.points.length > 0);
};

const createChartOptions = (container, {hideTimeLabels = false} = {}) => ({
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
  rightPriceScale: {visible: true},
  leftPriceScale: {
    visible: true,
    borderVisible: false,
    minimumWidth: 52,
    scaleMargins: {top: 0.08, bottom: 0.08}
  },
  timeScale: {
    visible: !hideTimeLabels,
    borderVisible: false,
    timeVisible: false,
    secondsVisible: false,
    barSpacing: TARGET_BAR_SPACING,
    minBarSpacing: MIN_TIME_BAR_SPACING,
    lockVisibleTimeRangeOnResize: true,
    fixLeftEdge: true,
    fixRightEdge: true,
    rightBarStaysOnScroll: true,
    tickMarkFormatter: hideTimeLabels ? () => '' : formatDateLabel
  },
  handleScroll: {
    mouseWheel: false,
    pressedMouseMove: true,
    horzTouchDrag: true,
    vertTouchDrag: false
  },
  handleScale: {
    mouseWheel: false,
    pinch: false,
    axisPressedMouseMove: {
      time: true,
      price: false
    },
    axisDoubleClickReset: false
  },
  crosshair: {
    mode: CrosshairMode.Normal,
    vertLine: {
      color: 'rgba(1, 105, 204, 0.25)',
      width: 1,
      style: LineStyle.Solid,
      labelVisible: false
    },
    horzLine: {
      visible: false,
      labelVisible: false
    }
  }
});

const destroyChart = () => {
  if (chartInstance && chartTimeRangeHandler) {
    chartInstance.timeScale().unsubscribeVisibleLogicalRangeChange(chartTimeRangeHandler);
    chartTimeRangeHandler = null;
  }
  if (stocksChartInstance && stocksTimeRangeHandler) {
    stocksChartInstance.timeScale().unsubscribeVisibleLogicalRangeChange(stocksTimeRangeHandler);
    stocksTimeRangeHandler = null;
  }
  if (chartContainer.value && chartWheelHandler) {
    chartContainer.value.removeEventListener('wheel', chartWheelHandler, true);
    chartWheelHandler = null;
  }
  if (stocksChartContainer.value && stocksWheelHandler) {
    stocksChartContainer.value.removeEventListener('wheel', stocksWheelHandler, true);
    stocksWheelHandler = null;
  }
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (stocksResizeObserver) {
    stocksResizeObserver.disconnect();
    stocksResizeObserver = null;
  }
  if (chartInstance) {
    chartInstance.remove();
    chartInstance = null;
  }
  if (stocksChartInstance) {
    stocksChartInstance.remove();
    stocksChartInstance = null;
  }
  syncingTimeRange = false;
  syncingCrosshair = false;
  chartCrosshairAnchorSeries = null;
  chartCrosshairAnchorValues = new Map();
  stocksCrosshairAnchorSeries = null;
  stocksCrosshairAnchorValues = new Map();
  chartLogicalPointCount = 0;
  seriesDefinitions.value = [];
  crosshairAxisState.value.visible = false;
  tooltipState.value.visible = false;
};

const setupTimeScaleSync = () => {
  if (!chartInstance || !stocksChartInstance) return;

  const applySyncedRange = (sourceChart, targetChart, range) => {
    const nextRange = clampLogicalRange(range);
    if (!nextRange) return;

    syncingTimeRange = true;
    sourceChart.timeScale().setVisibleLogicalRange(nextRange);
    targetChart.timeScale().setVisibleLogicalRange(nextRange);
    syncingTimeRange = false;
  };

  chartTimeRangeHandler = (range) => {
    if (syncingTimeRange || !range) return;
    applySyncedRange(chartInstance, stocksChartInstance, range);
  };
  stocksTimeRangeHandler = (range) => {
    if (syncingTimeRange || !range) return;
    applySyncedRange(stocksChartInstance, chartInstance, range);
  };

  chartInstance.timeScale().subscribeVisibleLogicalRangeChange(chartTimeRangeHandler);
  stocksChartInstance.timeScale().subscribeVisibleLogicalRangeChange(stocksTimeRangeHandler);
};

const normalizeWheelDelta = (event, axis = 'x') => {
  const unit = event.deltaMode === 1
    ? 16
    : event.deltaMode === 2
      ? Math.max(chartContainer.value?.clientWidth ?? 0, 1)
      : 1;
  return (axis === 'y' ? event.deltaY : event.deltaX) * unit;
};

const getMaxZoomVisiblePoints = () => {
  const containerWidth = Math.min(
    chartContainer.value?.clientWidth || Number.POSITIVE_INFINITY,
    stocksChartContainer.value?.clientWidth || Number.POSITIVE_INFINITY
  );
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return MAX_ZOOM_VISIBLE_POINTS;
  }

  const priceScaleReserve = 120;
  const plotWidth = Math.max(containerWidth - priceScaleReserve, MIN_TIME_BAR_SPACING);
  const widthLimitedPoints = Math.floor(plotWidth / MIN_TIME_BAR_SPACING);
  return Math.max(
    MIN_ZOOM_VISIBLE_POINTS,
    Math.min(MAX_ZOOM_VISIBLE_POINTS, widthLimitedPoints)
  );
};

const clampLogicalRange = (range) => {
  if (!range || chartLogicalPointCount <= 0) return null;

  const maxTo = chartLogicalPointCount - 1;
  if (maxTo <= 0) {
    return {from: 0, to: 0};
  }

  let from = range.from;
  let to = range.to;
  let span = to - from;
  if (!Number.isFinite(from) || !Number.isFinite(to) || span <= 0) {
    return {from: 0, to: Math.min(maxTo, MIN_ZOOM_VISIBLE_POINTS - 1)};
  }

  const minSpan = Math.min(maxTo, MIN_ZOOM_VISIBLE_POINTS - 1);
  if (span < minSpan) {
    const center = (from + to) / 2;
    from = center - minSpan / 2;
    to = center + minSpan / 2;
    span = minSpan;
  }

  const maxSpan = Math.min(maxTo, getMaxZoomVisiblePoints() - 1);
  if (span > maxSpan) {
    const center = (from + to) / 2;
    from = center - maxSpan / 2;
    to = center + maxSpan / 2;
    span = maxSpan;
  }

  if (from < 0) {
    to -= from;
    from = 0;
  }
  if (to > maxTo) {
    from -= to - maxTo;
    to = maxTo;
  }

  return {
    from: Math.max(0, from),
    to: Math.min(maxTo, to)
  };
};

const setSyncedLogicalRange = (range) => {
  const nextRange = clampLogicalRange(range);
  if (!nextRange || !chartInstance) return;

  syncingTimeRange = true;
  chartInstance.timeScale().setVisibleLogicalRange(nextRange);
  stocksChartInstance?.timeScale().setVisibleLogicalRange(nextRange);
  syncingTimeRange = false;
};

const panChartHorizontally = (sourceChart, deltaX) => {
  if (!sourceChart || !Number.isFinite(deltaX)) return;

  const range = sourceChart.timeScale().getVisibleLogicalRange();
  if (!range) return;

  const shift = (deltaX / TARGET_BAR_SPACING) * HORIZONTAL_WHEEL_SCROLL_SPEED;
  if (!Number.isFinite(shift) || Math.abs(shift) < 0.01) return;

  setSyncedLogicalRange({
    from: range.from + shift,
    to: range.to + shift
  });
};

const zoomChartHorizontally = (sourceChart, event, deltaY) => {
  if (!sourceChart || !Number.isFinite(deltaY)) return;

  const range = sourceChart.timeScale().getVisibleLogicalRange();
  if (!range) return;

  const span = range.to - range.from;
  if (!Number.isFinite(span) || span <= 0) return;

  const rect = event.currentTarget?.getBoundingClientRect?.();
  const cursorX = rect ? event.clientX - rect.left : null;
  const cursorLogical = Number.isFinite(cursorX)
    ? sourceChart.timeScale().coordinateToLogical(cursorX)
    : null;
  const anchor = Number.isFinite(cursorLogical)
    ? cursorLogical
    : (range.from + range.to) / 2;
  const anchorRatio = Math.min(Math.max((anchor - range.from) / span, 0), 1);
  const zoomFactor = Math.min(Math.max(Math.exp(deltaY * VERTICAL_WHEEL_ZOOM_SPEED), 0.75), 1.35);
  const nextSpan = span * zoomFactor;
  setSyncedLogicalRange({
    from: anchor - nextSpan * anchorRatio,
    to: anchor + nextSpan * (1 - anchorRatio)
  });
};

const createWheelHandler = (sourceChartGetter) => (event) => {
  const isHorizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();

  const sourceChart = sourceChartGetter();
  if (isHorizontal) {
    panChartHorizontally(sourceChart, normalizeWheelDelta(event, 'x'));
  } else {
    zoomChartHorizontally(sourceChart, event, normalizeWheelDelta(event, 'y'));
  }
};

const setupHorizontalWheelScroll = () => {
  if (chartContainer.value && !chartWheelHandler) {
    chartWheelHandler = createWheelHandler(() => chartInstance);
    chartContainer.value.addEventListener('wheel', chartWheelHandler, {passive: false, capture: true});
  }
  if (stocksChartContainer.value && !stocksWheelHandler) {
    stocksWheelHandler = createWheelHandler(() => stocksChartInstance ?? chartInstance);
    stocksChartContainer.value.addEventListener('wheel', stocksWheelHandler, {passive: false, capture: true});
  }
};

const syncPriceScaleWidths = () => {
  if (!chartInstance || !stocksChartInstance) return;
  const targetLeftWidth = Math.max(
    chartInstance.priceScale('left').width(),
    stocksChartInstance.priceScale('left').width(),
    52
  );
  const targetRightWidth = Math.max(
    chartInstance.priceScale('right').width(),
    stocksChartInstance.priceScale('right').width(),
    1
  );

  chartInstance.applyOptions({
    leftPriceScale: {minimumWidth: targetLeftWidth},
    rightPriceScale: {minimumWidth: targetRightWidth}
  });
  stocksChartInstance.applyOptions({
    leftPriceScale: {minimumWidth: targetLeftWidth},
    rightPriceScale: {minimumWidth: targetRightWidth}
  });
};

const resolveAxisLabelLeft = (timeValue) => {
  const container = stocksChartContainer.value ?? chartContainer.value;
  const shell = stocksChartShell.value ?? chartShell.value;
  const chart = stocksChartInstance ?? chartInstance;
  if (!chart || !container || !shell) return null;

  const coordinate = chart.timeScale().timeToCoordinate(timeValue);
  if (!Number.isFinite(coordinate)) return null;

  const chartRect = container.getBoundingClientRect();
  const shellRect = shell.getBoundingClientRect();
  return coordinate + chartRect.left - shellRect.left;
};

const buildSeriesDefinitions = () => {
  const metric = metricOptions.find(item => item.id === activeMetric.value) ?? metricOptions[0];
  const selectedLayer = layerOptions.find(layer => layer.id === activeLayer.value) ?? layerOptions[0];

  return seasonGroups.value.flatMap((group, categoryIndex) => {
    const baseColor = CATEGORY_COLORS[categoryIndex % CATEGORY_COLORS.length];
    return [selectedLayer]
      .map(layer => {
        const data = [];
        for (const year of CHART_YEARS) {
          const yearData = group.points
            .map(point => {
              const time = toChartDateForYear(point.SeasonDate, year);
              return time ? {time, value: getPointValue(point, layer, metric)} : null;
            })
            .filter(point => point && Number.isFinite(point.value));
          data.push(...yearData);
        }

        const aggregated = aggregatePoints(data);
        if (aggregated.length === 0) return null;

        const id = `${group.category}:${layer.id}:${metric.id}`;
        return {
          id,
          label: `${group.label} | ${layer.label}`,
          color: hexToRgba(baseColor, layer.colorAlpha),
          topFillColor1: hexToRgba(baseColor, 0.2),
          topFillColor2: hexToRgba(baseColor, 0.03),
          bottomColor: hexToRgba(baseColor, 0.62),
          lineWidth: layer.lineWidth,
          lineStyle: layer.lineStyle,
          lineType: layer.id === 'season' ? LineType.Curved : LineType.Simple,
          rawData: data,
          data: aggregated,
          visible: Object.prototype.hasOwnProperty.call(visibleBySeriesId.value, id)
            ? visibleBySeriesId.value[id]
            : true,
          series: null
        };
      })
      .filter(Boolean);
  });
};

const getChartTimeline = (definitions) => (
  Array.from(new Set(
    definitions.flatMap(item => (
      Array.isArray(item.data)
        ? item.data.map(point => point?.time).filter(time => /^\d{4}-\d{2}-\d{2}$/.test(time))
        : []
    ))
  )).sort((a, b) => a.localeCompare(b))
);

const findTimelineIndexAtOrBefore = (timeline, time) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(time)) return -1;

  let result = -1;
  for (let index = 0; index < timeline.length; index += 1) {
    if (timeline[index] > time) break;
    result = index;
  }
  return result;
};

const getLatestDataTime = (dataSets) => (
  dataSets
    .flatMap(data => (Array.isArray(data) ? data : []))
    .map(point => point?.time)
    .filter(time => /^\d{4}-\d{2}-\d{2}$/.test(time))
    .sort((a, b) => b.localeCompare(a))[0] ?? ''
);

const getInitialLogicalRange = (totalPoints, anchorIndex = totalPoints - 1) => {
  if (!Number.isFinite(totalPoints) || totalPoints <= 0) return null;

  const visiblePoints = Math.min(totalPoints, getMaxZoomVisiblePoints());
  const normalizedAnchorIndex = Math.min(Math.max(anchorIndex, 0), totalPoints - 1);
  const forecastPadding = normalizedAnchorIndex < totalPoints - 1
    ? Math.ceil(visiblePoints * INITIAL_FORECAST_VISIBLE_RATIO)
    : 0;
  const to = Math.min(normalizedAnchorIndex + forecastPadding, totalPoints - 1);
  const from = Math.max(0, to - visiblePoints + 1);

  return {from, to};
};

const buildValueMap = (data) => new Map(
  (Array.isArray(data) ? data : [])
    .filter(point => /^\d{4}-\d{2}-\d{2}$/.test(point?.time) && Number.isFinite(point?.value))
    .map(point => [point.time, point.value])
);

const createFixedAutoscaleInfoProvider = (
  dataSets,
  {
    includeZero = false,
    precision = 2,
    paddingRatio = 0.05,
    topPaddingRatio = paddingRatio,
    bottomPaddingRatio = paddingRatio
  } = {}
) => {
  const values = dataSets
    .flatMap(data => (Array.isArray(data) ? data : []))
    .map(point => Number(point?.value))
    .filter(Number.isFinite);

  if (values.length === 0) return undefined;

  let minValue = Math.min(...values);
  let maxValue = Math.max(...values);
  if (includeZero) {
    minValue = Math.min(minValue, 0);
    maxValue = Math.max(maxValue, 0);
  }

  const span = maxValue - minValue;
  const fallbackPadding = Math.max(Math.abs(maxValue) * paddingRatio, precision);
  const topPadding = span > 0
    ? span * topPaddingRatio
    : fallbackPadding;
  const bottomPadding = span > 0
    ? span * bottomPaddingRatio
    : fallbackPadding;

  const priceRange = {
    minValue: minValue - bottomPadding,
    maxValue: maxValue + topPadding
  };

  return () => ({
    priceRange
  });
};

const createVisibleWindowAutoscaleInfoProvider = (data, timeline, {includeZero = false, precision = 1} = {}) => {
  const valuesByTime = buildValueMap(data);
  const fallbackValues = Array.from(valuesByTime.values()).filter(Number.isFinite);
  if (fallbackValues.length === 0) return undefined;

  return () => {
    const range = chartInstance?.timeScale().getVisibleLogicalRange?.();
    const from = range ? Math.max(0, Math.floor(range.from)) : 0;
    const to = range ? Math.min(timeline.length - 1, Math.ceil(range.to)) : timeline.length - 1;
    const visibleValues = timeline
      .slice(from, to + 1)
      .map(time => valuesByTime.get(time))
      .filter(Number.isFinite);
    const values = visibleValues.length ? visibleValues : fallbackValues;

    let minValue = Math.min(...values);
    let maxValue = Math.max(...values);
    if (includeZero) {
      minValue = Math.min(minValue, 0);
      maxValue = Math.max(maxValue, 0);
    }
    if (minValue === maxValue) {
      maxValue += precision;
    }

    return {
      priceRange: {
        minValue,
        maxValue
      }
    };
  };
};

const getNearestAnchorValue = (valuesByTime, timeKey) => {
  const directValue = valuesByTime.get(timeKey);
  if (Number.isFinite(directValue)) return directValue;

  for (const value of valuesByTime.values()) {
    if (Number.isFinite(value)) return value;
  }
  return 0;
};

const clearSyncedCrosshair = (source) => {
  if (syncingCrosshair) return;
  syncingCrosshair = true;
  if (source !== 'chart') {
    chartInstance?.clearCrosshairPosition?.();
  }
  if (source !== 'stocks') {
    stocksChartInstance?.clearCrosshairPosition?.();
  }
  syncingCrosshair = false;
};

const syncCrosshair = (source, timeValue) => {
  if (syncingCrosshair) return;

  const timeKey = toTimeKey(timeValue);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(timeKey)) return;

  syncingCrosshair = true;
  if (source !== 'chart' && chartInstance && chartCrosshairAnchorSeries) {
    chartInstance.setCrosshairPosition(
      getNearestAnchorValue(chartCrosshairAnchorValues, timeKey),
      timeKey,
      chartCrosshairAnchorSeries
    );
  }
  if (source !== 'stocks' && stocksChartInstance && stocksCrosshairAnchorSeries) {
    stocksChartInstance.setCrosshairPosition(
      getNearestAnchorValue(stocksCrosshairAnchorValues, timeKey),
      timeKey,
      stocksCrosshairAnchorSeries
    );
  }
  syncingCrosshair = false;
};

const updateTooltipPosition = (point) => {
  const shell = chartShell.value;
  const container = chartContainer.value;
  if (!shell || !container || !point) return {left: 0, top: 0};

  const shellRect = shell.getBoundingClientRect();
  const chartRect = container.getBoundingClientRect();
  const offset = 12;
  const tooltipWidth = 240;
  const tooltipHeight = 180;

  let left = point.x + chartRect.left - shellRect.left + offset;
  let top = point.y + chartRect.top - shellRect.top + offset;

  if (left + tooltipWidth > shell.clientWidth) {
    left = point.x + chartRect.left - shellRect.left - tooltipWidth - offset;
  }
  if (top + tooltipHeight > shell.clientHeight) {
    top = point.y + chartRect.top - shellRect.top - tooltipHeight - offset;
  }

  return {
    left: Math.max(0, left),
    top: Math.max(0, top)
  };
};

const handleCrosshairMove = (param) => {
  if (syncingCrosshair) return;

  const container = chartContainer.value;
  if (!container || !param?.time || !param?.point) {
    crosshairAxisState.value.visible = false;
    tooltipState.value.visible = false;
    clearSyncedCrosshair('chart');
    return;
  }

  if (
    param.point.x < 0 ||
    param.point.y < 0 ||
    param.point.x > container.clientWidth ||
    param.point.y > container.clientHeight
  ) {
    crosshairAxisState.value.visible = false;
    tooltipState.value.visible = false;
    clearSyncedCrosshair('chart');
    return;
  }

  syncCrosshair('chart', param.time);

  const axisLeft = resolveAxisLabelLeft(param.time);
  crosshairAxisState.value = {
    visible: axisLeft !== null,
    left: axisLeft ?? 0,
    title: formatDateLabel(param.time)
  };

  const rows = seriesDefinitions.value
    .filter(item => item.visible && item.series)
    .map(item => {
      const seriesData = param.seriesData?.get(item.series);
      const value = toNumberOrNull(seriesData?.value ?? seriesData?.close);
      if (value === null) return null;
      return {
        id: item.id,
        label: item.label,
        color: item.color,
        value: formatNumber(value)
      };
    })
    .filter(Boolean);

  if (rows.length === 0) {
    tooltipState.value.visible = false;
    return;
  }

  const position = updateTooltipPosition(param.point);
  tooltipState.value = {
    visible: true,
    left: position.left,
    top: position.top,
    title: formatDateLabel(param.time),
    rows
  };
};

const handleStocksCrosshairMove = (param) => {
  if (syncingCrosshair) return;

  const container = stocksChartContainer.value;
  if (!container || !param?.time || !param?.point) {
    clearSyncedCrosshair('stocks');
    return;
  }

  if (
    param.point.x < 0 ||
    param.point.y < 0 ||
    param.point.x > container.clientWidth ||
    param.point.y > container.clientHeight
  ) {
    clearSyncedCrosshair('stocks');
    return;
  }

  syncCrosshair('stocks', param.time);
};

const renderChart = async () => {
  await nextTick();
  const container = chartContainer.value;
  const stocksContainer = stocksChartContainer.value;
  if (!container || !hasReportData.value) {
    destroyChart();
    return;
  }

  destroyChart();

  chartInstance = createChart(container, createChartOptions(container, {hideTimeLabels: true}));
  resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry || !chartInstance) return;
    const width = Math.floor(entry.contentRect.width);
    const height = Math.floor(entry.contentRect.height);
    if (width > 0 && height > 0) {
      chartInstance.resize(width, height);
    }
  });
  resizeObserver.observe(container);

  const definitions = buildSeriesDefinitions();
  const seasonalityAutoscaleInfoProvider = createFixedAutoscaleInfoProvider(
    definitions.map(item => item.data),
    {includeZero: true}
  );
  definitions.forEach((item, index) => {
    const series = chartInstance.addBaselineSeries({
      baseValue: {
        type: 'price',
        price: 0
      },
      topLineColor: item.color,
      bottomLineColor: item.bottomColor,
      topFillColor1: item.topFillColor1,
      topFillColor2: item.topFillColor2,
      bottomFillColor1: 'rgba(0, 0, 0, 0)',
      bottomFillColor2: 'rgba(0, 0, 0, 0)',
      lineWidth: item.lineWidth,
      lineStyle: item.lineStyle,
      lineType: item.lineType,
      priceScaleId: 'left',
      priceFormat: {type: 'price', precision: 2, minMove: 0.01},
      lastValueVisible: false,
      priceLineVisible: false,
      autoscaleInfoProvider: seasonalityAutoscaleInfoProvider
    });
    if (index === 0) {
      series.createPriceLine({
        price: 0,
        color: ZERO_AXIS_COLOR,
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: '0'
      });
    }
    series.setData(item.data);
    series.applyOptions({visible: item.visible});
    item.series = series;
    if (!chartCrosshairAnchorSeries) {
      chartCrosshairAnchorSeries = series;
      chartCrosshairAnchorValues = buildValueMap(item.data);
    }
  });

  const revenueDef = buildRevenueSeriesDef();
  const chartTimeline = getChartTimeline(revenueDef ? [...definitions, revenueDef] : definitions);
  if (revenueDef) {
    const revenueAutoscaleInfoProvider = createVisibleWindowAutoscaleInfoProvider(
      revenueDef.data,
      chartTimeline,
      {includeZero: true, precision: 1}
    );
    const rs = chartInstance.addLineSeries({
      color: '#8a63be',
      lineWidth: 2,
      priceScaleId: 'right',
      lastValueVisible: true,
      priceLineVisible: false,
      autoscaleInfoProvider: revenueAutoscaleInfoProvider
    });
    rs.setData(revenueDef.data);
    definitions.push({
      id: 'actual-revenue',
      label: 'Факт. выручка',
      color: '#8a63be',
      data: revenueDef.data,
      visible: true,
      series: rs
    });
  }

  seriesDefinitions.value = definitions;
  chartInstance.subscribeCrosshairMove(handleCrosshairMove);

  const totalStocksDef = buildTotalStocksSeriesDef(chartTimeline);
  if (stocksContainer && totalStocksDef) {
    stocksChartInstance = createChart(stocksContainer, {
      ...createChartOptions(stocksContainer),
      rightPriceScale: {
        visible: true,
        borderVisible: false
      },
      timeScale: {
        borderVisible: false,
        timeVisible: false,
        secondsVisible: false,
        barSpacing: TARGET_BAR_SPACING,
        minBarSpacing: MIN_TIME_BAR_SPACING,
        lockVisibleTimeRangeOnResize: true,
        fixLeftEdge: true,
        fixRightEdge: false,
        rightBarStaysOnScroll: true,
        tickMarkFormatter: formatDateLabel
      },
      grid: {
        vertLines: {visible: false},
        horzLines: {visible: false}
      }
    });
    stocksResizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !stocksChartInstance) return;
      const width = Math.floor(entry.contentRect.width);
      const height = Math.floor(entry.contentRect.height);
      if (width > 0 && height > 0) {
        stocksChartInstance.resize(width, height);
        requestAnimationFrame(syncPriceScaleWidths);
      }
    });
    stocksResizeObserver.observe(stocksContainer);

    const stockAutoscaleInfoProvider = createFixedAutoscaleInfoProvider(
      [totalStocksDef.actualData],
      {includeZero: true, precision: 1}
    );
    const stockTimelineAnchorSeries = stocksChartInstance.addLineSeries({
      color: 'rgba(0, 0, 0, 0)',
      lineWidth: 1,
      priceScaleId: 'left',
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: stockAutoscaleInfoProvider
    });
    stockTimelineAnchorSeries.setData(chartTimeline.map(time => ({time, value: 0})));

    const stockSeries = stocksChartInstance.addHistogramSeries({
      color: '#2f8d93',
      priceScaleId: 'left',
      base: 0,
      lastValueVisible: true,
      priceLineVisible: false,
      priceFormat: {type: 'price', precision: 0, minMove: 1},
      autoscaleInfoProvider: stockAutoscaleInfoProvider
    });
    stockSeries.setData(totalStocksDef.data);
    stocksCrosshairAnchorSeries = stockSeries;
    stocksCrosshairAnchorValues = buildValueMap(totalStocksDef.data);
    stocksChartInstance.subscribeCrosshairMove(handleStocksCrosshairMove);
  }

  const latestFactTime = getLatestDataTime([
    revenueDef?.data,
    totalStocksDef?.actualData
  ]);
  const factAnchorIndex = findTimelineIndexAtOrBefore(chartTimeline, latestFactTime);
  const initialRange = getInitialLogicalRange(
    chartTimeline.length,
    factAnchorIndex >= 0 ? factAnchorIndex : undefined
  );
  chartLogicalPointCount = chartTimeline.length;
  if (initialRange) {
    chartInstance.timeScale().setVisibleLogicalRange(initialRange);
  }
  if (stocksChartInstance) {
    if (initialRange) {
      stocksChartInstance.timeScale().setVisibleLogicalRange(initialRange);
    }
    setupTimeScaleSync();
  }
  setupHorizontalWheelScroll();
  requestAnimationFrame(syncPriceScaleWidths);
};

const loadReport = async () => {
  loading.value = true;
  errorMessage.value = '';
  try {
    const response = await api.get('/api/seasons/report');
    seasonGroups.value = normalizeReportPayload(response?.data);
  } catch (error) {
    console.error('Ошибка при получении отчета сезонности:', error);
    errorMessage.value = 'Не удалось загрузить сезонность';
    seasonGroups.value = [];
  } finally {
    loading.value = false;
    await renderChart();
  }
};

const saveReportSelection = () => {
  const storage = getStorage();
  if (!storage) return;

  try {
    storage.setItem(REPORT_STORAGE_KEY, JSON.stringify({
      version: 1,
      activeMetric: activeMetric.value,
      activeLayer: activeLayer.value,
      visibleBySeriesId: visibleBySeriesId.value
    }));
  } catch (error) {
    // noop
  }
};

const setMetric = (metricId) => {
  activeMetric.value = metricId;
};

const setLayer = (layerId) => {
  activeLayer.value = layerOptions.some(layer => layer.id === layerId)
    ? layerId
    : layerOptions[0].id;
};

const setAggregation = (mode) => {
  const nextMode = ['1d', '3d', '7d'].includes(mode) ? mode : '1d';
  if (aggregationMode.value === nextMode) return;
  aggregationMode.value = nextMode;
  renderChart();
};

const getAggregationDays = () => {
  if (aggregationMode.value === '3d') return 3;
  if (aggregationMode.value === '7d') return 7;
  return 1;
};

const aggregatePoints = (points) => {
  const groupDays = getAggregationDays();
  if (groupDays === 1) return points;

  if (points.length === 0) return [];

  const sortedPoints = [...points].sort((a, b) => a.time.localeCompare(b.time));
  const groupedMap = new Map();

  sortedPoints.forEach(point => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(point.time) || !Number.isFinite(point.value)) return;

    const year = Number(point.time.slice(0, 4));
    const month = Number(point.time.slice(5, 7));
    const day = Number(point.time.slice(8, 10));
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return;
    }

    const yearStart = new Date(year, 0, 1);
    const dayOfYear = Math.floor((date - yearStart) / (24 * 60 * 60 * 1000));
    const groupIndex = Math.floor(dayOfYear / groupDays);
    const groupStart = new Date(year, 0, 1 + groupIndex * groupDays);
    const groupTime = [
      groupStart.getFullYear(),
      String(groupStart.getMonth() + 1).padStart(2, '0'),
      String(groupStart.getDate()).padStart(2, '0')
    ].join('-');

    const current = groupedMap.get(groupTime) ?? {time: groupTime, sum: 0, count: 0};
    current.sum += point.value;
    current.count += 1;
    groupedMap.set(groupTime, current);
  });

  return Array.from(groupedMap.values())
    .map(group => ({
      time: group.time,
      value: Math.round((group.sum / group.count) * 100) / 100
    }))
    .sort((a, b) => a.time.localeCompare(b.time));
};

const aggregateRevenuePoints = (points) => {
  const groupDays = getAggregationDays();
  if (groupDays === 1) return points;

  if (points.length === 0) return [];

  const sortedPoints = [...points].sort((a, b) => a.time.localeCompare(b.time));
  const groupedMap = new Map();

  sortedPoints.forEach(point => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(point.time) || !Number.isFinite(point.value)) return;

    const year = Number(point.time.slice(0, 4));
    const month = Number(point.time.slice(5, 7));
    const day = Number(point.time.slice(8, 10));
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return;
    }

    const yearStart = new Date(year, 0, 1);
    const dayOfYear = Math.floor((date - yearStart) / (24 * 60 * 60 * 1000));
    const groupIndex = Math.floor(dayOfYear / groupDays);
    const groupStart = new Date(year, 0, 1 + groupIndex * groupDays);
    const groupTime = [
      groupStart.getFullYear(),
      String(groupStart.getMonth() + 1).padStart(2, '0'),
      String(groupStart.getDate()).padStart(2, '0')
    ].join('-');

    const current = groupedMap.get(groupTime) ?? {time: groupTime, value: 0};
    current.value += point.value;
    groupedMap.set(groupTime, current);
  });

  return Array.from(groupedMap.values())
    .map(group => ({
      time: group.time,
      value: Math.round(group.value * 100) / 100
    }))
    .sort((a, b) => a.time.localeCompare(b.time));
};

const toggleSeries = (item) => {
  const nextVisible = !item.visible;
  visibleBySeriesId.value = {
    ...visibleBySeriesId.value,
    [item.id]: nextVisible
  };
  item.visible = nextVisible;
  if (item.series) {
    item.series.applyOptions({visible: nextVisible});
  }
};

onMounted(async () => {
  await loadReport();
  await loadRevenueData();
  await loadTotalStocksData();
  await renderChart();
  await nextTick();
});

onBeforeUnmount(() => {
  destroyChart();
});

// ------ Фактическая выручка (Flow) ------

const revenueData = ref([]);
const totalStocksData = ref([]);

const loadRevenueData = async () => {
  try {
    const end = new Date().toISOString().slice(0, 10);
    const response = await api.get('/api/analytics/sales-chart', {
      params: {startDate: '2024-01-01', endDate: end}
    });
    revenueData.value = Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    console.error('Seasonality revenue error:', error);
  }
};

const loadTotalStocksData = async () => {
  try {
    const end = new Date().toISOString().slice(0, 10);
    const response = await api.get('/api/inventory', {
      params: {
        ProductID: 'all',
        WarehouseID: 'all',
        startDate: '2024-01-01',
        endDate: end
      }
    });
    totalStocksData.value = Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    console.error('Seasonality total stocks error:', error);
    totalStocksData.value = [];
  }
};

const buildRevenueSeriesDef = () => {
  if (revenueData.value.length === 0) return null;

  const rawData = revenueData.value
    .map(item => ({
      time: item.FlowDate,
      value: Number(item.RealSalesVolume) || 0
    }))
    .filter(point => Number.isFinite(point.value) && point.value > 0)
    .sort((a, b) => a.time.localeCompare(b.time));

  if (rawData.length === 0) return null;

  return {
    id: 'actual-revenue',
    label: 'Факт. выручка',
    rawData,
    data: aggregateRevenuePoints(rawData)
  };
};

const buildTotalStocksSeriesDef = (anchorTimeline = []) => {
  if (totalStocksData.value.length === 0) return null;

  const rawData = totalStocksData.value
    .map(item => ({
      time: String(item.InventoryDate ?? item.inventoryDate ?? item.date ?? ''),
      value: Number(item.Quantity ?? item.quantity)
    }))
    .filter(point => /^\d{4}-\d{2}-\d{2}$/.test(point.time) && Number.isFinite(point.value))
    .sort((a, b) => a.time.localeCompare(b.time));

  if (rawData.length === 0) return null;

  const aggregatedData = aggregatePoints(rawData);
  const valuesByTime = new Map(aggregatedData.map(point => [point.time, point.value]));

  return {
    id: 'total-stocks',
    label: 'Остатки все товары',
    rawData,
    actualData: aggregatedData,
    data: anchorTimeline.length
      ? anchorTimeline.map(time => (
        valuesByTime.has(time)
          ? {time, value: valuesByTime.get(time)}
          : {time}
      ))
      : aggregatedData
  };
};

watch([activeMetric, activeLayer], () => {
  renderChart();
});

watch([activeMetric, activeLayer, visibleBySeriesId], saveReportSelection, {deep: true});
</script>

<template>
  <section class="seasonality-report">
    <div class="seasonality-report-head">
      <h2 class="title-charts-container">
        Сезонность
        <span>{{ activeMetricLabel }}</span>
      </h2>
      <div class="controls-row seasonality-report-controls">
        <div class="seasonality-report-control-group">
          <button
            v-for="metric in metricOptions"
            :key="metric.id"
            :class="{ active: activeMetric === metric.id }"
            type="button"
            @click="setMetric(metric.id)"
          >
            {{ metric.label }}
          </button>
        </div>
        <div class="seasonality-report-control-group">
          <button
            v-for="layer in layerOptions"
            :key="layer.id"
            :class="{ active: activeLayer === layer.id }"
            type="button"
            @click="setLayer(layer.id)"
          >
            {{ layer.label }}
          </button>
        </div>
        <div class="seasonality-report-control-group">
          <button :class="{ active: aggregationMode === '1d' }" type="button" @click="setAggregation('1d')">1 день</button>
          <button :class="{ active: aggregationMode === '3d' }" type="button" @click="setAggregation('3d')">3 дня</button>
          <button :class="{ active: aggregationMode === '7d' }" type="button" @click="setAggregation('7d')">Неделя</button>
        </div>
      </div>
    </div>

    <div v-if="loading" class="seasonality-report-state">Загружаем...</div>
    <div v-else-if="errorMessage" class="seasonality-report-state seasonality-report-state--error">
      {{ errorMessage }}
    </div>
    <div v-else-if="!hasReportData" class="seasonality-report-state">Данные сезонности не найдены</div>
    <div v-else class="seasonality-report-layout">
      <div class="seasonality-report-chart-stack">
        <div ref="chartShell" class="seasonality-report-chart-shell">
          <div ref="chartContainer" class="seasonality-report-chart"></div>
          <div
            class="seasonality-report-tooltip"
            :class="{ 'seasonality-report-tooltip--visible': tooltipState.visible }"
            :style="{ left: `${tooltipState.left}px`, top: `${tooltipState.top}px` }"
          >
            <div class="seasonality-report-tooltip-title">{{ tooltipState.title }}</div>
            <div v-for="row in tooltipState.rows" :key="row.id" class="seasonality-report-tooltip-row">
              <span class="seasonality-report-tooltip-name">
                <span class="seasonality-report-swatch" :style="{ backgroundColor: row.color }"></span>
                {{ row.label }}
              </span>
              <span class="seasonality-report-tooltip-value">{{ row.value }}</span>
            </div>
          </div>
        </div>
        <div v-if="totalStocksData.length" ref="stocksChartShell" class="seasonality-report-stocks-panel">
          <div ref="stocksChartContainer" class="seasonality-report-stocks-chart"></div>
          <div
            class="seasonality-report-crosshair-axis-label"
            :class="{ 'seasonality-report-crosshair-axis-label--visible': crosshairAxisState.visible }"
            :style="{ left: `${crosshairAxisState.left}px` }"
            aria-hidden="true"
          >
            {{ crosshairAxisState.title }}
          </div>
        </div>
      </div>
      <div v-if="seriesDefinitions.length" class="seasonality-report-legend">
        <button
          v-for="item in seriesDefinitions"
          :key="item.id"
          class="seasonality-report-legend-item"
          :class="{ 'seasonality-report-legend-item--hidden': !item.visible }"
          type="button"
          :aria-pressed="item.visible"
          @click="toggleSeries(item)"
        >
          <span class="seasonality-report-swatch" :style="{ backgroundColor: item.color }"></span>
          <span>{{ item.label }}</span>
        </button>
      </div>
    </div>

  </section>
</template>
