import { expect, test, type App } from './app.ts';
import { makePdf } from './files.ts';

const kind = (app: App, name: string) => app.page.getByRole('radio', { name });
const sheets = (app: App) => app.page.locator('.sheet');
const box = async (app: App, n = 0) => (await sheets(app).nth(n).boundingBox())!;

test('a new page can be an infinite canvas, one long page, or sheets', async ({ app }) => {
	const { page } = app;
	await expect(kind(app, 'Infinite canvas')).toBeChecked();
	await expect(sheets(app)).toHaveCount(0);

	await kind(app, 'Letter sheets').click();
	await expect(sheets(app).first()).toHaveText('1');
	const letter = await box(app);
	expect(letter.width).toBeCloseTo(816, 0);
	expect(letter.height).toBeCloseTo(1056, 0);
	expect(letter.x + letter.width / 2).toBeCloseTo((await app.view()).width / 2, 0);

	await kind(app, 'A4 sheets').click();
	await expect.poll(async () => (await box(app)).width).toBeCloseTo(794, 0);
	await kind(app, 'Endless page').click();
	await expect(sheets(app)).toHaveText('');

	// The choice steps aside once there is something on the page, and it is kept.
	await page.keyboard.press('b');
	await app.pen([[400, 400], [500, 420], [600, 400]]);
	await expect(kind(app, 'Endless page')).toHaveCount(0);
	await app.saved();
	await app.open();
	await expect(sheets(app)).toHaveCount(1);
	await expect.poll(() => app.inkIn(390, 380, 230, 60)).toBeGreaterThan(100);
});

test('sheets go on as long as someone scrolls down, and stay in the middle', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Letter sheets').click();
	const { x } = await box(app);
	await page.mouse.move(640, 500);
	for (let i = 0; i < 8; i++) await page.mouse.wheel(300, 1000);
	await expect(sheets(app).last()).toHaveText(/^[89]$/);
	expect((await box(app)).x).toBeCloseTo(x, 0);
	await page.keyboard.press('b');
	await app.pen([[400, 400], [600, 400]]);
	await expect.poll(() => app.inkIn(390, 380, 230, 40)).toBeGreaterThan(50);
	await page.keyboard.press('Home');
	await expect(sheets(app).first()).toHaveText('1');
	// Scrolling up ends at the top of the first sheet.
	const { y } = await box(app);
	await page.mouse.wheel(0, -900);
	await page.waitForTimeout(100);
	expect((await box(app)).y).toBeCloseTo(y, 0);
});

test('a window opens without moving the page, and what it covers can be moved out', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Letter sheets').click();
	const before = await box(app);
	for (const name of ['Ask Claude', 'Flashcards', 'Quizzes', 'Practice']) {
		await page.getByRole('button', { name, exact: true }).click();
		await expect(page.getByRole('complementary', { name })).toBeVisible();
		expect(await box(app), name).toEqual(before);
	}
	const edge = (await page.getByRole('complementary').boundingBox())!.x;
	expect(before.x + before.width).toBeGreaterThan(edge);
	await page.mouse.move(400, 500);
	await page.mouse.wheel(900, 0);
	await expect.poll(async () => (await box(app)).x).toBeLessThan(before.x);
	const aside = await box(app);
	expect(aside.x + aside.width).toBeLessThan(edge);
	await page.getByRole('button', { name: 'Practice', exact: true }).click();
	await expect.poll(() => box(app)).toEqual(before);
});

test('one long page scrolls down without end', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Endless page').click();
	await page.mouse.move(640, 500);
	for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 2000);
	await expect.poll(async () => (await box(app)).y).toBeLessThan((await app.view()).y);
	const { y, height } = await box(app);
	expect(y + height).toBeGreaterThan(800);
});

test('a press beside the paper moves the page and writes nothing', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Letter sheets').click();
	const before = await box(app);
	await page.keyboard.press('b');
	await app.drag([[100, 500], [100, 300]]);
	await expect.poll(async () => (await box(app)).y).toBeCloseTo(before.y - 200, 0);
	expect(await app.inkIn(0, 0, 1280, 800)).toBe(0);
	await page.keyboard.press('t');
	await page.mouse.click(100, 500);
	await expect(page.locator('[data-object]')).toHaveCount(0);
});

test('typed lines go on at the top of the next sheet', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Letter sheets').click();
	await page.mouse.click(320, 400);
	for (let i = 1; i <= 45; i++) {
		await page.keyboard.type(`Line ${i}`);
		if (i < 45) await page.keyboard.press('Enter');
	}
	/** How far each line reaches over the edges of the sheets. */
	const outside = () =>
		page.evaluate(() => {
			const papers = [...document.querySelectorAll('.sheet')].map((s) => s.getBoundingClientRect());
			return [...document.querySelectorAll('[data-object] p')]
				.map((p) => p.getBoundingClientRect())
				.filter((p) => p.bottom > 0 && p.top < innerHeight)
				.filter((p) => !papers.some((s) => p.top >= s.top && p.bottom <= s.bottom)).length;
		});
	await expect(page.locator('.sheet-break')).toHaveCount(1);
	await expect.poll(outside).toBe(0);
	await page.keyboard.press('Escape');
	await expect(page.locator('.ProseMirror')).toHaveCount(0);
	await expect(page.locator('.sheet-break')).toHaveCount(1);
	await expect.poll(outside).toBe(0);
	await expect(page.locator('[data-object] p')).toHaveCount(45);
	await app.saved();
	await app.open();
	await expect(page.locator('.sheet-break')).toHaveCount(1);
});

