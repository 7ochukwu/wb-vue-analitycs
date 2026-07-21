<template>
  <div class="analytics-table-wrapper">
    <div class="analytics-header">
      <h2 class="title-charts-container">Продажи</h2>
      <span v-if="loading" class="analytics-spinner" role="status" aria-label="Загрузка"></span>
    </div>
    <div class="controls-row analytics-controls">
      <div class="range-controls">
        <button
          v-for="preset in rangePresets"
          :key="preset.key"
          :class="{ active: isPresetActive(preset.key) }"
          @click="applyPreset(preset.key)"
        >
          {{ preset.label }}
        </button>
      </div>
      <div v-if="rows.length" class="analytics-summary">
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Сумма</div>
          <div class="analytics-summary-value">
            {{ formatCurrency(summaryOrderSum) }}
            <span class="analytics-subsum">
              <span v-if="summaryBuyoutLoading">/ ...</span>
              <span v-else-if="summaryBuyoutOrderSum === null">/ —</span>
              <span v-else>/ {{ formatCurrency(summaryBuyoutOrderSum) }}</span>
            </span>
          </div>
        </div>
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Заказы</div>
          <div class="analytics-summary-value">
            {{ formatNumber(summaryOrders) }} шт
            <span class="analytics-subsum">
              <span v-if="summaryBuyoutLoading">/ ...</span>
              <span v-else-if="summaryOrdersBuyout === null">/ —</span>
              <span v-else>/ {{ formatNumber(summaryOrdersBuyout, 2) }} шт</span>
            </span>
            <span
              v-if="summaryOrdersDeltaText"
              class="analytics-subsum analytics-subsum--trend"
              :class="summaryOrdersDeltaClass"
            >
              {{ summaryOrdersDeltaText }}
            </span>
          </div>
        </div>
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Прибыль</div>
          <div class="analytics-summary-value">
            <span v-if="summaryBuyoutLoading">...</span>
            <span v-else-if="summaryProfit === null">—</span>
            <span v-else>{{ formatCurrency(summaryProfit) }}</span>
          </div>
        </div>
        <div class="analytics-summary-item">
          <div class="analytics-summary-label">Марж.</div>
          <div class="analytics-summary-value">
            <span v-if="summaryBuyoutLoading">...</span>
            <span v-else-if="summaryMargin === null">—</span>
            <span v-else>{{ formatPercent(summaryMargin, 1) }}</span>
          </div>
        </div>
      </div>
    </div>
    <div v-if="!loading && error" class="analytics-state analytics-error">{{ error }}</div>
    <div v-else-if="!loading && !rows.length" class="analytics-state">Нет данных за выбранный период</div>
    <div v-else-if="rows.length" class="analytics-table-block">
      <div class="analytics-table-toolbar">
        <div ref="analyticsColumnsSettingsRef" class="analytics-columns-settings">
          <button
            class="analytics-columns-settings-toggle"
            type="button"
            aria-label="Настроить столбцы"
            :aria-expanded="analyticsColumnsSettingsOpen ? 'true' : 'false'"
            @click="toggleAnalyticsColumnsSettings"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19.14 12.94a7.49 7.49 0 0 0 .05-.94 7.49 7.49 0 0 0-.05-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.23 7.23 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.49-.42h-3.84a.5.5 0 0 0-.49.42l-.36 2.54c-.58.22-1.13.54-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.68 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.03.31-.05.62-.05.94 0 .32.02.63.05.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54a.5.5 0 0 0 .49.42h3.84a.5.5 0 0 0 .49-.42l.36-2.54c.58-.22 1.13-.54 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/>
            </svg>
          </button>
          <div v-if="analyticsColumnsSettingsOpen" class="analytics-columns-settings-popover">
            <div class="analytics-columns-settings-title">Столбцы</div>
            <div
              v-for="columnId in analyticsColumnOrderIds"
              :key="columnId"
              class="analytics-columns-settings-option"
              :class="{ 'analytics-columns-settings-option--drag-over': dragOverAnalyticsColumnId === columnId && draggedAnalyticsColumnId !== columnId }"
              draggable="true"
              @dragstart="handleAnalyticsColumnDragStart(columnId, $event)"
              @dragenter="handleAnalyticsColumnDragEnter(columnId)"
              @dragover="handleAnalyticsColumnDragOver(columnId, $event)"
              @drop="handleAnalyticsColumnDrop(columnId, $event)"
              @dragend="handleAnalyticsColumnDragEnd"
            >
              <span class="analytics-columns-settings-grip" aria-hidden="true">⋮⋮</span>
              <input v-model="visibleAnalyticsColumnIds" type="checkbox" :value="columnId">
              <span>{{ getAnalyticsColumnLabel(columnId) }}</span>
            </div>
            <div class="analytics-columns-settings-actions">
              <button type="button" @click="showAllAnalyticsColumns">Все</button>
              <button type="button" @click="resetAnalyticsColumns">Сброс</button>
            </div>
          </div>
        </div>
      </div>
      <div class="analytics-table-scroll">
      <table
        ref="analyticsTableRef"
        class="analytics-table"
        :class="{
          'analytics-table--custom-widths': hasCustomAnalyticsColumnWidths,
          'analytics-table--resizing': resizingAnalyticsColumnId
        }"
        :style="analyticsTableStyle"
      >
        <colgroup>
          <col :style="getAnalyticsColumnWidthStyle(ANALYTICS_PRODUCT_COLUMN_ID)">
          <col
            v-for="columnId in orderedVisibleAnalyticsColumnIds"
            :key="`col-${columnId}`"
            :style="getAnalyticsColumnWidthStyle(columnId)"
          >
        </colgroup>
        <thead>
        <tr>
          <th class="analytics-resizable-th">
            <button class="analytics-sort" type="button" @click="toggleSort('vendorCode')">
              Товар
              <span class="analytics-sort-indicator">{{ getSortIndicator('vendorCode') }}</span>
            </button>
            <span
              class="analytics-column-resizer"
              :class="{ 'analytics-column-resizer--active': resizingAnalyticsColumnId === ANALYTICS_PRODUCT_COLUMN_ID }"
              aria-hidden="true"
              title="Изменить ширину столбца"
              @pointerdown.stop.prevent="startAnalyticsColumnResize(ANALYTICS_PRODUCT_COLUMN_ID, $event)"
            ></span>
          </th>
          <th
            v-for="columnId in orderedVisibleAnalyticsColumnIds"
            :key="`head-${columnId}`"
            class="num analytics-resizable-th"
            :class="getAnalyticsColumnHeaderClass(columnId)"
          >
            <button class="analytics-sort analytics-sort--num" type="button" @click="toggleSort(columnId)">
              {{ getAnalyticsColumnLabel(columnId) }}
              <span class="analytics-sort-indicator">{{ getSortIndicator(columnId) }}</span>
            </button>
            <span
              class="analytics-column-resizer"
              :class="{ 'analytics-column-resizer--active': resizingAnalyticsColumnId === columnId }"
              aria-hidden="true"
              title="Изменить ширину столбца"
              @pointerdown.stop.prevent="startAnalyticsColumnResize(columnId, $event)"
            ></span>
          </th>
        </tr>
        </thead>
        <tbody>
        <tr class="analytics-summary-row">
          <td>Итого</td>
          <template v-for="columnId in orderedVisibleAnalyticsColumnIds" :key="`summary-${columnId}`">
            <td v-if="columnId === 'Orders'" class="num analytics-orders-col">
              <div class="analytics-value-pair">
                <span class="analytics-value-main">{{ formatNumber(summaryOrders) }} шт</span>
                <span class="analytics-value-extra">
                  <span class="analytics-subsum">
                    <span v-if="summaryBuyoutLoading">/ ...</span>
                    <span v-else-if="summaryOrdersBuyout === null">/ —</span>
                    <span v-else>/ {{ formatNumber(summaryOrdersBuyout, 2) }} шт</span>
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'openCount'" class="num">
              <div class="analytics-value-pair" :class="{ 'analytics-value-pair--no-extra': !isSingleDayTrafficDeviationMode }">
                <span class="analytics-value-main">{{ formatNumber(summaryOpenCount) }}</span>
                <span v-if="isSingleDayTrafficDeviationMode" class="analytics-value-extra">
                  <span
                    class="analytics-subsum analytics-subsum--trend"
                    :class="summaryTrafficDeviationClass"
                  >
                    {{ summaryTrafficDeviationText }}
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'cartCount'" class="num">
              <div class="analytics-value-pair">
                <span class="analytics-value-main">{{ formatNumber(summaryCartCount) }}</span>
                <span class="analytics-value-extra">
                  <span class="analytics-subsum">/ {{ formatPercent(summaryAddToCartPercent, 1) }}</span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'orderSum'" class="num">
              <div class="analytics-value-pair">
                <span class="analytics-value-main">{{ formatCurrency(summaryOrderSum) }}</span>
                <span class="analytics-value-extra">
                  <span class="analytics-subsum">
                    <span v-if="summaryBuyoutLoading">/ ...</span>
                    <span v-else>/ {{ formatCurrency(summaryBuyoutOrderSum) }}</span>
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'adSpend'" class="num analytics-ad-spend-col">{{ formatCurrency(summaryAdSpend) }}</td>
            <td v-else-if="columnId === 'avgPrice'" class="num">{{ summaryAvgPrice === null ? '—' : `${formatNumber(summaryAvgPrice)} ₽` }}</td>
            <td v-else-if="columnId === 'stock'" class="num">{{ summaryStock === null ? '—' : `${formatNumber(summaryStock)} шт` }}</td>
            <td v-else-if="columnId === 'buyoutPercent'" class="num">
              <span v-if="summaryBuyoutLoading">...</span>
              <span v-else>{{ formatPercent(summaryBuyoutPercent, 1) }}</span>
            </td>
            <td v-else-if="columnId === 'logisticsAvg'" class="num analytics-logistics-col">
              <div class="analytics-value-pair">
                <span class="analytics-value-main">
                  <span v-if="summaryBuyoutLoading">...</span>
                  <span v-else>{{ formatCurrency(summaryLogisticsTotalWithReturns) }}</span>
                </span>
                <span class="analytics-value-extra">
                  <span class="analytics-subsum">
                    <span v-if="summaryBuyoutLoading">/ ...</span>
                    <span v-else>/ {{ formatCurrency(summaryLogisticsAvg, 2) }}</span>
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'commission'" class="num">
              <span v-if="summaryBuyoutLoading">...</span>
              <span v-else>{{ formatCurrency(summaryCommission) }}</span>
            </td>
            <td v-else-if="columnId === 'profit'" class="num analytics-profit-col" :style="getNegativeProfitCellStyle(summaryProfitRaw)">
              <span v-if="summaryBuyoutLoading">...</span>
              <span v-else>{{ formatCurrency(summaryProfit) }}</span>
            </td>
            <td v-else-if="columnId === 'margin'" class="num">
              <span v-if="summaryBuyoutLoading">...</span>
              <span v-else>{{ formatPercent(summaryMargin, 1) }}</span>
            </td>
            <td v-else-if="columnId === 'roi'" class="num">
              <span v-if="summaryBuyoutLoading">...</span>
              <span v-else>{{ formatPercent(summaryRoi, 1) }}</span>
            </td>
          </template>
        </tr>
        <tr v-for="row in sortedRows" :key="row.rowKey ?? row.vendorCode" :class="{ 'analytics-row--ignored': ignoredRowKeys.has(row.rowKey) }">
          <td class="analytics-product-cell">
            <div class="analytics-product-cell-content">
              <a
                v-if="getWildberriesProductUrl(row)"
                class="analytics-wb-link"
                :href="getWildberriesProductUrl(row)"
                target="_blank"
                rel="noopener noreferrer"
                :aria-label="`Открыть товар ${row.vendorCode} на Wildberries`"
                :title="`Открыть на Wildberries: ${resolveNmId(row)}`"
                @click.stop
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M14 3h7v7h-2V6.41l-9.3 9.3-1.4-1.42 9.29-9.29H14V3z"></path>
                  <path d="M5 5h6v2H7v10h10v-4h2v6H5V5z"></path>
                </svg>
              </a>
              <button
                class="analytics-ignore-btn"
                :class="{ 'analytics-ignore-btn--active': ignoredRowKeys.has(row.rowKey) }"
                type="button"
                :title="ignoredRowKeys.has(row.rowKey) ? 'Вернуть в расчёт' : 'Исключить из расчёта'"
                :aria-label="ignoredRowKeys.has(row.rowKey) ? 'Вернуть товар в расчёт' : 'Исключить товар из расчёта'"
                @click.stop="toggleIgnoreRow(row.rowKey)"
              >
                ×
              </button>
              <button
                class="analytics-tag analytics-tag-button"
                type="button"
                @click="openAnalyticsDrawer(row)"
              >
                {{ row.vendorCode }}
              </button>
            </div>
          </td>
          <template v-for="columnId in orderedVisibleAnalyticsColumnIds" :key="`row-${row.rowKey ?? row.vendorCode}-${columnId}`">
            <td v-if="columnId === 'Orders'" class="num analytics-orders-col">
              <div class="analytics-value-pair">
                <span class="analytics-value-main">{{ formatNumber(row.Orders) }} шт</span>
                <span class="analytics-value-extra">
                  <span class="analytics-subsum">
                    <span v-if="isBuyoutLoading(row)">/ ...</span>
                    <span v-else>/ {{ formatNumber(getBuyoutCount(row), 2) }} шт</span>
                  </span>
                  <span
                    v-if="getRowOrdersDeltaText(row)"
                    class="analytics-subsum analytics-subsum--trend"
                    :class="getRowOrdersDeltaClass(row)"
                  >
                    {{ getRowOrdersDeltaText(row) }}
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'openCount'" class="num">
              <div class="analytics-value-pair" :class="{ 'analytics-value-pair--no-extra': !isSingleDayTrafficDeviationMode }">
                <span class="analytics-value-main">{{ formatNumber(getOpenCountValue(row)) }}</span>
                <span v-if="isSingleDayTrafficDeviationMode" class="analytics-value-extra">
                  <span
                    class="analytics-subsum analytics-subsum--trend"
                    :class="getRowTrafficDeviationClass(row)"
                  >
                    {{ getRowTrafficDeviationText(row) }}
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'cartCount'" class="num">
              <div class="analytics-value-pair">
                <span class="analytics-value-main">{{ formatNumber(getCartCountValue(row)) }}</span>
                <span class="analytics-value-extra">
                  <span class="analytics-subsum">
                    / <span :class="getSalesAddToCartPercentHighlightClass(row)">{{ formatPercent(getAddToCartPercentValue(row), 1) }}</span>
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'orderSum'" class="num">
              <div class="analytics-value-pair">
                <span class="analytics-value-main">{{ formatCurrency(row.orderSum) }}</span>
                <span class="analytics-value-extra">
                  <span class="analytics-subsum">
                    <span v-if="isBuyoutLoading(row)">/ ...</span>
                    <span v-else>/ {{ formatCurrency(getBuyoutOrderSum(row)) }}</span>
                  </span>
                </span>
              </div>
            </td>
            <td v-else-if="columnId === 'adSpend'" class="num analytics-ad-spend-col">{{ formatCurrency(getAdSpendValue(row)) }}</td>
            <td v-else-if="columnId === 'avgPrice'" class="num analytics-price-cell">
              <div class="analytics-value-pair analytics-price-cell-line">
                <span class="analytics-value-main analytics-price-cell-value">{{ formatNumber(row.avgPrice) }} ₽</span>
                <span class="analytics-value-extra analytics-price-cell-actions">
                <button
                  class="price-edit analytics-price-edit"
                  type="button"
                  :disabled="isAnalyticsPriceEditorDisabled(row)"
                  :aria-label="`Изменить цену товара ${row.vendorCode}`"
                  :title="getAnalyticsPriceEditTitle(row)"
                  @click.stop="toggleAnalyticsPriceEditor(row)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 17.25V21h3.75L19.81 7.94l-3.75-3.75L3 17.25z"></path>
                    <path d="M20.71 6.04a1.003 1.003 0 0 0 0-1.42L19.37 3.29a1.003 1.003 0 0 0-1.42 0l-1.13 1.13 3.75 3.75 1.14-1.13z"></path>
                  </svg>
                </button>
                <span
                  v-if="getAnalyticsPriceUpdateState(row) !== 'idle'"
                  class="price-status"
                  :class="`price-status--${getAnalyticsPriceUpdateState(row)}`"
                  :title="getAnalyticsPriceStatusTitle(row)"
                >
                  <svg v-if="getAnalyticsPriceUpdateState(row) === 'loading'" class="price-spinner" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" opacity="0.25"/>
                    <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                  </svg>
                  <svg v-else-if="getAnalyticsPriceUpdateState(row) === 'sync'" class="price-sync" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 12a8 8 0 0 1 13.66-5.66" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                    <path d="M18 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M20 12a8 8 0 0 1-13.66 5.66" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                    <path d="M6 20v-5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                  <svg v-else-if="getAnalyticsPriceUpdateState(row) === 'success'" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9.2 16.2 5.5 12.5l-1.4 1.4 5.1 5.1 10.2-10.2-1.4-1.4z"></path>
                  </svg>
                  <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3.5 4.5 20.5h15L12 3.5zm1 12h-2v-4h2v4zm0 4h-2v-2h2v2z"></path>
                  </svg>
                </span>
                </span>
              </div>
              <div v-if="isEditingAnalyticsPrice(row)" class="price-editor analytics-price-editor" @click.stop>
                <div class="price-editor-total">Цена со скидкой {{ formatOptionalNumber(analyticsPriceEditDiscountedPrice, 0) }}</div>
                <label class="price-editor-row">
                  <span>Цена</span>
                  <input v-model.number="analyticsPriceEditPrice" type="number" inputmode="decimal" placeholder="Цена" />
                </label>
                <label class="price-editor-row">
                  <span>Скидка, %</span>
                  <input v-model.number="analyticsPriceEditDiscount" type="number" inputmode="decimal" placeholder="Скидка" />
                </label>
                <button class="price-editor-apply" type="button" @click="applyAnalyticsPriceChange(row)">Принять</button>
              </div>
            </td>
            <td v-else-if="columnId === 'stock'" class="num">{{ row.stock === null ? '—' : `${formatNumber(row.stock)} шт` }}</td>
            <td v-else-if="columnId === 'buyoutPercent'" class="num">
              <span v-if="isBuyoutLoading(row)">...</span>
              <span v-else :title="getBuyoutError(row)">{{ formatPercent(getBuyoutAverage(row), 1) }}</span>
            </td>
            <td v-else-if="columnId === 'logisticsAvg'" class="num analytics-logistics-col">
              <span v-if="isBuyoutLoading(row)">...</span>
              <div v-else class="analytics-cell-action analytics-cell-action--value-pair">
                <div class="analytics-value-pair" :title="getBuyoutError(row)">
                  <span class="analytics-value-main">{{ formatCurrency(getDisplayLogisticsTotalWithReturns(row)) }}</span>
                  <span class="analytics-value-extra">
                    <span class="analytics-subsum">/ {{ formatCurrency(getLogisticsAverageValue(row), 2) }}</span>
                  </span>
                </div>
                <button
                  class="analytics-info-btn"
                  type="button"
                  :title="getLogisticsCellTitle(row)"
                  :disabled="getLogisticsAverageValue(row) === null"
                  @click="openLogisticsInfo(row)"
                >
                  i
                </button>
              </div>
            </td>
            <td v-else-if="columnId === 'commission'" class="num">
              <span v-if="isBuyoutLoading(row)">...</span>
              <span v-else :title="getBuyoutError(row)">{{ formatCurrency(getDisplayCommissionTotal(row)) }}</span>
            </td>
            <td v-else-if="columnId === 'profit'" class="num analytics-profit-col" :style="getNegativeProfitCellStyle(getProfitValue(row))">
              <span v-if="isBuyoutLoading(row)">...</span>
              <div v-else class="analytics-cell-action">
                <span :title="getBuyoutError(row)">{{ formatCurrency(getProfitValue(row)) }}</span>
                <button
                  class="analytics-info-btn"
                  type="button"
                  title="Показать детали прибыли"
                  :disabled="getProfitValue(row) === null"
                  @click="openProfitInfo(row)"
                >
                  i
                </button>
              </div>
            </td>
            <td v-else-if="columnId === 'margin'" class="num">
              <span v-if="isBuyoutLoading(row)">...</span>
              <span v-else :title="getBuyoutError(row)">{{ formatPercent(getMarginValue(row), 1) }}</span>
            </td>
            <td v-else-if="columnId === 'roi'" class="num">
              <span v-if="isBuyoutLoading(row)">...</span>
              <span v-else>{{ formatPercent(getRoiValue(row), 1) }}</span>
            </td>
          </template>
        </tr>
        </tbody>
      </table>
      </div>
    </div>
    <AnalyticsDrawer
      :open="!!analyticsDrawerRow"
      :row="analyticsDrawerRow"
      :start-date="startDate"
      :end-date="endDate"
      :products="products"
      :orders="ordersSource"
      :loading="loading"
      :error="error"
      @close="closeAnalyticsDrawer"
    />
    <div v-if="logisticsModalRow" class="analytics-modal-backdrop" @click.self="closeLogisticsModal">
      <div class="analytics-modal analytics-modal--wide" role="dialog" aria-modal="true">
        <button class="analytics-modal-close" type="button" @click="closeLogisticsModal" aria-label="Закрыть">
          ×
        </button>
        <div class="analytics-modal-title">Логистика: динамика стоимости</div>
        <div class="analytics-modal-product">
          Товар: {{ logisticsModalRow.vendorCode }}<span v-if="logisticsModalRow.nmID"> ({{ logisticsModalRow.nmID }})</span>
        </div>
        <div class="analytics-logistics-controls">
          <div class="analytics-logistics-presets">
            <button
              v-for="preset in LOGISTICS_RANGE_PRESETS"
              :key="preset.key"
              type="button"
              :class="{ active: logisticsRangePreset === preset.key }"
              @click="applyLogisticsPreset(preset)"
            >
              {{ preset.label }}
            </button>
          </div>
          <div class="analytics-logistics-date-range">
            <label>
              С
              <input
                type="date"
                :value="logisticsRange.startKey"
                :max="logisticsRange.endKey || undefined"
                @change="handleLogisticsStartChange"
              >
            </label>
            <label>
              По
              <input
                type="date"
                :value="logisticsRange.endKey"
                :min="logisticsRange.startKey || undefined"
                @change="handleLogisticsEndChange"
              >
            </label>
          </div>
        </div>
        <div class="analytics-logistics-period">
          Период: {{ formatDateDay(logisticsRange.startKey) }} — {{ formatDateDay(logisticsRange.endKey) }}
        </div>
        <div v-if="logisticsError" class="analytics-logistics-empty analytics-error">
          {{ logisticsError }}
        </div>
        <div v-else-if="logisticsSeriesPoints.length || logisticsLoading" class="analytics-logistics-chart-wrap">
          <div
            ref="logisticsChartContainer"
            class="analytics-logistics-chart"
            role="img"
            aria-label="Интерактивный график изменения логистической стоимости"
          ></div>
          <div v-if="logisticsLoading" class="analytics-logistics-loading">
            Загрузка данных логистики...
          </div>
          <div
            v-else-if="logisticsHoverPoint && logisticsTooltipStyle"
            class="analytics-logistics-tooltip"
            :style="logisticsTooltipStyle"
          >
            <div class="analytics-logistics-tooltip-date">{{ formatDateDay(logisticsHoverPoint.dateKey) }}</div>
            <div class="analytics-logistics-tooltip-value">{{ formatCurrency(logisticsHoverPoint.value, 2) }}</div>
          </div>
          <div class="analytics-logistics-axis">
            <span>{{ formatDateShort(logisticsRange.startKey) }}</span>
            <span>{{ formatDateShort(logisticsRange.endKey) }}</span>
          </div>
        </div>
        <div v-else class="analytics-logistics-empty">
          Недостаточно данных для построения графика
        </div>
        <div v-if="logisticsStats" class="analytics-logistics-stats">
          <div class="analytics-logistics-stat">
            Текущее: <strong>{{ formatCurrency(logisticsStats.current, 2) }}</strong>
          </div>
          <div class="analytics-logistics-stat">
            Среднее: <strong>{{ formatCurrency(logisticsStats.average, 2) }}</strong>
          </div>
          <div class="analytics-logistics-stat">
            Мин/макс: <strong>{{ formatCurrency(logisticsStats.min, 2) }} / {{ formatCurrency(logisticsStats.max, 2) }}</strong>
          </div>
          <div class="analytics-logistics-stat">
            Изменение: <strong>{{ formatSignedCurrency(logisticsStats.delta, 2) }}</strong>
          </div>
        </div>
      </div>
    </div>
    <div v-if="profitModalRow" class="analytics-modal-backdrop" @click.self="closeProfitModal">
      <div class="analytics-modal" role="dialog" aria-modal="true">
        <button class="analytics-modal-close" type="button" @click="closeProfitModal" aria-label="Закрыть">
          ×
        </button>
        <div class="analytics-modal-title">Прибыль</div>
        <div class="analytics-modal-product">
          Товар: {{ profitModalRow.vendorCode }}<span v-if="profitModalRow.nmID"> ({{ profitModalRow.nmID }})</span>
        </div>
        <div class="analytics-modal-value">
          Сумма заказов: {{ selectedOrderSumText }}
        </div>
        <div class="analytics-modal-value">
          % выкупа: {{ selectedBuyoutText }}
        </div>
        <div class="analytics-modal-value">
          Налог (6%): {{ selectedTaxText }}
        </div>
        <div class="analytics-modal-value">
          CC: {{ selectedCostText }}
        </div>
        <div class="analytics-modal-value">
          Хранение: {{ selectedKeepingText }}
        </div>
        <div class="analytics-modal-value">
          Комиссия: {{ selectedCommissionText }}
        </div>
        <div class="analytics-modal-value">
          Эквайринг: {{ selectedAcquiringText }}
        </div>
        <div class="analytics-modal-value">
          Реклама: {{ selectedAdSpendText }}
        </div>
        <div class="analytics-modal-value">
          Логистика: {{ selectedLogisticsText }}
        </div>
        <div v-if="selectedLogisticsDetails" class="analytics-modal-note">
          {{ selectedLogisticsDetails }}
        </div>
        <div class="analytics-modal-value analytics-modal-formula">
          Расчет: {{ selectedFormulaText }}
        </div>
        <div class="analytics-modal-value">
          Ожидаемая прибыль: {{ selectedProfitText }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {subDays, subMonths, startOfDay, endOfDay} from 'date-fns';
import {ColorType, createChart, CrosshairMode} from 'lightweight-charts';
import api from '../api';
import AnalyticsDrawer from './AnalyticsDrawer.vue';
import {getCachedOrders, setCachedOrders, clearOrdersCache} from '../composables/useOrdersCache';
import {clearApiCache} from '../composables/useApiCache';
import {
  createChartInteractionOptions,
  createLinkedChartInteractionController
} from '../utils/lightweightChartInteractions';

const props = defineProps({
  startDate: {type: String, default: ''},
  endDate: {type: String, default: ''},
  products: {type: Array, default: () => []},
  autoOpenNmId: {type: [Number, String], default: null}
});
const emit = defineEmits(['set-range', 'drawer-opened']);

const ordersSource = ref([]);
const loading = ref(false);
const error = ref('');
const logisticsOrdersSource = ref([]);
const logisticsLoading = ref(false);
const logisticsError = ref('');
const analyticsDrawerRow = ref(null);
const logisticsModalRow = ref(null);
const profitModalRow = ref(null);
const logisticsRangeStart = ref('');
const logisticsRangeEnd = ref('');
const logisticsRangePreset = ref('3m');
const analyticsTableRef = ref(null);
const logisticsChartContainer = ref(null);
const logisticsHoverPoint = ref(null);
const LOGISTICS_TOOLTIP_WIDTH = 170;
const LOGISTICS_TOOLTIP_HEIGHT = 56;
const LOGISTICS_TOOLTIP_OFFSET = 12;
const TAX_RATE = 0.06;
const DEFAULT_MISSING_LOGISTICS_RATE = 50;
const BUYOUT_LAG_START_DAYS = 28;
const BUYOUT_LAG_END_DAYS = 14;
const TRAFFIC_BASELINE_DAYS = 14;
const priceUpdateApiKey = import.meta.env.VITE_PRICE_UPDATE_API_KEY;
const scriptUpdateToken = import.meta.env.VITE_SCRIPT_TOKEN;
const LOGISTICS_RANGE_PRESETS = [
  {key: '3m', months: 3, label: '3 мес'},
  {key: '6m', months: 6, label: '6 мес'},
  {key: '12m', months: 12, label: '12 мес'}
];

let logisticsChartInstance = null;
let logisticsChartSeries = null;
let logisticsChartResizeObserver = null;
let logisticsChartInteractionController = null;
let logisticsFetchSeq = 0;
let ordersFetchSeq = 0;
let ordersDebounceTimer = null;
const ORDERS_FETCH_DEBOUNCE_MS = 250;
const ANALYTICS_COLUMNS_STORAGE_KEY = 'wb-front:analytics:visible-columns:v2';
const ANALYTICS_PRODUCT_COLUMN_ID = 'vendorCode';
const ANALYTICS_COLUMN_MIN_WIDTH = 72;
const ANALYTICS_COLUMN_MAX_WIDTH = 420;
const analyticsColumnsOptions = [
  {id: 'Orders', label: 'Заказы'},
  {id: 'openCount', label: 'Трафик'},
  {id: 'cartCount', label: 'Корзины'},
  {id: 'orderSum', label: 'Сумма'},
  {id: 'adSpend', label: 'Реклама'},
  {id: 'avgPrice', label: 'Ср. цена'},
  {id: 'stock', label: 'Остаток'},
  {id: 'buyoutPercent', label: '% выкупа'},
  {id: 'logisticsAvg', label: 'Логистика'},
  {id: 'commission', label: 'Комиссия'},
  {id: 'profit', label: 'Прибыль'},
  {id: 'margin', label: 'Марж.'},
  {id: 'roi', label: 'ROI'}
];
const analyticsDefaultColumnIds = analyticsColumnsOptions.map(column => column.id);
const analyticsColumnsById = new Map(analyticsColumnsOptions.map(column => [column.id, column]));
const analyticsResizableColumnIds = [ANALYTICS_PRODUCT_COLUMN_ID, ...analyticsDefaultColumnIds];
const analyticsColumnDefaultWidths = {
  [ANALYTICS_PRODUCT_COLUMN_ID]: 170,
  Orders: 118,
  openCount: 102,
  cartCount: 112,
  orderSum: 138,
  adSpend: 116,
  avgPrice: 104,
  stock: 104,
  buyoutPercent: 118,
  logisticsAvg: 140,
  commission: 126,
  profit: 126,
  margin: 92,
  roi: 72
};
const analyticsColumnOrderIds = ref([...analyticsDefaultColumnIds]);
const visibleAnalyticsColumnIds = ref([...analyticsDefaultColumnIds]);
const analyticsColumnWidths = ref({});
const editingAnalyticsPriceRowKey = ref('');
const analyticsPriceEditPrice = ref(null);
const analyticsPriceEditDiscount = ref(null);
const analyticsPriceUpdateStates = ref({});
const analyticsPriceDetailsByRowKey = ref({});
const draggedAnalyticsColumnId = ref('');
const dragOverAnalyticsColumnId = ref('');
const analyticsColumnsSettingsOpen = ref(false);
const analyticsColumnsSettingsRef = ref(null);
const resizingAnalyticsColumnId = ref('');
let analyticsColumnResizeState = null;

const normalizeVisibleAnalyticsColumnIds = (value) => {
  const selectedIds = Array.isArray(value) ? value : [];
  const allowed = new Set(analyticsDefaultColumnIds);
  const selected = new Set(selectedIds.filter((id) => allowed.has(id)));
  return analyticsDefaultColumnIds.filter((id) => selected.has(id));
};

const normalizeAnalyticsColumnOrderIds = (value) => {
  const source = Array.isArray(value) ? value : [];
  const allowed = new Set(analyticsDefaultColumnIds);
  const unique = [];
  source.forEach((id) => {
    if (!allowed.has(id) || unique.includes(id)) return;
    unique.push(id);
  });
  analyticsDefaultColumnIds.forEach((id) => {
    if (!unique.includes(id)) unique.push(id);
  });
  return unique;
};

const clampAnalyticsColumnWidth = (value) => {
  const width = Number(value);
  if (!Number.isFinite(width)) return null;
  return Math.min(ANALYTICS_COLUMN_MAX_WIDTH, Math.max(ANALYTICS_COLUMN_MIN_WIDTH, Math.round(width)));
};

const normalizeAnalyticsColumnWidths = (value) => {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const allowed = new Set(analyticsResizableColumnIds);
  return Object.entries(source).reduce((widths, [columnId, widthValue]) => {
    if (!allowed.has(columnId)) return widths;
    const width = clampAnalyticsColumnWidth(widthValue);
    if (width === null) return widths;
    widths[columnId] = width;
    return widths;
  }, {});
};

const areSameColumnIds = (left, right) => {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
};

const loadAnalyticsColumnsSettings = () => {
  try {
    const raw = localStorage.getItem(ANALYTICS_COLUMNS_STORAGE_KEY);
    if (!raw) {
      return {
        visible: [...analyticsDefaultColumnIds],
        order: [...analyticsDefaultColumnIds],
        widths: {}
      };
    }
    const parsed = JSON.parse(raw);
    const visibleSource = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed?.visible) ? parsed.visible : (Array.isArray(parsed?.columns) ? parsed.columns : []));
    const orderSource = Array.isArray(parsed?.order) ? parsed.order : analyticsDefaultColumnIds;
    const widthsSource = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed.widths : {};
    const visible = normalizeVisibleAnalyticsColumnIds(visibleSource);
    const order = normalizeAnalyticsColumnOrderIds(orderSource);
    const widths = normalizeAnalyticsColumnWidths(widthsSource);
    return {
      visible: visible.length ? visible : [...analyticsDefaultColumnIds],
      order,
      widths
    };
  } catch (error) {
    console.warn('Не удалось прочитать настройки колонок продаж:', error);
    return {
      visible: [...analyticsDefaultColumnIds],
      order: [...analyticsDefaultColumnIds],
      widths: {}
    };
  }
};

