<script setup>
import JsBarcode from 'jsbarcode';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import api from '../../api';
import productBarcodeLogoUrl from '../../assets/product-barcode-logo.png';

const props = defineProps({
  products: { type: Array, default: () => [] },
});

const emit = defineEmits(['product-updated']);

const dashboard = ref(null);
const selectedSupply = ref(null);
const loading = ref(false);
const actionLoading = ref('');
const errorMessage = ref('');
const boxCount = ref(1);
const sendToDelivery = ref(false);
const directPrintLoading = ref(false);
const trbxDirectPrintLoading = ref(false);
const supplyStatus = ref(null);
const statusLoading = ref(false);
const printService = ref(null);
const printServiceLoading = ref(false);
const productBarcodeDrawerOpen = ref(false);
const selectedProductBarcodeId = ref(null);
const productBarcodeSearch = ref('');
const productBarcodeTextDraft = ref('');
const productBarcodeFontSize = ref(14);
const productBarcodeCopies = ref(1);
const productBarcodePreviewRef = ref(null);
const productBarcodeSaving = ref(false);
const productBarcodePrintLoading = ref(false);

const latestSupplies = computed(() => dashboard.value?.latest_supplies ?? []);
const counters = computed(() => dashboard.value?.orders ?? {});
const selectedSupplyId = computed(() => selectedSupply.value?.id ?? null);
const productBarcodeProducts = computed(() => props.products
  .filter(product => String(product?.barcode ?? '').trim() !== '')
  .sort((left, right) => String(left?.ProductName ?? '').localeCompare(String(right?.ProductName ?? ''), 'ru')));
const filteredProductBarcodeProducts = computed(() => {
  const search = productBarcodeSearch.value.trim().toLowerCase();
  if (search === '') return productBarcodeProducts.value;

  return productBarcodeProducts.value.filter(product => [
    product?.ProductName,
    product?.barcode,
    product?.nmID,
  ].some(value => String(value ?? '').toLowerCase().includes(search)));
});
const selectedProductBarcode = computed(() => productBarcodeProducts.value
  .find(product => Number(product.ProductID) === Number(selectedProductBarcodeId.value)) ?? null);
const productBarcodeEditorDisabled = computed(() => !selectedProductBarcode.value);
const productBarcodeInvalidReason = computed(() => {
  const value = productBarcodeValue(selectedProductBarcode.value);
  if (!/^\d{13}$/.test(value)) {
    return 'EAN-13 должен содержать 13 цифр';
  }

  return isValidEan13(value) ? '' : 'EAN-13 не прошёл проверку контрольной цифры';
});
const productBarcodeActionDisabled = computed(() => productBarcodeEditorDisabled.value
  || Boolean(productBarcodeInvalidReason.value));
const maxBoxCount = computed(() => Math.max(1, Math.floor(Number(selectedSupply.value?.orders_count || 1) / 2)));
const groupedOrders = computed(() => groupOrdersByProduct(selectedSupply.value?.orders ?? []));
const normalizedBoxCount = computed(() => Number(boxCount.value || 0));
const hasValidBoxCount = computed(() => Number.isInteger(normalizedBoxCount.value)
  && normalizedBoxCount.value >= 1
  && normalizedBoxCount.value <= maxBoxCount.value);
const preparedTrbxStickerCount = computed(() => (selectedSupply.value?.trbxes ?? [])
  .filter(trbx => Boolean(trbx?.has_sticker)).length);
const qrPrintBlockedReason = computed(() => {
  if (!hasValidBoxCount.value) {
    return `Укажите количество коробов от 1 до ${maxBoxCount.value}`;
  }

  if (preparedTrbxStickerCount.value === 0) {
    return 'Сначала нажмите "Подготовить короба", чтобы получить QR грузомест';
  }

  if (preparedTrbxStickerCount.value !== normalizedBoxCount.value) {
    return 'Нажмите "Подготовить короба" для выбранного количества коробов';
  }

  return '';
});
const prepareShipmentDisabled = computed(() => Boolean(actionLoading.value) || !hasValidBoxCount.value);
const qrPrintDisabled = computed(() => Boolean(actionLoading.value)
  || trbxDirectPrintLoading.value
  || Boolean(qrPrintBlockedReason.value));

const statusLabels = {
  draft: 'Черновик',
  created: 'Создана в WB',
  orders_linked: 'Заказы связаны',
  orders_added: 'Заказы добавлены',
  assembling: 'Ожидает физической сборки',
  ready_to_pvz: 'Готова к ПВЗ',
  delivered: 'Передана в доставку',
  error: 'Ошибка',
};

const orderStatusLabels = {
  new: 'Новый',
  forming: 'Формируется',
  assembling: 'На сборке',
  ready_to_pvz: 'Готов к ПВЗ',
  delivered: 'Передан',
  excluded: 'Исключен',
  error: 'Ошибка',
};

const supplyStatusLevelLabels = {
  ok: 'В порядке',
  warning: 'Требуется действие',
  error: 'Проблема',
  info: 'В работе',
};

const formatMoscowDateTime = (value) => {
  if (!value) return '';

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value);
  }

  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(parsed);
};

const csrf = async () => {
  await api.get('/sanctum/csrf-cookie');
};

const getErrorText = (error) => {
  const payload = error?.response?.data;
  if (payload?.message) return String(payload.message);
  return error?.message ? String(error.message) : 'Операция не выполнена';
};

const loadDashboard = async () => {
  loading.value = true;
  errorMessage.value = '';
  try {
    const response = await api.get('/api/fbs/dashboard');
    dashboard.value = response.data;
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    loading.value = false;
  }
};

const openSupply = async (supplyId) => {
  actionLoading.value = `open-${supplyId}`;
  errorMessage.value = '';
  supplyStatus.value = null;
  try {
    const response = await api.get(`/api/fbs/supplies/${supplyId}`);
    selectedSupply.value = response.data;
    boxCount.value = Math.max(1, Number(response.data?.trbx_count || 1));
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    actionLoading.value = '';
  }
};

const checkSupplyStatus = async () => {
  if (!selectedSupplyId.value) return;

  statusLoading.value = true;
  errorMessage.value = '';
  try {
    const response = await api.get(`/api/fbs/supplies/${selectedSupplyId.value}/status`);
    supplyStatus.value = response.data;
    if (response.data?.supply) {
      selectedSupply.value = {
        ...selectedSupply.value,
        ...response.data.supply,
      };
    }
    await loadDashboard();
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    statusLoading.value = false;
  }
};

