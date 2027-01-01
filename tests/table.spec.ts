import { expect, test, type App } from './app.ts';

const texts = (app: App) => app.page.locator('.box td, .box th').allInnerTexts();
const widths = async (app: App) => {
	const cells = app.page.locator('.box tr:first-child > *');
	return (await cells.evaluateAll((list) => list.map((c) => (c as HTMLElement).offsetWidth))).map((w) => Math.round(w / 2) * 2);
};

test('a table is filled with Tab, which adds a row at the end', async ({ app }) => {
	const { page } = app;
	await page.getByRole('button', { name: 'Add a table' }).click();
	await page.getByRole('button', { name: '2 by 2' }).click();
	const words = ['Stage', 'ATP', 'Glycolysis', '2', 'Krebs', '2'];
	for (const word of words) {
		await page.keyboard.type(word);
		await page.keyboard.press('Tab');
	}
	await expect(page.locator('.box tr')).toHaveCount(4);
	await page.getByRole('button', { name: 'Delete row' }).click();
	await page.keyboard.press('Escape');
	await expect(page.locator('.box tr')).toHaveCount(3);
	await expect(page.getByRole('toolbar', { name: 'Table' })).toHaveCount(0);
	expect(await texts(app)).toEqual(words);

	await app.saved();
	await page.reload();
	await expect(page.locator('.box td')).toHaveCount(4);
	expect(await texts(app)).toEqual(words);
	// A click in a cell puts the caret there.
	await page.locator('.box td').nth(2).click();
	await page.keyboard.type('!');
	await page.keyboard.press('Escape');
	await expect(page.locator('.box td').nth(2)).toHaveText(/!/);
});

test('columns are dragged wider at any zoom, and the corner scales the whole table', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Shift+G');
	await expect(page.getByRole('toolbar', { name: 'Table' })).toBeVisible();
	await expect.poll(() => widths(app)).toEqual([140, 140, 140]);
	await page.keyboard.press('Control+=');
	const cell = (await page.locator('.box th').first().boundingBox())!;
	const line = cell.x + cell.width;
	await app.drag([[line, cell.y + 10], [line + 50, cell.y + 10]]);
	await expect.poll(() => widths(app)).toEqual([180, 140, 140]);
	await page.getByRole('button', { name: 'Add column' }).click();
	await expect.poll(() => widths(app)).toEqual([180, 140, 140, 140]);
	await page.keyboard.press('Control+z');
	await expect.poll(() => widths(app)).toEqual([180, 140, 140]);
	await page.keyboard.press('Escape');
	await expect.poll(() => widths(app)).toEqual([180, 140, 140]);

	await page.keyboard.press('Control+1');
	await page.keyboard.press('v');
	await page.locator('.box').click();
	const handle = (await page.locator('.frame .handle').boundingBox())!;
	const frame = (await page.locator('.frame').boundingBox())!;
	const from = [handle.x + 7, handle.y + 7] as const;
	await app.drag([[...from], [from[0] + frame.width / 2, from[1]]]);
	await expect.poll(() => widths(app)).toEqual([270, 210, 210]);
	await page.keyboard.press('Control+z');
	await expect.poll(() => widths(app)).toEqual([180, 140, 140]);
});

test('an empty table stays, and taking its last row or column takes it away', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Shift+G');
	await page.keyboard.press('Escape');
	await expect(page.locator('.box td')).toHaveCount(6);
	await page.locator('.box td').first().click();
	for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Delete column' }).click();
	await expect(page.locator('.box table')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(page.locator('.box')).toHaveCount(0);
});

test('cells copied from a spreadsheet paste as a table', async ({ app }) => {
	const { page } = app;
	await page.evaluate(() => {
		const data = new DataTransfer();
		data.setData('text/plain', 'a\tb\nc\td');
		data.setData('text/html', '<table><tr><td>a<img src=x onerror="document.title=1"></td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>');
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	});
	await expect(page.locator('.box td')).toHaveCount(4);
	expect(await texts(app)).toEqual(['a', 'b', 'c', 'd']);
	await expect(page).not.toHaveTitle('1');
});

