import { expect, test } from './app.ts';

const line = (x: number, y: number, dx: number, dy: number, n = 24): [number, number][] =>
	Array.from({ length: n }, (_, i) => [x + (dx * i) / (n - 1), y + (dy * i) / (n - 1)]);

test('pen ink appears, survives a reload, and can be undone', async ({ app }) => {
	await app.page.getByLabel('Pen 1').click();
	await app.pen(line(300, 300, 300, 80));
	expect(await app.inkIn(290, 290, 330, 110)).toBeGreaterThan(300);

	await app.saved();
	await app.open();
	await expect.poll(() => app.inkIn(290, 290, 330, 110)).toBeGreaterThan(300);

	await app.page.getByLabel('Pen 1').click();
	await app.pen(line(300, 500, 200, 0));
	expect(await app.inkIn(290, 480, 230, 40)).toBeGreaterThan(100);
	await app.page.keyboard.press('Control+z');
	await expect.poll(() => app.inkIn(290, 480, 230, 40)).toBe(0);
	expect(await app.inkIn(290, 290, 330, 110)).toBeGreaterThan(300);
	await app.page.keyboard.press('Control+y');
	await expect.poll(() => app.inkIn(290, 480, 230, 40)).toBeGreaterThan(100);
});

test('a pen writes at once while the text tool is in use, and a tap still types', async ({ app }) => {
	const { page } = app;
	await app.pen([[400, 300]]);
	await page.keyboard.type('typed');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('application').getByText('typed')).toBeVisible();
	await app.pen(line(300, 400, 200, 0));
	await expect.poll(() => app.inkIn(290, 380, 230, 40)).toBeGreaterThan(100);
	await expect(page.getByLabel('Pen 1')).toHaveAttribute('aria-pressed', 'true');
});

test('the eraser takes whole strokes, and one undo brings them back', async ({ app }) => {
	await app.page.keyboard.press('b');
	await app.pen(line(300, 300, 200, 0));
	await app.pen(line(300, 340, 200, 0));
	await app.pen(line(300, 500, 200, 0));
	await app.page.keyboard.press('e');
	await app.drag([[400, 280], [400, 360]]);
	await expect.poll(() => app.inkIn(290, 280, 230, 80)).toBe(0);
	expect(await app.inkIn(290, 480, 230, 40)).toBeGreaterThan(100);
	await app.page.keyboard.press('Control+z');
	await expect.poll(() => app.inkIn(290, 280, 230, 80)).toBeGreaterThan(200);
});

test('a lasso moves, resizes, recolors, and deletes ink', async ({ app }) => {
	await app.page.keyboard.press('b');
	await app.pen(line(300, 300, 100, 40));
	await app.page.keyboard.press('q');
	await app.drag([[280, 280], [430, 280], [430, 370], [280, 370], [280, 285]]);
	await expect(app.page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();

	await app.drag([[350, 320], [650, 520]]);
	await expect.poll(() => app.inkIn(290, 290, 120, 60)).toBe(0);
	await expect.poll(() => app.inkIn(590, 490, 120, 60)).toBeGreaterThan(100);

	const before = await app.inkIn(590, 490, 400, 200);
	const handle = (await app.page.locator('.handle').boundingBox())!;
	const from: [number, number] = [handle.x + 7, handle.y + 7];
	await app.drag([from, [from[0] + 110, from[1] + 50]]);
	await expect.poll(() => app.inkIn(590, 490, 400, 200)).toBeGreaterThan(before * 2);

	await app.page.getByLabel('Color Red').click();
	await app.page.keyboard.press('Delete');
	await expect.poll(() => app.inkIn(0, 100, 1280, 600)).toBe(0);
});

test('clicking anywhere starts typing, and an unused box leaves nothing behind', async ({ app }) => {
	await app.page.mouse.click(400, 300);
	await app.page.keyboard.type('Cells divide by mitosis.');
	await app.page.keyboard.press('Escape');
	await expect(app.page.locator('[data-object]')).toHaveText('Cells divide by mitosis.');

	await app.page.mouse.click(700, 500);
	await expect(app.page.locator('[data-object]')).toHaveCount(2);
	await app.page.mouse.click(900, 600);
	await app.page.keyboard.press('Escape');
	await expect(app.page.locator('[data-object]')).toHaveCount(1);

	// Opening the text again puts the caret where it was clicked.
	const box = (await app.page.locator('[data-object]').boundingBox())!;
	await app.page.mouse.click(box.x + box.width - 4, box.y + 14);
	await app.page.keyboard.type(' Twice.');
	await app.page.keyboard.press('Escape');
	await expect(app.page.locator('[data-object]')).toHaveText('Cells divide by mitosis. Twice.');
	await app.saved();
	const hits = await app.call<{ snippet: string }[]>('search', { query: 'mitos', limit: 5 });
	expect(hits).toHaveLength(1);
});

test('one drag marks words in a text that is not open yet', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(300, 300);
	await page.keyboard.type('Cells break glucose down');
	await page.keyboard.press('Escape');
	await expect(page.getByLabel('Text box')).toHaveCount(0);
	await page.keyboard.press('t');
	const text = page.locator('[data-object]');
	/** The place before this many letters. */
	const before = (letters: number) =>
		text.evaluate((box, letters) => {
			const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
			const range = document.createRange();
			range.setStart(walker.nextNode()!, letters);
			const { left, top, height } = range.getBoundingClientRect();
			return [left, top + height / 2] as [number, number];
		}, letters);
	await app.drag([await before(6), await before(11)]);
	await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('break');
	await page.keyboard.press('Control+b');
	await expect(text.locator('strong')).toHaveText('break');
	// What is typed next takes its place.
	await page.keyboard.type('take');
	await expect(text).toHaveText('Cells take glucose down');
});