const saveAnalyticsColumnsSettings = () => {
  try {
    localStorage.setItem(ANALYTICS_COLUMNS_STORAGE_KEY, JSON.stringify({
      visible: visibleAnalyticsColumnIds.value,
      order: analyticsColumnOrderIds.value,
      widths: analyticsColumnWidths.value
    }));
  } catch (error) {
    console.warn('Не удалось сохранить настройки колонок продаж:', error);
  }
};

const visibleAnalyticsColumnIdsSet = computed(() => new Set(visibleAnalyticsColumnIds.value));
const orderedVisibleAnalyticsColumnIds = computed(() => {
  return analyticsColumnOrderIds.value.filter((columnId) => visibleAnalyticsColumnIdsSet.value.has(columnId));
});
const analyticsTableColumnIds = computed(() => [ANALYTICS_PRODUCT_COLUMN_ID, ...orderedVisibleAnalyticsColumnIds.value]);
const hasCustomAnalyticsColumnWidths = computed(() => Object.keys(analyticsColumnWidths.value).length > 0);
const getAnalyticsColumnWidth = (columnId) => {
  const savedWidth = analyticsColumnWidths.value?.[columnId];
  const fallbackWidth = analyticsColumnDefaultWidths[columnId] ?? 112;
  return clampAnalyticsColumnWidth(savedWidth ?? fallbackWidth) ?? fallbackWidth;
};
const getAnalyticsColumnWidthStyle = (columnId) => {
  if (!hasCustomAnalyticsColumnWidths.value) return null;
  return {width: `${getAnalyticsColumnWidth(columnId)}px`};
};
const analyticsTableStyle = computed(() => {
  if (!hasCustomAnalyticsColumnWidths.value) return null;
  const width = analyticsTableColumnIds.value.reduce((sum, columnId) => {
    return sum + getAnalyticsColumnWidth(columnId);
  }, 0);
  return {width: `${width}px`};
});
const getAnalyticsColumnLabel = (columnId) => analyticsColumnsById.get(columnId)?.label ?? String(columnId);
const getAnalyticsColumnHeaderClass = (columnId) => {
  if (columnId === 'Orders') return 'analytics-orders-col';
  if (columnId === 'logisticsAvg') return 'analytics-logistics-col';
  if (columnId === 'adSpend') return 'analytics-ad-spend-col';
  if (columnId === 'profit') return 'analytics-profit-col';
  return '';
};
const toggleAnalyticsColumnsSettings = () => {
  analyticsColumnsSettingsOpen.value = !analyticsColumnsSettingsOpen.value;
};

