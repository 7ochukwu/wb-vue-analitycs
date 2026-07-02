import {computed, ref, unref} from 'vue';
import {subDays, subMonths, startOfDay} from 'date-fns';
import api from '../api';
import {getCachedOrders, setCachedOrders} from './useOrdersCache';

const TAX_RATE = 0.06;
const DEFAULT_MISSING_LOGISTICS_RATE = 50;
const BUYOUT_LAG_START_DAYS = 28;
const BUYOUT_LAG_END_DAYS = 14;
const TRAFFIC_BASELINE_DAYS = 14;
const ANALYTICS_DRAWER_RANGE_PRESETS = [
  {key: '30d', days: 30, label: '30 д'},
  {key: '60d', days: 60, label: '60 д'},
  {key: '90d', days: 90, label: '90 д'}
];

const toGetter = (source, fallback) => {
  if (typeof source === 'function') return source;
  if (source && typeof source === 'object' && 'value' in source) return () => source.value;
  return () => (source === undefined ? fallback : source);
};

export function useAnalyticsEngine(options = {}) {
  const getStartDate = toGetter(options.startDate, '');
  const getEndDate = toGetter(options.endDate, '');
  const getProducts = toGetter(options.products, []);
  const getProductIdFilter = toGetter(options.productId, null);

  const ownOrders = ref([]);
  const ownLoading = ref(false);
  const ownError = ref('');
  let ownFetchSeq = 0;

  const ordersSource = options.orders ?? ownOrders;
  const loading = options.loading ?? ownLoading;
  const error = options.error ?? ownError;
  const usesExternalOrders = Boolean(options.orders);

  const toNumber = (value) => {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  };

  const toOptionalNumber = (value) => {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  };

  const formatNumber = (value, digits = 0) => {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0';
    return num.toLocaleString('ru-RU', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  };

  const formatOptionalNumber = (value, digits = 0) => {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    return formatNumber(value, digits);
  };

  const formatPercent = (value, digits = 1) => {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    return `${formatNumber(value, digits)}%`;
  };

  const formatCurrency = (value, digits = 0) => {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    return `${formatNumber(value, digits)} ₽`;
  };

  const formatSignedCurrency = (value, digits = 0) => {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    const sign = value > 0 ? '+' : '';
    return `${sign}${formatCurrency(value, digits)}`;
  };

  const formatSignedPercent = (value, digits = 1) => {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    const sign = value > 0 ? '+' : '';
    return `${sign}${formatPercent(value, digits)}`;
  };

  const getDeltaPercent = (currentValue, previousValue) => {
    const current = toOptionalNumber(currentValue);
    const previous = toOptionalNumber(previousValue);
    if (current === null || previous === null) return null;
    if (previous <= 0) {
      return current <= 0 ? 0 : 100;
    }
    return ((current - previous) / previous) * 100;
  };

  const getTrendClassByPercent = (value) => {
    if (value === null || Math.abs(value) < 0.5) return 'analytics-subsum--trend-neutral';
    return value > 0 ? 'analytics-subsum--trend-up' : 'analytics-subsum--trend-down';
  };

  const formatDeltaPercentShort = (value) => formatSignedPercent(value, 0);

  const getDeltaDisplay = (currentValue, previousValue) => {
    const current = toOptionalNumber(currentValue);
    const previous = toOptionalNumber(previousValue);
    if (current === null || previous === null) {
      return {text: '', className: 'analytics-subsum--trend-neutral'};
    }
    if (current === previous) {
      return {text: '', className: 'analytics-subsum--trend-neutral'};
    }
    if (previous <= 0 && current > 0) {
      return {text: '100%', className: 'analytics-subsum--trend-up'};
    }
    const percent = getDeltaPercent(current, previous);
    if (percent === null) {
      return {text: '', className: 'analytics-subsum--trend-neutral'};
    }
    return {
      text: formatDeltaPercentShort(percent),
      className: getTrendClassByPercent(percent)
    };
  };

  const getDeviationDisplay = (currentValue, baseValue) => {
    const percent = getDeltaPercent(currentValue, baseValue);
    if (percent === null) {
      return {text: '—', className: 'analytics-subsum--trend-neutral'};
    }
    return {
      text: formatSignedPercent(percent, 0),
      className: getTrendClassByPercent(percent)
    };
  };

  const toMoneyInt = (value) => {
    if (!Number.isFinite(value)) return null;
    return Math.floor(value);
  };

  const formatDateDay = (dateKey) => {
    if (!dateKey || typeof dateKey !== 'string') return '';
    const [year, month, day] = dateKey.split('-');
    if (!year || !month || !day) return dateKey;
    return `${day}.${month}.${year}`;
  };

  const formatDateShort = (dateKey) => {
    if (!dateKey || typeof dateKey !== 'string') return '';
    const [, month, day] = dateKey.split('-');
    if (!month || !day) return dateKey;
    return `${day}.${month}`;
  };

  const toDateKey = (value) => {
    if (!value) return '';
    if (value instanceof Date) {
      const year = value.getFullYear();
      const month = String(value.getMonth() + 1).padStart(2, '0');
      const day = String(value.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
    const parsed = new Date(`${value}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return '';
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const toDateKeyFromAny = (value) => {
    if (!value) return '';
    if (value instanceof Date) return toDateKey(value);
    if (typeof value === 'string') {
      const iso = value.includes('T') ? value : `${value}T00:00:00`;
      const parsed = new Date(iso);
      if (Number.isNaN(parsed.getTime())) return '';
      return toDateKey(parsed);
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '';
    return toDateKey(parsed);
  };

  const normalizeRangeKeys = (startKey, endKey) => {
    const normalizedStart = toDateKeyFromAny(startKey);
    const normalizedEnd = toDateKeyFromAny(endKey);
    if (!normalizedStart || !normalizedEnd) return {startKey: '', endKey: ''};
    if (normalizedStart <= normalizedEnd) {
      return {startKey: normalizedStart, endKey: normalizedEnd};
    }
    return {startKey: normalizedEnd, endKey: normalizedStart};
  };

  const shiftDateKeyBack = (dateKey, days) => {
    if (!dateKey || !Number.isFinite(days) || days <= 0) return dateKey || '';
    const parsed = new Date(`${dateKey}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return '';
    return toDateKey(startOfDay(subDays(parsed, days)));
  };

  const getAnalyticsDrawerRangeStartKey = (endKey, days) => {
    const normalizedEnd = toDateKeyFromAny(endKey);
    const daysCount = Math.max(1, Math.trunc(Number(days) || 0));
    if (!normalizedEnd) return '';
    return shiftDateKeyBack(normalizedEnd, daysCount - 1);
  };

  const getRangeLengthDays = (startKey, endKey) => {
    const normalized = normalizeRangeKeys(startKey, endKey);
    if (!normalized.startKey || !normalized.endKey) return 0;
    const startDate = new Date(`${normalized.startKey}T00:00:00`);
    const endDate = new Date(`${normalized.endKey}T00:00:00`);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return 0;
    const MS_IN_DAY = 24 * 60 * 60 * 1000;
    const daySpan = Math.floor((endDate.getTime() - startDate.getTime()) / MS_IN_DAY) + 1;
    return daySpan > 0 ? daySpan : 0;
  };

  const getPreviousRangeByKeys = (startKey, endKey) => {
    const normalized = normalizeRangeKeys(startKey, endKey);
    if (!normalized.startKey || !normalized.endKey) return {startKey: '', endKey: ''};
    const rangeDays = getRangeLengthDays(normalized.startKey, normalized.endKey);
    if (rangeDays <= 0) return {startKey: '', endKey: ''};
    return {
      startKey: shiftDateKeyBack(normalized.startKey, rangeDays),
      endKey: shiftDateKeyBack(normalized.startKey, 1)
    };
  };

  const resolveProductId = (item) => {
    const candidate = item?.ProductID ?? item?.productId ?? item?.ProductId ?? item?.productID;
    const value = toOptionalNumber(candidate);
    return value === null ? null : value;
  };

  const resolveNmId = (item) => {
    const value = toOptionalNumber(item?.nmID ?? item?.NmID ?? item?.nmid);
    return value === null ? null : Math.trunc(value);
  };

  const getWildberriesProductUrl = (item) => {
    const nmId = resolveNmId(item);
    return nmId === null ? '' : `https://www.wildberries.ru/catalog/${nmId}/detail.aspx`;
  };

  const getAggregationKeyFromItem = (item) => {
    const productId = resolveProductId(item);
    if (productId) return `product:${productId}`;
    const nmId = resolveNmId(item);
    if (nmId !== null) return `nmid:${nmId}`;
    const vendorCode = item?.vendorCode ?? item?.VendorCode ?? item?.ProductName;
    return vendorCode ? `vendor:${vendorCode}` : '';
  };

  const productsByName = computed(() => {
    const map = new Map();
    (getProducts() ?? []).forEach(product => {
      const key = product?.ProductName ?? product?.vendorCode ?? product?.VendorCode;
      const productId = resolveProductId(product);
      if (!key || !productId || map.has(key)) return;
      map.set(key, productId);
    });
    return map;
  });

  const getKnownOrdersCountFromItem = (item) => {
    if (Array.isArray(item?.Orders)) {
      return item.Orders.reduce((sum, entry) => sum + toNumber(entry?.Orders), 0);
    }
    return toNumber(item?.Orders);
  };

  const getTotalOrdersCountFromItem = (item) => {
    const salesOrderCount = toOptionalNumber(item?.orderCount ?? item?.OrderCount);
    if (salesOrderCount !== null) return salesOrderCount;
    const knownOrders = getKnownOrdersCountFromItem(item);
    if (knownOrders > 0) return knownOrders;
    return toNumber(item?.Orders);
  };

  const getLogisticsTotalsFromItem = (item) => {
    if (!Array.isArray(item?.Orders)) {
      return {delivered: 0, cancelBase: 0};
    }
    let delivered = 0;
    let cancelBase = 0;
    item.Orders.forEach(entry => {
      const count = toNumber(entry?.Orders);
      delivered += count * toNumber(entry?.CostToCustomerSale);
      cancelBase += count * toNumber(entry?.CostFromCustomerCancel);
    });
    return {delivered, cancelBase};
  };

  const resolveLogisticsRate = (sum, ordersCount) => {
    if (ordersCount <= 0) return DEFAULT_MISSING_LOGISTICS_RATE;
    const avg = sum / ordersCount;
    return avg > 0 ? avg : DEFAULT_MISSING_LOGISTICS_RATE;
  };

  const getStockEntityKeyFromItem = (item) => {
    const nmId = resolveNmId(item);
    if (nmId !== null) {
      return `nmid:${nmId}`;
    }
    const productId = resolveProductId(item);
    if (productId) {
      return `product:${productId}`;
    }
    const vendorCode = item?.vendorCode ?? item?.VendorCode ?? item?.ProductName;
    return vendorCode ? `vendor:${vendorCode}` : '';
  };

  const getItemDateKey = (item) => {
    return toDateKeyFromAny(
      item?.SalesDate ??
      item?.salesDate ??
      item?.InventoryDate ??
      item?.inventoryDate ??
      item?.date
    );
  };

  const aggregateOrdersByProduct = (data) => {
    const normalized = Array.isArray(data) ? data : [];
    const groupedMap = new Map();
    normalized.forEach(item => {
      const vendorCode = item.vendorCode ?? item.VendorCode ?? item.ProductName;
      if (!vendorCode) return;
      const groupKey = getAggregationKeyFromItem(item);
      if (!groupKey) return;
      let agg = groupedMap.get(groupKey);
      if (!agg) {
        agg = {
          rowKey: groupKey,
          vendorCode,
          productId: resolveProductId(item),
          nmID: resolveNmId(item),
          OrdersSum: 0,
          openCountSum: 0,
          cartCountSum: 0,
          addToCartPercentWeightedSum: 0,
          addToCartPercentBaseSum: 0,
          addToCartPercentFallbackSum: 0,
          addToCartPercentFallbackCount: 0,
          knownOrdersSum: 0,
          missingOrdersSum: 0,
          avgPriceWeightedSum: 0,
          avgPriceBaseSum: 0,
          currentPrice: null,
          currentDiscount: null,
          currentInventoryDate: '',
          orderSum: 0,
          adSpendSum: 0,
          costSum: 0,
          keepingSum: 0,
          commissionWeightedSum: 0,
          commissionBaseSum: 0,
          acquiringWeightedSum: 0,
          acquiringBaseSum: 0,
          logisticsDeliveredKnownSum: 0,
          logisticsReturnBaseKnownSum: 0,
          stockByDate: new Map()
        };
        groupedMap.set(groupKey, agg);
      }
      if (!agg.productId) {
        agg.productId = resolveProductId(item);
      }
      if (agg.nmID === null || agg.nmID === undefined) {
        agg.nmID = resolveNmId(item);
      }
      const knownOrdersCount = getKnownOrdersCountFromItem(item);
      const totalOrdersCount = getTotalOrdersCountFromItem(item);
      const missingOrdersCount = Math.max(0, totalOrdersCount - knownOrdersCount);
      const itemOrderSum = toNumber(item.orderSum ?? item.OrderSum);
      const itemOpenCount = toNumber(item.openCount ?? item.OpenCount);
      const itemCartCount = toNumber(item.cartCount ?? item.CartCount);
      const itemAddToCartPercent = toOptionalNumber(item.addToCartPercent ?? item.AddToCartPercent);
      agg.OrdersSum += totalOrdersCount;
      agg.openCountSum += itemOpenCount;
      agg.cartCountSum += itemCartCount;
      if (itemAddToCartPercent !== null) {
        agg.addToCartPercentFallbackSum += itemAddToCartPercent;
        agg.addToCartPercentFallbackCount += 1;
        if (itemOpenCount > 0) {
          agg.addToCartPercentWeightedSum += itemAddToCartPercent * itemOpenCount;
          agg.addToCartPercentBaseSum += itemOpenCount;
        }
      }
      agg.knownOrdersSum += knownOrdersCount;
      agg.missingOrdersSum += missingOrdersCount;
      agg.orderSum += itemOrderSum;
      agg.adSpendSum += toNumber(item.adSpend ?? item.AdSpend);
      const itemAvgPrice = toOptionalNumber(item.avgPrice ?? item.AvgPrice);
      if (itemAvgPrice !== null) {
        agg.avgPriceWeightedSum += itemAvgPrice * totalOrdersCount;
        agg.avgPriceBaseSum += totalOrdersCount;
      }
      const currentPrice = toOptionalNumber(item.CurrentPrice ?? item.currentPrice);
      const currentDiscount = toOptionalNumber(item.CurrentDiscount ?? item.currentDiscount);
      const currentInventoryDate = toDateKeyFromAny(item.CurrentInventoryDate ?? item.currentInventoryDate);
      if (currentPrice !== null || currentDiscount !== null) {
        const shouldUseCurrentPrice = !agg.currentInventoryDate
          || !currentInventoryDate
          || currentInventoryDate >= agg.currentInventoryDate;
        if (shouldUseCurrentPrice) {
          agg.currentPrice = currentPrice;
          agg.currentDiscount = currentDiscount;
          agg.currentInventoryDate = currentInventoryDate || agg.currentInventoryDate;
        }
      }
      const costPerOrder = toNumber(item.Cost ?? item.cost);
      agg.costSum += costPerOrder * totalOrdersCount;
      agg.keepingSum += toNumber(item.KeepingAtDate ?? item.keepingAtDate ?? item.Keeping ?? item.keeping);
      const commissionPercent = toOptionalNumber(item.Commission ?? item.commission);
      if (commissionPercent !== null) {
        agg.commissionWeightedSum += itemOrderSum * commissionPercent;
        agg.commissionBaseSum += itemOrderSum;
      }
      const acquiringRate = toOptionalNumber(item.acquiringRate ?? item.AcquiringRate);
      if (acquiringRate !== null) {
        agg.acquiringWeightedSum += itemOrderSum * acquiringRate;
        agg.acquiringBaseSum += itemOrderSum;
      }
      const logistics = getLogisticsTotalsFromItem(item);
      agg.logisticsDeliveredKnownSum += logistics.delivered;
      agg.logisticsReturnBaseKnownSum += logistics.cancelBase;
      const itemDateKey = getItemDateKey(item);
      const itemStock = toOptionalNumber(item.Quantity ?? item.quantity);
      if (itemDateKey && itemStock !== null) {
        const stockEntityKey = getStockEntityKeyFromItem(item);
        if (stockEntityKey) {
          const stockByEntity = agg.stockByDate.get(itemDateKey) ?? new Map();
          const prevStock = stockByEntity.get(stockEntityKey);
          if (prevStock === undefined || itemStock > prevStock) {
            stockByEntity.set(stockEntityKey, itemStock);
          }
          agg.stockByDate.set(itemDateKey, stockByEntity);
        }
      }
    });

    const groupedData = [];
    groupedMap.forEach(agg => {
      const knownOrders = agg.knownOrdersSum;
      const missingOrders = agg.missingOrdersSum;
      const avgDeliveredRate = resolveLogisticsRate(agg.logisticsDeliveredKnownSum, knownOrders);
      const avgReturnRate = resolveLogisticsRate(agg.logisticsReturnBaseKnownSum, knownOrders);
      const logisticsDelivered = agg.logisticsDeliveredKnownSum + (missingOrders * avgDeliveredRate);
      const logisticsReturnBase = agg.logisticsReturnBaseKnownSum + (missingOrders * avgReturnRate);
      const latestStockDate = Array.from(agg.stockByDate.keys()).sort().at(-1) ?? null;
      const stockByEntity = latestStockDate ? agg.stockByDate.get(latestStockDate) : null;
      const stock = stockByEntity
        ? Array.from(stockByEntity.values()).reduce((sum, value) => sum + toNumber(value), 0)
        : null;

      groupedData.push({
        rowKey: agg.rowKey,
        vendorCode: agg.vendorCode,
        productId: agg.productId,
        nmID: agg.nmID,
        orderSum: agg.orderSum,
        adSpend: agg.adSpendSum,
        Orders: agg.OrdersSum,
        openCount: agg.openCountSum,
        cartCount: agg.cartCountSum,
        addToCartPercent: agg.addToCartPercentBaseSum > 0
          ? agg.addToCartPercentWeightedSum / agg.addToCartPercentBaseSum
          : (agg.addToCartPercentFallbackCount > 0
            ? agg.addToCartPercentFallbackSum / agg.addToCartPercentFallbackCount
            : null),
        stock,
        knownOrders,
        missingOrders,
        avgPrice: agg.avgPriceBaseSum ? agg.avgPriceWeightedSum / agg.avgPriceBaseSum : null,
        currentPrice: agg.currentPrice,
        currentDiscount: agg.currentDiscount,
        currentInventoryDate: agg.currentInventoryDate,
        cost: agg.costSum,
        keeping: agg.keepingSum,
        commissionPercent: agg.commissionBaseSum ? agg.commissionWeightedSum / agg.commissionBaseSum : null,
        acquiringRate: agg.acquiringBaseSum ? agg.acquiringWeightedSum / agg.acquiringBaseSum : null,
        logisticsDelivered,
        logisticsReturnBase,
        logisticsDeliveryRateUsed: avgDeliveredRate,
        logisticsReturnRateUsed: avgReturnRate,
        profit: 0
      });
    });
    return groupedData;
  };

  const aggregateOrdersByDateForProduct = (data, productId, vendorCode, startKey, endKey, rowKey = '', nmId = null) => {
    const normalized = Array.isArray(data) ? data : [];
    const groupedMap = new Map();
    const targetProductId = toOptionalNumber(productId);
    const targetNmId = toOptionalNumber(nmId);
    const targetVendorCode = String(vendorCode ?? '').trim();
    const targetRowKey = String(rowKey ?? '');

    normalized.forEach(item => {
      const itemDateKey = getItemDateKey(item);
      if (!itemDateKey) return;
      if (startKey && itemDateKey < startKey) return;
      if (endKey && itemDateKey > endKey) return;

      const itemProductId = resolveProductId(item);
      const itemVendorCode = item.vendorCode ?? item.VendorCode ?? item.ProductName ?? '';
      const normalizedItemVendorCode = String(itemVendorCode).trim();
      const itemNmId = resolveNmId(item);
      const itemRowKey = getAggregationKeyFromItem(item);
      const isSameProduct = Boolean(
        (targetRowKey && itemRowKey === targetRowKey)
        || (targetProductId !== null && itemProductId !== null && itemProductId === targetProductId)
        || (targetNmId !== null && itemNmId !== null && itemNmId === targetNmId)
        || (targetVendorCode && normalizedItemVendorCode === targetVendorCode)
      );
      if (!isSameProduct) return;

      let agg = groupedMap.get(itemDateKey);
      if (!agg) {
        agg = {
          date: itemDateKey,
          vendorCode: itemVendorCode || vendorCode,
          productId: targetProductId ?? itemProductId,
          OrdersSum: 0,
          openCountSum: 0,
          cartCountSum: 0,
          addToCartPercentWeightedSum: 0,
          addToCartPercentBaseSum: 0,
          addToCartPercentFallbackSum: 0,
          addToCartPercentFallbackCount: 0,
          knownOrdersSum: 0,
          missingOrdersSum: 0,
          orderSum: 0,
          adSpendSum: 0,
          avgPriceWeightedSum: 0,
          avgPriceBaseSum: 0,
          costSum: 0,
          keepingSum: 0,
          commissionWeightedSum: 0,
          commissionBaseSum: 0,
          acquiringWeightedSum: 0,
          acquiringBaseSum: 0,
          logisticsDeliveredKnownSum: 0,
          logisticsReturnBaseKnownSum: 0
        };
        groupedMap.set(itemDateKey, agg);
      }

      const knownOrdersCount = getKnownOrdersCountFromItem(item);
      const totalOrdersCount = getTotalOrdersCountFromItem(item);
      const missingOrdersCount = Math.max(0, totalOrdersCount - knownOrdersCount);
      const itemOrderSum = toNumber(item.orderSum ?? item.OrderSum);
      const itemOpenCount = toNumber(item.openCount ?? item.OpenCount);
      const itemCartCount = toNumber(item.cartCount ?? item.CartCount);
      const itemAddToCartPercent = toOptionalNumber(item.addToCartPercent ?? item.AddToCartPercent);

      agg.OrdersSum += totalOrdersCount;
      agg.openCountSum += itemOpenCount;
      agg.cartCountSum += itemCartCount;
      if (itemAddToCartPercent !== null) {
        agg.addToCartPercentFallbackSum += itemAddToCartPercent;
        agg.addToCartPercentFallbackCount += 1;
        if (itemOpenCount > 0) {
          agg.addToCartPercentWeightedSum += itemAddToCartPercent * itemOpenCount;
          agg.addToCartPercentBaseSum += itemOpenCount;
        }
      }
      agg.knownOrdersSum += knownOrdersCount;
      agg.missingOrdersSum += missingOrdersCount;
      agg.orderSum += itemOrderSum;
      agg.adSpendSum += toNumber(item.adSpend ?? item.AdSpend);
      const itemAvgPrice = toOptionalNumber(item.avgPrice ?? item.AvgPrice);
      if (itemAvgPrice !== null) {
        agg.avgPriceWeightedSum += itemAvgPrice * totalOrdersCount;
        agg.avgPriceBaseSum += totalOrdersCount;
      }
      agg.costSum += toNumber(item.Cost ?? item.cost) * totalOrdersCount;
      agg.keepingSum += toNumber(item.KeepingAtDate ?? item.keepingAtDate ?? item.Keeping ?? item.keeping);

      const commissionPercent = toOptionalNumber(item.Commission ?? item.commission);
      if (commissionPercent !== null) {
        agg.commissionWeightedSum += itemOrderSum * commissionPercent;
        agg.commissionBaseSum += itemOrderSum;
      }

      const acquiringRate = toOptionalNumber(item.acquiringRate ?? item.AcquiringRate);
      if (acquiringRate !== null) {
        agg.acquiringWeightedSum += itemOrderSum * acquiringRate;
        agg.acquiringBaseSum += itemOrderSum;
      }

      const logistics = getLogisticsTotalsFromItem(item);
      agg.logisticsDeliveredKnownSum += logistics.delivered;
      agg.logisticsReturnBaseKnownSum += logistics.cancelBase;
    });

    const groupedData = [];
    groupedMap.forEach(agg => {
      const knownOrders = agg.knownOrdersSum;
      const missingOrders = agg.missingOrdersSum;
      const avgDeliveredRate = resolveLogisticsRate(agg.logisticsDeliveredKnownSum, knownOrders);
      const avgReturnRate = resolveLogisticsRate(agg.logisticsReturnBaseKnownSum, knownOrders);
      const logisticsDelivered = agg.logisticsDeliveredKnownSum + (missingOrders * avgDeliveredRate);
      const logisticsReturnBase = agg.logisticsReturnBaseKnownSum + (missingOrders * avgReturnRate);

      groupedData.push({
        date: agg.date,
        rowKey: rowKey || `vendor:${agg.vendorCode || vendorCode}`,
        vendorCode: agg.vendorCode || vendorCode,
        productId: agg.productId,
        orderSum: agg.orderSum,
        adSpend: agg.adSpendSum,
        Orders: agg.OrdersSum,
        openCount: agg.openCountSum,
        cartCount: agg.cartCountSum,
        addToCartPercent: agg.addToCartPercentBaseSum > 0
          ? agg.addToCartPercentWeightedSum / agg.addToCartPercentBaseSum
          : (agg.addToCartPercentFallbackCount > 0
            ? agg.addToCartPercentFallbackSum / agg.addToCartPercentFallbackCount
            : null),
        avgPrice: agg.avgPriceBaseSum ? agg.avgPriceWeightedSum / agg.avgPriceBaseSum : null,
        cost: agg.costSum,
        keeping: agg.keepingSum,
        commissionPercent: agg.commissionBaseSum ? agg.commissionWeightedSum / agg.commissionBaseSum : null,
        acquiringRate: agg.acquiringBaseSum ? agg.acquiringWeightedSum / agg.acquiringBaseSum : null,
        logisticsDelivered,
        logisticsReturnBase
      });
    });

    return groupedData.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  };

  const filterOrdersByRange = (items, startKey, endKey) => {
    if (!startKey || !endKey) return [];
    return items.filter(item => {
      const dateKey = getItemDateKey(item);
      if (!dateKey) return false;
      return dateKey >= startKey && dateKey <= endKey;
    });
  };

  const buildDailyOpenCountHistoryByRowKey = (items) => {
    const historyByRowKey = new Map();
    if (!Array.isArray(items)) return historyByRowKey;
    items.forEach((item) => {
      const rowKey = getAggregationKeyFromItem(item);
      const dateKey = getItemDateKey(item);
      if (!rowKey || !dateKey) return;
      const openCount = toNumber(item.openCount ?? item.OpenCount);
      const openCountByDate = historyByRowKey.get(rowKey) ?? new Map();
      openCountByDate.set(dateKey, toNumber(openCountByDate.get(dateKey)) + openCount);
      historyByRowKey.set(rowKey, openCountByDate);
    });
    return historyByRowKey;
  };

  const buildAddToCartPercentHighlightMap = (items, keyGetter) => {
    const normalized = Array.isArray(items) ? items : [];
    const prepared = [];

    normalized.forEach((item) => {
      const key = String(keyGetter(item) ?? '');
      const value = toOptionalNumber(item?.addToCartPercent);
      if (!key || value === null || value === 0) return;
      prepared.push({key, value});
    });

    if (prepared.length < 2) return new Map();

    const highlightCount = Math.max(1, Math.round(prepared.length * 0.2));
    const sorted = [...prepared].sort((left, right) => left.value - right.value);
    const lowLimit = Math.min(highlightCount, sorted.length);
    const highStart = Math.max(lowLimit, sorted.length - highlightCount);
    const map = new Map();

    for (let index = 0; index < lowLimit; index += 1) {
      map.set(sorted[index].key, 'analytics-subsum--extreme-low');
    }
    for (let index = highStart; index < sorted.length; index += 1) {
      map.set(sorted[index].key, 'analytics-subsum--extreme-high');
    }
    return map;
  };

  const currentPeriodRange = computed(() => normalizeRangeKeys(getStartDate(), getEndDate()));
  const previousPeriodRange = computed(() => {
    const {startKey, endKey} = currentPeriodRange.value;
    return getPreviousRangeByKeys(startKey, endKey);
  });

  const ordersForRange = computed(() => {
    const {startKey, endKey} = currentPeriodRange.value;
    return filterOrdersByRange(unref(ordersSource), startKey, endKey);
  });

  const rows = computed(() => aggregateOrdersByProduct(ordersForRange.value));

  const getBuyoutWindowByAnchorKey = (anchorKey) => {
    if (!anchorKey) return {startKey: '', endKey: ''};
    const anchorDate = new Date(`${anchorKey}T00:00:00`);
    if (Number.isNaN(anchorDate.getTime())) return {startKey: '', endKey: ''};
    const end = startOfDay(subDays(anchorDate, BUYOUT_LAG_END_DAYS));
    const start = startOfDay(subDays(anchorDate, BUYOUT_LAG_START_DAYS));
    return {startKey: toDateKey(start), endKey: toDateKey(end)};
  };

  const getBuyoutWindow = () => {
    if (!getEndDate()) {
      return {startKey: '', endKey: ''};
    }
    const anchorKey = toDateKeyFromAny(getEndDate());
    return getBuyoutWindowByAnchorKey(anchorKey);
  };

  const buyoutWindow = computed(() => getBuyoutWindow());

  const resolveRowProductId = (row) => {
    const direct = resolveProductId(row);
    if (direct) return direct;
    const vendorCode = row?.vendorCode;
    if (!vendorCode) return null;
    return productsByName.value.get(vendorCode) ?? null;
  };

  const extractBuyoutPercent = (item) => {
    return toOptionalNumber(
      item?.buyoutPercent ?? item?.BuyoutPercent ?? item?.buyoutsPercent ?? item?.BuyoutsPercent
    );
  };

  const computeBuyoutByProduct = (items, startKey, endKey) => {
    const map = new Map();
    if (!Array.isArray(items)) return map;
    items.forEach(item => {
      const productId = resolveProductId(item);
      if (!productId) return;
      const dateKey = getItemDateKey(item);
      if (!dateKey) return;
      if (startKey && dateKey < startKey) return;
      if (endKey && dateKey > endKey) return;
      const value = extractBuyoutPercent(item);
      if (value === null) return;
      const orders = Math.max(0, toNumber(getTotalOrdersCountFromItem(item)));
      if (orders <= 0) return;
      const entry = map.get(productId) ?? {sum: 0, count: 0};
      entry.sum += value;
      entry.count += 1;
      map.set(productId, entry);
    });
    const result = new Map();
    map.forEach((entry, productId) => {
      result.set(productId, entry.count ? entry.sum / entry.count : null);
    });
    return result;
  };

  const buildBuyoutObservationsByProduct = (items) => {
    const byProduct = new Map();
    if (!Array.isArray(items)) return byProduct;
    items.forEach(item => {
      const productId = resolveProductId(item);
      if (!productId) return;
      const dateKey = getItemDateKey(item);
      if (!dateKey) return;
      const value = extractBuyoutPercent(item);
      if (value === null) return;
      const orders = Math.max(0, toNumber(getTotalOrdersCountFromItem(item)));
      if (orders <= 0) return;
      const list = byProduct.get(productId) ?? [];
      list.push({dateKey, value});
      byProduct.set(productId, list);
    });
    byProduct.forEach(list => {
      list.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    });
    return byProduct;
  };

  const getRollingBuyoutAverageForDate = (observations, anchorKey) => {
    if (!Array.isArray(observations) || !observations.length || !anchorKey) return null;
    const {startKey, endKey} = getBuyoutWindowByAnchorKey(anchorKey);
    if (!startKey || !endKey) return null;
    let sum = 0;
    let count = 0;
    observations.forEach(item => {
      if (item.dateKey < startKey || item.dateKey > endKey) return;
      sum += item.value;
      count += 1;
    });
    return count ? sum / count : null;
  };

  const getBuyoutAverageFromObservations = (observations) => {
    if (!Array.isArray(observations) || !observations.length) return null;
    let sum = 0;
    let count = 0;
    observations.forEach(item => {
      const value = toOptionalNumber(item?.value);
      if (value === null) return;
      sum += value;
      count += 1;
    });
    return count ? sum / count : null;
  };

  const buyoutByProduct = computed(() => {
    const {startKey, endKey} = buyoutWindow.value;
    return computeBuyoutByProduct(unref(ordersSource), startKey, endKey);
  });

  const buyoutObservationsByProduct = computed(() => buildBuyoutObservationsByProduct(unref(ordersSource)));

  const getBuyoutEntry = (row) => {
    const productId = resolveRowProductId(row);
    if (!productId) {
      return {status: 'error', average: null, error: 'Недостаточно данных для оценки выкупа'};
    }
    if (unref(loading)) {
      return {status: 'loading', average: null, error: ''};
    }
    if (unref(error)) {
      return {status: 'error', average: null, error: unref(error)};
    }
    const rowOrders = toOptionalNumber(row?.Orders);
    const rowOrderSum = toOptionalNumber(row?.orderSum);
    if (rowOrders !== null && rowOrders <= 0 && (rowOrderSum === null || rowOrderSum <= 0)) {
      return {status: 'ready', average: null, error: ''};
    }
    const rowDateKey = toDateKeyFromAny(row?.date);
    if (rowDateKey && (rowOrders === null || rowOrders <= 0)) {
      return {status: 'ready', average: null, error: ''};
    }
    const observations = buyoutObservationsByProduct.value.get(productId) ?? [];
    if (rowDateKey && observations.length) {
      const rollingAverage = getRollingBuyoutAverageForDate(observations, rowDateKey);
      if (rollingAverage !== null) {
        return {status: 'ready', average: rollingAverage, error: ''};
      }
    }
    if (buyoutByProduct.value.has(productId)) {
      return {status: 'ready', average: buyoutByProduct.value.get(productId), error: ''};
    }
    if (observations.length) {
      const observationsAverage = getBuyoutAverageFromObservations(observations);
      if (observationsAverage !== null) {
        return {status: 'ready', average: observationsAverage, error: ''};
      }
    }
    return {status: 'error', average: null, error: 'Недостаточно данных для оценки выкупа'};
  };

  const getBuyoutAverage = (row) => getBuyoutEntry(row)?.average ?? null;
  const getBuyoutError = (row) => getBuyoutEntry(row)?.error ?? '';
  const isBuyoutLoading = (row) => getBuyoutEntry(row)?.status === 'loading';

  const getOrderSumValue = (row) => toOptionalNumber(row?.orderSum);
  const getAdSpendValue = (row) => toOptionalNumber(row?.adSpend);
  const getOrderCountValue = (row) => toOptionalNumber(row?.Orders);
  const getOpenCountValue = (row) => toOptionalNumber(row?.openCount);
  const getCartCountValue = (row) => toOptionalNumber(row?.cartCount);
  const getAddToCartPercentValue = (row) => toOptionalNumber(row?.addToCartPercent);
  const getCostValue = (row) => toOptionalNumber(row?.cost);
  const getKeepingValue = (row) => toOptionalNumber(
    row?.keeping ?? row?.KeepingAtDate ?? row?.keepingAtDate ?? row?.Keeping
  );
  const getCommissionPercentValue = (row) => toOptionalNumber(row?.commissionPercent);
  const getAcquiringRateValue = (row) => toOptionalNumber(row?.acquiringRate);

  const getIntermediateProfit = (row) => {
    const orderSum = getOrderSumValue(row);
    if (orderSum === null) return null;
    if (orderSum <= 0) return 0;
    const buyoutPercent = toOptionalNumber(getBuyoutAverage(row));
    if (buyoutPercent === null) return null;
    return orderSum * buyoutPercent / 100;
  };

  const getBuyoutOrderSum = (row) => {
    const amount = getIntermediateProfit(row);
    if (amount === null) return null;
    return toMoneyInt(amount);
  };

  const getBuyoutOrderSumAfterCommission = (row) => {
    const buyoutAmount = getIntermediateProfit(row);
    const commissionAmount = getCommissionAmount(row);
    if (buyoutAmount === null || commissionAmount === null) return null;
    return toMoneyInt(buyoutAmount - commissionAmount);
  };

  const getBuyoutCount = (row) => {
    const orders = getOrderCountValue(row);
    if (orders === null) return null;
    if (orders <= 0) return 0;
    const buyoutPercent = toOptionalNumber(getBuyoutAverage(row));
    if (buyoutPercent === null) return null;
    return orders * buyoutPercent / 100;
  };

  const getNonBuyoutAmount = (row) => {
    const orderSum = getOrderSumValue(row);
    if (orderSum === null) return null;
    if (orderSum <= 0) return 0;
    const intermediate = getIntermediateProfit(row);
    if (intermediate === null) return null;
    return orderSum - intermediate;
  };

  const getTaxAmount = (row) => {
    const buyoutAmount = getIntermediateProfit(row);
    if (buyoutAmount === null) return null;
    if (buyoutAmount <= 0) return 0;
    return buyoutAmount * TAX_RATE;
  };

  const getDisplayOrderSum = (row) => toMoneyInt(getOrderSumValue(row));
  const getDisplayAdSpendTotal = (row) => toMoneyInt(toNumber(getAdSpendValue(row)));
  const getDisplayNonBuyout = (row) => toMoneyInt(getNonBuyoutAmount(row));
  const getDisplayTax = (row) => toMoneyInt(getTaxAmount(row));

  const getCostPerOrderValue = (row) => {
    const totalCost = getCostValue(row);
    const orders = getOrderCountValue(row);
    if (totalCost === null || orders === null) return null;
    if (orders <= 0) return 0;
    return totalCost / orders;
  };

  const getDisplayCostPerOrder = (row) => toMoneyInt(getCostPerOrderValue(row));

  const getDisplayCostTotal = (row) => {
    const orders = getOrderCountValue(row);
    if (orders !== null && orders <= 0) return 0;
    const perOrder = getDisplayCostPerOrder(row);
    const buyoutCount = getBuyoutCount(row);
    if (perOrder === null || buyoutCount === null) return null;
    return toMoneyInt(perOrder * buyoutCount);
  };

  const getDisplayKeepingTotal = (row) => {
    const keeping = getKeepingValue(row);
    if (keeping === null) return null;
    return toMoneyInt(keeping);
  };

  const getCommissionAmount = (row) => {
    const buyoutAmount = getIntermediateProfit(row);
    if (buyoutAmount === null) return null;
    if (buyoutAmount <= 0) return 0;
    const commissionPercent = getCommissionPercentValue(row);
    if (commissionPercent === null) return null;
    return buyoutAmount * commissionPercent / 100;
  };

  const getDisplayCommissionTotal = (row) => {
    const commission = getCommissionAmount(row);
    if (commission === null) return null;
    return toMoneyInt(commission);
  };

  const getAcquiringAmount = (row) => {
    const buyoutAmount = getIntermediateProfit(row);
    if (buyoutAmount === null) return null;
    if (buyoutAmount <= 0) return 0;
    const acquiringRate = getAcquiringRateValue(row);
    if (acquiringRate === null) return null;
    return buyoutAmount * acquiringRate / 100;
  };

  const getDisplayAcquiringTotal = (row) => {
    const acquiring = getAcquiringAmount(row);
    if (acquiring === null) return null;
    return toMoneyInt(acquiring);
  };

  const getLogisticsDeliveredValue = (row) => toOptionalNumber(row?.logisticsDelivered);
  const getLogisticsReturnBaseValue = (row) => toOptionalNumber(row?.logisticsReturnBase);

  const getLogisticsReturnExpected = (row) => {
    const base = getLogisticsReturnBaseValue(row);
    if (base === null) return null;
    const orders = getOrderCountValue(row);
    if (base <= 0 || (orders !== null && orders <= 0)) return 0;
    const buyoutPercent = toOptionalNumber(getBuyoutAverage(row));
    if (buyoutPercent === null) return null;
    const nonBuyoutPercent = Math.max(0, 100 - buyoutPercent);
    return base * nonBuyoutPercent / 100;
  };

  const getLogisticsTotal = (row) => {
    const delivered = getLogisticsDeliveredValue(row);
    const orders = getOrderCountValue(row);
    if (delivered === null && orders !== null && orders <= 0) return 0;
    if (delivered === null) return null;
    return delivered;
  };

  const getLogisticsTotalWithReturns = (row) => {
    const delivered = getLogisticsTotal(row);
    const returns = getLogisticsReturnExpected(row);
    if (delivered === null || returns === null) return null;
    return delivered + returns;
  };

  const getDisplayLogisticsTotal = (row) => {
    const total = getLogisticsTotal(row);
    if (total === null) return null;
    return toMoneyInt(total);
  };

  const getDisplayLogisticsTotalWithReturns = (row) => {
    const total = getLogisticsTotalWithReturns(row);
    if (total === null) return null;
    return toMoneyInt(total);
  };

  const getLogisticsAverageValue = (row) => {
    const logisticsTotal = getDisplayLogisticsTotal(row);
    const orders = getOrderCountValue(row);
    if (logisticsTotal === null || orders === null || orders <= 0) return null;
    return logisticsTotal / orders;
  };

  const getLogisticsAverageRawValue = (row) => {
    const logisticsTotal = getLogisticsTotal(row);
    const orders = getOrderCountValue(row);
    if (logisticsTotal === null || orders === null || orders <= 0) return null;
    return logisticsTotal / orders;
  };

  const getProfitValue = (row) => {
    const orderSum = getDisplayOrderSum(row);
    const adSpend = getDisplayAdSpendTotal(row);
    const nonBuyout = getDisplayNonBuyout(row);
    const tax = getDisplayTax(row);
    const cost = getDisplayCostTotal(row);
    const keeping = getDisplayKeepingTotal(row);
    const commission = getDisplayCommissionTotal(row);
    const acquiring = getDisplayAcquiringTotal(row);
    const logistics = getDisplayLogisticsTotal(row);
    if (orderSum === null || nonBuyout === null || tax === null || cost === null || keeping === null || commission === null || acquiring === null || logistics === null) {
      return null;
    }
    return orderSum - nonBuyout - tax - cost - keeping - commission - acquiring - adSpend - logistics;
  };

  const getProfitPerUnitValue = (row) => {
    const profit = getProfitValue(row);
    const orders = getOrderCountValue(row);
    if (profit === null || orders === null || orders <= 0) return null;
    return profit / orders;
  };

  const getMarginValue = (row) => {
    const profit = getProfitValue(row);
    const buyoutAmount = getIntermediateProfit(row);
    if (profit === null || buyoutAmount === null || buyoutAmount === 0) return null;
    return (profit / buyoutAmount) * 100;
  };

  const getNegativeProfitCellStyle = (value) => {
    const profit = toOptionalNumber(value);
    if (profit === null || profit >= 0) return null;
    return {backgroundColor: 'rgb(240 190 242)'};
  };

  const getColumnHeatStats = (values) => {
    let maxPositive = 0;
    let minNegative = 0;
    values.forEach((value) => {
      const num = toOptionalNumber(value);
      if (num === null || num === 0) return;
      if (num > 0 && num > maxPositive) {
        maxPositive = num;
      }
      if (num < 0 && num < minNegative) {
        minNegative = num;
      }
    });
    return {maxPositive, minNegative};
  };

  const getCombinedRange = () => {
    const {startKey: currentStartKey, endKey: currentEndKey} = currentPeriodRange.value;
    if (!currentStartKey || !currentEndKey) return null;
    const {startKey: buyoutStartKey} = buyoutWindow.value;
    const {startKey: previousStartKey} = getPreviousRangeByKeys(currentStartKey, currentEndKey);
    const maxDrawerDays = Math.max(...ANALYTICS_DRAWER_RANGE_PRESETS.map(preset => preset.days));
    const drawerStartKey = getAnalyticsDrawerRangeStartKey(currentEndKey, maxDrawerDays);
    const drawerBuyoutHistoryStartKey = shiftDateKeyBack(drawerStartKey, BUYOUT_LAG_START_DAYS);
    let startKey = currentStartKey;
    if (previousStartKey && previousStartKey < startKey) {
      startKey = previousStartKey;
    }
    if (buyoutStartKey && buyoutStartKey < startKey) {
      startKey = buyoutStartKey;
    }
    if (drawerBuyoutHistoryStartKey && drawerBuyoutHistoryStartKey < startKey) {
      startKey = drawerBuyoutHistoryStartKey;
    }
    if (drawerStartKey && drawerStartKey < startKey) {
      startKey = drawerStartKey;
    }
    return {startKey, endKey: currentEndKey};
  };

  const fetchOrdersByProduct = async () => {
    const combined = getCombinedRange();
    if (!combined) {
      ownFetchSeq += 1;
      ownOrders.value = [];
      ownError.value = '';
      ownLoading.value = false;
      return;
    }
    const params = {
      startDate: combined.startKey,
      endDate: combined.endKey
    };
    const productIdFilter = getProductIdFilter();
    if (productIdFilter !== null && productIdFilter !== undefined && productIdFilter !== '') {
      params.ProductID = productIdFilter;
    }
    const cached = getCachedOrders(params);
    if (cached) {
      ownFetchSeq += 1;
      ownOrders.value = cached;
      ownError.value = '';
      ownLoading.value = false;
      return;
    }
    const requestId = ++ownFetchSeq;
    ownLoading.value = true;
    ownError.value = '';
    try {
      const response = await api.get('/api/analytics/orders-by-product', {params});
      if (requestId !== ownFetchSeq) return;
      const data = Array.isArray(response.data) ? response.data : [];
      setCachedOrders(params, data);
      ownOrders.value = data;
    } catch (err) {
      if (requestId !== ownFetchSeq) return;
      ownError.value = 'Не удалось загрузить данные продаж';
      ownOrders.value = [];
      console.error('Ошибка при получении данных о продажах:', err);
    } finally {
      if (requestId === ownFetchSeq) {
        ownLoading.value = false;
      }
    }
  };

  return {
    // constants
    TAX_RATE,
    DEFAULT_MISSING_LOGISTICS_RATE,
    BUYOUT_LAG_START_DAYS,
    BUYOUT_LAG_END_DAYS,
    TRAFFIC_BASELINE_DAYS,
    ANALYTICS_DRAWER_RANGE_PRESETS,
    // state
    ordersSource,
    loading,
    error,
    usesExternalOrders,
    fetchOrdersByProduct,
    getCombinedRange,
    // primitives
    toNumber,
    toOptionalNumber,
    toMoneyInt,
    formatNumber,
    formatOptionalNumber,
    formatPercent,
    formatCurrency,
    formatSignedCurrency,
    formatSignedPercent,
    getDeltaPercent,
    getTrendClassByPercent,
    formatDeltaPercentShort,
    getDeltaDisplay,
    getDeviationDisplay,
    formatDateDay,
    formatDateShort,
    // dates
    toDateKey,
    toDateKeyFromAny,
    normalizeRangeKeys,
    shiftDateKeyBack,
    getAnalyticsDrawerRangeStartKey,
    getRangeLengthDays,
    getPreviousRangeByKeys,
    // ids/aggregation
    resolveProductId,
    resolveNmId,
    getWildberriesProductUrl,
    getAggregationKeyFromItem,
    getItemDateKey,
    getStockEntityKeyFromItem,
    getKnownOrdersCountFromItem,
    getTotalOrdersCountFromItem,
    getLogisticsTotalsFromItem,
    resolveLogisticsRate,
    productsByName,
    aggregateOrdersByProduct,
    aggregateOrdersByDateForProduct,
    filterOrdersByRange,
    buildDailyOpenCountHistoryByRowKey,
    buildAddToCartPercentHighlightMap,
    // ranges
    currentPeriodRange,
    previousPeriodRange,
    ordersForRange,
    rows,
    // buyout
    getBuyoutWindowByAnchorKey,
    getBuyoutWindow,
    buyoutWindow,
    extractBuyoutPercent,
    computeBuyoutByProduct,
    buildBuyoutObservationsByProduct,
    getRollingBuyoutAverageForDate,
    getBuyoutAverageFromObservations,
    buyoutByProduct,
    buyoutObservationsByProduct,
    resolveRowProductId,
    getBuyoutEntry,
    getBuyoutAverage,
    getBuyoutError,
    isBuyoutLoading,
    // value getters
    getOrderSumValue,
    getAdSpendValue,
    getOrderCountValue,
    getOpenCountValue,
    getCartCountValue,
    getAddToCartPercentValue,
    getCostValue,
    getKeepingValue,
    getCommissionPercentValue,
    getAcquiringRateValue,
    // profit chain
    getIntermediateProfit,
    getBuyoutOrderSum,
    getBuyoutOrderSumAfterCommission,
    getBuyoutCount,
    getNonBuyoutAmount,
    getTaxAmount,
    getDisplayOrderSum,
    getDisplayAdSpendTotal,
    getDisplayNonBuyout,
    getDisplayTax,
    getCostPerOrderValue,
    getDisplayCostPerOrder,
    getDisplayCostTotal,
    getDisplayKeepingTotal,
    getCommissionAmount,
    getDisplayCommissionTotal,
    getAcquiringAmount,
    getDisplayAcquiringTotal,
    getLogisticsDeliveredValue,
    getLogisticsReturnBaseValue,
    getLogisticsReturnExpected,
    getLogisticsTotal,
    getLogisticsTotalWithReturns,
    getDisplayLogisticsTotal,
    getDisplayLogisticsTotalWithReturns,
    getLogisticsAverageValue,
    getLogisticsAverageRawValue,
    getProfitValue,
    getProfitPerUnitValue,
    getMarginValue,
    getNegativeProfitCellStyle,
    getColumnHeatStats
  };
}