const checkPrintService = async () => {
  printServiceLoading.value = true;
  try {
    const response = await fetch('/api/print/status', {
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    const labelPrinter = data?.printers?.label;

    if (!response.ok || !data?.ok || !labelPrinter?.available) {
      printService.value = {
        level: 'error',
        title: 'Печать недоступна',
        message: labelPrinter?.state || data?.error || 'Print-service отвечает, но очередь Xprinter недоступна.',
      };

      return false;
    }

    printService.value = {
      level: 'ok',
      title: 'Печать доступна',
      message: `${labelPrinter.name}: ${labelPrinter.state || 'очередь готова'}`,
    };

    return true;
  } catch (error) {
    printService.value = {
      level: 'error',
      title: 'Print-service выключен',
      message: 'Локальный сервис не отвечает на порту 3000. На Mac он должен запускаться через автозапуск.',
    };

    return false;
  } finally {
    printServiceLoading.value = false;
  }
};

const ensurePrintService = async () => {
  if (await checkPrintService()) {
    return true;
  }

  errorMessage.value = printService.value?.message || 'Печать недоступна';

  return false;
};

const syncOrders = async () => {
  actionLoading.value = 'sync';
  errorMessage.value = '';
  try {
    await csrf();
    await api.post('/api/fbs/orders/sync');
    await loadDashboard();
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    actionLoading.value = '';
  }
};

const formSupply = async () => {
  const count = Number(counters.value?.new || 0);
  if (!window.confirm(`Будет обработано новых заказов: ${count}. Продолжить?`)) {
    return;
  }

  actionLoading.value = 'form';
  errorMessage.value = '';
  try {
    await csrf();
    const response = await api.post('/api/fbs/supplies/form', { sticker_type: 'png' });
    await loadDashboard();
    const supply = response.data?.processed?.[0] ?? dashboard.value?.latest_supplies?.[0] ?? null;
    if (supply?.id) {
      await openSupply(supply.id);
    }
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    actionLoading.value = '';
  }
};

const prepareShipment = async () => {
  if (!selectedSupplyId.value) return;
  if (!hasValidBoxCount.value) {
    errorMessage.value = `Укажите количество коробов от 1 до ${maxBoxCount.value}`;
    return;
  }

  const message = sendToDelivery.value
    ? 'Будут созданы/обновлены грузоместа, получены QR и поставка будет передана в доставку WB. Продолжить?'
    : 'Будут созданы/обновлены грузоместа и получены QR. Поставка не будет закрыта в доставку. Продолжить?';

  if (!window.confirm(message)) {
    return;
  }

  actionLoading.value = 'prepare';
  errorMessage.value = '';
  try {
    await csrf();
    const response = await api.post(`/api/fbs/supplies/${selectedSupplyId.value}/prepare-shipment`, {
      box_count: normalizedBoxCount.value,
      sticker_type: 'png',
      deliver: Boolean(sendToDelivery.value),
    });
    selectedSupply.value = response.data;
    await loadDashboard();
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    actionLoading.value = '';
  }
};

const htmlEscape = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const imageSrc = (sticker) => {
  const type = String(sticker?.type ?? 'png').toLowerCase();
  const content = String(sticker?.file_content ?? '');
  if (type === 'svg') return `data:image/svg+xml;base64,${content}`;
  return `data:image/png;base64,${content}`;
};

const loadImage = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Не удалось прочитать изображение стикера'));
  image.src = src;
});

const canvasToTspl = (canvas, {
  widthMm = 40,
  heightMm = 30,
  threshold = 180,
  invertBitmap = true,
} = {}) => {
  const labelWidth = canvas.width;
  const labelHeight = canvas.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    throw new Error('Canvas недоступен для подготовки печати');
  }

  const pixels = context.getImageData(0, 0, labelWidth, labelHeight).data;
  const widthBytes = Math.ceil(labelWidth / 8);
  const bitmap = new Uint8Array(widthBytes * labelHeight);
  if (invertBitmap) {
    bitmap.fill(0xff);
  }

  for (let yy = 0; yy < labelHeight; yy += 1) {
    for (let xx = 0; xx < labelWidth; xx += 1) {
      const pixelIndex = (yy * labelWidth + xx) * 4;
      const alpha = pixels[pixelIndex + 3];
      const luminance = (pixels[pixelIndex] * 0.299) + (pixels[pixelIndex + 1] * 0.587) + (pixels[pixelIndex + 2] * 0.114);
      if (alpha > 0 && luminance < threshold) {
        const byteIndex = (yy * widthBytes) + Math.floor(xx / 8);
        const bitMask = 0x80 >> (xx % 8);
        if (invertBitmap) {
          bitmap[byteIndex] &= ~bitMask;
        } else {
          bitmap[byteIndex] |= bitMask;
        }
      }
    }
  }

  const bytes = [];
  appendBytes(bytes, encodeAscii(`SIZE ${widthMm} mm,${heightMm} mm\r\n`));
  appendBytes(bytes, encodeAscii('GAP 2 mm,0 mm\r\n'));
  appendBytes(bytes, encodeAscii('DIRECTION 1\r\n'));
  appendBytes(bytes, encodeAscii('CLS\r\n'));
  appendBytes(bytes, encodeAscii(`BITMAP 0,0,${widthBytes},${labelHeight},0,`));
  appendBytes(bytes, bitmap);
  appendBytes(bytes, encodeAscii('\r\nPRINT 1,1\r\n'));

  return bytes;
};

const encodeAscii = (value) => new TextEncoder().encode(value);

const appendBytes = (target, bytes) => {
  for (const byte of bytes) {
    target.push(byte);
  }
};

const normalizePrintText = (value, fallback = '-') => {
  const text = String(value ?? '').trim();
  return (text === '' ? fallback : text)
    .replace(/[^\x20-\x7E]/g, '?')
    .slice(0, 34);
};

const tsplQuoted = (value) => normalizePrintText(value)
  .replaceAll('\\', '/')
  .replaceAll('"', "'");

const productGroupKey = (item) => [
  normalizePrintText(item?.article, 'NO-ARTICLE'),
  normalizePrintText(item?.size, '-'),
  normalizePrintText(item?.barcode, '-'),
].join('|');

const productGroupTitle = (item) => {
  const article = normalizePrintText(item?.article, 'NO-ARTICLE');
  const size = normalizePrintText(item?.size, '-');
  return size === '-' ? article : `${article} / ${size}`;
};

function groupOrdersByProduct(orders) {
  const groups = new Map();

  for (const order of orders) {
    const key = productGroupKey(order);
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        title: productGroupTitle(order),
        article: normalizePrintText(order?.article, 'NO-ARTICLE'),
        size: normalizePrintText(order?.size, '-'),
        barcode: normalizePrintText(order?.barcode, '-'),
        items: [],
      });
    }

    groups.get(key).items.push(order);
  }

  return Array.from(groups.values())
    .map(group => ({
      ...group,
      items: group.items.sort((left, right) => Number(left?.wb_order_id ?? 0) - Number(right?.wb_order_id ?? 0)),
    }))
    .sort((left, right) => [left.article.toLowerCase(), left.size, left.barcode].join('|')
      .localeCompare([right.article.toLowerCase(), right.size, right.barcode].join('|')));
}

const imageToTspl = async (sticker, {
  labelWidth = 320,
  labelHeight = 240,
  widthMm = 40,
  heightMm = 30,
  threshold = 180,
  invertBitmap = true,
} = {}) => {
  const image = await loadImage(imageSrc(sticker));
  const canvas = document.createElement('canvas');
  canvas.width = labelWidth;
  canvas.height = labelHeight;

  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    throw new Error('Canvas недоступен для подготовки печати');
  }

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, labelWidth, labelHeight);

  const scale = Math.min(labelWidth / image.width, labelHeight / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const x = Math.floor((labelWidth - width) / 2);
  const y = Math.floor((labelHeight - height) / 2);
  context.drawImage(image, x, y, width, height);

  return canvasToTspl(canvas, {
    widthMm,
    heightMm,
    threshold,
    invertBitmap,
  });
};

const stickerToTspl = async (sticker) => imageToTspl(sticker, {
  labelWidth: 320,
  labelHeight: 240,
  widthMm: 40,
  heightMm: 30,
});