const showAllAnalyticsColumns = () => {
  visibleAnalyticsColumnIds.value = [...analyticsDefaultColumnIds];
};

const resetAnalyticsColumns = () => {
  analyticsColumnOrderIds.value = [...analyticsDefaultColumnIds];
  visibleAnalyticsColumnIds.value = [...analyticsDefaultColumnIds];
  analyticsColumnWidths.value = {};
  saveAnalyticsColumnsSettings();
};

const captureCurrentAnalyticsColumnWidths = () => {
  const table = analyticsTableRef.value;
  if (!table) return;
  const headerCells = Array.from(table.querySelectorAll('thead th'));
  const columnIds = analyticsTableColumnIds.value;
  if (!headerCells.length || headerCells.length !== columnIds.length) return;
  const nextWidths = {...analyticsColumnWidths.value};
  columnIds.forEach((columnId, index) => {
    const width = clampAnalyticsColumnWidth(headerCells[index].getBoundingClientRect().width);
    if (width !== null) {
      nextWidths[columnId] = width;
    }
  });
  analyticsColumnWidths.value = nextWidths;
};

const setAnalyticsColumnWidth = (columnId, widthValue) => {
  const width = clampAnalyticsColumnWidth(widthValue);
  if (width === null) return;
  analyticsColumnWidths.value = {
    ...analyticsColumnWidths.value,
    [columnId]: width
  };
};

