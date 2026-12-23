/* Local-only equivalent of FiligraneFacile (BOPdfDocumentTemplate's generic watermark path). */
import * as pdfjsLib from './vendor/pdf.min.mjs';

const $ = selector => document.querySelector(selector);
const form = $('#watermark-form');
const filesInput = $('#files');
const textInput = $('#text');
const counter = $('#text-counter');
const addDate = $('#add-date');
const splitOutput = $('#split');
const useColors = $('#colors');
const protectQr = $('#protect-qr');
const remember = $('#remember');
const button = $('#submit');
const regenerate = $('#regenerate');
const status = $('#status');
const progress = $('#progress');
const errorBox = $('#error');
const fileList = $('#file-list');
const fileCount = $('#file-count');
const dropZone = $('.drop-zone');
const result = $('#result');
const downloads = $('#downloads');
const preview = $('#preview');
const settings = document.querySelectorAll('#watermark-form > .field, #watermark-form > .options');
const passwordDialog = $('#password-dialog');
const passwordMessage = $('#password-message');
const passwordInput = $('#password-input');

// PDRectangle.A4 is 595.27563 × 841.8898 points. Keep the PDFBox ratio rather
// than a rounded paper-size ratio because it drives the Java crop calculation.
const A4_RATIO = 841.8898 / 595.27563;
const A4_WIDTH_PT = 595.27563;
const MAX_PAGE_WIDTH = 1240; // PageDimension.A4150.width in the Java implementation
// Small 2D-Doc codes on scans and photos are not legible at 1240 px. Pages that
// contain one are produced at this width instead. The watermark layers are
// squares as wide as the page diagonal: 1860 px keeps them around 10 Mpx, below
// the canvas limit of older iOS versions (16.7 Mpx).
const DETAILED_PAGE_WIDTH = 1860;
const MAX_TEXT_LENGTH = 100; // same limit as filigrane.beta.gouv.fr
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_BARCODE_AREA = .5; // ignore absurd detections covering > 50 % of a page
const PREVIEW_WIDTH = 360;
// BOPdfDocumentTemplate.COLORS. The Java feature is off by configuration by
// default; it is enabled here unless the user unticks "Couleurs variées".
const WATERMARK_COLORS = [
  [64, 64, 64, 255],
  [32, 32, 32, 220],
  [0, 0, 0, 110],
  [0, 0, 91, 170],
  [255, 0, 0, 170],
];
const DEFAULT_COLOR = WATERMARK_COLORS[0];

// pdf.js is an ES module: it is served as a real file by GitHub Pages (or any HTTP server),
// and its worker runs in a Web Worker. The wasm, CMap, ICC and standard-font files are
// needed for scanned PDFs (JBIG2, JPEG 2000, CCITT), CJK text and non-embedded fonts.
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.mjs';
const resourceUrl = path => new URL(path, document.baseURI).href;
const PDF_OPTIONS = {
  // Absolute URLs: pdf.js resolves these from inside its Web Worker, where a
  // relative path would be interpreted against vendor/pdf.worker.min.mjs.
  wasmUrl: resourceUrl('vendor/pdfjs/wasm/'),
  standardFontDataUrl: resourceUrl('vendor/pdfjs/standard_fonts/'),
  cMapUrl: resourceUrl('vendor/pdfjs/cmaps/'),
  cMapPacked: true,
  iccUrl: resourceUrl('vendor/pdfjs/iccs/'),
};
let pdfWorker = null;
const getPdfWorker = () => {
  if (!pdfWorker || pdfWorker.destroyed) pdfWorker = new pdfjsLib.PDFWorker();
  return pdfWorker;
};

/* ---------- File selection ---------- */

let selected = []; // File[]
let objectUrls = [];
let busy = false; // a document is being generated