const separatorToTspl = (group, mode) => {
  const title = mode === 'start' ? 'START GROUP' : 'END GROUP';
  const article = normalizePrintText(group?.article, 'NO-ARTICLE');
  const size = normalizePrintText(group?.size, '-');
  const barcode = normalizePrintText(group?.barcode, '-');
  const quantity = Number(group?.items?.length || 0);

  return encodeAscii([
    'SIZE 40 mm,30 mm',
    'GAP 2 mm,0 mm',
    'DIRECTION 1',
    'CLS',
    'BOX 0,0,319,239,2',
    'TEXT 16,18,"3",0,1,1,"' + title + '"',
    'TEXT 16,58,"3",0,1,1,"ART: ' + tsplQuoted(article) + '"',
    'TEXT 16,92,"3",0,1,1,"SIZE: ' + tsplQuoted(size) + '"',
    'TEXT 16,126,"3",0,1,1,"QTY: ' + quantity + '"',
    'TEXT 16,160,"2",0,1,1,"BC: ' + tsplQuoted(barcode) + '"',
    'PRINT 1,1',
    '',
  ].join('\r\n'));
};

const groupInfoLines = (group) => {
  const article = tsplQuoted(group?.article || 'NO-ARTICLE');
  const size = tsplQuoted(group?.size || '-');
  const barcode = tsplQuoted(group?.barcode || '-');
  const quantity = Number(group?.items?.length || 0);

  return [
    `ART ${article}`,
    `SIZE ${size} / QTY ${quantity}`,
    `BC ${barcode}`,
  ];
};

const transitionSeparatorToTspl = (previousGroup, nextGroup) => {
  const previousLines = groupInfoLines(previousGroup);
  const nextLines = groupInfoLines(nextGroup);

  return encodeAscii([
    'SIZE 40 mm,30 mm',
    'GAP 2 mm,0 mm',
    'DIRECTION 1',
    'CLS',
    'BOX 0,0,319,239,2',
    'TEXT 14,12,"2",0,1,1,"END GROUP"',
    `TEXT 14,38,"1",0,1,1,"${previousLines[0]}"`,
    `TEXT 14,58,"1",0,1,1,"${previousLines[1]}"`,
    `TEXT 14,78,"1",0,1,1,"${previousLines[2]}"`,
    'BAR 12,116,296,2',
    'TEXT 14,134,"2",0,1,1,"START GROUP"',
    `TEXT 14,160,"1",0,1,1,"${nextLines[0]}"`,
    `TEXT 14,180,"1",0,1,1,"${nextLines[1]}"`,
    `TEXT 14,200,"1",0,1,1,"${nextLines[2]}"`,
    'PRINT 1,1',
    '',
  ].join('\r\n'));
};

const buildStickerGroups = (stickers) => {
  const ordersById = new Map((selectedSupply.value?.orders ?? [])
    .map(order => [Number(order?.wb_order_id), order]));
  const fallbackOrder = {
    article: 'NO-ARTICLE',
    size: '-',
    barcode: '-',
  };
  const groups = groupOrdersByProduct(stickers.map(sticker => ({
    ...fallbackOrder,
    ...ordersById.get(Number(sticker?.wb_order_id)),
    sticker,
  })));

  return groups.map(group => ({
    ...group,
    stickers: group.items.map(item => item.sticker).filter(Boolean),
  }));
};

const buildTsplBatch = async (stickers, { grouped = true } = {}) => {
  const bytes = [];
  const groups = grouped ? buildStickerGroups(stickers) : [{ items: stickers, stickers }];

  for (const [index, group] of groups.entries()) {
    if (grouped) {
      if (index === 0) {
        appendBytes(bytes, separatorToTspl(group, 'start'));
      } else {
        appendBytes(bytes, transitionSeparatorToTspl(groups[index - 1], group));
      }
    }

    for (const sticker of group.stickers) {
      appendBytes(bytes, await stickerToTspl(sticker));
    }

    if (grouped && index === groups.length - 1) {
      appendBytes(bytes, separatorToTspl(group, 'end'));
    }
  }

  return new Uint8Array(bytes);
};

const printOrderStickersDirect = async () => {
  if (!selectedSupplyId.value) return;
  if (!await ensurePrintService()) return;

  directPrintLoading.value = true;
  errorMessage.value = '';
  try {
    const response = await api.get(`/api/fbs/supplies/${selectedSupplyId.value}/stickers`);
    const stickers = response.data?.stickers ?? [];
    if (stickers.length === 0) {
      throw new Error('Нет сохранённых FBS-стикеров для печати');
    }

    const payload = await buildTsplBatch(stickers, { grouped: true });
    const printResponse = await fetch('/api/print/raw?printer=Xprinter_XP_DT426B', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: payload,
    });

    const result = await printResponse.json().catch(() => ({}));
    if (!printResponse.ok) {
      throw new Error(result?.error || 'Локальная печать не выполнена');
    }
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    directPrintLoading.value = false;
  }
};

const printTrbxStickersDirect40x30 = async () => {
  if (!selectedSupplyId.value) return;
  if (qrPrintBlockedReason.value) {
    errorMessage.value = qrPrintBlockedReason.value;
    return;
  }

  if (!await ensurePrintService()) return;

  trbxDirectPrintLoading.value = true;
  errorMessage.value = '';
  try {
    const response = await api.get(`/api/fbs/supplies/${selectedSupplyId.value}/trbx-stickers`);
    const stickers = response.data?.stickers ?? [];
    if (stickers.length === 0) {
      throw new Error('Нет сохранённых QR грузомест. Сначала нажмите "Подготовить короба".');
    }

    const bytes = [];
    for (const sticker of stickers) {
      appendBytes(bytes, await imageToTspl(sticker, {
        labelWidth: 320,
        labelHeight: 240,
        widthMm: 40,
        heightMm: 30,
        threshold: 190,
      }));
    }

    const printResponse = await fetch('/api/print/raw?printer=Xprinter_XP_DT426B', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: new Uint8Array(bytes),
    });

    const result = await printResponse.json().catch(() => ({}));
    if (!printResponse.ok) {
      throw new Error(result?.error || 'Локальная печать QR не выполнена');
    }
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    trbxDirectPrintLoading.value = false;
  }
};

