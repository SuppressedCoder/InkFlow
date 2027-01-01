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

test('the page moves along when something is held at the edge of the window', async ({ app }) => {
	const { page } = app;
	await typeLines(app, 12);
	await page.keyboard.press('Escape');
	await page.keyboard.press('v');
	const text = page.locator('[data-object]');
	const topOf = async (what = page.getByLabel('Page title')) => (await what.boundingBox())!.y;
	const view = await app.view();
	const edge = view.y + view.height - 6;
	const [home, start] = [await topOf(), await topOf(text)];

	await page.mouse.move(410, 320);
	await page.mouse.down();
	await page.mouse.move(600, edge, { steps: 5 });
	await expect.poll(() => topOf()).toBeLessThan(home - 400);
	// It is carried along, right under the pointer, and the page stops away from the edge.
	expect(await topOf(text)).toBeCloseTo(start + edge - 320, 0);
	await page.mouse.move(600, 400, { steps: 5 });
	const there = await topOf();
	await page.waitForTimeout(300);
	expect(await topOf()).toBe(there);
	// A wheel can move the page meanwhile.
	await page.mouse.wheel(0, 120);
	await expect.poll(() => topOf()).toBe(there - 120);
	expect(await topOf(text)).toBeCloseTo(start + 400 - 320, 0);
	await page.mouse.up();
	await expect.poll(() => topOf(text)).toBeCloseTo(start + 400 - 320, 0);
	// Undo puts it back far above, and shows it there.
	await page.keyboard.press('Control+z');
	await expect.poll(() => topOf()).toBeGreaterThan(home - 50);
	await expect.poll(async () => (await topOf(text)) - (await topOf())).toBeCloseTo(start - home, 0);
	await page.keyboard.press('Control+y');
	await expect.poll(() => topOf()).toBeLessThan(home - 400);

	// From up here, a box reaches down to it.
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+Home');
	await expect.poll(() => topOf()).toBe(home);
	await page.mouse.move(300, 300);
	await page.mouse.down();
	await page.mouse.move(900, edge, { steps: 5 });
	await expect.poll(() => topOf()).toBeLessThan(there);
	await page.mouse.up();
	await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();

	// What is picked up close to the edge and pulled away from it leaves the page where it is.
	await page.keyboard.press('Control+Home');
	await expect.poll(() => topOf()).toBe(home);
	await page.mouse.move(400, edge);
	await page.mouse.down();
	await page.mouse.move(600, edge - 10, { steps: 5 });
	await page.waitForTimeout(400);
	expect(await topOf()).toBe(home);
	await page.mouse.up();
});

test('marking text goes on past the edge of the window', async ({ app }) => {
	const { page } = app;
	await typeLines(app, 50);
	await page.keyboard.press('Control+Home');
	const line = (n: number) => page.locator('[data-object]').getByText(`Line ${n}`, { exact: true });
	const marked = () => page.evaluate(() => getSelection()!.toString().split('\n').filter(Boolean));
	const view = await app.view();
	const from = (await line(3).boundingBox())!;
	await page.mouse.move(from.x + 1, from.y + 12);
	await page.mouse.down();
	await page.mouse.move(from.x + 30, view.y + view.height - 5, { steps: 5 });
	await expect.poll(async () => (await marked()).at(-1), { timeout: 10_000 }).toMatch('Line 50');
	expect((await marked())[0]).toBe('Line 3');
	// It stops where the text ends, in sight.
	const end = async () => (await line(50).boundingBox())!.y;
	await expect.poll(async () => (await end()) < view.y + view.height - 24).toBe(true);
	await page.waitForTimeout(200);
	expect(await end()).toBeGreaterThan(view.y + view.height / 2);
	await page.mouse.up();
	const there = await end();
	await page.waitForTimeout(200);
	expect(await end()).toBe(there);
});

test('Undo and Redo show what they change when it is out of sight', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('b');
	await app.pen([[300, 400], [400, 420], [500, 400]]);
	const top = async () => (await page.getByLabel('Page title').boundingBox())!.y;
	const ink = () => app.inkIn(290, 300, 230, 130);
	const home = await top();
	await expect.poll(ink).toBeGreaterThan(100);
	await page.mouse.move(600, 500);
	for (const key of ['Control+z', 'Control+y']) {
		await page.mouse.wheel(0, 3000);
		await expect.poll(top).toBe(home - 3000);
		await page.keyboard.press(key);
		await expect.poll(top).toBe(home);
		await expect.poll(async () => (await ink()) > 100).toBe(key === 'Control+y');
	}
	// The page stays still for what can be seen already.
	await page.mouse.wheel(0, 60);
	await expect.poll(top).toBe(home - 60);
	await page.keyboard.press('Control+z');
	await expect.poll(ink).toBe(0);
	expect(await top()).toBe(home - 60);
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
