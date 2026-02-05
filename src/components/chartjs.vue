<script setup>
import {onMounted, defineProps, ref} from 'vue';
import Chart from 'chart.js/auto';
import axios from 'axios';
import 'chartjs-adapter-date-fns';
import {ru} from 'date-fns/locale';
import annotationPlugin from 'chartjs-plugin-annotation';
Chart.register(annotationPlugin);

const {
  productId,
  warehouseId,
  label,
  startDate,
  endDate,
  aggregationMode
} = defineProps(['productId', 'warehouseId', 'label', 'startDate', 'endDate', 'aggregationMode']);

const barChartCanvas = ref(null);
const ordersChartCanvas = ref(null);
const lastInventoryValue = ref(0);
const quantityDiff = ref(0);
const stocks = ref([]);
const inTransits = ref([]);
const agentsData = ref([]);
let mainChartInstance = null;
let ordersChartInstance = null;
const toNumber = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};
const DAY_MS = 24 * 60 * 60 * 1000;

const formatDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseLocalDate = (dateStr) => {
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const getGroupDays = (mode) => {
  if (mode === '3d') return 3;
  if (mode === '7d') return 7;
  return 1;
};

const aggregateInventoryData = (data, mode) => {
  const groupDays = getGroupDays(mode);
  if (groupDays === 1) return data;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const groupedMap = new Map();

  data.forEach(item => {
    const itemDate = parseLocalDate(item.date);
    if (!itemDate) return;

    let diffDays = Math.floor((todayStart - itemDate) / DAY_MS);
    if (diffDays < 0) diffDays = 0;

    const groupIndex = Math.floor(diffDays / groupDays);
    const groupEnd = new Date(todayStart.getTime() - groupIndex * groupDays * DAY_MS);
    const groupLabel = formatDate(groupEnd);

    const key = `${groupLabel}__${item.warehouse}`;
    let agg = groupedMap.get(key);
    if (!agg) {
      agg = {
        date: groupLabel,
        warehouse: item.warehouse,
        warehouseName: item.warehouseName,
        quantitySum: 0,
        quantityCount: 0,
        realPriceSum: 0,
        realPriceCount: 0,
        turnoverSum: 0,
        ordersSum: 0,
        openCardCountSum: 0,
        adsViewsSum: 0,
        viewToOrderSum: 0,
        viewToOrderCount: 0,
        buyoutsPercentSum: 0,
        buyoutsPercentCount: 0
      };
      groupedMap.set(key, agg);
    }

    agg.quantitySum += item.quantity;
    agg.quantityCount += 1;
    agg.realPriceSum += item.realPrice;
    agg.realPriceCount += 1;
    agg.turnoverSum += item.turnover;
    agg.ordersSum += item.orders;
    agg.openCardCountSum += item.openCardCount;
    agg.adsViewsSum += item.adsViews;
    agg.viewToOrderSum += item.viewToOrder;
    agg.viewToOrderCount += 1;
    agg.buyoutsPercentSum += item.buyoutsPercent;
    agg.buyoutsPercentCount += 1;
  });

  const groupedData = [];
  groupedMap.forEach(agg => {
    groupedData.push({
      date: agg.date,
      turnover: agg.turnoverSum,
      quantity: agg.quantityCount ? agg.quantitySum / agg.quantityCount : 0,
      realPrice: agg.realPriceCount ? agg.realPriceSum / agg.realPriceCount : 0,
      openCardCount: agg.openCardCountSum,
      adsViews: agg.adsViewsSum,
      viewToOrder: agg.viewToOrderCount ? agg.viewToOrderSum / agg.viewToOrderCount : 0,
      buyoutsPercent: agg.buyoutsPercentCount ? agg.buyoutsPercentSum / agg.buyoutsPercentCount : 0,
      warehouse: agg.warehouse,
      warehouseName: agg.warehouseName,
      dataFromAgents: [],
      orders: agg.ordersSum
    });
  });

  groupedData.sort((a, b) => a.date.localeCompare(b.date));
  return groupedData;
};

const resolveOrdersByDate = (ordersSumByDate, ordersCountByDate, ordersUniqueByDate) => {
  const resolved = {};
  Object.keys(ordersSumByDate).forEach(date => {
    const count = ordersCountByDate[date] || 0;
    const uniqueSet = ordersUniqueByDate[date];
    if (count > 1 && uniqueSet && uniqueSet.size === 1) {
      resolved[date] = Array.from(uniqueSet)[0] ?? 0;
    } else {
      resolved[date] = ordersSumByDate[date] || 0;
    }
  });
  return resolved;
};





onMounted(() => {
  fetchInventoryData();
});

const fetchInventoryData = () => {
  axios.get(`https://rest.well-good.ru/api/public/api/inventory?ProductID=${productId}&WarehouseID=${warehouseId}&startDate=${startDate}&endDate=${endDate}`)
      .then((response) => {
        const inventoryData = response.data.map(item => ({
          date: item.InventoryDate,
          turnover: toNumber(item.Turnover),
          quantity: toNumber(item.Quantity),
          realPrice: Math.round(toNumber(item.AvgPrice) * (1 - toNumber(item.AvgDiscount) / 100)),
          openCardCount: toNumber(item.openCardCount ?? item.OpenCardCount),
          adsViews: toNumber(item.adsViews ?? item.AdsViews),
          viewToOrder: toNumber(item.ViewToOrder ?? item.viewToOrder),
          buyoutsPercent: toNumber(item.buyoutsPercent ?? item.BuyoutsPercent),
          warehouse: item.WarehouseID,
          warehouseName: item.WarehouseName,
          dataFromAgents: Array.isArray(item.DataFromAgents) ? item.DataFromAgents : [],
          orders: toNumber(item.Orders), // Присваиваем 0, если Orders равен null/NaN
        }));

        const groupedInventoryData = aggregateInventoryData(inventoryData, aggregationMode);

        // Обновленный вызов renderBarChart
        renderBarChart(groupedInventoryData);

        // Остальной код без изменений
        const groupedByDate = inventoryData.reduce((acc, item) => {
          acc[item.date] = acc[item.date] || [];
          acc[item.date].push(item);
          return acc;
        }, {});

        const sumByDate = {};
        Object.keys(groupedByDate).forEach(date => {
          sumByDate[date] = groupedByDate[date].reduce((sum, item) => sum + parseInt(item.quantity, 10), 0);
        });

        const sortedDates = Object.keys(sumByDate).sort();
        const lastDate = sortedDates.pop();
        const previousDate = sortedDates.pop();

        const lastInventoryTotal = sumByDate[lastDate] || 0;
        const previousInventoryTotal = sumByDate[previousDate] || 0;

        const inventoryDifference = lastInventoryTotal - previousInventoryTotal;

        const latestDate = inventoryData.reduce((latest, item) => item.date > latest ? item.date : latest, inventoryData[0].date);

        const latestData = inventoryData.filter(item => item.date === latestDate);

        agentsData.value = latestData.map(data => data.dataFromAgents).flat();

        lastInventoryValue.value = lastInventoryTotal;
        quantityDiff.value = inventoryDifference;

      })
      .catch((error) => {
        console.error('Ошибка при получении данных о запасах:', error);
      });
  if (warehouseId === 'all') {
    axios.get(`https://rest.well-good.ru/api/public/api/inventory?ProductID=${productId}&WarehouseID=home&startDate=${startDate}`)
        .then(response => {
          const latestEntries = {};
          response.data.forEach(item => {
            if (!latestEntries[item.WarehouseName] || new Date(item.InventoryDate) > new Date(latestEntries[item.WarehouseName].date)) {
              latestEntries[item.WarehouseName] = {
                date: item.InventoryDate,
                warehouse: item.WarehouseName,
                stock: item.stock,
                inTransit: item.inTransit
              };
            }
          });
          if (Object.keys(latestEntries).length > 0) {
            stocks.value = Object.values(latestEntries);
            inTransits.value = Object.values(latestEntries);
          } else {
            console.warn('Данные о запасах на складах не получены.');
          }
        })
        .catch(error => {
          console.error('Ошибка при получении данных о stock и inTransit:', error);
        });
  }
};


const renderBarChart = (inventoryData) => {
  const canvas = barChartCanvas.value;
  if (!canvas) {
    console.error('Элемент canvas не найден');
    return;
  }

  const warehouseData = {};
  const labelData = [];
  const avgRealPriceData = []; // Массив для реальной цены
  const openCardCountByDate = {}; // Сумма openCardCount по датам (только для all)
  const adsViewsByDate = {}; // Сумма adsViews по датам (только для all)
  const viewToOrderByDate = {}; // Сумма ViewToOrder по датам (только для all)
  const buyoutsPercentByDate = {}; // Сумма buyoutsPercent по датам (только для all)
  const ordersSumByDate = {}; // Сумма Orders по датам
  const ordersCountByDate = {}; // Кол-во записей Orders по датам
  const ordersUniqueByDate = {}; // Уникальные значения Orders по датам
  const totalQuantityByDate = {}; // Сумма остатков по датам

  inventoryData.forEach(item => {
    const {warehouse, quantity, date, warehouseName, realPrice, openCardCount, adsViews, viewToOrder, buyoutsPercent, orders} = item;

    // Добавляем данные о реальной цене в массив
    avgRealPriceData.push({x: date, y: realPrice});

    if (!warehouseData[warehouse]) {
      warehouseData[warehouse] = {
        warehouseName: warehouseName, // Добавляем название склада
        data: [],
        backgroundColor: `rgba(1, 105, 204, ${(0.6 - Object.keys(warehouseData).length * 0.3)})`,
        stacked: true,
        parsing: false
      };
    }
    warehouseData[warehouse].data.push({x: date, y: quantity}); // Сохраняем дату и значение

    if (!labelData.includes(date)) {
      labelData.push(date);
    }

    const safeOrders = Number.isFinite(orders) ? orders : 0;
    ordersSumByDate[date] = (ordersSumByDate[date] || 0) + safeOrders;
    ordersCountByDate[date] = (ordersCountByDate[date] || 0) + 1;
    if (!ordersUniqueByDate[date]) {
      ordersUniqueByDate[date] = new Set();
    }
    ordersUniqueByDate[date].add(safeOrders);

    totalQuantityByDate[date] = (totalQuantityByDate[date] || 0) + (Number.isFinite(quantity) ? quantity : 0);

    if (warehouseId === 'all') {
      const safeOpenCardCount = Number.isFinite(openCardCount) ? openCardCount : 0;
      openCardCountByDate[date] = (openCardCountByDate[date] || 0) + safeOpenCardCount;

      const safeAdsViews = Number.isFinite(adsViews) ? adsViews : 0;
      adsViewsByDate[date] = (adsViewsByDate[date] || 0) + safeAdsViews;

      const safeViewToOrder = Number.isFinite(viewToOrder) ? viewToOrder : 0;
      viewToOrderByDate[date] = (viewToOrderByDate[date] || 0) + safeViewToOrder;

      const safeBuyoutsPercent = Number.isFinite(buyoutsPercent) ? buyoutsPercent : 0;
      buyoutsPercentByDate[date] = (buyoutsPercentByDate[date] || 0) + safeBuyoutsPercent;
    }
  });

  labelData.sort();
  const ordersByDate = resolveOrdersByDate(ordersSumByDate, ordersCountByDate, ordersUniqueByDate);

  // Проверяем наличие значений на каждую дату и устанавливаем 0, если значения нет
  Object.keys(warehouseData).forEach(warehouse => {
    labelData.forEach(date => {
      const dataPoint = warehouseData[warehouse].data.find(data => data.x === date);
      if (!dataPoint) {
        warehouseData[warehouse].data.push({x: date, y: 0});
      }
    });
    // Получаем только значения для графика
    warehouseData[warehouse].data = warehouseData[warehouse].data.map(data => data.y);
  });

  const interpolateColor = (color1, color2, factor) => {
    const c1 = color1.match(/\w\w/g).map((hex) => parseInt(hex, 16));
    const c2 = color2.match(/\w\w/g).map((hex) => parseInt(hex, 16));
    const result = c1.map((c, i) => Math.round(c + (c2[i] - c) * factor));
    return `rgb(${result.join(", ")})`;
  };

  const datasets = Object.keys(warehouseData).map((warehouse, index) => {
    const totalWarehouses = Object.keys(warehouseData).length;

    // Устанавливаем градиент только в пределах синего цвета
    const startColor = "#7aa2cc"; // Светло-голубой
    const endColor = "#2253b4"; // Насыщенно-синий

    // Плавное распределение цвета
    const factor = index / Math.max(totalWarehouses - 1, 1); // Защита от деления на 0
    const color = interpolateColor(startColor, endColor, factor);

    // Минимальная и максимальная прозрачность
    const minAlpha = 0.3; // Достаточная видимость при наложении
    const maxAlpha = 0.5; // Более насыщенные цвета
    const alphaStep = (maxAlpha - minAlpha) / Math.max(totalWarehouses - 1, 1);
    const alpha = minAlpha + index * alphaStep; // Увеличение прозрачности

    return {
      label: warehouseData[warehouse].warehouseName,
      data: warehouseData[warehouse].data,
      backgroundColor: color.replace("rgb", "rgba").replace(")", `, ${alpha.toFixed(2)})`),
      stacked: true,
    };
  });



  // Добавляем новый набор данных для Turnover
  const accumulationSeries = labelData.map(date => {
    if (aggregationMode === '7d') {
      return 0;
    }
    const ordersValue = ordersByDate[date] || 0;
    const qtyValue = totalQuantityByDate[date] || 0;
    return ordersValue !== 0 ? qtyValue / ordersValue : 0;
  });

  datasets.push({
    borderWidth: 3,
    borderColor: 'rgba(255,182,106,0.88)',
    label: 'Накопление',
    yAxisID: 'turnoverAxis',
    pointStyle: false,
    type: 'line', // Указываем тип линейного графика
    data: accumulationSeries,
    stack: 'Stack 1',
    tension: 0.6, // Натяжение кривой
    spanGaps: true,
    pointRadius: 0,
    stepped: 'before',
    hidden: warehouseId === 'all',
  });

  // Аннотация линии на уровне 20 для оси накопления
  const annotations = {
    line20: {
      type: 'line',
      drawTime: 'afterDatasetsDraw',
      scaleID: 'turnoverAxis',
      value: 20,
      borderColor: 'rgba(110,110,110,0.38)',
      borderWidth: 1,
      label: {
        enabled: false,
      },
    },
  };


  const findMinPositiveValue = (data) => {
    let minPositiveValue = Infinity;
    for (const item of data) {
      if (item.y > 0 && item.y < minPositiveValue) {
        minPositiveValue = item.y;
      }
    }
    return minPositiveValue;
  };

  // Находим минимальное положительное значение средней цены, исключая нули
  let minPositiveAvgPrice = findMinPositiveValue(avgRealPriceData);
  // Добавляем к минимальному положительному значению небольшое смещение
  const minAvgPrice = minPositiveAvgPrice === Infinity ? 0 : minPositiveAvgPrice * 0.95; // Можно настроить коэффициент смещения по вашему усмотрению

  if (warehouseId === 'all') {
    // Добавляем новый набор данных для средней цены
    datasets.push({
      label: 'цена',
      data: avgRealPriceData.map(data => data.y),
      fill: false,
      borderColor: 'rgba(0,0,0,0.18)', // Оранжевый цвет линии
      tension: 0.4, // Натяжение кривой
      type: 'line', // Указываем тип линейного графика
      yAxisID: 'avgPriceAxis', // Идентификатор оси Y для средней цены
      pointStyle: false,
      stepped: 'before',
      spanGaps: true,
      pointRadius: 0
    });

    const openCardCountSeries = labelData.map(date => openCardCountByDate[date] || 0);
    datasets.push({
      label: 'Трафик',
      data: openCardCountSeries,
      fill: false,
      borderColor: 'rgba(34, 139, 34, 0.7)',
      tension: 0.4,
      type: 'line',
      yAxisID: 'openCardAxis',
      pointStyle: false,
      spanGaps: true,
      pointRadius: 0
    });

    const adsViewsSeries = labelData.map(date => adsViewsByDate[date] || 0);
    datasets.push({
      label: 'РК показы',
      data: adsViewsSeries,
      fill: false,
      borderColor: 'rgba(70, 130, 180, 0.7)',
      tension: 0.4,
      type: 'line',
      yAxisID: 'adsViewsAxis',
      pointStyle: false,
      spanGaps: true,
      pointRadius: 0,
      hidden: true
    });

    const viewToOrderSeries = labelData.map(date => viewToOrderByDate[date] || 0);
    datasets.push({
      label: 'CR',
      data: viewToOrderSeries,
      fill: false,
      borderColor: 'rgba(255, 99, 132, 0.75)',
      tension: 0.4,
      type: 'line',
      yAxisID: 'viewToOrderAxis',
      pointStyle: false,
      stepped: 'before',
      spanGaps: true,
      pointRadius: 0
    });

    const buyoutsPercentSeries = labelData.map(date => buyoutsPercentByDate[date] || 0);
    datasets.push({
      label: '% выкупа',
      data: buyoutsPercentSeries,
      fill: false,
      borderColor: 'rgba(123, 104, 238, 0.7)',
      tension: 0.4,
      type: 'line',
      yAxisID: 'buyoutsPercentAxis',
      pointStyle: false,
      spanGaps: true,
      pointRadius: 0,
      hidden: true
    });
  }

  const data = {
    labels: labelData,
    datasets: datasets,
    parsing: false,
    spanGaps: true
  };

  const options = {
    pointRadius: 0,
    spanGaps: true,
    normalized: true,
    animation: false,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        align: 'start',
        parsing: false
      },
      annotation: {
        annotations: annotations
      }
    },
    responsive: true,
    scales: {
      y: {
        display: true,
        type: 'linear',
        stacked: true,
        parsing: false,
        grid: {
          display: false
        },
        ticks: {
          beginAtZero: true
        }
      },
      avgPriceAxis: { // Ось Y для средней цены
        position: 'right', // Позиция оси
        display: false,
        parsing: false,
        grid: {
          display: false // Отключаем отображение сетки для оси средней цены
        },
        min: minAvgPrice,
      },
      openCardAxis: { // Ось Y для openCardCount
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      adsViewsAxis: { // Ось Y для adsViews
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      viewToOrderAxis: { // Ось Y для ViewToOrder
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      buyoutsPercentAxis: { // Ось Y для buyoutsPercent
        position: 'right',
        display: false,
        parsing: false,
        grid: {
          display: false
        },
        min: 0
      },
      turnoverAxis: { // Ось Y для накопления
        position: 'right',
        display: false,
        min: 0,
        max: 100,
        grid: {
          display: false
        },
        parsing: false,
        responsive: true,
        ticks: {
          beginAtZero: true
        }
      },
      x: {
        display: false,
        align: 'end',
        stacked: true,
        type: 'time',
        parsing: false,
        ticks: {
          beginAtZero: true
        },
        adapters: {
          date: {
            locale: ru
          }
        },
        time: {
          tooltipFormat: 'd MM, y', stepSize: 1, unit: 'month', minUnit: 'month',
          displayFormats: {
            day: 'MMM YYYY'
          },
        },
        scaleLabel: {
          display: false,
        },
        grid: {
          display: false
        }
      }
    },
    interaction: {
      mode: 'x', intersect: false,
    }
  };

  if (mainChartInstance) {
    mainChartInstance.destroy();
  }
  mainChartInstance = new Chart(canvas, {
    type: 'bar',
    data: data,
    parsing: false,
    options: options
  });

  renderOrdersChart(labelData, ordersByDate);
};

const renderOrdersChart = (labelData, ordersByDate) => {
  const canvas = ordersChartCanvas.value;
  if (!canvas) {
    return;
  }

  const ordersSeries = labelData.map(date => ({
    x: date,
    y: ordersByDate[date] || 0
  }));
  const data = {
    datasets: [
      {
        label: 'Orders',
        data: ordersSeries,
        backgroundColor: 'rgba(1, 105, 204, 0.45)',
        borderColor: 'rgba(1, 105, 204, 0.9)',
        borderWidth: 1
      }
    ]
  };

  const options = {
    animation: false,
    responsive: true,
    normalized: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
        position: 'top',
        align: 'start'
      }
    },
    scales: {
      y: {
        display: true,
        beginAtZero: true,
        grid: {
          display: true
        }
      },
      x: {
        display: true,
        type: 'time',
        parsing: false,
        adapters: {
          date: {
            locale: ru
          }
        },
        time: {
          tooltipFormat: 'd MM, y',
          stepSize: 1,
          unit: 'month',
          minUnit: 'month',
          displayFormats: {
            day: 'MMM YYYY'
          },
        },
        grid: {
          display: true,
          color: 'rgba(0, 0, 0, 0.1)',
        }
      }
    },
    interaction: {
      mode: 'x',
      intersect: false
    }
  };

  if (ordersChartInstance) {
    ordersChartInstance.destroy();
  }
  ordersChartInstance = new Chart(canvas, {
    type: 'bar',
    data,
    parsing: false,
    options
  });
};