const cleanupAnalyticsColumnResize = () => {
  window.removeEventListener('pointermove', handleAnalyticsColumnResizeMove);
  window.removeEventListener('pointerup', finishAnalyticsColumnResize);
  window.removeEventListener('pointercancel', finishAnalyticsColumnResize);
  document.body.classList.remove('analytics-column-resize-active');
  analyticsColumnResizeState = null;
  resizingAnalyticsColumnId.value = '';
};

const handleAnalyticsColumnResizeMove = (event) => {
  if (!analyticsColumnResizeState) return;
  const clientX = Number(event?.clientX);
  if (!Number.isFinite(clientX)) return;
  const nextWidth = analyticsColumnResizeState.startWidth + clientX - analyticsColumnResizeState.startX;
  setAnalyticsColumnWidth(analyticsColumnResizeState.columnId, nextWidth);
};

const finishAnalyticsColumnResize = (event) => {
  if (!analyticsColumnResizeState) return;
  event?.preventDefault?.();
  cleanupAnalyticsColumnResize();
  saveAnalyticsColumnsSettings();
};

const startAnalyticsColumnResize = (columnId, event) => {
  if (analyticsColumnResizeState) {
    cleanupAnalyticsColumnResize();
  }
  const clientX = Number(event?.clientX);
  const headerCell = event?.currentTarget?.closest?.('th');
  if (!Number.isFinite(clientX) || !headerCell) return;
  const startWidth = clampAnalyticsColumnWidth(headerCell.getBoundingClientRect().width);
  if (startWidth === null) return;
  event?.currentTarget?.setPointerCapture?.(event.pointerId);
  captureCurrentAnalyticsColumnWidths();
  setAnalyticsColumnWidth(columnId, startWidth);
  analyticsColumnResizeState = {columnId, startX: clientX, startWidth};
  resizingAnalyticsColumnId.value = columnId;
  document.body.classList.add('analytics-column-resize-active');
  window.addEventListener('pointermove', handleAnalyticsColumnResizeMove);
  window.addEventListener('pointerup', finishAnalyticsColumnResize);
  window.addEventListener('pointercancel', finishAnalyticsColumnResize);
};

const moveAnalyticsColumnBefore = (draggedId, targetId) => {
  const source = [...analyticsColumnOrderIds.value];
  const fromIndex = source.indexOf(draggedId);
  const targetIndex = source.indexOf(targetId);
  if (fromIndex < 0 || targetIndex < 0 || fromIndex === targetIndex) return;
  const [moved] = source.splice(fromIndex, 1);
  const nextTargetIndex = source.indexOf(targetId);
  source.splice(nextTargetIndex, 0, moved);
  analyticsColumnOrderIds.value = source;
};

const handleAnalyticsColumnDragStart = (columnId, event) => {
  draggedAnalyticsColumnId.value = columnId;
  dragOverAnalyticsColumnId.value = '';
  if (event?.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', columnId);
  }
};

const handleAnalyticsColumnDragEnter = (columnId) => {
  if (!draggedAnalyticsColumnId.value || draggedAnalyticsColumnId.value === columnId) return;
  dragOverAnalyticsColumnId.value = columnId;
};

const handleAnalyticsColumnDragOver = (columnId, event) => {
  if (!draggedAnalyticsColumnId.value || draggedAnalyticsColumnId.value === columnId) return;
  event.preventDefault();
  dragOverAnalyticsColumnId.value = columnId;
  if (event?.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
};

const handleAnalyticsColumnDrop = (columnId, event) => {
  event.preventDefault();
  const dragged = draggedAnalyticsColumnId.value
    || event?.dataTransfer?.getData('text/plain')
    || '';
  if (dragged && dragged !== columnId) {
    moveAnalyticsColumnBefore(dragged, columnId);
  }
  draggedAnalyticsColumnId.value = '';
  dragOverAnalyticsColumnId.value = '';
};

const handleAnalyticsColumnDragEnd = () => {
  draggedAnalyticsColumnId.value = '';
  dragOverAnalyticsColumnId.value = '';
};

const isPointerInside = (root, event) => {
  if (!root || !(event?.target instanceof Node)) return false;
  return root.contains(event.target);
};

const handleColumnsSettingsOutsidePointerDown = (event) => {
  if (analyticsColumnsSettingsOpen.value) {
    const root = analyticsColumnsSettingsRef.value;
    if (!isPointerInside(root, event)) {
      analyticsColumnsSettingsOpen.value = false;
    }
  }
};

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

const formatStatusValue = (value, formatter, {loading, error} = {}) => {
  if (loading) return 'Загрузка...';
  if (error) return '—';
  return formatter(value);
};

const normalizeResponsePayload = (payload) => {
  if (typeof payload !== 'string') return payload ?? {};
  try {
    return JSON.parse(payload);
  } catch (error) {
    return {raw: payload};
  }
};

const toMessage = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.map(item => toMessage(item)).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    if (value.message) return value.message;
    const nested = Object.values(value).map(item => toMessage(item)).filter(Boolean);
    if (nested.length) return nested.join(', ');
    try {
      return JSON.stringify(value);
    } catch (error) {
      return '';
    }
  }
  return String(value);
};

const extractErrorMessage = (payload) => {
  if (!payload || typeof payload !== 'object') return '';
  return toMessage(payload.error) || toMessage(payload.errors);
};

