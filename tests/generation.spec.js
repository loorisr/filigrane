import { expect } from '@playwright/test';
import { dataMatrixSvg, downloadPdf, fixture, generate, inspectPdf, pdfFile, test } from './helpers.js';

const A4 = { width: 595, height: 842 };

test('une image HEIC est convertie sans unsafe-eval', async ({ page }) => {
  await generate(page, fixture('photo.heic'));
  const { name, bytes } = await downloadPdf(page);
  expect(name).toBe('photo-filigrane.pdf');
  // Red on the left, blue on the right, in the middle of the page.
  const [result] = await inspectPdf(page, bytes, [[.1, .4, .3, .2], [.6, .4, .3, .2]]);
  expect(result).toMatchObject(A4);
  const [left, right] = result.colors;
  expect(left[0]).toBeGreaterThan(left[2] + 60);
  expect(right[2]).toBeGreaterThan(right[0] + 60);
});

for (const [format, file] of [['CCITT', 'ccitt.pdf'], ['JPEG 2000', 'jpx.pdf']]) {
  test(`un PDF scanné en ${format} n'est pas blanc`, async ({ page }) => {
    await generate(page, fixture(file));
    const { bytes } = await downloadPdf(page);
    const [result] = await inspectPdf(page, bytes, [[.25, .2, .5, .2]]); // black rectangle
    expect(Math.max(...result.colors[0])).toBeLessThan(90);
  });
}

test('un PDF Letter de plusieurs pages devient un PDF A4', async ({ page }) => {
  await generate(page, pdfFile('lettre.pdf', { pages: 3, format: 'letter' }));
  const pages = await inspectPdf(page, (await downloadPdf(page)).bytes);
  expect(pages).toHaveLength(3);
  for (const result of pages) expect(result).toMatchObject({ ...A4, imageWidth: 1240 });
});

test('un texte court couvre toute la page, coins compris', async ({ page }) => {
  await page.uncheck('#add-date');
  await generate(page, pdfFile('page.pdf'), 'fil');
  const corners = [[0, 0, .2, .15], [.8, 0, .2, .15], [0, .85, .2, .15], [.8, .85, .2, .15]];
  const [result] = await inspectPdf(page, (await downloadPdf(page)).bytes, corners);
  for (const color of result.colors) expect(Math.min(...color)).toBeLessThan(254);
});

test('le mode « PDF distinct » donne des noms différents', async ({ page }) => {
  await page.click('summary');
  await page.check('#split');
  await generate(page, [pdfFile('scan.pdf'), pdfFile('scan.PDF', { pages: 2 })]);
  await expect(page.locator('.btn-download')).toHaveCount(2);
  expect((await downloadPdf(page, 0)).name).toBe('scan-filigrane.pdf');
  expect((await downloadPdf(page, 1)).name).toBe('scan-filigrane-2.pdf');
});

test('un fichier illisible est signalé et les autres sont conservés', async ({ page }) => {
  await generate(page, [
    { name: 'abime.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pas un pdf') },
    pdfFile('bon.pdf', { pages: 2 }),
  ]);
  const { bytes } = await downloadPdf(page);
  expect(await inspectPdf(page, bytes)).toHaveLength(2);
  await expect(page.locator('#error')).toContainText('abime.pdf');
});

test.describe('2D-Doc', () => {
  const text = `DC04FR0000011F5E1F5E0126FR2475${'QWERTYUIOPASDFGHJKLZXCVBNM234567'.repeat(5)}`;

  // A 2480 px wide photo of an A4 page, with a code of the given printed size.
  async function photo(page, millimetres) {
    const svg = await dataMatrixSvg(text);
    const base64 = await page.evaluate(async ({ svg, millimetres }) => {
      const image = new Image();
      image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 2480, height: 3508 });
      const context = canvas.getContext('2d');
      context.fillStyle = '#eee';
      context.fillRect(0, 0, 2480, 3508);
      context.filter = 'blur(1.2px)';
      context.translate(1500, 400);
      context.rotate(.07);
      const size = millimetres * 2480 / 210;
      context.drawImage(image, 0, 0, size, size);
      return canvas.toDataURL('image/jpeg', .85).split(',')[1];
    }, { svg, millimetres });
    return { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
  }

  test('un petit code photographié reste lisible', async ({ page }) => {
    await generate(page, await photo(page, 15));
    const [result] = await inspectPdf(page, (await downloadPdf(page)).bytes);
    expect(result).toMatchObject({ ...A4, imageWidth: 1860, codes: [text] });
  });

  test('un code de taille normale garde la définition habituelle', async ({ page }) => {
    await generate(page, await photo(page, 30));
    const [result] = await inspectPdf(page, (await downloadPdf(page)).bytes);
    expect(result).toMatchObject({ ...A4, imageWidth: 1240, codes: [text] });
  });
});