const openPrintWindow = (title, body, style = '') => {
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    errorMessage.value = 'Браузер заблокировал окно печати';
    return;
  }

  printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${htmlEscape(title)}</title><style>${style}</style></head><body>${body}</body></html>`);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => printWindow.print(), 250);
};

function isValidEan13(value) {
  if (!/^\d{13}$/.test(value)) return false;

  const sum = value
    .slice(0, 12)
    .split('')
    .reduce((total, digit, index) => total + (Number(digit) * (index % 2 === 0 ? 1 : 3)), 0);
  return ((10 - (sum % 10)) % 10) === Number(value[12]);
}

const productBarcodeValue = (product) => String(product?.barcode ?? '').trim();

const clampProductBarcodeFontSize = value => Math.max(8, Math.min(24, Number(value) || 14));

const productBarcodePrintText = computed(() => String(productBarcodeTextDraft.value ?? '').trim());
const productBarcodeTextLines = computed(() => {
  const lines = productBarcodePrintText.value
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '');

  return lines.length > 0 ? lines : [];
});
const productBarcodeFontSizePx = computed(() => clampProductBarcodeFontSize(productBarcodeFontSize.value));
const productBarcodePreviewFontSizePx = computed(() => Math.max(8, Math.round(productBarcodeFontSizePx.value * 0.75)));

const selectProductBarcode = async (product) => {
  selectedProductBarcodeId.value = product?.ProductID ?? null;
  productBarcodeTextDraft.value = product?.barcode_print_text ?? '';
  productBarcodeFontSize.value = clampProductBarcodeFontSize(product?.barcode_print_font_size);
  productBarcodeCopies.value = 1;
  await renderProductBarcodePreview();
};

const openProductBarcodeDrawer = async () => {
  productBarcodeDrawerOpen.value = true;
  if (!selectedProductBarcode.value && productBarcodeProducts.value.length > 0) {
    await selectProductBarcode(productBarcodeProducts.value[0]);
    return;
  }

  await renderProductBarcodePreview();
};

const closeProductBarcodeDrawer = () => {
  productBarcodeDrawerOpen.value = false;
};

const renderJsBarcode = (svgElement, product) => {
  if (!svgElement || !product || productBarcodeInvalidReason.value) return;

  JsBarcode(svgElement, productBarcodeValue(product), {
    format: 'EAN13',
    width: 2,
    height: 66,
    margin: 0,
    displayValue: true,
    font: 'Arial',
    fontSize: 18,
    textMargin: 2,
    lineColor: '#000000',
    background: '#ffffff',
  });
};

const renderProductBarcodePreview = async () => {
  await nextTick();
  renderJsBarcode(productBarcodePreviewRef.value, selectedProductBarcode.value);
};

const productBarcodeLabelHtml = (product) => {
  const container = document.createElement('div');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  renderJsBarcode(svg, product);
  container.appendChild(svg);

  return `
    <section class="product-label">
      <div class="barcode">${container.innerHTML}</div>
      <div class="caption" style="font-size:${productBarcodeFontSizePx.value}px">${htmlEscape(productBarcodePrintText.value)}</div>
      <img class="label-logo" src="${productBarcodeLogoUrl}" alt="">
    </section>
  `;
};

const productBarcodeLabelCanvas = async () => {
  const product = selectedProductBarcode.value;
  if (!product) {
    throw new Error('Выберите товар');
  }
  if (productBarcodeInvalidReason.value) {
    throw new Error(productBarcodeInvalidReason.value);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 240;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    throw new Error('Canvas недоступен для подготовки товарного ШК');
  }

  const sourceSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  renderJsBarcode(sourceSvg, product);
  sourceSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const svg = new XMLSerializer().serializeToString(sourceSvg);
  const barcodeImage = await loadImage(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`);

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 320, 240);
  context.drawImage(barcodeImage, 18, 10, 284, 104);

  const captionLines = productBarcodeTextLines.value.slice(0, 8);
  if (captionLines.length > 0) {
    const textTop = 115;
    const maxTextHeight = 70;
    let fontSize = Math.min(productBarcodeFontSizePx.value, Math.floor(maxTextHeight / captionLines.length / 1.16));
    fontSize = Math.max(8, fontSize);
    context.fillStyle = '#000000';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    do {
      context.font = `800 ${fontSize}px Arial, sans-serif`;
      if (captionLines.every(line => context.measureText(line).width <= 292) || fontSize <= 8) break;
      fontSize -= 1;
    } while (fontSize > 8);

    const lineHeight = Math.round(fontSize * 1.16);
    const textBlockHeight = captionLines.length * lineHeight;
    const firstLineY = textTop + ((maxTextHeight - textBlockHeight) / 2) + (lineHeight / 2);
    captionLines.forEach((line, index) => {
      context.fillText(line, 160, firstLineY + (index * lineHeight));
    });
  }

  const logoImage = await loadImage(productBarcodeLogoUrl);
  context.drawImage(logoImage, 108, 188, 104, 43);

  return canvas;
};

const saveProductBarcodeText = async () => {
  if (!selectedProductBarcode.value) return;

  productBarcodeSaving.value = true;
  errorMessage.value = '';
  try {
    await csrf();
    const response = await api.put(`/api/products/${selectedProductBarcode.value.ProductID}/barcode-print-text`, {
      barcode_print_text: productBarcodeTextDraft.value,
      barcode_print_font_size: productBarcodeFontSizePx.value,
    });
    emit('product-updated', response.data);
    productBarcodeTextDraft.value = response.data?.barcode_print_text ?? '';
    productBarcodeFontSize.value = clampProductBarcodeFontSize(response.data?.barcode_print_font_size);
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    productBarcodeSaving.value = false;
  }
};

const printProductBarcodeDirect = async () => {
  if (!selectedProductBarcode.value) return;
  if (!await ensurePrintService()) return;

  productBarcodePrintLoading.value = true;
  errorMessage.value = '';
  try {
    const copies = Math.max(1, Math.min(999, Number(productBarcodeCopies.value || 1)));
    const canvas = await productBarcodeLabelCanvas();
    const singleLabel = canvasToTspl(canvas, {
      widthMm: 40,
      heightMm: 30,
      threshold: 190,
    });
    const bytes = [];
    for (let index = 0; index < copies; index += 1) {
      appendBytes(bytes, singleLabel);
    }

    const printResponse = await fetch('/api/print/raw?printer=Xprinter_XP_DT426B', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: new Uint8Array(bytes),
    });

    const result = await printResponse.json().catch(() => ({}));
    if (!printResponse.ok) {
      throw new Error(result?.error || 'Локальная печать товарного ШК не выполнена');
    }
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    productBarcodePrintLoading.value = false;
  }
};

const printProductBarcodeWindow = () => {
  if (!selectedProductBarcode.value) return;

  productBarcodePrintLoading.value = true;
  errorMessage.value = '';
  try {
    if (productBarcodeInvalidReason.value) {
      throw new Error(productBarcodeInvalidReason.value);
    }
    const copies = Math.max(1, Math.min(999, Number(productBarcodeCopies.value || 1)));
    const body = Array.from({ length: copies }, () => productBarcodeLabelHtml(selectedProductBarcode.value)).join('');
    openPrintWindow('Товарные ШК', body, '@page{size:40mm 30mm;margin:0}body{margin:0}.product-label{width:40mm;height:30mm;page-break-after:always;box-sizing:border-box;padding:1.2mm 2mm 1.2mm;display:flex;flex-direction:column;justify-content:flex-start;align-items:center;overflow:hidden}.barcode{width:36mm;height:13mm}.barcode svg{width:36mm;height:13mm;display:block}.caption{width:36mm;height:8.1mm;margin-top:0.2mm;color:#000;display:flex;align-items:center;justify-content:center;font-family:Arial,sans-serif;font-weight:800;line-height:1.06;text-align:center;white-space:pre-line;overflow:hidden}.label-logo{display:block;width:13mm;max-height:5.5mm;margin-top:auto;margin-bottom:0.8mm;object-fit:contain}');
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    productBarcodePrintLoading.value = false;
  }
};

const printPickList = async () => {
  if (!selectedSupplyId.value) return;
  actionLoading.value = 'pick-list';
  errorMessage.value = '';
  try {
    const response = await api.get(`/api/fbs/supplies/${selectedSupplyId.value}/pick-list`);
    const supply = response.data?.supply ?? {};
    const rows = (response.data?.items ?? []).map(item => `
      <tr>
        <td>${htmlEscape(item.article)}</td>
        <td>${htmlEscape(item.size)}</td>
        <td>${htmlEscape(item.barcode)}</td>
        <td>${htmlEscape(item.quantity)}</td>
      </tr>
    `).join('');

    openPrintWindow(
      `Лист подбора ${supply.wb_supply_id ?? supply.id}`,
      `<h1>Лист подбора</h1><p>Поставка: ${htmlEscape(supply.wb_supply_id ?? supply.name)}</p><p>Заказов: ${htmlEscape(supply.orders_count)}</p><table><thead><tr><th>Артикул</th><th>Размер</th><th>ШК</th><th>Кол-во</th></tr></thead><tbody>${rows}</tbody></table>`,
      'body{font-family:Arial,sans-serif;padding:18px;color:#111}h1{font-size:22px;margin:0 0 12px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#eee}'
    );
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    actionLoading.value = '';
  }
};

