import { expect, test } from './app.ts';
import { makePdf } from './files.ts';

test('search opens the page and shows where the words are', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(500, 300);
	await page.keyboard.type('Chlorophyll absorbs light');
	await page.keyboard.press('Escape');
	await page.locator('input[type=file]').setInputFiles({
		name: 'Slides.pdf',
		mimeType: 'application/pdf',
		buffer: makePdf(12, (i) => (i === 9 ? 'Ribosomes build proteins' : 'Other'))
	});
	await expect(page.getByLabel('PDF page 1', { exact: true })).toBeVisible();
	await app.saved();
	await app.newPage('Second page');

	await page.keyboard.press('Control+f');
	await expect(async () => {
		await page.getByRole('combobox').fill('');
		await page.getByRole('combobox').fill('ribosomes');
		await expect(page.getByRole('option').first()).toContainText('Ribosomes build', { timeout: 500 });
	}).toPass();
	await page.keyboard.press('Enter');
	await expect(page.getByLabel('PDF page 10', { exact: true })).toBeInViewport({ ratio: 0.5 });

	await page.keyboard.press('Control+f');
	await page.getByRole('combobox').fill('absorb');
	await expect(page.locator('mark')).toHaveText('absorbs');
	await page.keyboard.press('Enter');
	await expect(page.getByText('Chlorophyll absorbs light')).toBeInViewport();
});

test('the search box also finds recent pages and runs actions', async ({ app }) => {
	const { page } = app;
	await app.newPage('Photosynthesis');
	await app.newPage('');
	await page.keyboard.press('Control+f');
	await expect(page.getByRole('option').first()).toContainText('Photosynthesis');
	await page.keyboard.type('switch dark');
	await page.keyboard.press('Enter');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await page.keyboard.press('Control+f');
	await page.getByRole('combobox').fill('table');
	await expect(page.getByRole('option', { name: 'Add a table' })).toBeVisible();
	await page.getByRole('combobox').fill('zzzz');
	await expect(page.getByText('Nothing matches')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// What is done to a page is not offered where there is none.
	await page.keyboard.press('Control+f');
	await page.getByRole('combobox').fill('study');
	await page.getByRole('option', { name: 'Study' }).click();
	await expect(page.getByRole('application')).toHaveCount(0);
	await page.keyboard.press('Control+f');
	await page.getByRole('combobox').fill('table');
	await expect(page.getByText('Nothing matches')).toBeVisible();
});

test('paper is chosen for new pages and changed on old ones', async ({ app }) => {
	const { page } = app;
	await app.settings('Pages');
	await page.getByRole('radio', { name: 'Grid paper' }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await app.newPage('');
	await expect(page.locator('.page.grid')).toBeVisible();
	await page.keyboard.press('Control+\\');
	await page.getByRole('treeitem', { selected: true }).click({ button: 'right' });
	await page.getByRole('menuitemradio', { name: 'Lined paper' }).click();
	await expect(page.locator('.page.lined')).toBeVisible();
});
