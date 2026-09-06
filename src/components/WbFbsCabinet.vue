<script setup>
import { computed, onMounted, ref } from 'vue';
import api from '../api';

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
const productBarcodeTemplates = ref([]);
const selectedProductBarcodeId = ref(null);
const productBarcodeDraft = ref({
  name: '',
  barcode_value: '',
  symbology: 'EAN13',
  text_lines: ['', '', '', ''],
  copies: 1,
});
const productBarcodeLoading = ref(false);
const productBarcodeSaving = ref(false);
const productBarcodePrintLoading = ref(false);

const latestSupplies = computed(() => dashboard.value?.latest_supplies ?? []);
const counters = computed(() => dashboard.value?.orders ?? {});
const selectedSupplyId = computed(() => selectedSupply.value?.id ?? null);
const selectedProductBarcode = computed(() => productBarcodeTemplates.value
  .find(template => Number(template.id) === Number(selectedProductBarcodeId.value)) ?? null);
const productBarcodeEditorDisabled = computed(() => !selectedProductBarcode.value || productBarcodeLoading.value);
const productBarcodeInvalidReason = computed(() => {
  const value = String(productBarcodeDraft.value.barcode_value ?? '').trim();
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

const ean13LeftOdd = {
  0: '0001101',
  1: '0011001',
  2: '0010011',
  3: '0111101',
  4: '0100011',
  5: '0110001',
  6: '0101111',
  7: '0111011',
  8: '0110111',
  9: '0001011',
};

const ean13LeftEven = {
  0: '0100111',
  1: '0110011',
  2: '0011011',
  3: '0100001',
  4: '0011101',
  5: '0111001',
  6: '0000101',
  7: '0010001',
  8: '0001001',
  9: '0010111',
};

const ean13Right = {
  0: '1110010',
  1: '1100110',
  2: '1101100',
  3: '1000010',
  4: '1011100',
  5: '1001110',
  6: '1010000',
  7: '1000100',
  8: '1001000',
  9: '1110100',
};

const ean13Parity = {
  0: 'LLLLLL',
  1: 'LLGLGG',
  2: 'LLGGLG',
  3: 'LLGGGL',
  4: 'LGLLGG',
  5: 'LGGLLG',
  6: 'LGGGLL',
  7: 'LGLGLG',
  8: 'LGLGGL',
  9: 'LGGLGL',
};

function isValidEan13(value) {
  if (!/^\d{13}$/.test(value)) return false;

  const sum = value
    .slice(0, 12)
    .split('')
    .reduce((total, digit, index) => total + (Number(digit) * (index % 2 === 0 ? 1 : 3)), 0);
  return ((10 - (sum % 10)) % 10) === Number(value[12]);
}

const ean13Pattern = (value) => {
  const code = String(value ?? '').trim();
  if (!isValidEan13(code)) {
    return '';
  }

  const parity = ean13Parity[code[0]];
  const left = code.slice(1, 7).split('').map((digit, index) => (
    parity[index] === 'L' ? ean13LeftOdd[digit] : ean13LeftEven[digit]
  )).join('');
  const right = code.slice(7).split('').map(digit => ean13Right[digit]).join('');

  return `101${left}01010${right}101`;
};

const productBarcodeTextLines = () => {
  const lines = productBarcodeDraft.value.text_lines
    .map(line => String(line ?? '').trim())
    .filter(Boolean);

  return lines.length > 0 ? lines.slice(0, 4) : [productBarcodeDraft.value.name || selectedProductBarcode.value?.name || ''];
};

const productBarcodeSvg = (template) => {
  const barcode = String(productBarcodeDraft.value.barcode_value || template?.barcode_value || '').trim();
  const pattern = ean13Pattern(barcode);
  if (!pattern) {
    return '<div class="fbs-product-label-invalid">Некорректный EAN-13</div>';
  }

  const x = 18;
  const y = 16;
  const moduleWidth = 3;
  const normalHeight = 108;
  const guardHeight = 124;
  const bars = pattern.split('').map((bit, index) => {
    if (bit !== '1') return '';
    const isGuard = index < 3 || (index >= 45 && index < 50) || index >= 92;
    return `<rect x="${x + (index * moduleWidth)}" y="${y}" width="${moduleWidth}" height="${isGuard ? guardHeight : normalHeight}"/>`;
  }).join('');
  const text = productBarcodeTextLines()
    .map((line, index) => `<text x="160" y="${178 + (index * 17)}" class="product-text">${htmlEscape(line)}</text>`)
    .join('');

  return `
    <svg viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${htmlEscape(barcode)}">
      <rect width="320" height="240" fill="#fff"/>
      <g fill="#000">${bars}</g>
      <text x="8" y="148" class="digits">${htmlEscape(barcode[0])}</text>
      <text x="103" y="148" class="digits">${htmlEscape(barcode.slice(1, 7))}</text>
      <text x="213" y="148" class="digits">${htmlEscape(barcode.slice(7))}</text>
      ${text}
    </svg>
  `;
};

const normalizeProductBarcodeDraft = (template) => {
  const lines = Array.isArray(template?.text_lines) ? template.text_lines : [];
  productBarcodeDraft.value = {
    name: template?.name ?? '',
    barcode_value: template?.barcode_value ?? '',
    symbology: template?.symbology ?? 'EAN13',
    text_lines: [0, 1, 2, 3].map(index => lines[index] ?? ''),
    copies: Math.max(1, Number(template?.copies || 1)),
  };
};

const selectProductBarcode = (template) => {
  selectedProductBarcodeId.value = template?.id ?? null;
  normalizeProductBarcodeDraft(template);
};

const loadProductBarcodes = async () => {
  productBarcodeLoading.value = true;
  errorMessage.value = '';
  try {
    const response = await api.get('/api/fbs/product-barcodes');
    productBarcodeTemplates.value = response.data?.templates ?? [];
    const selected = selectedProductBarcode.value ?? productBarcodeTemplates.value[0] ?? null;
    selectProductBarcode(selected);
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    productBarcodeLoading.value = false;
  }
};

const saveProductBarcode = async () => {
  if (!selectedProductBarcode.value) return;

  productBarcodeSaving.value = true;
  errorMessage.value = '';
  try {
    await csrf();
    const response = await api.put(`/api/fbs/product-barcodes/${selectedProductBarcode.value.id}`, {
      name: productBarcodeDraft.value.name,
      barcode_value: String(productBarcodeDraft.value.barcode_value ?? '').trim(),
      symbology: productBarcodeDraft.value.symbology || 'EAN13',
      text_lines: productBarcodeDraft.value.text_lines,
      copies: Number(productBarcodeDraft.value.copies || 1),
    });
    const saved = response.data?.template;
    productBarcodeTemplates.value = productBarcodeTemplates.value.map(template => (
      Number(template.id) === Number(saved?.id) ? saved : template
    ));
    selectProductBarcode(saved);
  } catch (error) {
    errorMessage.value = getErrorText(error);
  } finally {
    productBarcodeSaving.value = false;
  }
};

const tsplUtf8Quoted = (value, maxLength = 34) => Array.from(String(value ?? '').trim())
  .slice(0, maxLength)
  .join('')
  .replaceAll('\\', '/')
  .replaceAll('"', "'");

const buildProductBarcodeTspl = () => {
  if (productBarcodeInvalidReason.value) {
    throw new Error(productBarcodeInvalidReason.value);
  }

  const barcode = String(productBarcodeDraft.value.barcode_value ?? '').trim();
  const copies = Math.max(1, Math.min(999, Number(productBarcodeDraft.value.copies || 1)));
  const textCommands = productBarcodeTextLines()
    .slice(0, 4)
    .map((line, index) => `TEXT 16,${166 + (index * 18)},"2",0,1,1,"${tsplUtf8Quoted(line)}"`);

  return encodeAscii([
    'SIZE 40 mm,30 mm',
    'GAP 2 mm,0 mm',
    'DIRECTION 1',
    'CODEPAGE UTF-8',
    'CLS',
    `BARCODE 20,16,"EAN13",102,1,0,2,4,"${barcode}"`,
    ...textCommands,
    `PRINT 1,${copies}`,
    '',
  ].join('\r\n'));
};

const printProductBarcodeDirect = async () => {
  if (!selectedProductBarcode.value) return;
  if (!await ensurePrintService()) return;

  productBarcodePrintLoading.value = true;
  errorMessage.value = '';
  try {
    const payload = buildProductBarcodeTspl();
    const printResponse = await fetch('/api/print/raw?printer=Xprinter_XP_DT426B', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: payload,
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

const printProductBarcodeWindow = async () => {
  if (!selectedProductBarcode.value) return;

  productBarcodePrintLoading.value = true;
  errorMessage.value = '';
  try {
    if (productBarcodeInvalidReason.value) {
      throw new Error(productBarcodeInvalidReason.value);
    }
    const copies = Math.max(1, Math.min(999, Number(productBarcodeDraft.value.copies || 1)));
    const svg = productBarcodeSvg(selectedProductBarcode.value);
    const body = Array.from({ length: copies }, () => `<section class="label">${svg}</section>`).join('');
    openPrintWindow('Товарные ШК', body, '@page{size:40mm 30mm;margin:0}body{margin:0}.label{width:40mm;height:30mm;page-break-after:always;display:flex;align-items:center;justify-content:center;overflow:hidden}.label svg{width:40mm;height:30mm}.digits{font:400 20px Arial,sans-serif}.product-text{font:800 14px Arial,sans-serif;text-anchor:middle;dominant-baseline:middle}');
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

onMounted(() => {
  loadDashboard();
  loadProductBarcodes();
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
    </div>

    <section class="fbs-panel fbs-product-barcodes">
      <div class="fbs-product-barcodes-head">
        <div>
          <h2>ШК товаров</h2>
          <p>Хранится EAN-13 и редактируемый текст снизу. На Xprinter печатается native barcode-командой, без растрового ШК.</p>
        </div>
        <button type="button" :disabled="productBarcodeLoading" @click="loadProductBarcodes">
          {{ productBarcodeLoading ? 'Загружаем...' : 'Обновить ШК' }}
        </button>
      </div>

      <p v-if="productBarcodeTemplates.length === 0 && !productBarcodeLoading" class="fbs-empty">
        Шаблонов нет. Импортируйте EAN-13 из исходных файлов командой product-barcodes:import на backend.
      </p>

      <div v-else class="fbs-product-barcodes-grid">
        <div class="fbs-product-barcodes-list">
          <button
            v-for="template in productBarcodeTemplates"
            :key="template.id"
            class="fbs-product-barcode-card"
            :class="{ 'fbs-product-barcode-card--active': Number(template.id) === Number(selectedProductBarcodeId) }"
            type="button"
            @click="selectProductBarcode(template)"
          >
            <span>{{ template.name }}</span>
            <strong>{{ template.barcode_value }}</strong>
            <small>{{ template.symbology || 'EAN13' }}</small>
            <small v-if="template.updated_at">Изменён: {{ formatMoscowDateTime(template.updated_at) }} МСК</small>
          </button>
        </div>

        <div class="fbs-product-barcode-editor">
          <label>
            <span>Название шаблона</span>
            <input v-model="productBarcodeDraft.name" type="text" :disabled="productBarcodeEditorDisabled">
          </label>

          <label>
            <span>EAN-13</span>
            <input v-model="productBarcodeDraft.barcode_value" type="text" inputmode="numeric" maxlength="13" :disabled="productBarcodeEditorDisabled">
            <small v-if="productBarcodeInvalidReason" class="fbs-field-error">{{ productBarcodeInvalidReason }}</small>
          </label>

          <div class="fbs-product-barcode-lines">
            <label v-for="index in 4" :key="`product-barcode-line-${index}`">
              <span>Строка {{ index }}</span>
              <input
                v-model="productBarcodeDraft.text_lines[index - 1]"
                type="text"
                :disabled="productBarcodeEditorDisabled"
                placeholder="Текст на этикетке"
              >
            </label>
          </div>

          <label class="fbs-product-barcode-copies">
            <span>Копий</span>
            <input v-model.number="productBarcodeDraft.copies" type="number" min="1" max="999" :disabled="productBarcodeEditorDisabled">
          </label>

          <div class="fbs-product-barcode-preview">
            <div v-if="selectedProductBarcode" class="fbs-product-label" v-html="productBarcodeSvg(selectedProductBarcode)" />
          </div>

          <div class="fbs-product-barcode-actions">
            <button class="fbs-primary" type="button" :disabled="productBarcodeActionDisabled || productBarcodeSaving" @click="saveProductBarcode">
              {{ productBarcodeSaving ? 'Сохраняем...' : 'Сохранить шаблон' }}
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
    </section>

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
.fbs-product-barcodes {
  margin-bottom: 16px;
}
.fbs-product-barcodes-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 14px;
}
.fbs-product-barcodes-head h2 {
  margin-bottom: 4px;
}
.fbs-product-barcodes-head p {
  margin: 0;
  color: #52616f;
  font-size: 12px;
}
.fbs-product-barcodes-head button,
.fbs-product-barcode-actions button {
  border: 1px solid #ccd6dd;
  background: #ffffff;
  color: #20303d;
  border-radius: 10px;
  padding: 9px 12px;
  cursor: pointer;
  font-weight: 600;
}
.fbs-product-barcodes-grid {
  display: grid;
  grid-template-columns: minmax(220px, 0.9fr) minmax(300px, 1.1fr);
  gap: 14px;
}
.fbs-product-barcodes-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
  max-height: 420px;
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
.fbs-product-barcode-editor input {
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 1px solid #cad5dd;
  border-radius: 8px;
  background: #ffffff;
  color: #1f2933;
}
.fbs-product-barcode-lines {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.fbs-product-barcode-copies input {
  max-width: 120px;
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
  overflow: hidden;
  border: 1px solid #e1e6ea;
  background: #ffffff;
}
.fbs-product-label :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}
.fbs-product-label :deep(.digits) {
  font: 400 20px Arial, sans-serif;
}
.fbs-product-label :deep(.product-text) {
  font: 800 14px Arial, sans-serif;
  text-anchor: middle;
  dominant-baseline: middle;
}
.fbs-product-label :deep(.fbs-product-label-invalid) {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: #a11812;
  font-size: 13px;
  font-weight: 700;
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
  .fbs-product-barcode-lines {
    grid-template-columns: 1fr;
  }
  .fbs-panel {
    margin-bottom: 14px;
  }
}
</style>
