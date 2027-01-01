import { expect, test, type App } from './app.ts';
import { makePdf, PNG } from './files.ts';

const pick = (app: App, name: string, mimeType: string, buffer: Buffer) =>
	app.page.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });

/** Share of dark pixels in the picture of a PDF page. */
const painted = (app: App, page: number) =>
	app.page.getByLabel(`PDF page ${page}`, { exact: true }).locator('canvas').first().evaluate((c) => {
		const copy = document.createElement('canvas');
		copy.width = (c as HTMLCanvasElement).width;
		copy.height = (c as HTMLCanvasElement).height;
		const context = copy.getContext('2d')!;
		context.drawImage(c as HTMLCanvasElement, 0, 0);
		const { data } = context.getImageData(0, 0, copy.width, copy.height);
		let dark = 0;
		for (let i = 0; i < data.length; i += 4) if (data[i]! < 128) dark++;
		return dark / (data.length / 4);
	});

test('a PDF is placed, drawn, searchable, and can be written on', async ({ app }) => {
	await pick(app, 'Lecture.pdf', 'application/pdf', makePdf(3, (i) => `Mitochondria part ${i + 1}`));
	await expect(app.page.getByLabel('PDF page 1', { exact: true })).toBeVisible();
	await expect.poll(() => painted(app, 1)).toBeGreaterThan(0.03);

	await app.page.keyboard.press('b');
	await app.pen([[200, 300], [300, 320], [400, 300]]);
	expect(await app.inkIn(190, 280, 220, 60)).toBeGreaterThan(100);

	await expect
		.poll(async () => (await app.call<unknown[]>('search', { query: 'mitochondria', limit: 9 })).length)
		.toBe(3);
	await app.page.keyboard.press('Control+n');
	await expect(app.page.getByLabel('PDF page 1', { exact: true })).toHaveCount(0);
	await app.page.keyboard.press('Control+\\');
	await app.page.getByRole('treeitem', { name: 'Lecture' }).first().click();
	await expect(app.page.getByLabel('PDF page 1', { exact: true })).toBeVisible();
	await app.page.keyboard.press('Control+\\');
	await app.saved();
	await app.open();
	await expect.poll(() => painted(app, 1)).toBeGreaterThan(0.03);
	expect(await app.inkIn(190, 280, 220, 60)).toBeGreaterThan(100);
});

test('a PDF names the new page it is put on, and the keys are for the page then', async ({ app }) => {
	const { page } = app;
	const title = page.getByLabel('Page title');
	const pdf = makePdf(1, () => 'Cells');
	await page.keyboard.press('Control+n');
	await expect(title).toBeFocused();
	await pick(app, 'Unit_3_worksheet.pdf', 'application/pdf', pdf);
	await expect(title).toHaveValue('Unit 3 worksheet');
	await page.keyboard.press('b');
	await expect(page.getByLabel('Pen 1')).toHaveAttribute('aria-pressed', 'true');
	await expect(title).toHaveValue('Unit 3 worksheet');
	// A title that was typed stays, also while it is still being typed.
	await page.keyboard.press('Control+n');
	await expect(title).toBeFocused();
	await page.keyboard.type('Homework');
	await pick(app, 'Unit_3_worksheet.pdf', 'application/pdf', pdf);
	await expect(page.getByLabel('PDF page 1', { exact: true })).toBeVisible();
	await expect(title).toHaveValue('Homework');
});

test('a zoomed-in PDF is drawn again sharply where it is visible', async ({ app }) => {
	await pick(app, 'One.pdf', 'application/pdf', makePdf(1, () => 'Sharp'));
	await expect.poll(() => painted(app, 1)).toBeGreaterThan(0.03);
	await app.page.mouse.move(300, 300);
	await app.page.keyboard.down('Control');
	for (let i = 0; i < 6; i++) await app.page.mouse.wheel(0, -60);
	await app.page.keyboard.up('Control');
	const layers = app.page.getByLabel('PDF page 1', { exact: true }).locator('canvas');
	await expect(layers).toHaveCount(2);
	const [soft, sharp] = await layers.evaluateAll((all) =>
		all.map((c) => (c as HTMLCanvasElement).width / c.getBoundingClientRect().width)
	);
	expect(soft).toBeLessThan(0.9);
	expect(sharp).toBeCloseTo(1, 1);
});