const printOrderStickers = async () => {
  if (!selectedSupplyId.value) return;
  actionLoading.value = 'stickers';
  errorMessage.value = '';
  try {
    const response = await api.get(`/api/fbs/supplies/${selectedSupplyId.value}/stickers`);
    const stickers = response.data?.stickers ?? [];
    const body = stickers.map(sticker => `<section class="label"><img src="${imageSrc(sticker)}" alt="${htmlEscape(sticker.wb_order_id)}"></section>`).join('');
    openPrintWindow('FBS-стикеры WB', body, '@page{size:40mm 30mm;margin:0}body{margin:0}.label{width:40mm;height:30mm;page-break-after:always;display:flex;align-items:center;justify-content:center;overflow:hidden}.label img{width:40mm;height:30mm;object-fit:contain}');
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    actionLoading.value = '';
  }
};

const printTrbxStickers = async () => {
  if (!selectedSupplyId.value) return;
  if (qrPrintBlockedReason.value) {
    errorMessage.value = qrPrintBlockedReason.value;
    return;
  }

  actionLoading.value = 'trbx-stickers';
  errorMessage.value = '';
  try {
    const response = await api.get(`/api/fbs/supplies/${selectedSupplyId.value}/trbx-stickers`);
    const stickers = response.data?.stickers ?? [];
    const body = stickers.map(sticker => `<section class="label"><div class="box">Короб ${htmlEscape(sticker.box_number)}</div><img src="${imageSrc(sticker)}" alt="${htmlEscape(sticker.wb_trbx_id)}"></section>`).join('');
    openPrintWindow('QR грузомест WB', body, '@page{size:58mm 40mm;margin:0}body{margin:0}.label{width:58mm;height:40mm;page-break-after:always;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden}.box{font:700 9px Arial,sans-serif;margin-bottom:1mm}.label img{width:58mm;height:35mm;object-fit:contain}');
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    actionLoading.value = '';
  }
};

watch([selectedProductBarcode, productBarcodeTextDraft, productBarcodeFontSizePx], () => {
  if (productBarcodeDrawerOpen.value) {
    renderProductBarcodePreview();
  }
});

watch(productBarcodeDrawerOpen, (open) => {
  if (open) {
    renderProductBarcodePreview();
  }
});

watch(productBarcodeProducts, (products) => {
  if (productBarcodeDrawerOpen.value && !selectedProductBarcode.value && products.length > 0) {
    selectProductBarcode(products[0]);
  }
});

onMounted(() => {
  loadDashboard();
  checkPrintService();
});
</script>

