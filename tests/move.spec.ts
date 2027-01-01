import { expect, test, type App } from './app.ts';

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