test('math works in a cell', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Shift+G');
	await page.keyboard.type('$x^2$');
	await page.keyboard.press('Tab');
	await page.keyboard.type('Area');
	await page.keyboard.press('Escape');
	await expect(page.locator('.box th').first().locator('.katex')).toBeVisible();
	await expect(page.locator('.box th').nth(1)).toHaveText('Area');
});

test('a new table never lands on what is already there', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Shift+G');
	await page.keyboard.type('First');
	for (let i = 0; i < 9; i++) await page.keyboard.press('Enter');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Shift+G');
	await expect(page.locator('.box')).toHaveCount(2);
	const [a, b] = await page.locator('.box').evaluateAll((boxes) => boxes.map((e) => e.getBoundingClientRect().toJSON()));
	expect(b.top).toBeGreaterThan(a.bottom);
	expect(b.bottom).toBeLessThan(700);
});

test('a new table starts at the margin below the title, and its bar hides nothing', async ({ app }) => {
	const { page } = app;
	const bar = page.getByRole('toolbar', { name: 'Table' });
	await page.getByRole('radio', { name: 'Letter sheets' }).click();
	await page.getByRole('button', { name: 'Add a table' }).click();
	await page.getByRole('button', { name: '2 by 6' }).click();
	const first = (await page.locator('.box').boundingBox())!;
	const title = (await page.locator('.heading').boundingBox())!;
	expect(first.x).toBeCloseTo(title.x, 0);
	expect((await bar.boundingBox())!.y).toBeGreaterThan(title.y + title.height);
	// Six columns of the usual width would reach past the edge of the sheet.
	const sheet = (await page.locator('.sheet').first().boundingBox())!;
	expect(first.x + first.width).toBeLessThan(sheet.x + sheet.width);

	await page.keyboard.press('Escape');
	await page.keyboard.press('Shift+G');
	await expect(page.locator('.box')).toHaveCount(2);
	const second = (await page.locator('.box').nth(1).boundingBox())!;
	expect(second.x).toBeCloseTo(first.x, 0);
	expect((await bar.boundingBox())!.y).toBeGreaterThan(first.y + first.height);
});

test('a table goes where the caret is, and below what is typed there', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('t');
	await page.mouse.click(520, 400);
	await page.getByRole('button', { name: 'Add a table' }).click();
	await page.getByRole('button', { name: '2 by 2' }).click();
	await page.keyboard.type('Here');
	await expect(page.locator('.box th').first()).toHaveText('Here');
	await expect(page.locator('.box')).toHaveCount(1);
	const { x, y } = (await page.locator('.box').boundingBox())!;
	expect(Math.hypot(x - 520, y - 388)).toBeLessThan(8);

	await page.keyboard.press('Escape');
	await page.mouse.click(600, 600);
	await page.keyboard.type('And then');
	const words = (await page.locator('.box', { hasText: 'And then' }).boundingBox())!;
	await page.getByRole('button', { name: 'Add a table' }).click();
	await page.getByRole('button', { name: '2 by 2' }).click();
	await expect(page.locator('.box table')).toHaveCount(2);
	const table = (await page.locator('.box', { has: page.locator('table') }).nth(1).boundingBox())!;
	expect(table.x).toBeCloseTo(words.x, 0);
	expect(table.y).toBeGreaterThan(words.y + words.height);
});

test('a new table clears text that was typed a moment before', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Shift+G');
	await page.keyboard.type('First');
	// All in one go, before the page is drawn again.
	await page.evaluate(() => {
		const press = (key: string, shiftKey = false) =>
			(document.activeElement ?? document.body).dispatchEvent(
				new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
			);
		for (let i = 0; i < 9; i++) press('Enter');
		press('Escape');
		(document.activeElement as HTMLElement).blur();
		press('G', true);
	});
	await expect(page.locator('.box')).toHaveCount(2);
	const [a, b] = await page.locator('.box').evaluateAll((boxes) => boxes.map((e) => e.getBoundingClientRect().toJSON()));
	expect(b.top).toBeGreaterThan(a.bottom);
});
