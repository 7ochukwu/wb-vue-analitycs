<script setup>
import JsBarcode from 'jsbarcode';
import { computed, nextTick, ref, watch } from 'vue';
import api from '../../../api';
import productBarcodeLogoUrl from '../../../assets/product-barcode-logo.png';

const props = defineProps({
  open: { type: Boolean, default: false },
  products: { type: Array, default: () => [] },
});

const emit = defineEmits(['close', 'product-updated', 'error']);

const selectedProductBarcodeId = ref(null);
const productBarcodeSearch = ref('');
const productBarcodeTextDraft = ref('');
const productBarcodeFontSize = ref(14);
const productBarcodeCopies = ref(1);
const productBarcodePreviewRef = ref(null);
const productBarcodeSaving = ref(false);
const productBarcodePrintLoading = ref(false);

const productBarcodeValue = (product) => String(product?.barcode ?? '').trim();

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

const csrf = async () => api.get('/sanctum/csrf-cookie');

const getErrorText = (error) => error?.response?.data?.message
  || error?.response?.data?.error
  || error?.message
  || 'Неизвестная ошибка';

const emitError = (error) => {
  emit('error', typeof error === 'string' ? error : getErrorText(error));
};

const htmlEscape = value => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const loadImage = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Не удалось подготовить изображение для печати'));
  image.src = src;
});

const encodeAscii = value => new TextEncoder().encode(value);

const appendBytes = (target, bytes) => {
  for (const byte of bytes) {
    target.push(byte);
  }
};

const canvasToTspl = (canvas, options = {}) => {
  const widthMm = options.widthMm ?? 40;
  const heightMm = options.heightMm ?? 30;
  const threshold = options.threshold ?? 190;
  const widthBytes = Math.ceil(canvas.width / 8);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const imageBytes = [];

  for (let y = 0; y < canvas.height; y += 1) {
    for (let byteX = 0; byteX < widthBytes; byteX += 1) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const x = byteX * 8 + bit;
        if (x >= canvas.width) continue;
        const pixelIndex = (y * canvas.width + x) * 4;
        const luminance = (pixels[pixelIndex] * 0.299) + (pixels[pixelIndex + 1] * 0.587) + (pixels[pixelIndex + 2] * 0.114);
        if (luminance < threshold) {
          byte |= (0x80 >> bit);
        }
      }
      imageBytes.push(byte);
    }
  }

  const commandBytes = [];
  appendBytes(commandBytes, encodeAscii(`SIZE ${widthMm} mm,${heightMm} mm\r\nGAP 2 mm,0\r\nDENSITY 8\r\nDIRECTION 1\r\nCLS\r\nBITMAP 0,0,${widthBytes},${canvas.height},0,`));
  commandBytes.push(...imageBytes);
  appendBytes(commandBytes, encodeAscii('\r\nPRINT 1,1\r\n'));

  return commandBytes;
};

const ensurePrintService = async () => {
  try {
    const response = await fetch('/api/print/status', {
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    const labelPrinter = data?.printers?.label;

    if (!response.ok || !data?.ok || !labelPrinter?.available) {
      throw new Error(labelPrinter?.state || data?.error || 'Print-service отвечает, но очередь Xprinter недоступна.');
    }
  } catch (error) {
    if (error?.message === 'Failed to fetch') {
      throw new Error('Локальный сервис не отвечает на порту 3000. На Mac он должен запускаться через автозапуск.');
    }

    throw error;
  }
};

const openPrintWindow = (title, body, style = '') => {
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    throw new Error('Браузер заблокировал окно печати');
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

const selectProductBarcode = async (product) => {
  selectedProductBarcodeId.value = product?.ProductID ?? null;
  productBarcodeTextDraft.value = product?.barcode_print_text ?? '';
  productBarcodeFontSize.value = clampProductBarcodeFontSize(product?.barcode_print_font_size);
  productBarcodeCopies.value = 1;
  await renderProductBarcodePreview();
};

const renderJsBarcode = (svgElement, product) => {
  if (!svgElement) return;
  svgElement.innerHTML = '';
  if (!product || productBarcodeInvalidReason.value) return;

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
  emit('error', '');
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
    emitError(error);
  } finally {
    productBarcodeSaving.value = false;
  }
};

const printProductBarcodeDirect = async () => {
  if (!selectedProductBarcode.value) return;

  productBarcodePrintLoading.value = true;
  emit('error', '');
  try {
    await ensurePrintService();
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
    emitError(error);
  } finally {
    productBarcodePrintLoading.value = false;
  }
};

const printProductBarcodeWindow = () => {
  if (!selectedProductBarcode.value) return;

  productBarcodePrintLoading.value = true;
  emit('error', '');
  try {
    if (productBarcodeInvalidReason.value) {
      throw new Error(productBarcodeInvalidReason.value);
    }
    const copies = Math.max(1, Math.min(999, Number(productBarcodeCopies.value || 1)));
    const body = Array.from({ length: copies }, () => productBarcodeLabelHtml(selectedProductBarcode.value)).join('');
    openPrintWindow('Товарные ШК', body, '@page{size:40mm 30mm;margin:0}body{margin:0}.product-label{width:40mm;height:30mm;page-break-after:always;box-sizing:border-box;padding:1.2mm 2mm 1.2mm;display:flex;flex-direction:column;justify-content:flex-start;align-items:center;overflow:hidden}.barcode{width:36mm;height:13mm}.barcode svg{width:36mm;height:13mm;display:block}.caption{width:36mm;height:8.1mm;margin-top:0.2mm;color:#000;display:flex;align-items:center;justify-content:center;font-family:Arial,sans-serif;font-weight:800;line-height:1.06;text-align:center;white-space:pre-line;overflow:hidden}.label-logo{display:block;width:13mm;max-height:5.5mm;margin-top:auto;margin-bottom:0.8mm;object-fit:contain}');
  } catch (error) {
    emitError(error);
  } finally {
    productBarcodePrintLoading.value = false;
  }
};

watch([selectedProductBarcode, productBarcodeTextDraft, productBarcodeFontSizePx], () => {
  if (props.open) {
    renderProductBarcodePreview();
  }
});

watch(() => props.open, (open) => {
  if (!open) return;

  if (!selectedProductBarcode.value && productBarcodeProducts.value.length > 0) {
    selectProductBarcode(productBarcodeProducts.value[0]);
    return;
  }

  renderProductBarcodePreview();
});

watch(productBarcodeProducts, (products) => {
  if (props.open && !selectedProductBarcode.value && products.length > 0) {
    selectProductBarcode(products[0]);
  }
});
</script>

<template>
  <div v-if="open" class="fbs-product-barcode-backdrop" @click.self="emit('close')">
    <aside class="fbs-product-barcode-drawer" role="dialog" aria-modal="true" aria-labelledby="fbs-product-barcode-title">
      <button class="fbs-drawer-close" type="button" aria-label="Закрыть" @click="emit('close')">×</button>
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
</template>

<style>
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
.fbs-product-barcode-actions button {
  border: 1px solid #ccd6dd;
  background: #ffffff;
  color: #20303d;
  border-radius: 10px;
  padding: 9px 12px;
  cursor: pointer;
  font-weight: 600;
}
.fbs-product-barcode-actions .fbs-primary {
  background: #193d2f;
  color: #ffffff;
  border-color: #193d2f;
}
.fbs-product-barcode-actions button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

@media (max-width: 900px) {
  .fbs-product-barcodes-head,
  .fbs-product-barcodes-grid {
    display: block;
  }
  .fbs-product-barcodes-list,
  .fbs-product-barcode-editor {
    margin-bottom: 12px;
  }
}
</style>
