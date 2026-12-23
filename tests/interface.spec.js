import { expect } from '@playwright/test';
import { downloadPdf, generate, inspectPdf, pdfFile, test } from './helpers.js';

test('« [destinataire] » doit être remplacé', async ({ page }) => {
  await page.setInputFiles('#files', pdfFile('a.pdf'));
  await page.getByRole('button', { name: 'Destinataire', exact: true }).click();
  await page.click('#submit');
  await expect(page.locator('#error')).toContainText('[destinataire]');
  await expect(page.locator('#result')).toBeHidden();
  // The placeholder is selected: typing replaces it.
  await page.keyboard.type('Agence X');
  await expect(page.locator('#text')).toHaveValue('Document destiné uniquement à Agence X');
  await page.click('#submit');
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#error')).toBeHidden();
});

const changes = {
  'le texte': page => page.fill('#text', 'Autre texte'),
  'une suggestion': page => page.getByRole('button', { name: 'Copie', exact: true }).click(),
  'la date': page => page.uncheck('#add-date'),
  'une option': async page => { await page.click('summary'); await page.uncheck('#colors'); },
  'un fichier ajouté': page => page.setInputFiles('#files', pdfFile('b.pdf', { pages: 2 })),
  'un fichier retiré': page => page.getByRole('button', { name: 'Retirer : a.pdf' }).click(),
};
for (const [name, change] of Object.entries(changes)) {
  test(`l'ancien résultat disparaît après modification : ${name}`, async ({ page }) => {
    await generate(page, pdfFile('a.pdf'));
    await expect(page.locator('#result')).toBeVisible();
    await change(page);
    await expect(page.locator('#result')).toBeHidden();
    await expect(page.locator('.btn-download')).toHaveCount(0);
    await expect(page.locator('#status')).toContainText('modifications');
  });
}

test('le formulaire est figé pendant le traitement, puis réactivé', async ({ page }) => {
  await generate(page, pdfFile('long.pdf', { pages: 8 }));
  await expect(page.locator('#watermark-form')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.field[inert]')).toHaveCount(2);
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('[inert]')).toHaveCount(0);
  await expect(page.locator('#submit')).toBeEnabled();
});

test('« Régénérer » refait le document', async ({ page }) => {
  await generate(page, pdfFile('a.pdf'));
  const first = await page.locator('.btn-download').getAttribute('href');
  await page.click('#regenerate');
  await expect(page.locator('.btn-download')).not.toHaveAttribute('href', first);
  await expect(page.locator('#result')).toBeVisible();
});

test('le focus suit le fichier déplacé ou retiré au clavier', async ({ page }) => {
  await page.setInputFiles('#files', ['a.pdf', 'b.pdf', 'c.pdf'].map(name => pdfFile(name, { pages: name.charCodeAt(0) - 96 })));
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Descendre : a.pdf').focus();
  await page.keyboard.press('Enter');
  await expect(button('Descendre : a.pdf')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.file-list .name')).toHaveText(['b.pdf', 'c.pdf', 'a.pdf']);
  await expect(button('Monter : a.pdf')).toBeFocused(); // last file: "Descendre" is disabled
  await button('Retirer : c.pdf').focus();
  await page.keyboard.press('Enter');
  await expect(button('Retirer : a.pdf')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('#files')).toBeFocused();
});

test('le contenu n\'est pas collé à l\'en-tête ni au pied de page', async ({ page }) => {
  await expect(page.locator('main')).toHaveCSS('padding-top', '32px');
  await expect(page.locator('main')).toHaveCSS('padding-bottom', '48px');
});

test.describe('PDF protégé', () => {
  const files = () => [pdfFile('secret.pdf', { pages: 2, password: 'sesame' }), pdfFile('libre.pdf')];

  test('un mauvais mot de passe est redemandé, le bon ouvre le PDF', async ({ page }) => {
    await generate(page, files());
    await page.fill('#password-input', 'faux');
    await page.keyboard.press('Enter');
    await expect(page.locator('#password-message')).toContainText('incorrect');
    await page.fill('#password-input', 'sesame');
    await page.keyboard.press('Enter');
    expect(await inspectPdf(page, (await downloadPdf(page)).bytes)).toHaveLength(3);
  });

  test('« Annuler » ignore seulement ce PDF', async ({ page }) => {
    await generate(page, files());
    await page.getByRole('button', { name: 'Annuler' }).click();
    expect(await inspectPdf(page, (await downloadPdf(page)).bytes)).toHaveLength(1);
    await expect(page.locator('#error')).toContainText('secret.pdf');
  });
});