test('images can be dropped, moved, and resized', async ({ app }) => {
	const data = await app.page.evaluateHandle((base64) => {
		const transfer = new DataTransfer();
		const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
		transfer.items.add(new File([bytes], 'red.png', { type: 'image/png' }));
		return transfer;
	}, PNG.toString('base64'));
	const main = app.page.getByRole('main');
	const at = { dataTransfer: data, clientX: 600, clientY: 400 };
	await main.dispatchEvent('dragover', at);
	await main.dispatchEvent('drop', at);
	const image = app.page.locator('[data-object] img');
	await expect(image).toBeVisible();
	const box = async () => {
		const { x, y, width, height } = (await image.boundingBox())!;
		return [x, y, width, height].map(Math.round);
	};
	await expect.poll(box).toEqual([400, 300, 400, 200]);
	await app.drag([[600, 400], [650, 430]]);
	await expect.poll(box).toEqual([450, 330, 400, 200]);
	const handle = (await app.page.getByTitle('Drag to resize').boundingBox())!;
	const [hx, hy] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
	await app.drag([[hx, hy], [hx + 200, hy + 100]]);
	await expect.poll(box).toEqual([450, 330, 600, 300]);
	await app.page.keyboard.press('Control+z');
	await app.page.keyboard.press('Control+z');
	await expect.poll(box).toEqual([400, 300, 400, 200]);
});

test('what is added without a place for it covers nothing, and comes into sight', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('t');
	await page.mouse.click(300, 300);
	await page.keyboard.type('The first law of thermodynamics');
	await page.keyboard.press('Escape');
	await pick(app, 'one.png', 'image/png', PNG);
	await expect(page.locator('[data-object] img')).toHaveCount(1);
	await pick(app, 'two.png', 'image/png', PNG);
	await expect(page.locator('[data-object] img')).toHaveCount(2);
	await page.evaluate(() => {
		const data = new DataTransfer();
		data.setData('text/plain', 'Energy is neither made nor lost. '.repeat(4));
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	});
	await expect(page.locator('[data-object]')).toHaveCount(4);
	const boxes = await page.locator('[data-object]').evaluateAll((all) =>
		all.map((e) => e.getBoundingClientRect()).map(({ left, top, bottom }) => ({ left, top, bottom }))
	);
	boxes.sort((a, b) => a.top - b.top);
	for (const [i, box] of boxes.entries()) {
		expect(box.left).toBeCloseTo(boxes[0]!.left, 0);
		if (i > 0) expect(box.top).toBeGreaterThan(boxes[i - 1]!.bottom + 20);
	}
	expect(boxes[3]!.bottom).toBeLessThan(800);

	// One step back takes the pasted text away, wherever it went.
	await page.keyboard.press('Control+z');
	await expect(page.locator('[data-object]')).toHaveCount(3);
});

test('files InkFlow cannot use are explained', async ({ app }) => {
	await pick(app, 'broken.pdf', 'application/pdf', Buffer.from('not a pdf'));
	await expect(app.page.getByRole('alert')).toContainText('broken.pdf is damaged or isn’t a PDF');
	await pick(app, 'song.mp3', 'audio/mpeg', Buffer.from('x'));
	await expect(app.page.getByRole('alert').last()).toContainText('can\'t import song.mp3');
});

test('a 300-page PDF opens on the right page and keeps only nearby pages in memory', async ({ app }) => {
	await pick(app, 'Textbook.pdf', 'application/pdf', makePdf(300, (i) => `Chapter ${i + 1}`));
	await expect(app.page.getByLabel('PDF page 1', { exact: true })).toBeVisible();
	await app.page.mouse.move(500, 400);
	await app.page.mouse.wheel(0, 1076 * 249);
	await expect.poll(() => painted(app, 250)).toBeGreaterThan(0.03);
	expect(await app.page.getByLabel(/^PDF page/).count()).toBeLessThan(5);
});