const isPdf = file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
const isHeic = file => /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);
const isImage = file => file.type.startsWith('image/') || isHeic(file) || /\.(jpe?g|png|gif|webp|bmp|avif|tiff?)$/i.test(file.name);
const formatSize = bytes => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

function addFiles(files) {
  if (busy) return; // paste, or a file picker opened before the generation started
  const rejected = [];
  const count = selected.length;
  for (const file of files) {
    if (!isPdf(file) && !isImage(file)) rejected.push(`${file.name} (format non supporté)`);
    else if (file.size > MAX_FILE_SIZE) rejected.push(`${file.name} (plus de ${formatSize(MAX_FILE_SIZE)})`);
    else if (!selected.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) selected.push(file);
  }
  showError(rejected.length ? `Fichier${rejected.length > 1 ? 's' : ''} ignoré${rejected.length > 1 ? 's' : ''} : ${rejected.join(', ')}.` : '');
  if (selected.length !== count) invalidateResult();
  renderFileList();
}

function renderFileList() {
  fileList.replaceChildren(...selected.map((file, index) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = file.name;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `${isPdf(file) ? 'PDF' : 'Image'} · ${formatSize(file.size)}`;
    const tools = document.createElement('span');
    tools.className = 'tools';
    const make = (label, title, action, disabled) => {
      const b = document.createElement('button');
      b.dataset.action = title;
      b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', `${title} : ${file.name}`);
      b.disabled = disabled; b.addEventListener('click', action);
      return b;
    };
    tools.append(
      make('↑', 'Monter', () => move(index, -1), index === 0),
      make('↓', 'Descendre', () => move(index, 1), index === selected.length - 1),
      make('✕', 'Retirer', () => remove(index), false),
    );
    item.append(name, meta, tools);
    return item;
  }));
  // aria-live is on this short status line rather than on the list itself:
  // otherwise every move/removal makes a screen reader read the whole list.
  fileCount.textContent = selected.length
    ? `${selected.length} fichier${selected.length > 1 ? 's' : ''} sélectionné${selected.length > 1 ? 's' : ''}.`
    : 'Aucun fichier sélectionné.';
}

function move(index, delta) {
  const [file] = selected.splice(index, 1);
  selected.splice(index + delta, 0, file);
  invalidateResult();
  renderFileList();
  // The list has just been rebuilt: give the focus back to the moved file so
  // that it can be moved again from the keyboard.
  const [action, opposite] = delta < 0 ? ['Monter', 'Descendre'] : ['Descendre', 'Monter'];
  const tool = name => fileList.children[index + delta].querySelector(`[data-action="${name}"]`);
  (tool(action).disabled ? tool(opposite) : tool(action)).focus();
}

function remove(index) {
  selected.splice(index, 1);
  invalidateResult();
  renderFileList();
  const next = fileList.children[Math.min(index, selected.length - 1)];
  (next ? next.querySelector('[data-action="Retirer"]') : filesInput).focus();
}

filesInput.addEventListener('change', () => { addFiles(filesInput.files); filesInput.value = ''; });
renderFileList();

// dragenter/dragleave fire for every child element; count them so the drop
// zone does not flicker while the pointer moves over its contents.
let dragDepth = 0;
dropZone.addEventListener('dragenter', event => {
  event.preventDefault();
  dragDepth++;
  dropZone.classList.add('drag');
});
dropZone.addEventListener('dragover', event => event.preventDefault());
dropZone.addEventListener('dragleave', event => {
  event.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropZone.classList.remove('drag');
});
dropZone.addEventListener('drop', event => {
  event.preventDefault();
  dragDepth = 0;
  dropZone.classList.remove('drag');
  addFiles(event.dataTransfer.files);
});
// Dropping a file outside the zone must not navigate away from the page.
['dragover', 'drop'].forEach(type => window.addEventListener(type, event => event.preventDefault()));

// A screenshot can be pasted directly when no form field has focus.
window.addEventListener('paste', event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
  const files = [...(event.clipboardData?.files || [])];
  if (files.length) { event.preventDefault(); addFiles(files); }
});