/** Pastes a table whose first row holds headings. */
const pasteTable = (app: App, rows: number, columns: number) =>
	app.page.evaluate(([rows, columns]) => {
		const text = (r: number, c: number) => (r ? `Row ${r} value ${c + 1}` : `Heading ${c + 1}`);
		const lines = Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => text(r, c)));
		const data = new DataTransfer();
		data.setData('text/plain', lines.map((l) => l.join('\t')).join('\n'));
		const html = lines.map((l, r) => `<tr>${l.map((t) => (r ? `<td>${t}</td>` : `<th>${t}</th>`)).join('')}</tr>`);
		data.setData('text/html', `<table>${html.join('')}</table>`);
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	}, [rows, columns] as const);

test('the rows of a long table go on at the top of the next sheet', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Letter sheets').click();
	await pasteTable(app, 45, 2);
	const rows = page.locator('.box tr:not(.sheet-break)');
	await expect(rows).toHaveCount(45);
	await page.mouse.move(640, 500);
	await page.mouse.wheel(0, 600);
	await expect(sheets(app)).toHaveCount(2);
	/** How many rows are on the first two sheets, and how many lie between them. */
	const placed = async () => {
		const [first, second] = [await box(app), await box(app, 1)];
		const at = await rows.evaluateAll((all) => all.map((r) => r.getBoundingClientRect().toJSON()));
		const on = (s: typeof first) => at.filter((r) => r.top > s.y && r.bottom < s.y + s.height).length;
		return [on(first), on(second), at.length - on(first) - on(second)];
	};
	const [above, below, between] = await placed();
	expect([above! > 15, below! > 10, between]).toEqual([true, true, 0]);
	// The same holds while someone types in it, and after Undo.
	await page.keyboard.press('Escape');
	await page.keyboard.press('t');
	await page.locator('.box td', { hasText: 'Row 20 value 1' }).click();
	await page.getByRole('button', { name: 'Add row' }).click();
	await expect.poll(placed).toEqual([above, below! + 1, 0]);
	await page.keyboard.press('Control+z');
	await expect.poll(placed).toEqual([above, below, 0]);
});

test('a table gets no wider than the paper', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Letter sheets').click();
	await page.keyboard.press('Shift+G');
	for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Add column' }).click();
	const widths = () => page.locator('.box').first().locator('tr:first-child > *').evaluateAll((cells) => cells.map((c) => (c as HTMLElement).offsetWidth));
	const all = await widths();
	expect(all).toHaveLength(8);
	expect(Math.max(...all) - Math.min(...all)).toBeLessThan(3);
	await page.keyboard.press('Escape');
	await pasteTable(app, 4, 8);
	await expect(page.locator('.box')).toHaveCount(2);
	const sheet = await box(app);
	for (const table of await page.locator('.box table').all()) {
		const { x, width } = (await table.boundingBox())!;
		expect(x + width).toBeLessThan(sheet.x + sheet.width - 40);
	}
});

test('a page changes its kind later without losing work beside the paper', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('b');
	await app.pen([[1100, 400], [1200, 400]]);
	await page.keyboard.press('Control+\\');
	await page.getByRole('treeitem', { selected: true }).click({ button: 'right' });
	await page.getByRole('menuitemradio', { name: 'A4 sheets' }).click();
	await expect(sheets(app).first()).toBeVisible();
	// The drawing lies to the right of the sheet, and the page can still be moved to it.
	await page.mouse.move(700, 500);
	await page.mouse.wheel(2000, 0);
	await expect.poll(() => app.inkIn(264, 0, 1016, 800)).toBeGreaterThan(50);
	await page.getByRole('treeitem', { selected: true }).click({ button: 'right' });
	await page.getByRole('menuitemradio', { name: 'Infinite canvas' }).click();
	await expect(sheets(app)).toHaveCount(0);
	expect(await app.inkIn(264, 0, 1016, 800)).toBeGreaterThan(50);
});

test('the kind of new pages is chosen in the settings', async ({ app }) => {
	const { page } = app;
	await app.settings('Pages');
	await page.getByRole('dialog').getByRole('radio', { name: 'Letter sheets' }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(sheets(app)).toHaveCount(0);
	await app.newPage('Essay');
	await expect(sheets(app).first()).toBeVisible();
});

test('each page of a PDF gets a sheet of its own', async ({ app }) => {
	const { page } = app;
	await kind(app, 'Letter sheets').click();
	await page.locator('input[type=file]').setInputFiles({
		name: 'Cells.pdf',
		mimeType: 'application/pdf',
		buffer: makePdf(3, (n) => `Page ${n}`)
	});
	await expect(page.locator('[data-object]').first()).toBeAttached();
	await page.keyboard.press('Control+0');
	await expect(page.locator('[data-object]')).toHaveCount(3);
	await expect
		.poll(async () => {
			const papers = await Promise.all((await sheets(app).all()).map((s) => s.boundingBox()));
			const pages = await Promise.all((await page.locator('[data-object]').all()).map((p) => p.boundingBox()));
			return pages.map((p) => papers.findIndex((s) => p!.y >= s!.y && p!.y + p!.height <= s!.y + s!.height));
		})
		.toEqual([0, 1, 2]);
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 780 } });
	test('a sheet fits the screen, and the choice stays large enough to press', async ({ app }) => {
		await kind(app, 'Letter sheets').click();
		const { x, width } = await box(app);
		expect(x).toBeGreaterThanOrEqual(0);
		expect(x + width).toBeLessThanOrEqual(390);
		await expect.poll(async () => (await kind(app, 'A4 sheets').boundingBox())!.width).toBeGreaterThan(44);
	});
});
