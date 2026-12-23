import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test as base } from '@playwright/test';
import { jsPDF } from 'jspdf';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';

export const fixture = name => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

// Every test fails on an uncaught error, a CSP violation or a request to
// another domain: files must never leave the browser.
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const problems = [];
    page.on('pageerror', error => problems.push(`exception : ${error.message}`));
    page.on('console', message => {
      if (/Content Security Policy/i.test(message.text())) problems.push(message.text());
    });
    page.on('request', request => {
      if (!/^(blob|data):/.test(request.url()) && !request.url().startsWith(baseURL)) problems.push(`requête externe : ${request.url()}`);
    });
    await page.goto('/');
    await use(page);
    expect(problems).toEqual([]);
  },
});

export function pdfFile(name, { pages = 1, format = 'a4', password } = {}) {
  const pdf = new jsPDF({ unit: 'pt', format, ...(password && { encryption: { userPassword: password, ownerPassword: password } }) });
  for (let number = 1; number <= pages; number++) {
    if (number > 1) pdf.addPage(format);
    pdf.text(`Page ${number}`, 60, 80);
  }
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')) };
}

export async function dataMatrixSvg(text) {
  const wasmBinary = await readFile(new URL('../node_modules/zxing-wasm/dist/writer/zxing_writer.wasm', import.meta.url));
  prepareZXingModule({ overrides: { wasmBinary: wasmBinary.buffer.slice(wasmBinary.byteOffset, wasmBinary.byteOffset + wasmBinary.byteLength) } });
  const { svg, error } = await writeBarcode(text, { format: 'DataMatrix' });
  if (!svg) throw new Error(error);
  return svg;
}

export async function generate(page, files, text = 'Copie') {
  await page.setInputFiles('#files', files);
  await page.fill('#text', text);
  await page.click('#submit');
}

export async function downloadPdf(page, index = 0) {
  await expect(page.locator('#result')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.btn-download').nth(index).click()]);
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

// Opens a generated PDF with pdf.js, in the page. For each page, returns its
// size in points, the size of its image, the average colour of the requested
// areas (fractions of the page) and the number of legible DataMatrix codes.
export function inspectPdf(page, bytes, areas = []) {
  return page.evaluate(async ({ base64, areas }) => {
    const pdfjs = await import('/vendor/pdf.min.mjs');
    const zxing = await import('/vendor/zxing-wasm/reader/index.js');
    zxing.prepareZXingModule({ overrides: { locateFile: path => `/vendor/zxing-wasm/${path}` } });
    const data = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const pdf = await pdfjs.getDocument({ data }).promise;
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const pdfPage = await pdf.getPage(number);
      const { fnArray, argsArray } = await pdfPage.getOperatorList();
      const imageWidth = argsArray[fnArray.indexOf(pdfjs.OPS.paintImageXObject)][1];
      const size = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: imageWidth / size.width });
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(viewport.width), height: Math.round(viewport.height) });
      const context = canvas.getContext('2d', { willReadFrequently: true });
      await pdfPage.render({ canvasContext: context, viewport }).promise;
      const colors = areas.map(([x, y, w, h]) => {
        const { data: pixels } = context.getImageData(Math.round(x * canvas.width), Math.round(y * canvas.height), Math.round(w * canvas.width), Math.round(h * canvas.height));
        const sum = [0, 0, 0];
        for (let i = 0; i < pixels.length; i++) if (i % 4 < 3) sum[i % 4] += pixels[i];
        return sum.map(value => Math.round(value / (pixels.length / 4)));
      });
      const codes = await zxing.readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), { formats: ['DataMatrix'], tryHarder: true });
      pages.push({ width: Math.round(size.width), height: Math.round(size.height), imageWidth, colors, codes: codes.map(code => code.text) });
    }
    return pages;
  }, { base64: Buffer.from(bytes).toString('base64'), areas });
}