/* ---------- Watermark text ---------- */

function updateCounter() {
  const suffix = addDate.checked && textInput.value.trim() ? ' + date du jour' : '';
  counter.textContent = `${textInput.value.length}/${MAX_TEXT_LENGTH} caractères${suffix}`;
}
textInput.addEventListener('input', updateCounter);
addDate.addEventListener('change', updateCounter);
textInput.addEventListener('input', invalidateResult);
[addDate, splitOutput, useColors, protectQr].forEach(element => element.addEventListener('change', invalidateResult));
window.addEventListener('pageshow', updateCounter);

// Opt-in only: this is a privacy tool, so nothing is stored on the device
// unless the user explicitly ticks the box.
const STORAGE_KEY = 'filigrane-options-v1';
const saveOptions = () => {
  if (!remember.checked) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      text: textInput.value,
      addDate: addDate.checked,
      split: splitOutput.checked,
      colors: useColors.checked,
      protectQr: protectQr.checked,
    }));
  } catch (_) { /* storage unavailable (private mode, file://, etc.) */ }
};
const removeSavedOptions = () => {
  try { localStorage.removeItem(STORAGE_KEY); } catch (_) { /* ignore */ }
};
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  if (saved && typeof saved === 'object') {
    remember.checked = true;
    if (typeof saved.text === 'string') textInput.value = saved.text.slice(0, MAX_TEXT_LENGTH);
    addDate.checked = saved.addDate !== false;
    splitOutput.checked = saved.split === true;
    useColors.checked = saved.colors !== false;
    protectQr.checked = saved.protectQr !== false;
  }
} catch (_) { /* ignore unreadable storage */ }
remember.addEventListener('change', () => remember.checked ? saveOptions() : removeSavedOptions());
[textInput, addDate, splitOutput, useColors, protectQr].forEach(element => {
  element.addEventListener('input', saveOptions);
  element.addEventListener('change', saveOptions);
});
updateCounter();
document.querySelectorAll('.chip').forEach(chip => chip.addEventListener('click', () => {
  textInput.value = chip.dataset.text.slice(0, MAX_TEXT_LENGTH);
  updateCounter();
  saveOptions();
  invalidateResult();
  textInput.focus();
  selectPlaceholder();
}));

// "[destinataire]" in a suggestion has to be replaced by the user.
const PLACEHOLDER = /\[destinataire\]/i;
function selectPlaceholder() {
  const match = PLACEHOLDER.exec(textInput.value);
  if (match) textInput.setSelectionRange(match.index, match.index + match[0].length);
  return Boolean(match);
}

function watermarkText() {
  let text = textInput.value.trim().replace(/\s+/g, ' ');
  if (text && addDate.checked) text += ` — ${new Date().toLocaleDateString('fr-FR')}`;
  return text;
}

/* ---------- Rendering helpers ---------- */

// BufferedImage dimensions are Java int casts, which truncate toward zero.
const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.trunc(width)), height: Math.max(1, Math.trunc(height)) });
const context2d = target => {
  const ctx = target.getContext('2d');
  if (!ctx) throw new Error('le navigateur ne peut pas créer de zone de dessin');
  return ctx;
};
const random = (min, max) => min + Math.random() * (max - min);
const release = c => { c.width = 0; c.height = 0; }; // frees canvas memory early on large documents
const supportsCanvasFilter = (() => {
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx || !('filter' in ctx)) return false;
    // Some engines expose the property but ignore its value: check it sticks.
    ctx.filter = 'blur(1px)';
    return ctx.filter === 'blur(1px)';
  } catch (_) { return false; }
})();

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image illisible ou corrompue')); };
    image.src = url;
  });
}