test('markdown shortcuts format text', async ({ app }) => {
	await app.page.mouse.click(400, 300);
	await app.page.keyboard.type('## Stages\n- Prophase\nMetaphase');
	await app.page.keyboard.press('Escape');
	await expect(app.page.locator('[data-object] h2')).toHaveText('Stages');
	await expect(app.page.locator('[data-object] li')).toHaveText(['Prophase', 'Metaphase']);
});

test('ink stays sharp and in place after zooming and panning', async ({ app }) => {
	await app.page.keyboard.press('b');
	await app.pen(line(500, 400, 100, 0));
	const before = await app.inkIn(490, 380, 120, 40);
	await app.page.mouse.move(500, 400);
	await app.page.keyboard.down('Control');
	await app.page.mouse.wheel(0, -100);
	await app.page.keyboard.up('Control');
	await expect.poll(() => app.inkIn(490, 370, 300, 60)).toBeGreaterThan(before * 1.5);
	await app.page.keyboard.press('Control+1');
	await app.page.mouse.wheel(0, 200);
	await expect.poll(() => app.inkIn(0, 0, 1280, 700)).toBeGreaterThan(0);
	await app.page.keyboard.press('Home');
	await expect.poll(() => app.inkIn(490, 380, 120, 40)).toBeGreaterThan(before * 0.8);
});