<template>
  <section class="fbs-cabinet">
    <header class="fbs-hero">
      <div>
        <p class="fbs-kicker">Wildberries FBS</p>
        <h1>Поставки через ПВЗ</h1>
        <p class="fbs-subtitle">Операционный экран: обновить заказы, сформировать поставку, распечатать стикеры и QR коробов.</p>
      </div>
      <button class="fbs-secondary" type="button" :disabled="loading" @click="loadDashboard">
        {{ loading ? 'Обновляем...' : 'Обновить экран' }}
      </button>
    </header>

    <p v-if="dashboard && !dashboard.token_configured" class="fbs-alert">
      Не настроен WB Marketplace token. Добавьте WB_MARKETPLACE_TOKEN на backend.
    </p>
    <p v-if="errorMessage" class="fbs-alert fbs-alert--error">{{ errorMessage }}</p>

    <div class="fbs-print-status" :class="`fbs-print-status--${printService?.level || 'idle'}`">
      <div>
        <span>Печать Xprinter</span>
        <strong>{{ printService?.title || 'Не проверяли' }}</strong>
        <p>{{ printService?.message || 'Проверяет локальный print-service и очередь Xprinter.' }}</p>
      </div>
      <button type="button" :disabled="printServiceLoading" @click="checkPrintService">
        {{ printServiceLoading ? 'Проверяем...' : 'Проверить печать' }}
      </button>
    </div>

    <div class="fbs-stats">
      <article>
        <span>Новые</span>
        <strong>{{ counters.new ?? 0 }}</strong>
      </article>
      <article>
        <span>В сборке</span>
        <strong>{{ counters.assembling ?? 0 }}</strong>
      </article>
      <article>
        <span>К ПВЗ</span>
        <strong>{{ counters.ready_to_pvz ?? 0 }}</strong>
      </article>
      <article>
        <span>Исключены</span>
        <strong>{{ counters.excluded ?? 0 }}</strong>
      </article>
    </div>

    <div class="fbs-actions">
      <button type="button" :disabled="Boolean(actionLoading)" @click="syncOrders">
        {{ actionLoading === 'sync' ? 'Получаем...' : 'Получить новые заказы' }}
      </button>
      <button class="fbs-primary" type="button" :disabled="Boolean(actionLoading)" @click="formSupply">
        {{ actionLoading === 'form' ? 'Формируем...' : 'Сформировать поставку' }}
      </button>
      <button type="button" @click="openProductBarcodeDrawer">
        ШК товаров
      </button>
    </div>

    <div v-if="productBarcodeDrawerOpen" class="fbs-product-barcode-backdrop" @click.self="closeProductBarcodeDrawer">
      <aside class="fbs-product-barcode-drawer" role="dialog" aria-modal="true" aria-labelledby="fbs-product-barcode-title">
        <button class="fbs-drawer-close" type="button" aria-label="Закрыть" @click="closeProductBarcodeDrawer">×</button>
        <div class="fbs-product-barcodes-head">
          <div>
            <h2 id="fbs-product-barcode-title">ШК товаров</h2>
            <p>EAN-13 берётся из карточки товара. В базе сохраняются только дополнительный текст и размер шрифта.</p>
          </div>
        </div>

        <input
          v-model="productBarcodeSearch"
          class="fbs-product-barcode-search"
          type="search"
          placeholder="Найти артикул или ШК"
        >

        <p v-if="productBarcodeProducts.length === 0" class="fbs-empty">
          Нет товаров с заполненным barcode.
        </p>

        <div v-else class="fbs-product-barcodes-grid">
          <div class="fbs-product-barcodes-list">
            <button
              v-for="product in filteredProductBarcodeProducts"
              :key="product.ProductID"
              class="fbs-product-barcode-card"
              :class="{ 'fbs-product-barcode-card--active': Number(product.ProductID) === Number(selectedProductBarcodeId) }"
              type="button"
              @click="selectProductBarcode(product)"
            >
              <span>{{ product.ProductName }}</span>
              <strong>{{ product.barcode }}</strong>
              <small v-if="product.barcode_print_text">{{ product.barcode_print_text }}</small>
            </button>
          </div>

          <div class="fbs-product-barcode-editor">
            <div v-if="selectedProductBarcode" class="fbs-product-barcode-selected">
              <span>{{ selectedProductBarcode.ProductName }}</span>
              <strong>{{ productBarcodeValue(selectedProductBarcode) }}</strong>
              <small v-if="productBarcodeInvalidReason" class="fbs-field-error">{{ productBarcodeInvalidReason }}</small>
            </div>

            <div class="fbs-product-barcode-preview">
              <section v-if="selectedProductBarcode" class="fbs-product-label">
                <div class="fbs-product-label-barcode">
                  <svg ref="productBarcodePreviewRef" />
                </div>
                <div
                  class="fbs-product-label-text"
                  :style="{ fontSize: `${productBarcodePreviewFontSizePx}px` }"
                >
                  {{ productBarcodePrintText }}
                </div>
                <img class="fbs-product-label-logo" :src="productBarcodeLogoUrl" alt="">
              </section>
              <p v-else class="fbs-empty">Выберите товар слева.</p>
            </div>

            <label>
              <span>Дополнительный текст</span>
              <textarea
                v-model="productBarcodeTextDraft"
                rows="4"
                maxlength="1000"
                :disabled="productBarcodeEditorDisabled"
                placeholder="Например:&#10;Носки короткие&#10;5 пар"
              ></textarea>
            </label>

            <div class="fbs-product-barcode-controls">
              <label class="fbs-product-barcode-font-size">
                <span>Размер шрифта</span>
                <input v-model.number="productBarcodeFontSize" type="number" min="8" max="24" step="1" :disabled="productBarcodeEditorDisabled">
                <small>{{ productBarcodeFontSizePx }} px</small>
              </label>

              <label class="fbs-product-barcode-copies">
                <span>Копий</span>
                <input v-model.number="productBarcodeCopies" type="number" min="1" max="999" :disabled="productBarcodeEditorDisabled">
              </label>
            </div>

            <div class="fbs-product-barcode-actions">
              <button class="fbs-primary" type="button" :disabled="productBarcodeEditorDisabled || productBarcodeSaving" @click="saveProductBarcodeText">
                {{ productBarcodeSaving ? 'Сохраняем...' : 'Сохранить текст' }}
              </button>
              <button type="button" :disabled="productBarcodeActionDisabled || productBarcodePrintLoading" @click="printProductBarcodeDirect">
                {{ productBarcodePrintLoading ? 'Печатаем...' : 'Печать на Xprinter' }}
              </button>
              <button type="button" :disabled="productBarcodeActionDisabled || productBarcodePrintLoading" @click="printProductBarcodeWindow">
                Через окно
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <div class="fbs-grid">
      <section class="fbs-panel">
        <h2>Последние поставки</h2>
        <p v-if="latestSupplies.length === 0" class="fbs-empty">Поставок пока нет.</p>
        <button
          v-for="supply in latestSupplies"
          :key="supply.id"
          class="fbs-supply-card"
          type="button"
          @click="openSupply(supply.id)"
        >
          <span class="fbs-supply-title">{{ supply.wb_supply_id || supply.name }}</span>
          <span>{{ statusLabels[supply.local_status] || supply.local_status }}</span>
          <span>{{ supply.orders_count }} заказов · {{ supply.stickers_count }} стикеров · {{ supply.trbx_count }} коробов</span>
          <span v-if="supply.wb_status?.title" class="fbs-supply-check" :class="`fbs-supply-check--${supply.wb_status.level || 'idle'}`">
            {{ supply.wb_status.title }}
          </span>
          <span v-if="supply.wb_status?.message" class="fbs-supply-message">{{ supply.wb_status.message }}</span>
          <span v-if="supply.wb_status?.checked_at" class="fbs-supply-checked">
            Проверено: {{ formatMoscowDateTime(supply.wb_status.checked_at) }} МСК
          </span>
          <span v-else class="fbs-supply-checked">WB ещё не проверяли</span>
          <span v-if="supply.last_error" class="fbs-card-error">{{ supply.last_error }}</span>
        </button>
      </section>

      <section class="fbs-panel fbs-panel--detail">
        <h2>Поставка</h2>
        <p v-if="!selectedSupply" class="fbs-empty">Откройте поставку из списка.</p>

        <template v-else>
          <div class="fbs-detail-head">
            <div>
              <strong>{{ selectedSupply.wb_supply_id || selectedSupply.name }}</strong>
              <span>{{ statusLabels[selectedSupply.local_status] || selectedSupply.local_status }}</span>
            </div>
            <span>{{ selectedSupply.orders_count }} заказов</span>
          </div>

          <div class="fbs-status-card" :class="`fbs-status-card--${supplyStatus?.level || 'idle'}`">
            <div class="fbs-status-main">
              <div>
                <span class="fbs-status-label">WB-проверка</span>
                <strong>
                  {{ supplyStatus ? supplyStatus.title : 'Статус WB не проверен' }}
                </strong>
                <p>
                  {{ supplyStatus ? supplyStatus.message : 'Сверяет заказы, товарные стикеры, грузоместа, QR коробов и факт передачи в WB.' }}
                </p>
              </div>
              <button type="button" :disabled="statusLoading || Boolean(actionLoading)" @click="checkSupplyStatus">
                {{ statusLoading ? 'Проверяем...' : 'Проверить WB' }}
              </button>
            </div>

            <template v-if="supplyStatus">
              <div class="fbs-status-metrics">
                <span>Заказы: {{ supplyStatus.counts.local_orders }} / WB {{ supplyStatus.counts.wb_orders }}</span>
                <span>Стикеры: {{ supplyStatus.counts.order_stickers }}</span>
                <span>Короба: {{ supplyStatus.counts.trbx }}</span>
                <span>QR коробов: {{ supplyStatus.counts.trbx_stickers }}</span>
              </div>

              <div class="fbs-status-meta">
                <span>{{ supplyStatusLevelLabels[supplyStatus.level] || supplyStatus.level }}</span>
                <span v-if="supplyStatus.wb_supply?.done">WB закрыта: {{ supplyStatus.wb_supply.closed_at || 'да' }}</span>
                <span v-else>WB ещё не закрыта</span>
                <span v-if="supplyStatus.checked_at">Проверено: {{ formatMoscowDateTime(supplyStatus.checked_at) }} МСК</span>
              </div>

              <div v-if="supplyStatus.trbxes?.length" class="fbs-status-list">
                <span v-for="trbx in supplyStatus.trbxes" :key="trbx.wb_trbx_id">
                  Короб {{ trbx.box_number }}: {{ trbx.wb_trbx_id }} · QR {{ trbx.has_sticker ? 'есть' : 'нет' }}
                </span>
              </div>

              <div v-if="supplyStatus.order_statuses?.length" class="fbs-status-list">
                <span v-for="item in supplyStatus.order_statuses" :key="`${item.supplier_status}-${item.wb_status}`">
                  {{ item.supplier_status }} / {{ item.wb_status }}: {{ item.count }}
                </span>
              </div>

              <ul v-if="supplyStatus.issues?.length" class="fbs-status-issues">
                <li v-for="issue in supplyStatus.issues" :key="issue">{{ issue }}</li>
              </ul>
            </template>
          </div>

          <div class="fbs-print-actions">
            <button type="button" :disabled="Boolean(actionLoading)" @click="printPickList">Лист подбора</button>
            <button type="button" :disabled="Boolean(actionLoading) || directPrintLoading" @click="printOrderStickersDirect">
              {{ directPrintLoading ? 'Печатаем...' : 'FBS-стикеры на Xprinter по группам' }}
            </button>
            <button type="button" :disabled="Boolean(actionLoading)" @click="printOrderStickers">FBS-стикеры через окно</button>
          </div>

          <div v-if="groupedOrders.length > 0" class="fbs-groups">
            <h3>Порядок прямой печати</h3>
            <p>Между группами печатается один общий разделитель: сверху конец предыдущей группы, снизу начало следующей.</p>
            <div v-for="group in groupedOrders" :key="group.key" class="fbs-group-row">
              <span>{{ group.title }}</span>
              <strong>{{ group.items.length }} шт.</strong>
              <small>{{ group.barcode }}</small>
            </div>
          </div>

          <div class="fbs-boxes">
            <label>
              <span>Количество коробов</span>
              <input v-model.number="boxCount" type="number" min="1" :max="maxBoxCount">
              <small>Максимум по ограничению WB: {{ maxBoxCount }}</small>
            </label>
            <label class="fbs-check">
              <input v-model="sendToDelivery" type="checkbox">
              <span>Сразу передать поставку в доставку WB</span>
            </label>
            <button class="fbs-primary" type="button" :disabled="prepareShipmentDisabled" @click="prepareShipment">
              {{ actionLoading === 'prepare' ? 'Готовим...' : 'Подготовить короба' }}
            </button>
            <div class="fbs-box-print-actions">
              <button
                type="button"
                :disabled="qrPrintDisabled"
                :title="qrPrintBlockedReason || null"
                @click="printTrbxStickersDirect40x30"
              >
                {{ trbxDirectPrintLoading ? 'Печатаем QR...' : 'QR коробов на Xprinter 40×30' }}
              </button>
              <button
                type="button"
                :disabled="Boolean(actionLoading) || Boolean(qrPrintBlockedReason)"
                :title="qrPrintBlockedReason || null"
                @click="printTrbxStickers"
              >
                QR коробов через окно 58×40
              </button>
              <p v-if="qrPrintBlockedReason" class="fbs-print-hint">{{ qrPrintBlockedReason }}</p>
            </div>
          </div>

          <div class="fbs-orders">
            <div v-for="order in selectedSupply.orders" :key="order.wb_order_id" class="fbs-order-row">
              <span>{{ order.article || 'без артикула' }}</span>
              <span>{{ order.size || '-' }}</span>
              <span>{{ order.wb_order_id }}</span>
              <span>{{ orderStatusLabels[order.local_status] || order.local_status }}</span>
            </div>
          </div>
        </template>
      </section>
    </div>
  </section>