async function decodeImage(file) {
  try {
    return await loadImage(file);
  } catch (error) {
    if (!isHeic(file)) throw error;
  }
  // Safari decodes HEIC natively; other browsers need the bundled converter.
  status.textContent = `Conversion de ${file.name} (HEIC)…`;
  let heicTo;
  try {
    ({ heicTo } = await import('./vendor/heic-to/heic-to.min.js'));
  } catch (error) {
    console.error(error);
    throw new Error('convertisseur HEIC introuvable');
  }
  try {
    return await heicTo({ blob: file, type: 'bitmap' });
  } catch (error) {
    console.error(error);
    throw new Error('image HEIC illisible ou corrompue');
  }
}

// Fit the image in an A4-proportioned page, like the Java crop calculation.
// The page is always created directly at its final size: copying a 24–48 MP
// photo into an intermediate full-size canvas can exceed iOS canvas limits.
function pageLayout(width, height, targetWidth) {
  const ratio = height / width;
  const pageWidth = ratio < A4_RATIO ? width : height / A4_RATIO;
  const pageHeight = ratio < A4_RATIO ? width * A4_RATIO : height;
  return { scale: targetWidth / pageWidth, pageWidth, pageHeight };
}

function fitImageToPage(source, width, height, targetWidth) {
  const { scale, pageWidth, pageHeight } = pageLayout(width, height, targetWidth);
  const result = canvas(Math.round(scale * pageWidth), Math.round(scale * pageHeight));
  const ctx = context2d(result);
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, result.width, result.height);
  ctx.imageSmoothingQuality = 'high';
  // Integer destination rectangle and offset: fractional resampling makes the
  // final JPEG visibly softer.
  const drawWidth = Math.max(1, Math.round(scale * width));
  const drawHeight = Math.max(1, Math.round(scale * height));
  ctx.drawImage(source, Math.round((result.width - drawWidth) / 2), Math.round((result.height - drawHeight) / 2), drawWidth, drawHeight);
  return result;
}

// Both generators yield pages that can be rasterised at several widths:
// render(width) returns a new A4 canvas, and maxWidth is the width beyond which
// the source has no more detail to offer.
async function* imagePages(file) {
  const image = await decodeImage(file);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!(width > 0 && height > 0)) throw new Error('image vide');
  try {
    yield {
      render: async targetWidth => fitImageToPage(image, width, height, targetWidth),
      maxWidth: Math.floor(pageLayout(width, height, MAX_PAGE_WIDTH).pageWidth),
      total: 1,
    };
  } finally {
    image.close?.(); // ImageBitmap returned by the HEIC converter
  }
}

function askPassword(fileName, incorrect) {
  return new Promise(resolve => {
    passwordMessage.textContent = incorrect
      ? `Mot de passe incorrect pour « ${fileName} ». Réessayez :`
      : `« ${fileName} » est protégé par un mot de passe. Saisissez-le :`;
    passwordInput.value = '';
    passwordDialog.returnValue = '';
    const onClose = () => {
      passwordDialog.removeEventListener('close', onClose);
      resolve(passwordDialog.returnValue === 'ok' ? passwordInput.value : null);
    };
    passwordDialog.addEventListener('close', onClose);
    if (!passwordDialog.open) passwordDialog.showModal();
    passwordInput.focus();
  });
}

async function openPdf(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjsLib.getDocument({ data, ...PDF_OPTIONS, worker: getPdfWorker() });
  let cancelled = false;
  task.onPassword = async (update, reason) => {
    let password = null;
    try {
      password = await askPassword(file.name, reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
    } catch (error) {
      console.error(error);
    }
    if (password === null) {
      cancelled = true;
      // update(null) would retry with an empty password and reopen the
      // dialog forever; an Error makes pdf.js reject the loading task.
      update(new Error('mot de passe non fourni'));
    } else {
      update(password);
    }
  };
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy().catch(() => {});
    if (cancelled || (error && error.name === 'PasswordException')) throw new Error('PDF protégé par mot de passe');
    console.error(error);
    throw new Error('PDF illisible ou corrompu');
  }
}