const interpretApiResponse = (response, fallbackMessage) => {
  const status = response?.status;
  const statusOk = Number.isFinite(status) ? status >= 200 && status < 300 : false;
  const payload = normalizeResponsePayload(response?.data);
  const errorMessage = extractErrorMessage(payload);
  if (!statusOk) {
    return {
      ok: false,
      message: errorMessage || payload?.message || (status ? `Ошибка ${status}` : fallbackMessage)
    };
  }
  if (errorMessage) {
    return {ok: false, message: errorMessage};
  }
  return {ok: true, message: payload?.message || fallbackMessage};
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const analyticsPriceEditDiscountedPrice = computed(() => {
  const price = Number(analyticsPriceEditPrice.value);
  if (!Number.isFinite(price)) return null;
  const discount = Number(analyticsPriceEditDiscount.value);
  const safeDiscount = Number.isFinite(discount) ? discount : 0;
  return price * (1 - safeDiscount / 100);
});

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
  props.products.forEach(product => {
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
        // Deduplicate repeated rows for the same product/day.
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

const currentPeriodRange = computed(() => normalizeRangeKeys(props.startDate, props.endDate));
const previousPeriodRange = computed(() => {
  const {startKey, endKey} = currentPeriodRange.value;
  return getPreviousRangeByKeys(startKey, endKey);
});

const ordersForRange = computed(() => {
  const {startKey, endKey} = currentPeriodRange.value;
  return filterOrdersByRange(ordersSource.value, startKey, endKey);
});

const previousOrdersForRange = computed(() => {
  const {startKey, endKey} = previousPeriodRange.value;
  return filterOrdersByRange(ordersSource.value, startKey, endKey);
});

const rows = computed(() => aggregateOrdersByProduct(ordersForRange.value));
const previousRows = computed(() => aggregateOrdersByProduct(previousOrdersForRange.value));

const ignoredRowKeys = ref(new Set());

const activeRows = computed(() => {
  if (!ignoredRowKeys.value.size) return rows.value;
  return rows.value.filter(row => !ignoredRowKeys.value.has(row.rowKey));
});

const activePreviousRows = computed(() => {
  if (!ignoredRowKeys.value.size) return previousRows.value;
  return previousRows.value.filter(row => !ignoredRowKeys.value.has(row.rowKey));
});

function toggleIgnoreRow(rowKey) {
  const next = new Set(ignoredRowKeys.value);
  if (next.has(rowKey)) {
    next.delete(rowKey);
  } else {
    next.add(rowKey);
  }
  ignoredRowKeys.value = next;
}
const isSingleDayTrafficDeviationMode = computed(() => {
  const {startKey, endKey} = currentPeriodRange.value;
  return Boolean(startKey && endKey && startKey === endKey);
});
const trafficOpenCountHistoryByRowKey = computed(() => {
  return buildDailyOpenCountHistoryByRowKey(ordersSource.value);
});
const trafficBaselineByRowKey = computed(() => {
  if (!isSingleDayTrafficDeviationMode.value) return new Map();
  const anchorKey = currentPeriodRange.value.startKey;
  if (!anchorKey) return new Map();
  const baselineByRowKey = new Map();
  rows.value.forEach((row) => {
    const rowKey = row?.rowKey;
    if (!rowKey) return;
    const openCountByDate = trafficOpenCountHistoryByRowKey.value.get(rowKey) ?? new Map();
    let sum = 0;
    for (let dayOffset = 1; dayOffset <= TRAFFIC_BASELINE_DAYS; dayOffset += 1) {
      const dateKey = shiftDateKeyBack(anchorKey, dayOffset);
      if (!dateKey) continue;
      sum += toNumber(openCountByDate.get(dateKey));
    }
    baselineByRowKey.set(rowKey, sum / TRAFFIC_BASELINE_DAYS);
  });
  return baselineByRowKey;
});
const getTrafficBaselineForRow = (row) => {
  if (!isSingleDayTrafficDeviationMode.value) return null;
  const rowKey = row?.rowKey;
  if (!rowKey) return null;
  return trafficBaselineByRowKey.value.get(rowKey) ?? 0;
};
const previousOrdersByRowKey = computed(() => {
  const map = new Map();
  previousRows.value.forEach((row) => {
    if (!row?.rowKey) return;
    map.set(row.rowKey, toNumber(getOrderCountValue(row)));
  });
  return map;
});

const getPreviousOrdersForRow = (row) => {
  const key = row?.rowKey;
  if (!key) return null;
  return previousOrdersByRowKey.value.get(key) ?? 0;
};

const getRowOrdersDeltaPercent = (row) => {
  if (!row) return null;
  return getDeltaPercent(getOrderCountValue(row), getPreviousOrdersForRow(row));
};

const getRowOrdersDeltaText = (row) => {
  return getDeltaDisplay(getOrderCountValue(row), getPreviousOrdersForRow(row)).text;
};
const getRowOrdersDeltaClass = (row) => {
  return getDeltaDisplay(getOrderCountValue(row), getPreviousOrdersForRow(row)).className;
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

const salesAddToCartPercentHighlightMap = computed(() => {
  return buildAddToCartPercentHighlightMap(rows.value, (row) => row?.rowKey ?? row?.vendorCode);
});

const getSalesAddToCartPercentHighlightClass = (row) => {
  const key = String(row?.rowKey ?? row?.vendorCode ?? '');
  if (!key) return '';
  return salesAddToCartPercentHighlightMap.value.get(key) ?? '';
};

const getAnalyticsRowKey = (row) => String(row?.rowKey ?? row?.vendorCode ?? '');

const getStoredAnalyticsPriceDetails = (row) => {
  const key = getAnalyticsRowKey(row);
  return key ? (analyticsPriceDetailsByRowKey.value[key] ?? null) : null;
};

const setStoredAnalyticsPriceDetails = (row, details) => {
  const key = getAnalyticsRowKey(row);
  if (!key) return;
  analyticsPriceDetailsByRowKey.value = {
    ...analyticsPriceDetailsByRowKey.value,
    [key]: details
  };
};

const getCurrentPriceValue = (row) => {
  const stored = getStoredAnalyticsPriceDetails(row);
  return toOptionalNumber(stored?.price) ?? toOptionalNumber(row?.currentPrice ?? row?.CurrentPrice);
};

const getCurrentDiscountValue = (row) => {
  const stored = getStoredAnalyticsPriceDetails(row);
  return toOptionalNumber(stored?.discount) ?? toOptionalNumber(row?.currentDiscount ?? row?.CurrentDiscount);
};

const hasAnalyticsEditablePriceData = (row) => getCurrentPriceValue(row) !== null;

const getAnalyticsCurrentDiscountedPrice = (row) => {
  const price = getCurrentPriceValue(row);
  if (price === null) return null;
  const discount = getCurrentDiscountValue(row);
  const safeDiscount = discount === null ? 0 : discount;
  return price * (1 - safeDiscount / 100);
};

const getAnalyticsPriceUpdateEntry = (row) => {
  const key = getAnalyticsRowKey(row);
  return key ? (analyticsPriceUpdateStates.value[key] ?? {state: 'idle', message: ''}) : {state: 'idle', message: ''};
};

const getAnalyticsPriceUpdateState = (row) => getAnalyticsPriceUpdateEntry(row).state ?? 'idle';

const getAnalyticsPriceStatusTitle = (row) => {
  const entry = getAnalyticsPriceUpdateEntry(row);
  if (entry.message) return entry.message;
  if (entry.state === 'loading') return 'Обновление цены...';
  if (entry.state === 'sync') return 'Обновление БД...';
  if (entry.state === 'success') return 'Цена обновлена';
  if (entry.state === 'error') return 'Цена не изменена';
  return '';
};

const isAnalyticsPriceUpdateBusy = (row) => {
  const state = getAnalyticsPriceUpdateState(row);
  return state === 'loading' || state === 'sync';
};

const canLoadAnalyticsPriceDetails = (row) => resolveRowProductId(row) !== null;

const isAnalyticsPriceEditorDisabled = (row) => {
  if (isAnalyticsPriceUpdateBusy(row)) return true;
  if (!resolveNmId(row)) return true;
  return !hasAnalyticsEditablePriceData(row) && !canLoadAnalyticsPriceDetails(row);
};

const isEditingAnalyticsPrice = (row) => {
  const key = getAnalyticsRowKey(row);
  return Boolean(key && editingAnalyticsPriceRowKey.value === key);
};

const setAnalyticsPriceUpdateState = (row, state, message = '') => {
  const key = getAnalyticsRowKey(row);
  if (!key) return;
  analyticsPriceUpdateStates.value = {
    ...analyticsPriceUpdateStates.value,
    [key]: {state, message}
  };
};

const getAnalyticsPriceEditTitle = (row) => {
  if (!resolveNmId(row)) return 'Не найден nmID для товара';
  if (isAnalyticsPriceUpdateBusy(row)) return getAnalyticsPriceStatusTitle(row);
  const currentPrice = getCurrentPriceValue(row);
  const currentDiscount = getCurrentDiscountValue(row);
  if (currentPrice === null) {
    return canLoadAnalyticsPriceDetails(row)
      ? 'Загрузить цену и скидку из отчета по складам'
      : 'Нет текущей цены WB для редактирования';
  }
  const discountText = currentDiscount === null ? '—' : `${formatNumber(currentDiscount, 0)}%`;
  return `Текущая цена WB: ${formatNumber(currentPrice, 0)} ₽, скидка ${discountText}`;
};

const loadAnalyticsPriceDetails = async (row) => {
  if (hasAnalyticsEditablePriceData(row)) return true;
  const productId = resolveRowProductId(row);
  if (productId === null) {
    setAnalyticsPriceUpdateState(row, 'error', 'Не найден ProductID для загрузки цены');
    return false;
  }
  const range = normalizeRangeKeys(props.startDate, props.endDate);
  if (!range.startKey || !range.endKey) {
    setAnalyticsPriceUpdateState(row, 'error', 'Не выбран период для загрузки цены');
    return false;
  }

  setAnalyticsPriceUpdateState(row, 'loading', 'Загрузка цены WB...');
  try {
    const response = await api.get('/api/inventory', {
      params: {
        ProductID: productId,
        WarehouseID: 'all',
        startDate: range.startKey,
        endDate: range.endKey
      }
    });
    const inventoryRows = Array.isArray(response.data) ? response.data : [];
    const latestPriceRow = inventoryRows
      .filter(item => toOptionalNumber(item?.AvgPrice ?? item?.avgPrice) !== null)
      .sort((left, right) => String(right?.InventoryDate ?? right?.date ?? '').localeCompare(String(left?.InventoryDate ?? left?.date ?? '')))[0] ?? null;
    const price = toOptionalNumber(latestPriceRow?.AvgPrice ?? latestPriceRow?.avgPrice);
    if (price === null) {
      setAnalyticsPriceUpdateState(row, 'error', 'В отчете по складам нет цены WB');
      return false;
    }
    const discount = toOptionalNumber(latestPriceRow?.AvgDiscount ?? latestPriceRow?.avgDiscount);
    setStoredAnalyticsPriceDetails(row, {price, discount});
    setAnalyticsPriceUpdateState(row, 'idle', '');
    return true;
  } catch (error) {
    const payload = normalizeResponsePayload(error?.response?.data);
    const responseMessage = extractErrorMessage(payload) || payload?.message;
    setAnalyticsPriceUpdateState(row, 'error', responseMessage || error?.message || 'Не удалось загрузить цену WB');
    return false;
  }
};

const toggleAnalyticsPriceEditor = async (row) => {
  const key = getAnalyticsRowKey(row);
  if (!key || isAnalyticsPriceEditorDisabled(row)) return;
  if (editingAnalyticsPriceRowKey.value === key) {
    editingAnalyticsPriceRowKey.value = '';
    return;
  }
  if (!hasAnalyticsEditablePriceData(row)) {
    const loaded = await loadAnalyticsPriceDetails(row);
    if (!loaded) return;
  }
  editingAnalyticsPriceRowKey.value = key;
  analyticsPriceEditPrice.value = getCurrentPriceValue(row);
  analyticsPriceEditDiscount.value = getCurrentDiscountValue(row);
};

const triggerAnalyticsWarehouseSync = async () => {
  if (!scriptUpdateToken) {
    return {ok: false, message: 'Не задан VITE_SCRIPT_TOKEN'};
  }
  try {
    const response = await api.get('/api/scripts/WB/UpdataWarehousesData.php', {
      headers: {
        'X-Script-Token': scriptUpdateToken
      }
    });
    return interpretApiResponse(response, 'БД обновлена');
  } catch (error) {
    const payload = normalizeResponsePayload(error?.response?.data);
    const responseMessage = extractErrorMessage(payload) || payload?.message;
    return {
      ok: false,
      message: responseMessage || error?.message || 'Ошибка обновления БД'
    };
  }
};

const applyAnalyticsPriceChange = async (row) => {
  const nextDiscounted = Number(analyticsPriceEditDiscountedPrice.value);
  const currentDiscounted = Number(getAnalyticsCurrentDiscountedPrice(row));
  const comparableCurrent = Number.isFinite(currentDiscounted) ? Math.round(currentDiscounted) : null;
  const comparableNext = Number.isFinite(nextDiscounted) ? Math.round(nextDiscounted) : null;
  if (comparableNext === null) {
    setAnalyticsPriceUpdateState(row, 'error', 'Некорректная цена');
    editingAnalyticsPriceRowKey.value = '';
    return;
  }
  if (comparableCurrent !== null && comparableNext === comparableCurrent) {
    setAnalyticsPriceUpdateState(row, 'error', 'Цена не изменилась');
    editingAnalyticsPriceRowKey.value = '';
    return;
  }

  const nmId = resolveNmId(row);
  if (!nmId) {
    setAnalyticsPriceUpdateState(row, 'error', 'Не найден nmID для товара');
    editingAnalyticsPriceRowKey.value = '';
    return;
  }

  const priceValue = Number(analyticsPriceEditPrice.value);
  const discountValue = Number(analyticsPriceEditDiscount.value);
  if (!Number.isFinite(priceValue) || !Number.isFinite(discountValue)) {
    setAnalyticsPriceUpdateState(row, 'error', 'Некорректные значения цены или скидки');
    editingAnalyticsPriceRowKey.value = '';
    return;
  }

  if (!priceUpdateApiKey) {
    setAnalyticsPriceUpdateState(row, 'error', 'Не задан VITE_PRICE_UPDATE_API_KEY');
    editingAnalyticsPriceRowKey.value = '';
    return;
  }

  const payload = {
    nmID: Number(nmId),
    price: Math.round(priceValue),
    discount: Math.round(discountValue)
  };

  setAnalyticsPriceUpdateState(row, 'loading', 'Обновление цены...');
  editingAnalyticsPriceRowKey.value = '';
  try {
    const response = await api.post('/api/price-update', payload, {
      headers: {
        'X-API-KEY': priceUpdateApiKey
      }
    });
    const result = interpretApiResponse(response, 'Цена обновлена');
    if (!result.ok) {
      setAnalyticsPriceUpdateState(row, 'error', result.message);
      return;
    }

    setAnalyticsPriceUpdateState(row, 'sync', 'Обновление БД через 4 сек...');
    await sleep(4000);
    setAnalyticsPriceUpdateState(row, 'sync', 'Обновляем БД...');
    const syncResult = await triggerAnalyticsWarehouseSync();
    if (syncResult.ok) {
      setAnalyticsPriceUpdateState(row, 'success', syncResult.message ? `Цена обновлена. ${syncResult.message}` : 'Цена обновлена');
      setTimeout(() => {
        clearOrdersCache();
        clearApiCache();
        fetchOrdersByProduct();
      }, 1000);
      return;
    }
    setAnalyticsPriceUpdateState(row, 'error', syncResult.message || 'Цена обновлена, но БД не обновилась');
  } catch (error) {
    const payload = normalizeResponsePayload(error?.response?.data);
    const responseMessage = extractErrorMessage(payload) || payload?.message;
    setAnalyticsPriceUpdateState(row, 'error', responseMessage || error?.message || 'Ошибка обновления цены');
    console.error('Ошибка при обновлении цены WB:', error);
  }
};

const sortKey = ref('orderSum');
const sortDir = ref('desc');

const getSortValue = (row) => {
  if (sortKey.value === 'vendorCode') {
    return {type: 'string', value: String(row.vendorCode ?? '')};
  }
  if (sortKey.value === 'buyoutPercent') {
    const value = getBuyoutAverage(row);
    return {type: 'number', value};
  }
  if (sortKey.value === 'logisticsAvg') {
    const value = getLogisticsAverageValue(row);
    return {type: 'number', value};
  }
  if (sortKey.value === 'commission') {
    const value = getDisplayCommissionTotal(row);
    return {type: 'number', value};
  }
  if (sortKey.value === 'profit') {
    const value = getProfitValue(row);
    return {type: 'number', value};
  }
  if (sortKey.value === 'margin') {
    const value = getMarginValue(row);
    return {type: 'number', value};
  }
  if (sortKey.value === 'roi') {
    const value = getRoiValue(row);
    return {type: 'number', value};
  }
  const value = row?.[sortKey.value];
  return {type: 'number', value};
};

const sortedRows = computed(() => {
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...rows.value].sort((a, b) => {
    const aSort = getSortValue(a);
    const bSort = getSortValue(b);
    if (aSort.type === 'string' && bSort.type === 'string') {
      const primary = aSort.value.localeCompare(bSort.value, 'ru') * dir;
      if (primary !== 0) return primary;
    } else {
      const aValue = toOptionalNumber(aSort.value);
      const bValue = toOptionalNumber(bSort.value);
      const aMissing = aValue === null;
      const bMissing = bValue === null;
      if (aMissing && bMissing) {
        // keep stable
      } else if (aMissing) {
        return 1;
      } else if (bMissing) {
        return -1;
      } else {
        const primary = (aValue - bValue) * dir;
        if (primary !== 0) return primary;
      }
    }
    return String(a.vendorCode ?? '').localeCompare(String(b.vendorCode ?? ''), 'ru');
  });
});

const getDefaultDirForKey = (key) => (key === 'vendorCode' ? 'asc' : 'desc');

const toggleSort = (key) => {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
    return;
  }
  sortKey.value = key;
  sortDir.value = getDefaultDirForKey(key);
};

const getSortIndicator = (key) => {
  if (sortKey.value !== key) return '';
  return sortDir.value === 'asc' ? '▲' : '▼';
};

watch(visibleAnalyticsColumnIds, (nextValue) => {
  const normalized = normalizeVisibleAnalyticsColumnIds(nextValue);
  if (!areSameColumnIds(normalized, nextValue)) {
    visibleAnalyticsColumnIds.value = normalized;
    return;
  }
  saveAnalyticsColumnsSettings();
  if (sortKey.value !== 'vendorCode' && !normalized.includes(sortKey.value)) {
    sortKey.value = 'vendorCode';
    sortDir.value = 'asc';
  }
}, {deep: true});

watch(analyticsColumnOrderIds, (nextValue) => {
  const normalized = normalizeAnalyticsColumnOrderIds(nextValue);
  if (!areSameColumnIds(normalized, nextValue)) {
    analyticsColumnOrderIds.value = normalized;
    return;
  }
  saveAnalyticsColumnsSettings();
}, {deep: true});

const openProfitModal = (row) => {
  analyticsDrawerRow.value = null;
  logisticsModalRow.value = null;
  profitModalRow.value = row;
};

const closeProfitModal = () => {
  profitModalRow.value = null;
};

const openProfitInfo = (row) => {
  if (!row) return;
  openProfitModal(row);
};

const openLogisticsModal = (row) => {
  if (!row) return;
  analyticsDrawerRow.value = null;
  profitModalRow.value = null;
  initLogisticsRange();
  logisticsHoverPoint.value = null;
  logisticsOrdersSource.value = [];
  logisticsError.value = '';
  logisticsModalRow.value = row;
};

const openLogisticsInfo = (row) => {
  if (!row) return;
  openLogisticsModal(row);
};

const closeLogisticsModal = () => {
  logisticsFetchSeq += 1;
  logisticsLoading.value = false;
  logisticsHoverPoint.value = null;
  logisticsOrdersSource.value = [];
  logisticsError.value = '';
  logisticsModalRow.value = null;
};

const openAnalyticsDrawer = (row) => {
  if (!row) return;
  analyticsColumnsSettingsOpen.value = false;
  profitModalRow.value = null;
  if (logisticsModalRow.value) {
    closeLogisticsModal();
  }
  analyticsDrawerRow.value = row;
};

const closeAnalyticsDrawer = () => {
  analyticsDrawerRow.value = null;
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

const handleGlobalKeydown = (event) => {
  if (event.key !== 'Escape') return;
  if (analyticsColumnsSettingsOpen.value) {
    analyticsColumnsSettingsOpen.value = false;
    return;
  }
  if (editingAnalyticsPriceRowKey.value) {
    editingAnalyticsPriceRowKey.value = '';
    return;
  }
  if (analyticsDrawerRow.value) {
    closeAnalyticsDrawer();
    return;
  }
  if (logisticsModalRow.value) {
    closeLogisticsModal();
    return;
  }
  if (profitModalRow.value) {
    closeProfitModal();
  }
};

onMounted(() => {
  const savedColumnsSettings = loadAnalyticsColumnsSettings();
  analyticsColumnWidths.value = savedColumnsSettings.widths;
  analyticsColumnOrderIds.value = savedColumnsSettings.order;
  visibleAnalyticsColumnIds.value = savedColumnsSettings.visible;
  window.addEventListener('keydown', handleGlobalKeydown);
  document.addEventListener('pointerdown', handleColumnsSettingsOutsidePointerDown);
});

onBeforeUnmount(() => {
  if (analyticsColumnResizeState) {
    cleanupAnalyticsColumnResize();
    saveAnalyticsColumnsSettings();
  }
  destroyLogisticsChart();
  if (ordersDebounceTimer) {
    clearTimeout(ordersDebounceTimer);
    ordersDebounceTimer = null;
  }
  window.removeEventListener('keydown', handleGlobalKeydown);
  document.removeEventListener('pointerdown', handleColumnsSettingsOutsidePointerDown);
});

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

const getDefaultLogisticsEndKey = () => {
  return toDateKeyFromAny(props.endDate) || toDateKey(new Date());
};

const getLogisticsPresetStartKey = (endKey, months) => {
  const normalizedEnd = toDateKeyFromAny(endKey);
  if (!normalizedEnd) return '';
  const endDate = new Date(`${normalizedEnd}T00:00:00`);
  if (Number.isNaN(endDate.getTime())) return '';
  return toDateKey(startOfDay(subMonths(endDate, months)));
};

const setLogisticsRange = (startKey, endKey, presetKey = 'custom') => {
  const normalized = normalizeRangeKeys(startKey, endKey);
  if (!normalized.startKey || !normalized.endKey) return;
  logisticsRangeStart.value = normalized.startKey;
  logisticsRangeEnd.value = normalized.endKey;
  logisticsRangePreset.value = presetKey;
};

const initLogisticsRange = () => {
  const endKey = getDefaultLogisticsEndKey();
  const startKey = getLogisticsPresetStartKey(endKey, 3);
  setLogisticsRange(startKey, endKey, '3m');
};

const applyLogisticsPreset = (preset) => {
  const months = Number(preset?.months);
  if (!Number.isFinite(months) || months <= 0) return;
  const endKey = toDateKeyFromAny(logisticsRangeEnd.value) || getDefaultLogisticsEndKey();
  const startKey = getLogisticsPresetStartKey(endKey, months);
  setLogisticsRange(startKey, endKey, String(preset?.key || `${months}m`));
};

const handleLogisticsStartChange = (event) => {
  const value = toDateKeyFromAny(event?.target?.value);
  if (!value) return;
  const endKey = toDateKeyFromAny(logisticsRangeEnd.value) || getDefaultLogisticsEndKey();
  setLogisticsRange(value, endKey, 'custom');
};

const handleLogisticsEndChange = (event) => {
  const value = toDateKeyFromAny(event?.target?.value);
  if (!value) return;
  const startKey = toDateKeyFromAny(logisticsRangeStart.value) || getLogisticsPresetStartKey(value, 3);
  setLogisticsRange(startKey, value, 'custom');
};

const logisticsRange = computed(() => {
  return normalizeRangeKeys(logisticsRangeStart.value, logisticsRangeEnd.value);
});

const shiftDateKeyBack = (dateKey, days) => {
  if (!dateKey || !Number.isFinite(days) || days <= 0) return dateKey || '';
  const parsed = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return toDateKey(startOfDay(subDays(parsed, days)));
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

const getBuyoutWindowByAnchorKey = (anchorKey) => {
  if (!anchorKey) return {startKey: '', endKey: ''};
  const anchorDate = new Date(`${anchorKey}T00:00:00`);
  if (Number.isNaN(anchorDate.getTime())) return {startKey: '', endKey: ''};
  const end = startOfDay(subDays(anchorDate, BUYOUT_LAG_END_DAYS));
  const start = startOfDay(subDays(anchorDate, BUYOUT_LAG_START_DAYS));
  return {startKey: toDateKey(start), endKey: toDateKey(end)};
};

const getBuyoutWindow = () => {
  if (!props.endDate) {
    return {startKey: '', endKey: ''};
  }
  const anchorKey = toDateKeyFromAny(props.endDate);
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

const getItemDateKey = (item) => {
  return toDateKeyFromAny(
    item?.SalesDate ??
    item?.salesDate ??
    item?.InventoryDate ??
    item?.inventoryDate ??
    item?.date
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
  return computeBuyoutByProduct(ordersSource.value, startKey, endKey);
});

const buyoutObservationsByProduct = computed(() => buildBuyoutObservationsByProduct(ordersSource.value));

const getBuyoutEntry = (row) => {
  const productId = resolveRowProductId(row);
  if (!productId) {
    return {status: 'error', average: null, error: 'Недостаточно данных для оценки выкупа'};
  }
  if (loading.value) {
    return {status: 'loading', average: null, error: ''};
  }
  if (error.value) {
    return {status: 'error', average: null, error: error.value};
  }
  const rowOrders = toOptionalNumber(row?.Orders);
  const rowOrderSum = toOptionalNumber(row?.orderSum);
  if (rowOrders !== null && rowOrders <= 0 && (rowOrderSum === null || rowOrderSum <= 0)) {
    return {status: 'ready', average: null, error: ''};
  }
  const rowDateKey = toDateKeyFromAny(row?.date);
  // Для дневной детализации пустой день (без заказов) не должен иметь % выкупа.
  if (rowDateKey && (rowOrders === null || rowOrders <= 0)) {
    return {status: 'ready', average: null, error: ''};
  }
  const observations = buyoutObservationsByProduct.value.get(productId) ?? [];
  if (rowDateKey && observations.length) {
    const rollingAverage = getRollingBuyoutAverageForDate(observations, rowDateKey);
    if (rollingAverage !== null) {
      return {
        status: 'ready',
        average: rollingAverage,
        error: ''
      };
    }
  }
  if (buyoutByProduct.value.has(productId)) {
    return {
      status: 'ready',
      average: buyoutByProduct.value.get(productId),
      error: ''
    };
  }
  if (observations.length) {
    const observationsAverage = getBuyoutAverageFromObservations(observations);
    if (observationsAverage !== null) {
      return {
        status: 'ready',
        average: observationsAverage,
        error: ''
      };
    }
  }
  return {status: 'error', average: null, error: 'Недостаточно данных для оценки выкупа'};
};

const getBuyoutAverage = (row) => getBuyoutEntry(row)?.average ?? null;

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
const getRowTrafficDeviationDisplay = (row) => {
  if (!isSingleDayTrafficDeviationMode.value) {
    return {text: '', className: 'analytics-subsum--trend-neutral'};
  }
  return getDeviationDisplay(getOpenCountValue(row), getTrafficBaselineForRow(row));
};
const getRowTrafficDeviationText = (row) => getRowTrafficDeviationDisplay(row).text;
const getRowTrafficDeviationClass = (row) => getRowTrafficDeviationDisplay(row).className;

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

const getMarginValue = (row) => {
  const profit = getProfitValue(row);
  const buyoutAmount = getIntermediateProfit(row);
  if (profit === null || buyoutAmount === null || buyoutAmount === 0) return null;
  return (profit / buyoutAmount) * 100;
};

const getRoiValue = (row) => {
  const profit = getProfitValue(row);
  const adSpend = toOptionalNumber(getAdSpendValue(row));
  if (profit === null || adSpend === null || adSpend <= 0) return null;
  return (profit / adSpend) * 100;
};

const getBuyoutError = (row) => getBuyoutEntry(row)?.error ?? '';

const isBuyoutLoading = (row) => getBuyoutEntry(row)?.status === 'loading';

const getLogisticsCellTitle = (row) => {
  if (isBuyoutLoading(row)) return 'Данные загружаются';
  if (getLogisticsAverageValue(row) === null) return 'Нет данных для графика';
  return 'Показать график изменения логистики';
};

const logisticsDailyRows = computed(() => {
  if (!logisticsModalRow.value) return [];
  const {startKey, endKey} = logisticsRange.value;
  if (!startKey || !endKey) return [];
  const productId = resolveRowProductId(logisticsModalRow.value);
  if (!productId) return [];
  const vendorCode = logisticsModalRow.value.vendorCode ?? '';
  const rowKey = logisticsModalRow.value.rowKey ?? '';
  const nmId = logisticsModalRow.value.nmID ?? null;
  return aggregateOrdersByDateForProduct(logisticsOrdersSource.value, productId, vendorCode, startKey, endKey, rowKey, nmId)
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
});

const logisticsSeriesPoints = computed(() => {
  return logisticsDailyRows.value
    .map((row) => ({
      date: row.date,
      value: getLogisticsAverageRawValue(row)
    }))
    .filter(point => Number.isFinite(point.value));
});

const logisticsStats = computed(() => {
  const points = logisticsSeriesPoints.value;
  if (!points.length) return null;
  const values = points.map(point => Number(point.value));
  const first = values[0];
  const current = values[values.length - 1];
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    current,
    average,
    min: Math.min(...values),
    max: Math.max(...values),
    delta: current - first
  };
});

const logisticsTooltipStyle = computed(() => {
  const hover = logisticsHoverPoint.value;
  const container = logisticsChartContainer.value;
  if (!hover || !container) return null;
  const x = Number(hover.x);
  const y = Number(hover.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const width = Math.max(0, Number(container.clientWidth) || 0);
  const height = Math.max(0, Number(container.clientHeight) || 0);
  let left = x + LOGISTICS_TOOLTIP_OFFSET;
  let top = y + LOGISTICS_TOOLTIP_OFFSET;
  if (left + LOGISTICS_TOOLTIP_WIDTH > width) {
    left = x - LOGISTICS_TOOLTIP_WIDTH - LOGISTICS_TOOLTIP_OFFSET;
  }
  if (top + LOGISTICS_TOOLTIP_HEIGHT > height) {
    top = y - LOGISTICS_TOOLTIP_HEIGHT - LOGISTICS_TOOLTIP_OFFSET;
  }
  if (left < 0) left = 0;
  if (top < 0) top = 0;
  return {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`
  };
});

const toLogisticsSeriesData = (points) => {
  return points.map(point => ({
    time: point.date,
    value: Number(point.value)
  }));
};

const toDateKeyFromChartTime = (timeValue) => {
  if (!timeValue) return '';
  if (typeof timeValue === 'string') return timeValue;
  if (typeof timeValue === 'object') {
    const year = Number(timeValue.year);
    const month = Number(timeValue.month);
    const day = Number(timeValue.day);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return '';
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return '';
};

const destroyLogisticsChart = () => {
  if (logisticsChartInteractionController) {
    logisticsChartInteractionController.detach();
    logisticsChartInteractionController = null;
  }
  if (logisticsChartResizeObserver) {
    logisticsChartResizeObserver.disconnect();
    logisticsChartResizeObserver = null;
  }
  if (logisticsChartInstance) {
    logisticsChartInstance.remove();
    logisticsChartInstance = null;
  }
  logisticsChartSeries = null;
};

const ensureLogisticsChart = () => {
  if (logisticsChartInstance || !logisticsChartContainer.value) return;
  const container = logisticsChartContainer.value;
  const width = Math.max(Math.floor(container.clientWidth || 700), 300);
  const height = Math.max(Math.floor(container.clientHeight || 240), 180);
  const chart = createChart(container, {
    width,
    height,
    layout: {
      background: {type: ColorType.Solid, color: '#ffffff'},
      textColor: '#44506b',
      fontSize: 12,
      attributionLogo: false
    },
    grid: {
      vertLines: {color: 'rgba(68, 80, 107, 0.10)'},
      horzLines: {color: 'rgba(68, 80, 107, 0.16)'}
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      horzLine: {
        visible: false,
        labelVisible: false
      }
    },
    rightPriceScale: {
      borderColor: 'rgba(68, 80, 107, 0.25)'
    },
    ...createChartInteractionOptions({
      timeScale: {
        borderColor: 'rgba(68, 80, 107, 0.25)',
        timeVisible: true,
        secondsVisible: false
      }
    })
  });
  logisticsChartSeries = chart.addLineSeries({
    color: '#0169cc',
    lineWidth: 3,
    priceLineVisible: false,
    lastValueVisible: true
  });
  chart.subscribeCrosshairMove((param) => {
    if (!logisticsChartSeries || !param?.time || !param?.point) {
      logisticsHoverPoint.value = null;
      return;
    }
    const rawSeriesData = param.seriesData?.get(logisticsChartSeries);
    const value = typeof rawSeriesData === 'number'
      ? rawSeriesData
      : Number(rawSeriesData?.value);
    const dateKey = toDateKeyFromChartTime(param.time);
    const pointX = Number(param.point.x);
    const pointY = Number(param.point.y);
    const width = Number(container.clientWidth) || 0;
    const height = Number(container.clientHeight) || 0;
    const isInside = Number.isFinite(pointX)
      && Number.isFinite(pointY)
      && pointX >= 0
      && pointY >= 0
      && pointX <= width
      && pointY <= height;
    if (!dateKey || !Number.isFinite(value) || !isInside) {
      logisticsHoverPoint.value = null;
      return;
    }
    logisticsHoverPoint.value = {dateKey, value, x: pointX, y: pointY};
  });

  logisticsChartResizeObserver = new ResizeObserver((entries) => {
    entries.forEach((entry) => {
      const widthValue = Math.floor(entry.contentRect.width || 0);
      const heightValue = Math.floor(entry.contentRect.height || 0);
      if (!logisticsChartInstance || widthValue <= 0 || heightValue <= 0) return;
      logisticsChartInstance.resize(widthValue, heightValue);
    });
  });
  logisticsChartResizeObserver.observe(container);

  logisticsChartInstance = chart;
  logisticsChartInteractionController = createLinkedChartInteractionController();
  logisticsChartInteractionController.attach({chart, container});
};

const updateLogisticsChartData = () => {
  if (!logisticsChartSeries || !logisticsChartInstance) return;
  const data = toLogisticsSeriesData(logisticsSeriesPoints.value);
  logisticsChartSeries.setData(data);
  logisticsHoverPoint.value = null;
  if (!data.length) return;
  logisticsChartInteractionController?.setPointCount(data.length);
  const initialRange = logisticsChartInteractionController?.getInitialRange();
  if (initialRange) {
    logisticsChartInteractionController.setRange(initialRange);
  }
};

watch(logisticsModalRow, async (nextValue) => {
  if (!nextValue) {
    destroyLogisticsChart();
    return;
  }
  await nextTick();
  ensureLogisticsChart();
  updateLogisticsChartData();
});

watch(logisticsSeriesPoints, async () => {
  if (!logisticsModalRow.value) return;
  await nextTick();
  ensureLogisticsChart();
  updateLogisticsChartData();
});

const selectedBuyoutEntry = computed(() => {
  if (!profitModalRow.value) return null;
  return getBuyoutEntry(profitModalRow.value);
});

const selectedBuyoutAverage = computed(() => selectedBuyoutEntry.value?.average ?? null);
const selectedBuyoutError = computed(() => selectedBuyoutEntry.value?.error ?? '');
const selectedBuyoutLoading = computed(() => selectedBuyoutEntry.value?.status === 'loading');
const selectedProfit = computed(() => {
  if (!profitModalRow.value) return null;
  return getProfitValue(profitModalRow.value);
});
const selectedOrderSum = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayOrderSum(profitModalRow.value);
});
const selectedOrderCount = computed(() => {
  if (!profitModalRow.value) return null;
  return getOrderCountValue(profitModalRow.value);
});
const selectedNonBuyout = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayNonBuyout(profitModalRow.value);
});
const selectedTaxAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayTax(profitModalRow.value);
});
const selectedCostPerOrder = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayCostPerOrder(profitModalRow.value);
});
const selectedBuyoutCount = computed(() => {
  if (!profitModalRow.value) return null;
  return getBuyoutCount(profitModalRow.value);
});
const selectedCostAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayCostTotal(profitModalRow.value);
});
const selectedKeepingAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayKeepingTotal(profitModalRow.value);
});
const selectedCommissionAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayCommissionTotal(profitModalRow.value);
});
const selectedCommissionPercent = computed(() => {
  if (!profitModalRow.value) return null;
  return getCommissionPercentValue(profitModalRow.value);
});
const selectedAcquiringAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayAcquiringTotal(profitModalRow.value);
});
const selectedAcquiringRate = computed(() => {
  if (!profitModalRow.value) return null;
  return getAcquiringRateValue(profitModalRow.value);
});
const selectedAdSpendAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayAdSpendTotal(profitModalRow.value);
});
const selectedLogisticsAmount = computed(() => {
  if (!profitModalRow.value) return null;
  return getDisplayLogisticsTotal(profitModalRow.value);
});
const selectedLogisticsDelivered = computed(() => {
  if (!profitModalRow.value) return null;
  return getLogisticsDeliveredValue(profitModalRow.value);
});
const selectedLogisticsReturnBase = computed(() => {
  if (!profitModalRow.value) return null;
  return getLogisticsReturnBaseValue(profitModalRow.value);
});
const selectedLogisticsReturnExpected = computed(() => {
  if (!profitModalRow.value) return null;
  return getLogisticsReturnExpected(profitModalRow.value);
});
const selectedOrderSumText = computed(() => formatCurrency(selectedOrderSum.value));
const selectedBuyoutText = computed(() => {
  if (selectedBuyoutLoading.value) return 'Загрузка...';
  if (selectedBuyoutError.value) return '—';
  const percentText = formatPercent(selectedBuyoutAverage.value, 1);
  if (selectedNonBuyout.value === null) return percentText;
  return `${percentText} (минус ${formatCurrency(selectedNonBuyout.value)})`;
});
const selectedTaxText = computed(() => {
  if (selectedOrderSum.value === null) return '—';
  return formatCurrency(selectedTaxAmount.value);
});
const selectedCostText = computed(() => {
  if (selectedCostAmount.value === null || selectedCostPerOrder.value === null || selectedBuyoutCount.value === null) {
    return '—';
  }
  return `${formatCurrency(selectedCostPerOrder.value)} × ${formatNumber(selectedBuyoutCount.value, 2)} = ${formatCurrency(selectedCostAmount.value)}`;
});
const selectedKeepingText = computed(() => formatCurrency(selectedKeepingAmount.value));
const selectedCommissionText = computed(() => {
  const amount = selectedCommissionAmount.value;
  const percent = selectedCommissionPercent.value;

  if (amount === null) {
    return percent === null ? '—' : formatPercent(percent, 1);
  }

  const amountText = formatCurrency(amount);
  if (percent === null) return amountText;
  return `${amountText} (${formatPercent(percent, 1)})`;
});
const selectedAcquiringText = computed(() => {
  const amount = selectedAcquiringAmount.value;
  const percent = selectedAcquiringRate.value;

  if (amount === null) {
    return percent === null ? '—' : formatPercent(percent, 2);
  }

  const amountText = formatCurrency(amount);
  if (percent === null) return amountText;
  return `${amountText} (${formatPercent(percent, 2)})`;
});
const selectedAdSpendText = computed(() => formatCurrency(selectedAdSpendAmount.value));
const selectedLogisticsText = computed(() => formatCurrency(selectedLogisticsAmount.value));
const selectedLogisticsDetails = computed(() => {
  const delivered = selectedLogisticsDelivered.value;
  if (delivered === null) return '';
  const missingOrders = toNumber(profitModalRow.value?.missingOrders);
  const deliveryRate = toOptionalNumber(profitModalRow.value?.logisticsDeliveryRateUsed);
  const baseFormula = `${formatCurrency(delivered, 2)} (учтена только логистика к клиенту)`;
  if (missingOrders <= 0 || deliveryRate === null) return baseFormula;
  return `${baseFormula} (добивка: ${formatNumber(missingOrders)} шт × ${formatCurrency(deliveryRate, 2)})`;
});
const selectedProfitText = computed(() => formatStatusValue(
  selectedProfit.value,
  (value) => formatCurrency(value),
  {loading: selectedBuyoutLoading.value, error: selectedBuyoutError.value}
));
const selectedFormulaText = computed(() => {
  if (selectedBuyoutLoading.value) return 'Загрузка...';
  if (selectedBuyoutError.value) return '—';
  const orderSum = selectedOrderSum.value;
  const nonBuyout = selectedNonBuyout.value;
  const tax = selectedTaxAmount.value;
  const cost = selectedCostAmount.value;
  const keeping = selectedKeepingAmount.value;
  const commission = selectedCommissionAmount.value;
  const acquiring = selectedAcquiringAmount.value;
  const adSpend = selectedAdSpendAmount.value;
  const logistics = selectedLogisticsAmount.value;
  const profit = selectedProfit.value;
  if (orderSum === null || nonBuyout === null || tax === null || cost === null || keeping === null || commission === null || acquiring === null || adSpend === null || logistics === null || profit === null) {
    return '—';
  }
  return `${formatNumber(orderSum)} - ${formatNumber(nonBuyout)} - ${formatNumber(tax)} - ${formatNumber(cost)} - ${formatNumber(keeping)} - ${formatNumber(commission)} - ${formatNumber(acquiring)} - ${formatNumber(adSpend)} - ${formatNumber(logistics)} = ${formatCurrency(profit)}`;
});

const summaryBuyoutLoading = computed(() => {
  if (!activeRows.value.length) return false;
  return activeRows.value.some(row => isBuyoutLoading(row));
});

const sumFinite = (items, getter) => {
  let sum = 0;
  let hasValue = false;
  items.forEach(item => {
    const value = getter(item);
    if (Number.isFinite(value)) {
      sum += value;
      hasValue = true;
    }
  });
  return hasValue ? sum : null;
};

const summaryOrderSum = computed(() => activeRows.value.reduce((sum, row) => sum + toNumber(getOrderSumValue(row)), 0));
const summaryAdSpend = computed(() => activeRows.value.reduce((sum, row) => sum + toNumber(getAdSpendValue(row)), 0));

const summaryOrders = computed(() => activeRows.value.reduce((sum, row) => sum + toNumber(getOrderCountValue(row)), 0));
const summaryOpenCount = computed(() => activeRows.value.reduce((sum, row) => sum + toNumber(getOpenCountValue(row)), 0));
const summaryCartCount = computed(() => activeRows.value.reduce((sum, row) => sum + toNumber(getCartCountValue(row)), 0));
const summaryTrafficBaseline = computed(() => {
  if (!isSingleDayTrafficDeviationMode.value) return null;
  return activeRows.value.reduce((sum, row) => sum + toNumber(getTrafficBaselineForRow(row)), 0);
});
const summaryTrafficDeviation = computed(() => {
  if (!isSingleDayTrafficDeviationMode.value) {
    return {text: '', className: 'analytics-subsum--trend-neutral'};
  }
  return getDeviationDisplay(summaryOpenCount.value, summaryTrafficBaseline.value);
});
const summaryTrafficDeviationText = computed(() => summaryTrafficDeviation.value.text);
const summaryTrafficDeviationClass = computed(() => summaryTrafficDeviation.value.className);
const summaryAddToCartPercent = computed(() => {
  if (summaryOpenCount.value <= 0) return null;
  return (summaryCartCount.value / summaryOpenCount.value) * 100;
});

const summaryOrdersPrevious = computed(() => {
  return activePreviousRows.value.reduce((sum, row) => sum + toNumber(getOrderCountValue(row)), 0);
});

const summaryOrdersDelta = computed(() => getDeltaDisplay(summaryOrders.value, summaryOrdersPrevious.value));
const summaryOrdersDeltaText = computed(() => summaryOrdersDelta.value.text);
const summaryOrdersDeltaClass = computed(() => summaryOrdersDelta.value.className);

const summaryAvgPrice = computed(() => {
  let weightedSum = 0;
  let weight = 0;
  activeRows.value.forEach((row) => {
    const avgPrice = toOptionalNumber(row?.avgPrice);
    const orders = toOptionalNumber(getOrderCountValue(row));
    if (avgPrice === null || orders === null || orders <= 0) return;
    weightedSum += avgPrice * orders;
    weight += orders;
  });
  if (weight <= 0) return null;
  return weightedSum / weight;
});

const summaryStock = computed(() => {
  return sumFinite(activeRows.value, row => toOptionalNumber(row?.stock));
});

const summaryBuyoutPercent = computed(() => {
  if (summaryBuyoutLoading.value) return null;
  const totalOrders = toOptionalNumber(summaryOrders.value);
  const buyoutOrders = toOptionalNumber(summaryOrdersBuyout.value);
  if (totalOrders === null || totalOrders <= 0 || buyoutOrders === null) return null;
  return (buyoutOrders / totalOrders) * 100;
});

const summaryLogisticsTotal = computed(() => {
  return sumFinite(activeRows.value, row => toOptionalNumber(getDisplayLogisticsTotal(row)));
});

const summaryLogisticsTotalWithReturns = computed(() => {
  if (summaryBuyoutLoading.value) return null;
  const total = sumFinite(activeRows.value, row => getLogisticsTotalWithReturns(row));
  if (total === null) return null;
  return toMoneyInt(total);
});

const summaryLogisticsAvg = computed(() => {
  const total = toOptionalNumber(summaryLogisticsTotal.value);
  const orders = toOptionalNumber(summaryOrders.value);
  if (total === null || orders === null || orders <= 0) return null;
  return total / orders;
});

const summaryProfitRaw = computed(() => {
  if (!activeRows.value.length || summaryBuyoutLoading.value) return null;
  return sumFinite(activeRows.value, row => getProfitValue(row));
});

const summaryBuyoutBase = computed(() => {
  if (!activeRows.value.length || summaryBuyoutLoading.value) return null;
  return sumFinite(activeRows.value, row => getIntermediateProfit(row));
});

const summaryBuyoutOrderSum = computed(() => {
  if (!activeRows.value.length || summaryBuyoutLoading.value) return null;
  const sum = summaryBuyoutBase.value;
  return sum === null ? null : toMoneyInt(sum);
});

const summaryOrdersBuyout = computed(() => {
  if (!activeRows.value.length || summaryBuyoutLoading.value) return null;
  return sumFinite(activeRows.value, row => getBuyoutCount(row));
});

const summaryProfit = computed(() => {
  if (summaryProfitRaw.value === null) return null;
  return toMoneyInt(summaryProfitRaw.value);
});

const summaryCommission = computed(() => {
  if (!activeRows.value.length || summaryBuyoutLoading.value) return null;
  const sum = sumFinite(activeRows.value, row => getDisplayCommissionTotal(row));
  return sum === null ? null : toMoneyInt(sum);
});

const summaryMargin = computed(() => {
  const profit = summaryProfitRaw.value;
  const base = summaryBuyoutBase.value;
  if (profit === null || base === null || base === 0) return null;
  return (profit / base) * 100;
});

const summaryRoi = computed(() => {
  const profit = toOptionalNumber(summaryProfitRaw.value);
  const adSpend = toOptionalNumber(summaryAdSpend.value);
  if (profit === null || adSpend === null || adSpend <= 0) return null;
  return (profit / adSpend) * 100;
});

const rangePresets = [
  {key: 'today', label: 'Сегодня'},
  {key: 'yesterday', label: 'Вчера'},
  {key: 'dayBefore', label: 'Позавчера'},
  {key: 'week', label: 'Неделя'},
  {key: 'month', label: 'Месяц'}
];

const getPresetRange = (key) => {
  const todayStart = startOfDay(new Date());
  const todayEnd = endOfDay(new Date());
  if (key === 'yesterday') {
    const day = startOfDay(subDays(todayStart, 1));
    return [day, day];
  }
  if (key === 'dayBefore') {
    const day = startOfDay(subDays(todayStart, 2));
    return [day, day];
  }
  if (key === 'week') {
    return [startOfDay(subDays(todayStart, 6)), todayEnd];
  }
  if (key === 'month') {
    return [startOfDay(subMonths(todayStart, 1)), todayEnd];
  }
  return [todayStart, todayStart];
};

const applyPreset = (key) => {
  const range = getPresetRange(key);
  emit('set-range', range);
};

const isPresetActive = (key) => {
  if (!props.startDate || !props.endDate) return false;
  const [start, end] = getPresetRange(key);
  return props.startDate === toDateKey(start) && props.endDate === toDateKey(end);
};

const getCombinedRange = () => {
  const {startKey: currentStartKey, endKey: currentEndKey} = currentPeriodRange.value;
  if (!currentStartKey || !currentEndKey) return null;
  const {startKey: buyoutStartKey} = buyoutWindow.value;
  const {startKey: previousStartKey} = getPreviousRangeByKeys(currentStartKey, currentEndKey);
  let startKey = currentStartKey;
  if (previousStartKey && previousStartKey < startKey) {
    startKey = previousStartKey;
  }
  if (buyoutStartKey && buyoutStartKey < startKey) {
    startKey = buyoutStartKey;
  }
  return {startKey, endKey: currentEndKey};
};

const fetchOrdersByProduct = async () => {
  const combined = getCombinedRange();
  if (!combined) {
    ordersFetchSeq += 1;
    ordersSource.value = [];
    error.value = '';
    loading.value = false;
    return;
  }
  const params = {startDate: combined.startKey, endDate: combined.endKey};
  const cached = getCachedOrders(params);
  if (cached) {
    ordersFetchSeq += 1; // отменяем возможный устаревший ответ
    ordersSource.value = cached;
    error.value = '';
    loading.value = false;
    return;
  }
  const requestId = ++ordersFetchSeq;
  loading.value = true;
  error.value = '';
  try {
    const response = await api.get('/api/analytics/orders-by-product', {params});
    if (requestId !== ordersFetchSeq) return;
    const data = Array.isArray(response.data) ? response.data : [];
    setCachedOrders(params, data);
    ordersSource.value = data;
  } catch (err) {
    if (requestId !== ordersFetchSeq) return;
    error.value = 'Не удалось загрузить данные продаж';
    ordersSource.value = [];
    console.error('Ошибка при получении данных о продажах:', err);
  } finally {
    if (requestId === ordersFetchSeq) {
      loading.value = false;
    }
  }
};

// Дебаунс переключения дат + мгновенная отдача из кэша.
const scheduleFetchOrders = () => {
  const combined = getCombinedRange();
  if (combined) {
    const cached = getCachedOrders({startDate: combined.startKey, endDate: combined.endKey});
    if (cached) {
      if (ordersDebounceTimer) {
        clearTimeout(ordersDebounceTimer);
        ordersDebounceTimer = null;
      }
      ordersFetchSeq += 1;
      ordersSource.value = cached;
      error.value = '';
      loading.value = false;
      return;
    }
  }
  if (ordersDebounceTimer) {
    clearTimeout(ordersDebounceTimer);
  }
  ordersDebounceTimer = setTimeout(() => {
    ordersDebounceTimer = null;
    fetchOrdersByProduct();
  }, ORDERS_FETCH_DEBOUNCE_MS);
};

const fetchOrdersForLogistics = async () => {
  if (!logisticsModalRow.value) {
    logisticsOrdersSource.value = [];
    logisticsError.value = '';
    logisticsLoading.value = false;
    return;
  }
  const {startKey, endKey} = logisticsRange.value;
  if (!startKey || !endKey) {
    logisticsOrdersSource.value = [];
    logisticsError.value = '';
    logisticsLoading.value = false;
    return;
  }
  const requestId = ++logisticsFetchSeq;
  logisticsLoading.value = true;
  logisticsError.value = '';
  try {
    const response = await api.get('/api/analytics/orders-by-product', {
      params: {
        startDate: startKey,
        endDate: endKey
      }
    });
    if (requestId !== logisticsFetchSeq) return;
    logisticsOrdersSource.value = Array.isArray(response.data) ? response.data : [];
  } catch (err) {
    if (requestId !== logisticsFetchSeq) return;
    logisticsError.value = 'Не удалось загрузить данные логистики';
    logisticsOrdersSource.value = [];
    console.error('Ошибка при получении данных логистики:', err);
  } finally {
    if (requestId === logisticsFetchSeq) {
      logisticsLoading.value = false;
    }
  }
};

watch(() => [props.startDate, props.endDate], scheduleFetchOrders, {immediate: true});
watch(() => [
  logisticsModalRow.value ? (logisticsModalRow.value.rowKey ?? logisticsModalRow.value.vendorCode ?? '') : '',
  logisticsModalRow.value ? logisticsRange.value.startKey : '',
  logisticsModalRow.value ? logisticsRange.value.endKey : ''
], fetchOrdersForLogistics, {immediate: true});
const findMatchingRow = (nextRows, sourceRow) => {
  if (!sourceRow) return null;
  const key = sourceRow.rowKey ?? sourceRow.vendorCode;
  return nextRows.find(row => (row.rowKey ?? row.vendorCode) === key) ?? null;
};

watch([() => props.autoOpenNmId, rows, loading], ([nmId, nextRows, isLoading]) => {
  if (nmId === null || nmId === undefined || nmId === '') return;
  if (isLoading) return;
  const targetNmId = toOptionalNumber(nmId);
  const match = targetNmId === null
    ? null
    : nextRows.find(row => resolveNmId(row) === Math.trunc(targetNmId)) ?? null;
  if (match) {
    openAnalyticsDrawer(match);
  }
  emit('drawer-opened');
}, {immediate: true});

watch(rows, (nextRows) => {
  if (!nextRows.length) {
    analyticsColumnsSettingsOpen.value = false;
    editingAnalyticsPriceRowKey.value = '';
  }
  if (editingAnalyticsPriceRowKey.value && !nextRows.some(row => getAnalyticsRowKey(row) === editingAnalyticsPriceRowKey.value)) {
    editingAnalyticsPriceRowKey.value = '';
  }
  if (analyticsDrawerRow.value) {
    analyticsDrawerRow.value = findMatchingRow(nextRows, analyticsDrawerRow.value);
  }
  if (logisticsModalRow.value) {
    logisticsModalRow.value = findMatchingRow(nextRows, logisticsModalRow.value);
  }
  if (profitModalRow.value) {
    profitModalRow.value = findMatchingRow(nextRows, profitModalRow.value);
  }
});
</script>
