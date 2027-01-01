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
	// The word is marked where it is printed: an inch from the left and the top.
	const marked = page.locator('.found');
	await expect(marked).toHaveCount(1);
	const [sheet, word] = [
		(await page.getByLabel('PDF page 10', { exact: true }).boundingBox())!,
		(await marked.boundingBox())!
	];
	const inch = sheet.width / 8.5;
	expect(Math.abs(word.x - sheet.x - inch)).toBeLessThan(6);
	expect(word.y - sheet.y).toBeGreaterThan(inch * 0.9);
	expect(word.y + word.height - sheet.y).toBeLessThan(inch * 1.4);
	expect(word.width / word.height).toBeGreaterThan(3);

	await page.keyboard.press('Control+f');
	await page.getByRole('combobox').fill('absorb');
	await expect(page.locator('mark')).toHaveText('absorbs');
	await page.keyboard.press('Enter');
	await expect(page.getByText('Chlorophyll absorbs light')).toBeInViewport();
	// The marks stay until the page is used.
	await expect(marked).toHaveCount(1);
	await page.keyboard.press('v');
	await page.mouse.click(700, 600);
	await expect(marked).toHaveCount(0);
});

test('a result far down in long notes goes to the words, and the page stays in line', async ({ app }) => {
	const { page } = app;
	await app.newPage('Long notes');
	const title = (await page.getByLabel('Page title').boundingBox())!;
	await page.keyboard.press('t');
	await page.mouse.click(400, 300);
	const lines = Array.from({ length: 70 }, (_, i) => `Line ${i + 1}`);
	lines[5] = 'Carbon first comes up here';
	lines[54] = 'The Calvin cycle fixes carbon';
	for (const line of lines) {
		await page.keyboard.insertText(line);
		await page.keyboard.press('Enter');
	}
	await page.keyboard.press('Escape');
	await app.saved();
	await app.newPage('Another page');

	await page.keyboard.press('Control+f');
	await page.getByRole('combobox').fill('carbon calv');
	const result = page.getByRole('option').first();
	await expect(result.locator('mark')).toHaveText(['Calvin', 'carbon']);
	await expect(result).toContainText('Long notes');
	await page.keyboard.press('Enter');
	const line = page.getByText('The Calvin cycle fixes carbon');
	await expect(line).toBeInViewport({ ratio: 1 });
	// Everything that matches in this text is marked, each right where the word is.
	await expect(page.locator('.found')).toHaveCount(3);
	const off = await page.locator('.found').evaluateAll((marks) => {
		const text = (at: DOMRect) => {
			const { offsetNode, offset } = document.caretPositionFromPoint(at.x + at.width / 2, at.y + at.height / 2)!;
			return offsetNode.textContent!.slice(0, offset).match(/\w+$/)![0];
		};
		return marks.slice(1).map((mark) => text(mark.getBoundingClientRect()));
	});
	expect('Calvin'.startsWith(off[0]!) && 'carbon'.startsWith(off[1]!)).toBe(true);
	expect((await page.getByLabel('Page title').boundingBox())!.x).toBe(title.x);
	await page.keyboard.press('Escape');
	await expect(page.locator('.found')).toHaveCount(0);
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