async function* pdfPages(file) {
  const pdf = await openPdf(file);
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      status.textContent = `Lecture de ${file.name}, page ${number} sur ${pdf.numPages}…`;
      const page = await pdf.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const render = async targetWidth => {
        const { scale, pageWidth, pageHeight } = pageLayout(base.width, base.height, targetWidth);
        const result = canvas(Math.round(scale * pageWidth), Math.round(scale * pageHeight));
        // Render the PDF straight into the final A4 page canvas. The extra transform
        // applies the final scale and the rounded centering offset, so the page is
        // rasterised once at its target resolution instead of being resampled later.
        const offsetX = Math.round(scale * (pageWidth - base.width) / 2);
        const offsetY = Math.round(scale * (pageHeight - base.height) / 2);
        await page.render({ canvasContext: context2d(result), viewport: base, transform: [scale, 0, 0, scale, offsetX, offsetY] }).promise;
        return result;
      };
      yield { render, maxWidth: Infinity, total: pdf.numPages };
      page.cleanup();
    }
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

/* ---------- Barcode protection ---------- */

let zxingLoader;
function loadZXing() {
  zxingLoader ??= import('./vendor/zxing-wasm/reader/index.js')
    .then(module => {
      module.prepareZXingModule({
        overrides: { locateFile: path => resourceUrl(`vendor/zxing-wasm/${path}`) },
      });
      return module;
    })
    .catch(error => { zxingLoader = null; throw error; });
  return zxingLoader;
}

const pointsToBox = points => {
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
const zxingBox = ({ topLeft, topRight, bottomLeft, bottomRight }) => pointsToBox([topLeft, topRight, bottomLeft, bottomRight]);
const jsQrBox = code => pointsToBox([code.location.topLeftCorner, code.location.topRightCorner, code.location.bottomLeftCorner, code.location.bottomRightCorner]);

async function detectBarcodes(source) {
  try {
    const image = context2d(source).getImageData(0, 0, source.width, source.height);
    let boxes = null;
    try {
      // zxing-wasm reads QR codes, DataMatrix (2D-Doc), Aztec and PDF417, and
      // returns every symbol on the page. jsQR only understands QR codes.
      const { readBarcodes } = await loadZXing();
      const results = await readBarcodes(image, { formats: ['QRCode', 'DataMatrix', 'Aztec', 'PDF417'], tryHarder: true });
      boxes = results.map(result => zxingBox(result.position));
    } catch (error) {
      console.error('Détection étendue indisponible, repli sur jsQR :', error);
    }
    if (!boxes) {
      const code = jsQR(image.data, source.width, source.height, { inversionAttempts: 'attemptBoth' });
      boxes = code ? [jsQrBox(code)] : [];
    }
    const maxArea = source.width * source.height * MAX_BARCODE_AREA;
    return boxes.filter(box => box.w > 0 && box.h > 0 && box.w * box.h <= maxArea);
  } catch (error) {
    console.error('Détection des codes-barres impossible :', error);
    return [];
  }
}

// Rasterise a page and locate its barcodes. The usual width is kept unless a
// larger one reveals more codes: they would not be legible in the output at the
// usual width, even without a watermark on top of them.
async function rasterizePage(page, keepQr) {
  const usual = await page.render(MAX_PAGE_WIDTH);
  if (!keepQr) return { image: usual, codes: [] };
  const codes = await detectBarcodes(usual);
  const width = Math.min(DETAILED_PAGE_WIDTH, page.maxWidth);
  if (width <= MAX_PAGE_WIDTH) return { image: usual, codes };
  let detailed;
  try {
    detailed = await page.render(width);
  } catch (error) {
    // Typically not enough canvas memory: the usual page is still valid.
    console.error('Rendu détaillé impossible :', error);
    return { image: usual, codes };
  }
  const detailedCodes = await detectBarcodes(detailed);
  const useDetailed = detailedCodes.length > codes.length;
  release(useDetailed ? usual : detailed);
  return useDetailed ? { image: detailed, codes: detailedCodes } : { image: usual, codes };
}

function blurredCopy(source, sigma) {
  // Fallback for browsers without CanvasRenderingContext2D.filter: a
  // downscale/upscale pass approximates a Gaussian blur.
  const factor = Math.max(2, Math.round(sigma));
  const small = canvas(source.width / factor, source.height / factor);
  const ctx = context2d(small);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, small.width, small.height);
  return small;
}