</script>

<template>
  <div class="chart-container">
    <div class="chart-left">
      <h3 :style="{ textDecoration: /^(REZ|LIE|SOC)/.test(label) ? 'underline' : 'initial' }">{{ label }}</h3>
      <div class="chart-stack">
        <div class="chart-wrap" style="width:50vw; height:24vh;">
          <canvas ref="barChartCanvas" class="chart-canvas chart-canvas--main"
                  :style="{ background: lastInventoryValue <= 10 ? '#ff00001a' : '' }"
                  style="width:100%; height:100%;"></canvas>
        </div>
        <div class="chart-wrap" style="width:50vw; height:10vh;">
          <canvas ref="ordersChartCanvas" class="chart-canvas chart-canvas--orders"
                  style="width:100%; height:100%;"></canvas>
        </div>
      </div>
    </div>
    <div class="right-side-info">
      <div class="inventory-value">
        wb {{ lastInventoryValue }}
        <span v-if="quantityDiff !== 0">{{ quantityDiff }}</span>
      </div>
      <!-- Отображение информации о складах -->
      <div class="in_row">
        <p class="home-stocks" v-for="(stock, index) in stocks" :key="stock.warehouse">
          {{ stock.warehouse }} {{ stock.stock }}
          <span>{{ stock.inTransit }}</span>
          <!-- Добавляем разделительный элемент только между элементами -->
          <template v-if="index < stocks.length - 1">
            <span class="spacer">|</span>
          </template>
        </p>
      </div>
      <!-- Отображение информации о перемещениях только для последней даты -->
      <div class="home-stocks" v-for="agent in agentsData" :key="agent.FromWarehouseName">
        <p>{{ agent.QuantityFrom }} ← {{ agent.FromWarehouseName }}</p>
      </div>

    </div>
  </div>
</template>