</template>

<style scoped>
.fbs-cabinet {
  min-height: calc(100vh - 40px);
  padding: 22px;
  color: #1f2933;
}
.fbs-hero {
  display: flex;
  justify-content: space-between;
  gap: 18px;
  align-items: flex-start;
  margin-bottom: 18px;
  padding: 20px;
  border-radius: 18px;
  background: linear-gradient(135deg, #fff7ed 0%, #e8f7ef 58%, #edf4ff 100%);
  border: 1px solid rgba(31, 41, 51, 0.08);
}
.fbs-kicker {
  margin: 0 0 4px;
  font-size: 12px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #8a4d0f;
}
.fbs-hero h1 {
  margin: 0;
  font-size: 34px;
  line-height: 1;
}
.fbs-subtitle {
  max-width: 680px;
  margin: 10px 0 0;
  color: #52616f;
}
.fbs-alert {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff8d7;
  color: #674500;
}
.fbs-alert--error {
  background: #ffe8e6;
  color: #a11812;
}
.fbs-print-status {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 14px;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid #dce5ec;
  background: #f7fafc;
}
.fbs-print-status--ok {
  border-color: #9bd0b7;
  background: #eefaf4;
}
.fbs-print-status--error {
  border-color: #ef9d96;
  background: #fff0ef;
}
.fbs-print-status--idle {
  border-color: #bfd2e8;
  background: #f1f7ff;
}
.fbs-print-status span {
  display: block;
  color: #667583;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.fbs-print-status strong {
  display: block;
  margin-top: 3px;
  color: #1f2933;
  font-size: 16px;
}
.fbs-print-status p {
  margin: 5px 0 0;
  color: #52616f;
  font-size: 12px;
}
.fbs-print-status button {
  flex: 0 0 auto;
  border: 1px solid #ccd6dd;
  background: #ffffff;
  color: #20303d;
  border-radius: 10px;
  padding: 8px 12px;
  cursor: pointer;
  font-weight: 600;
}
.fbs-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(120px, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}
.fbs-stats article {
  padding: 16px;
  border-radius: 16px;
  background: #ffffff;
  border: 1px solid #dfe5ea;
}
.fbs-stats span,
.fbs-supply-card span,
.fbs-detail-head span {
  display: block;
  color: #667583;
  font-size: 12px;
}
.fbs-stats strong {
  display: block;
  margin-top: 4px;
  font-size: 30px;
}
.fbs-actions,
.fbs-print-actions,
.fbs-box-print-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 16px;
}
.fbs-box-print-actions {
  margin-top: 4px;
  margin-bottom: 0;
  padding-top: 14px;
  border-top: 1px solid #dfe8df;
}
.fbs-product-barcode-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  justify-content: flex-end;
  background: rgba(15, 23, 42, 0.32);
}
.fbs-product-barcode-drawer {
  position: relative;
  width: min(760px, 94vw);
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  padding: 22px;
  background: #ffffff;
  box-shadow: -18px 0 50px rgba(15, 23, 42, 0.18);
}
.fbs-drawer-close {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 34px;
  height: 34px;
  border: 1px solid #d8e0e7;
  border-radius: 999px;
  background: #ffffff;
  color: #20303d;
  cursor: pointer;
  font-size: 22px;
  line-height: 1;
}
.fbs-product-barcodes-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 14px;
  padding-right: 34px;
}
.fbs-product-barcodes-head h2 {
  margin-bottom: 4px;
}
.fbs-product-barcodes-head p {
  margin: 0;
  color: #52616f;
  font-size: 12px;
}
.fbs-product-barcode-actions button {
  border: 1px solid #ccd6dd;
  background: #ffffff;
  color: #20303d;
  border-radius: 10px;
  padding: 9px 12px;
  cursor: pointer;
  font-weight: 600;
}
.fbs-product-barcode-search {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 14px;
  padding: 10px 12px;
  border: 1px solid #cad5dd;
  border-radius: 10px;
  color: #1f2933;
}
.fbs-product-barcodes-grid {
  display: grid;
  grid-template-columns: minmax(220px, 0.85fr) minmax(320px, 1.15fr);
  gap: 14px;
}
.fbs-product-barcodes-list {
  display: grid;
  grid-template-columns: 1fr;
  gap: 10px;
  max-height: calc(100vh - 150px);
  overflow: auto;
  padding-right: 2px;
}
.fbs-product-barcode-card {
  display: grid;
  gap: 6px;
  padding: 9px;
  border: 1px solid #d8e0e7;
  border-radius: 12px;
  background: #f8fafb;
  text-align: left;
  cursor: pointer;
}
.fbs-product-barcode-card--active {
  border-color: #193d2f;
  background: #eef8f1;
}
.fbs-product-barcode-card span {
  color: #1f2933;
  font-size: 12px;
  font-weight: 700;
}
.fbs-product-barcode-card strong {
  color: #111827;
  font-size: 18px;
  letter-spacing: 0.04em;
}
.fbs-product-barcode-card small {
  color: #75818d;
  font-size: 10px;
}
.fbs-product-barcode-editor {
  display: grid;
  gap: 10px;
  padding: 12px;
  border-radius: 14px;
  background: #f6f8f6;
}
.fbs-product-barcode-editor label {
  display: grid;
  gap: 4px;
  color: #52616f;
  font-size: 12px;
}
.fbs-product-barcode-editor input,
.fbs-product-barcode-editor textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 1px solid #cad5dd;
  border-radius: 8px;
  background: #ffffff;
  color: #1f2933;
}
.fbs-product-barcode-editor textarea {
  min-height: 86px;
  resize: vertical;
  line-height: 1.35;
}
.fbs-product-barcode-selected {
  display: grid;
  gap: 3px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #ffffff;
  border: 1px solid #dfe5ea;
}
.fbs-product-barcode-selected span {
  color: #1f2933;
  font-size: 16px;
  font-weight: 800;
}
.fbs-product-barcode-selected strong {
  color: #52616f;
  font-size: 13px;
}
.fbs-product-barcode-controls {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) minmax(100px, 0.7fr);
  gap: 10px;
}
.fbs-product-barcode-font-size input,
.fbs-product-barcode-copies input {
  max-width: 120px;
}
.fbs-product-barcode-font-size small {
  color: #75818d;
}
.fbs-field-error {
  color: #a11812;
  font-size: 11px;
}
.fbs-product-barcode-preview {
  display: flex;
  justify-content: center;
  padding: 10px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px dashed #c9d4dc;
}
.fbs-product-label {
  width: 240px;
  height: 180px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  box-sizing: border-box;
  padding: 8px 12px 7px;
  border: 1px solid #e1e6ea;
  background: #ffffff;
  overflow: hidden;
}
.fbs-product-label-barcode {
  width: 216px;
  height: 78px;
}
.fbs-product-label-barcode svg {
  width: 100%;
  height: 100%;
  display: block;
}
.fbs-product-label-text {
  width: 100%;
  height: 49px;
  margin-top: 2px;
  color: #000000;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: Arial, sans-serif;
  font-weight: 800;
  line-height: 1.06;
  text-align: center;
  white-space: pre-line;
  overflow: hidden;
}
.fbs-product-label-logo {
  display: block;
  width: 78px;
  max-height: 34px;
  margin-top: auto;
  margin-bottom: 5px;
  object-fit: contain;
}
.fbs-product-barcode-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.fbs-print-hint {
  width: 100%;
  margin: 0;
  color: #8a4d0f;
  font-size: 12px;
}
.fbs-actions button,
.fbs-print-actions button,
.fbs-box-print-actions button,
.fbs-secondary,
.fbs-primary {
  border: 1px solid #ccd6dd;
  background: #ffffff;
  color: #20303d;
  border-radius: 10px;
  padding: 10px 14px;
  cursor: pointer;
  font-weight: 600;
}
.fbs-primary {
  background: #193d2f;
  color: #ffffff;
  border-color: #193d2f;
}
button:disabled {
  opacity: 0.6;
  cursor: default;
}
.fbs-grid {
  display: grid;
  grid-template-columns: minmax(260px, 360px) 1fr;
  gap: 16px;
}
.fbs-panel {
  background: #ffffff;
  border: 1px solid #dfe5ea;
  border-radius: 18px;
  padding: 16px;
}
.fbs-panel h2 {
  margin: 0 0 12px;
  font-size: 18px;
}
.fbs-empty {
  color: #6b7785;
}
.fbs-supply-card {
  display: block;
  width: 100%;
  text-align: left;
  margin-bottom: 10px;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid #d8e0e7;
  background: #f8fafb;
  cursor: pointer;
}
.fbs-supply-title,
.fbs-detail-head strong {
  color: #1f2933;
  font-size: 15px;
  font-weight: 700;
}
.fbs-card-error {
  margin-top: 4px;
  color: #a11812 !important;
}
.fbs-supply-check {
  display: inline-flex !important;
  width: fit-content;
  margin-top: 8px;
  padding: 4px 8px;
  border-radius: 999px;
  color: #20303d !important;
  font-weight: 700;
}
.fbs-supply-check--ok {
  background: #d9f5e5;
  color: #145534 !important;
}
.fbs-supply-check--warning {
  background: #fff0be;
  color: #765000 !important;
}
.fbs-supply-check--error {
  background: #ffd8d4;
  color: #9d211a !important;
}
.fbs-supply-check--info,
.fbs-supply-check--idle {
  background: #e1edfb;
  color: #244a72 !important;
}
.fbs-supply-message {
  margin-top: 5px;
}
.fbs-supply-checked {
  margin-top: 3px;
  color: #7a8793 !important;
}
.fbs-detail-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid #edf1f4;
}
.fbs-status-card {
  display: grid;
  gap: 10px;
  margin-bottom: 16px;
  padding: 14px;
  border-radius: 14px;
  border: 1px solid #dce5ec;
  background: #f7fafc;
}
.fbs-status-card--ok {
  border-color: #9bd0b7;
  background: #eefaf4;
}
.fbs-status-card--warning {
  border-color: #e7c36c;
  background: #fff8e7;
}
.fbs-status-card--error {
  border-color: #ef9d96;
  background: #fff0ef;
}
.fbs-status-card--info,
.fbs-status-card--idle {
  border-color: #bfd2e8;
  background: #f1f7ff;
}
.fbs-status-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.fbs-status-main strong {
  display: block;
  margin-top: 3px;
  color: #1f2933;
  font-size: 16px;
}
.fbs-status-main p {
  margin: 5px 0 0;
  color: #52616f;
  font-size: 12px;
}
.fbs-status-label {
  color: #667583;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.fbs-status-main button {
  flex: 0 0 auto;
  border: 1px solid #ccd6dd;
  background: #ffffff;
  color: #20303d;
  border-radius: 10px;
  padding: 8px 12px;
  cursor: pointer;
  font-weight: 600;
}
.fbs-status-metrics,
.fbs-status-meta,
.fbs-status-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.fbs-status-metrics span,
.fbs-status-meta span,
.fbs-status-list span {
  padding: 5px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.78);
  color: #334250;
  font-size: 12px;
}
.fbs-status-issues {
  margin: 0;
  padding-left: 18px;
  color: #9d211a;
  font-size: 12px;
}
.fbs-boxes {
  display: grid;
  gap: 10px;
  margin-bottom: 16px;
  padding: 12px;
  border-radius: 12px;
  background: #f6f8f6;
}
.fbs-boxes label {
  display: grid;
  gap: 4px;
  font-size: 12px;
  color: #52616f;
}
.fbs-boxes input[type='number'] {
  width: 120px;
  padding: 8px;
  border: 1px solid #cad5dd;
  border-radius: 8px;
}
.fbs-check {
  display: flex !important;
  grid-template-columns: none !important;
  align-items: center;
  gap: 8px !important;
}
.fbs-groups {
  display: grid;
  gap: 6px;
  margin-bottom: 16px;
  padding: 12px;
  border-radius: 12px;
  background: #fff8eb;
  border: 1px solid #f2dfbc;
}
.fbs-groups h3 {
  margin: 0;
  font-size: 14px;
}
.fbs-groups p {
  margin: 0 0 4px;
  color: #76664e;
  font-size: 12px;
}
.fbs-group-row {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 8px;
  align-items: center;
  padding: 7px 8px;
  border-radius: 8px;
  background: #ffffff;
  font-size: 12px;
}
.fbs-group-row strong {
  color: #193d2f;
}
.fbs-group-row small {
  color: #6b7785;
  text-align: right;
}
.fbs-orders {
  display: grid;
  gap: 6px;
  max-height: 420px;
  overflow: auto;
}
.fbs-order-row {
  display: grid;
  grid-template-columns: 1.6fr 0.5fr 1fr 1fr;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #fafafa;
  font-size: 12px;
}
@media (max-width: 900px) {
  .fbs-hero,
  .fbs-grid {
    display: block;
  }
  .fbs-stats {
    grid-template-columns: repeat(2, minmax(120px, 1fr));
  }
  .fbs-product-barcodes-head,
  .fbs-product-barcodes-grid {
    display: block;
  }
  .fbs-product-barcodes-list,
  .fbs-product-barcode-editor {
    margin-bottom: 12px;
  }
  .fbs-panel {
    margin-bottom: 14px;
  }
}
</style>
