import { expect, test, type App } from './app.ts';
import { makePdf } from './files.ts';

/** Types this many short lines into a new text that was begun with the pen. */
async function typeLines(app: App, count: number): Promise<void> {
	await app.newPage('Long notes');
	await app.page.keyboard.press('t');
	await app.pen([[400, 300]]);
	for (let i = 1; i <= count; i++) {
		await app.page.keyboard.type(`Line ${i}`);
		if (i < count) await app.page.keyboard.press('Enter');
	}
}

test('the page follows the caret, and the bar of a long text stands beside it', async ({ app }) => {
	const { page } = app;
	await typeLines(app, 50);
	const box = page.getByLabel('Text box');
	const bar = page.getByRole('toolbar', { name: 'Text' });
	const line = (n: number) => box.getByText(`Line ${n}`, { exact: true });
	const view = await app.view();
	/** Whether a line can be seen in full, with nothing on top of it. */
	const clear = async (n: number) => {
		const [l, b] = [(await line(n).boundingBox())!, (await bar.boundingBox())!];
		const inView = l.y >= view.y && l.y + l.height <= view.y + view.height;
		const under = l.x < b.x + b.width && b.x < l.x + 60 && l.y < b.y + b.height && b.y < l.y + l.height;
		return inView && !under;
	};
	await expect.poll(() => clear(50)).toBe(true);
	const text = (await box.boundingBox())!;
	expect(text.height).toBeGreaterThan(view.height);
	expect((await bar.boundingBox())!.x).toBeGreaterThanOrEqual(text.x + text.width);

	for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowUp');
	await expect.poll(() => clear(20)).toBe(true);
	await page.keyboard.press('Control+Home');
	await expect.poll(() => clear(1)).toBe(true);
	// Marking more than fits follows the end that moves.
	for (let i = 0; i < 45; i++) await page.keyboard.press('Shift+ArrowDown');
	await expect.poll(() => clear(46)).toBe(true);
	// Marking everything leaves the page where it is.
	const before = (await line(46).boundingBox())!.y;
	await page.keyboard.press('Control+a');
	await page.waitForTimeout(100);
	expect((await line(46).boundingBox())!.y).toBe(before);
});

test('keys move over the page and stop at its ends', async ({ app }) => {
	const { page } = app;
	await typeLines(app, 50);
	await page.keyboard.press('Escape');
	await page.keyboard.press('v');
	const title = page.getByLabel('Page title');
	const last = page.locator('.box').getByText('Line 50', { exact: true });
	const view = await app.view();
	await page.keyboard.press('Home');
	const top = (await title.boundingBox())!.y;
	const at = async () => top - (await title.boundingBox())!.y;
	expect(await at()).toBe(0);

	await page.keyboard.press('ArrowDown');
	expect(await at()).toBe(80);
	await page.keyboard.press('PageDown');
	// The last lines that were in sight are still there, at the top.
	expect(await at()).toBeGreaterThan(80 + view.height * 0.8);
	expect(await at()).toBeLessThan(80 + view.height);
	await page.keyboard.press('PageUp');
	await page.keyboard.press('PageUp');
	expect(await at()).toBe(0);
	await page.keyboard.press('End');
	await expect(last).toBeInViewport({ ratio: 1 });
	for (let i = 0; i < 9; i++) await page.keyboard.press('PageDown');
	await expect(last).toBeInViewport({ ratio: 1 });
	await page.keyboard.press('Home');
	expect(await at()).toBe(0);

	// What is selected is moved by the arrows instead of the page.
	await page.keyboard.press('Control+a');
	const first = page.locator('.box').getByText('Line 1', { exact: true });
	const from = (await first.boundingBox())!.y;
	await page.keyboard.press('ArrowDown');
	expect(await at()).toBe(0);
	await expect.poll(async () => (await first.boundingBox())!.y).toBe(from + 1);
});

test.describe('with a finger', () => {
	test.use({ hasTouch: true });

	test('a flick keeps the page going, and a tap stops it', async ({ app }) => {
		const { page } = app;
		await typeLines(app, 90);
		await page.keyboard.press('Escape');
		await page.keyboard.press('v');
		await page.keyboard.press('Home');
		const cdp = await page.context().newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [x: number, y: number][]) =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
		const corner = () => page.locator('.world').evaluate((world) => {
			const { x, y } = world.getBoundingClientRect();
			return { x, y };
		});
		/** Moves a finger up by this much, a little slanted, as a thumb does. */
		const swipe = async (length: number) => {
			await touch('touchStart', [600, 700]);
			for (let i = 1; i <= 8; i++) await touch('touchMove', [600 + i, 700 - (i * length) / 8]);
		};
		const start = await corner();
		await swipe(300);
		await touch('touchEnd');
		// It goes on further than the finger did, slows down, and does not drift to the side.
		await expect.poll(async () => start.y - (await corner()).y).toBeGreaterThan(360);
		await touch('touchStart', [300, 300]);
		const caught = await corner();
		await touch('touchEnd');
		expect(caught.x).toBe(start.x);
		await page.waitForTimeout(150);
		expect(await corner()).toEqual(caught);
		// The tap that stopped the page did not also select the text below it.
		await expect(page.getByRole('toolbar', { name: 'Selection' })).toHaveCount(0);

		// A finger that rests before it leaves puts the page down there.
		await swipe(200);
		await page.waitForTimeout(150);
		const held = await corner();
		await touch('touchEnd');
		await page.waitForTimeout(150);
		expect(await corner()).toEqual(held);
		expect(caught.y - held.y).toBeGreaterThan(150);
		expect(caught.y - held.y).toBeLessThanOrEqual(200);
	});
});

test('the pen pulls a long file along by its scrollbar', async ({ app }) => {
	const { page } = app;
	await app.newPage('Textbook');
	const thumb = page.locator('.page .scrollbar');
	await expect(thumb).toHaveCount(0);
	const buffer = makePdf(40, (i) => `Chapter ${i + 1}`);
	await page.locator('input[type=file]').setInputFiles({ name: 'Textbook.pdf', mimeType: 'application/pdf', buffer });
	await expect(page.getByLabel('PDF page 1', { exact: true })).toBeVisible();
	// It shows when the pen comes near, and goes again.
	const view = await app.view();
	await page.mouse.move(view.x + 300, view.y + 300);
	await expect(thumb).toHaveCSS('opacity', '0');
	await page.mouse.move(view.x + view.width - 10, view.y + 300);
	await expect(thumb).toHaveCSS('opacity', '1');
	const { x, y, width, height } = (await thumb.boundingBox())!;
	const grip = { x: x + width - 6, y: y + height / 2 };
	await page.mouse.move(grip.x, grip.y);
	await page.mouse.down();
	await page.mouse.move(grip.x - 80, view.y + view.height / 2, { steps: 6 });
	await expect(thumb).toHaveText(/^(19|20|21|22) of 40$/);
	await page.mouse.move(grip.x, view.y + view.height + 50, { steps: 6 });
	await expect(thumb).toHaveText('40 of 40');
	await page.mouse.up();
	await expect(page.getByLabel('PDF page 40', { exact: true })).toBeInViewport();
	await expect(thumb).toHaveText('');
	// It was not taken for a press on the page.
	await expect(page.getByLabel('Text box')).toHaveCount(0);
});