test('copied objects paste as objects, each where there is room', async ({ app, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await app.page.keyboard.press('b');
	await app.pen(line(300, 300, 100, 40));
	const one = await app.inkIn(290, 290, 130, 60);
	await app.page.keyboard.press('Control+a');
	await app.page.keyboard.press('Control+c');
	for (let copies = 1; copies <= 3; copies++) {
		await app.page.keyboard.press('Control+v');
		await expect.poll(() => app.inkIn(0, 0, 1280, 800)).toBeGreaterThan(one * (copies + 0.9));
	}
	expect(await app.inkIn(290, 290, 130, 60)).toBe(one);
});

test('the pen test reports how fast ink is drawn', async ({ app }) => {
	await app.settings('Writing');
	await app.page.getByRole('button', { name: 'Test how fast your pen is' }).click();
	await app.page.getByLabel('Pen 1').click();
	for (let i = 0; i < 4; i++) await app.pen(line(500, 200 + i * 40, 400, 30, 40));
	await expect(app.page.getByText('Typical delay')).toBeVisible();
	// Writing goes on with the other way of drawing the tip.
	await app.page.getByLabel('Let the system draw the tip of the line').check();
	await app.pen(line(500, 400, 400, 30, 40));
	await expect.poll(() => app.inkIn(490, 380, 420, 70)).toBeGreaterThan(50);
});

test('undo goes on after typing, and an emptied text box comes back', async ({ app }) => {
	const { page } = app;
	const box = page.locator('[data-object]');
	await page.mouse.click(400, 300);
	await page.keyboard.type('Osmosis');
	await page.keyboard.press('Escape');
	await page.keyboard.press('b');
	await app.pen([[600, 500], [650, 510], [700, 500]]);
	await expect.poll(() => app.inkIn(590, 480, 120, 40)).toBeGreaterThan(50);
	await page.keyboard.press('Control+z');
	await expect.poll(() => app.inkIn(590, 480, 120, 40)).toBe(0);
	await expect(box).toHaveText('Osmosis');

	await page.keyboard.press('t');
	await page.mouse.click(420, 300);
	await page.keyboard.press('Control+a');
	await page.keyboard.press('Backspace');
	await page.keyboard.press('Escape');
	await expect(box).toHaveCount(0);
	await page.keyboard.press('Control+z');
	await expect(box).toHaveText('Osmosis');
});

test('a pen shows a small dot where a mouse shows a crosshair', async ({ app }) => {
	const { page } = app;
	const cursor = () => page.locator('.page').evaluate((el) => getComputedStyle(el).cursor);
	await page.getByLabel('Pen 1').click();
	await page.mouse.move(500, 400);
	await expect.poll(cursor).toBe('crosshair');
	await app.pen([[300, 300], [400, 320]]);
	await expect.poll(cursor).toMatch(/^url\(.*\) 4 4, crosshair$/);
	await page.mouse.move(500, 400);
	await expect.poll(cursor).toBe('crosshair');
});

test('pencil has the grain of paper in it, and looks the same after a reload', async ({ app }) => {
	const { page } = app;
	// Seeing its first pen makes the toolbar taller, which would move the page between the two looks.
	await app.pen([[700, 300], [705, 300]]);
	await app.saved();
	await app.open();
	await page.keyboard.press('n');
	await app.pen(line(300, 400, 300, 40));
	/** How many different strengths of color there are in the ink. */
	const look = () =>
		page.evaluate(() => {
			const canvas = document.querySelector<HTMLCanvasElement>('.page > canvas')!;
			const box = canvas.getBoundingClientRect();
			const { data } = canvas.getContext('2d')!.getImageData(290 - box.x, 390 - box.y, 320, 60);
			return [...data.filter((_, i) => i % 4 === 3)].join();
		});
	await expect.poll(() => app.inkIn(290, 390, 320, 60)).toBeGreaterThan(200);
	const before = await look();
	expect(new Set(before.split(',')).size).toBeGreaterThan(40);
	await app.saved();
	await app.open();
	// Compared outside expect, which would print every pixel.
	await expect.poll(async () => (await look()) === before).toBe(true);
});

test('a pen erases without a mark at its tip, and a mouse still shows the ring', async ({ app }) => {
	const { page } = app;
	const ring = page.locator('.eraser');
	await page.getByLabel('Pen 1').click();
	await app.pen([[300, 400], [400, 400], [500, 400]]);
	await app.pen([[300, 500], [400, 500], [500, 500]]);
	// Counts every ring that ever appears, also one that is gone before the stroke ends.
	await page.evaluate(() => {
		const seen = { rings: 0 };
		new MutationObserver(() => (seen.rings += document.querySelectorAll('.eraser').length)).observe(
			document.querySelector('.page')!, { childList: true, subtree: true }
		);
		Object.assign(globalThis, { seen });
	});
	const rings = () => page.evaluate(() => (globalThis as unknown as { seen: { rings: number } }).seen.rings);
	// The other end of the pen first, which the browser can't be told to press, then the Eraser tool.
	const flipped = (type: string, clientY: number, buttons: number) =>
		page.locator('.page').dispatchEvent(type, {
			bubbles: true, pointerId: 1, pointerType: 'pen', button: 5, buttons, clientX: 400, clientY
		});
	await flipped('pointerdown', 380, 32);
	await flipped('pointermove', 400, 32);
	expect(await page.locator('.page').evaluate((el) => getComputedStyle(el).cursor)).toBe('none');
	await flipped('pointermove', 420, 32);
	await flipped('pointerup', 420, 0);
	await expect.poll(() => app.inkIn(290, 390, 220, 20)).toBe(0);
	await page.getByRole('button', { name: 'Eraser', exact: true }).click();
	await app.pen([[400, 480], [400, 500], [400, 520]]);
	await expect.poll(() => app.inkIn(290, 490, 220, 20)).toBe(0);
	expect(await rings()).toBe(0);
	await page.mouse.move(600, 500);
	await expect(ring).toBeVisible();
});