function applyWatermark(source, text, colors, codes) {
  const pageScale = source.width / MAX_PAGE_WIDTH;
  const diagonal = Math.floor(Math.hypot(source.width, source.height));
  const layer = canvas(diagonal, diagonal);
  const ctx = context2d(layer);
  ctx.globalAlpha = random(.52, .6);
  // java.awt.Font accepts an int point size: 28 * width / 1240 is therefore
  // truncated before the glyphs are drawn.
  ctx.font = `${Math.trunc(28 * pageScale)}px Arial, Helvetica, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  // Repeat enough times to cover the whole page: short or lowercase texts used
  // to leave an unprotected strip at the top-right corner.
  const unit = Math.max(1, ctx.measureText(text).width);
  const repetitions = Math.max(1 + Math.floor(128 / text.length), Math.ceil(diagonal / unit) + 1);
  const watermark = text.repeat(repetitions);
  const lineGap = diagonal / random(8, 10);
  for (let i = 1; i < 11; i++) {
    const [red, green, blue, alpha] = colors ? WATERMARK_COLORS[Math.floor(Math.random() * WATERMARK_COLORS.length)] : DEFAULT_COLOR;
    ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;
    ctx.fillText(watermark, 0, i * lineGap);
  }

  const blurred = canvas(diagonal, diagonal);
  const blurCtx = context2d(blurred);
  blurCtx.globalAlpha = random(.75, .95);
  // Java builds a Gaussian kernel whose sigma is radius / 3, then convolves it
  // once horizontally and once vertically. CSS blur() takes the comparable
  // Gaussian standard deviation, not the Java kernel radius.
  const sigma = Math.floor(random(45, 65)) / 3 * pageScale;
  if (supportsCanvasFilter) {
    blurCtx.filter = `blur(${sigma}px)`;
    blurCtx.drawImage(layer, 0, 0);
  } else {
    const small = blurredCopy(layer, sigma);
    blurCtx.imageSmoothingQuality = 'high';
    blurCtx.drawImage(small, 0, 0, diagonal, diagonal);
    release(small);
  }
  const rotated = canvas(diagonal, diagonal);
  const rctx = context2d(rotated);
  rctx.translate(diagonal / 2, diagonal / 2); rctx.rotate(-25 * Math.PI / 180); rctx.translate(-diagonal / 2, -diagonal / 2);
  rctx.drawImage(layer, 0, 0); rctx.drawImage(blurred, 0, 0);
  release(layer); release(blurred);
  const crop = canvas(source.width, source.height);
  const cropCtx = context2d(crop);
  cropCtx.drawImage(rotated, diagonal / 2 - source.width / 2, diagonal / 2 - source.height / 2, source.width, source.height, 0, 0, source.width, source.height);
  release(rotated);
  const margin = 20 * pageScale;
  for (const code of codes) {
    const x = Math.max(0, Math.floor(code.x - margin));
    const y = Math.max(0, Math.floor(code.y - margin));
    const right = Math.min(source.width, Math.ceil(code.x + code.w + margin));
    const bottom = Math.min(source.height, Math.ceil(code.y + code.h + margin));
    if (right > x && bottom > y) cropCtx.clearRect(x, y, right - x, bottom - y);
  }
  context2d(source).drawImage(crop, 0, 0);
  release(crop);
}

function thumbnail(source, label) {
  const scale = PREVIEW_WIDTH / source.width;
  const thumb = canvas(PREVIEW_WIDTH, source.height * scale);
  const ctx = thumb.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, thumb.width, thumb.height);
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  caption.textContent = label;
  thumb.setAttribute('role', 'img');
  thumb.setAttribute('aria-label', `Aperçu : ${label}`);
  figure.append(thumb, caption);
  return figure;
}

/* ---------- Output ---------- */

const baseName = name => name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_') || 'document';

function newPdf() {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
  pdf.setProperties({ title: 'Document filigrané', creator: 'Filigrane (local)' });
  return { pdf, pages: 0 };
}

const toJpegBlob = target => new Promise((resolve, reject) => {
  target.toBlob(blob => blob ? resolve(blob) : reject(new Error('encodage JPEG impossible')), 'image/jpeg', .9);
});

async function addPage(doc, image) {
  // toBlob + ArrayBuffer avoids the synchronous base64 string and its extra copy.
  const bytes = new Uint8Array(await (await toJpegBlob(image)).arrayBuffer());
  const added = doc.pages > 0;
  if (added) doc.pdf.addPage('a4', 'portrait');
  try {
    doc.pdf.addImage(bytes, 'JPEG', 0, 0, A4_WIDTH_PT, A4_WIDTH_PT * image.height / image.width, undefined, 'FAST');
  } catch (error) {
    // Do not leave a blank page behind that doc.pages does not count.
    if (added) doc.pdf.deletePage(doc.pdf.getNumberOfPages());
    throw error;
  }
  doc.pages++;
}

function clearResult() {
  objectUrls.forEach(url => URL.revokeObjectURL(url));
  objectUrls = [];
  downloads.replaceChildren();
  preview.replaceChildren();
  result.hidden = true;
}

// Called whenever the files, the text or an option change: the document on
// screen no longer matches the form and must not be downloaded by mistake.
function invalidateResult() {
  if (busy || result.hidden) return;
  clearResult();
  status.textContent = 'Vos modifications ne sont pas encore dans le document : ajoutez à nouveau le filigrane.';
}

// The form is frozen while a document is generated, so that the result always
// matches what is displayed.
function setBusy(value) {
  busy = value;
  button.disabled = value;
  progress.hidden = !value;
  settings.forEach(element => { element.inert = value; });
  if (value) form.setAttribute('aria-busy', 'true');
  else form.removeAttribute('aria-busy');
}

function addDownload(doc, filename) {
  const blob = doc.pdf.output('blob');
  const url = URL.createObjectURL(blob);
  objectUrls.push(url);
  const item = document.createElement('li');
  const link = Object.assign(document.createElement('a'), { href: url, download: filename, className: 'btn btn-download' });
  link.textContent = 'Télécharger le document filigrané';
  const open = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', className: 'open' });
  open.textContent = 'Ouvrir';
  const name = document.createElement('span');
  name.className = 'meta';
  name.textContent = `${filename} · ${doc.pages} page${doc.pages > 1 ? 's' : ''} · ${formatSize(blob.size)}`;
  item.append(link, name, open);
  downloads.append(item);
}

const uniqueName = (filename, used) => {
  let candidate = filename, suffix = 2;
  while (used.has(candidate)) candidate = filename.replace(/\.pdf$/i, `-${suffix++}.pdf`);
  used.add(candidate);
  return candidate;
};

regenerate.addEventListener('click', () => form.requestSubmit());

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  const text = watermarkText();
  if (!selected.length) { showError('Veuillez sélectionner au moins un fichier.'); filesInput.focus(); return; }
  if (!textInput.value.trim()) { showError('Veuillez indiquer le filigrane à insérer.'); textInput.focus(); return; }
  if (PLACEHOLDER.test(textInput.value)) {
    showError('Veuillez remplacer « [destinataire] » par le nom du destinataire du document.');
    textInput.focus();
    selectPlaceholder();
    return;
  }
  showError('');
  clearResult();
  setBusy(true);
  const options = { colors: useColors.checked, keepQr: protectQr.checked };
  const files = [...selected];
  const failures = [];
  const usedNames = new Set();
  try {
    status.textContent = 'Préparation…';
    // One unit per file is the initial estimate; the real page count of each
    // PDF is added when its first page is yielded. This avoids reading every
    // PDF twice and loading them all in parallel.
    progress.max = Math.max(1, files.length);
    progress.value = 0;
    const split = splitOutput.checked && files.length > 1;
    let doc = newPdf();
    for (const file of files) {
      if (split) doc = newPdf();
      const pagesBefore = doc.pages;
      const previewsBefore = preview.children.length;
      let processed = 0;
      let total = 1;
      let totalKnown = false;
      try {
        for await (const page of (isPdf(file) ? pdfPages(file) : imagePages(file))) {
          total = page.total;
          if (!totalKnown) {
            totalKnown = true;
            if (total > 1) progress.max += total - 1;
          }
          status.textContent = `Ajout du filigrane, page ${progress.value + 1} sur ${progress.max}…`;
          const { image, codes } = await rasterizePage(page, options.keepQr);
          try {
            applyWatermark(image, `${text}   `, options.colors, codes);
            await addPage(doc, image);
            processed++;
            try {
              const thumb = thumbnail(image, `${file.name} — page ${processed}`);
              if (thumb) preview.append(thumb);
            } catch (previewError) {
              // A missing preview must not discard an otherwise valid page.
              console.error(previewError);
            }
          } finally {
            release(image);
          }
          progress.value = Math.min(progress.max, progress.value + 1);
          await new Promise(resolve => setTimeout(resolve, 0)); // keep the page responsive (rAF would pause in background tabs)
        }
      } catch (error) {
        console.error(error);
        // Discard the partial file instead of leaving a truncated PDF next to
        // complete ones. Its previews are removed too.
        // If deletePage itself throws, the outer catch aborts the whole run:
        // silently starting a new document would drop the previous files.
        for (let p = doc.pages; p > pagesBefore; p--) doc.pdf.deletePage(p);
        doc.pages = pagesBefore;
        // Deleting the only page leaves jsPDF without a current page; start
        // from a fresh document so the next file can be added normally.
        if (!doc.pages) doc = newPdf();
        while (preview.children.length > previewsBefore) preview.lastElementChild.remove();
        const target = totalKnown ? total : 1;
        progress.value = Math.min(progress.max, progress.value + Math.max(0, target - processed));
        const detail = totalKnown ? `${processed} page${processed > 1 ? 's' : ''} sur ${total}` : 'aucune page';
        failures.push(`${file.name} (${detail}, fichier ignoré : ${error.message || error})`);
      }
      if (split && doc.pages) addDownload(doc, uniqueName(`${baseName(file.name)}-filigrane.pdf`, usedNames));
    }
    if (!split && doc.pages) addDownload(doc, files.length === 1 ? `${baseName(files[0].name)}-filigrane.pdf` : 'documents-filigranes.pdf');
    if (failures.length) showError(`Impossible de traiter : ${failures.join(', ')}.`);
    if (downloads.children.length) {
      result.hidden = false;
      status.textContent = 'Terminé.';
      result.scrollIntoView({ behavior: 'smooth', block: 'start' });
      downloads.querySelector('a').focus({ preventScroll: true });
    } else {
      status.textContent = '';
    }
  } catch (error) {
    console.error(error);
    showError(`Impossible de créer le PDF : ${error.message || error}`);
    status.textContent = '';
  } finally {
    setBusy(false);
  }
});

window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  objectUrls.forEach(url => URL.revokeObjectURL(url));
  objectUrls = [];
  pdfWorker?.destroy();
  pdfWorker = null;
});
