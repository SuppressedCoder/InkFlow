import { expect, test } from './app.ts';

test('clicks make corners and drags make curves, which can be changed later', async ({ app }) => {
	const { page } = app;
	const anchors = page.locator('[data-anchor]');
	const handles = page.locator('[data-handle]');
	await page.keyboard.press('p');
	await expect(page.getByRole('button', { name: 'Pen tool' })).toHaveAttribute('aria-pressed', 'true');
	await page.mouse.click(400, 500);
	await page.mouse.click(600, 500);
	await expect(handles).toHaveCount(0);
	// The line arrives from below and leaves upward.
	await app.drag([[800, 400], [800, 300]]);
	await expect(handles).toHaveCount(2);
	await page.keyboard.press('Control+z');
	await expect(anchors).toHaveCount(2);
	await page.keyboard.press('Control+Shift+z');
	await expect(anchors).toHaveCount(3);
	await page.keyboard.press('Enter');
	await expect(anchors).toHaveCount(0);
	await expect.poll(() => app.inkIn(490, 490, 20, 20)).toBeGreaterThan(20);
	// The straight side stays straight, and the other bends to the right of a straight line.
	expect(await app.inkIn(690, 440, 20, 20)).toBe(0);
	expect(await app.inkIn(720, 460, 60, 60)).toBeGreaterThan(20);

	await app.saved();
	await page.reload();
	await expect(page.getByLabel('Page title')).toBeVisible();
	await expect.poll(() => app.inkIn(490, 490, 20, 20)).toBeGreaterThan(20);
	await page.keyboard.press('v');
	await page.mouse.dblclick(500, 500);
	await expect(anchors).toHaveCount(3);
	// A click on the line adds a point there, and dragging moves only that.
	await app.drag([[500, 500], [500, 600]]);
	await expect(anchors).toHaveCount(4);
	await page.getByRole('button', { name: 'Make smooth' }).click();
	await expect(handles).toHaveCount(2);
	await page.getByRole('button', { name: 'Done' }).click();
	await expect.poll(() => app.inkIn(490, 590, 20, 20)).toBeGreaterThan(20);
	expect(await app.inkIn(490, 490, 20, 20)).toBe(0);
	await page.keyboard.press('Control+z');
	await expect.poll(() => app.inkIn(490, 490, 20, 20)).toBeGreaterThan(20);
});

test('the first point closes the shape, and handles can be pulled one at a time', async ({ app }) => {
	const { page } = app;
	const anchors = page.locator('[data-anchor]');
	await page.keyboard.press('p');
	for (const at of [[400, 300], [600, 300], [600, 500], [400, 300]] as const) await page.mouse.click(at[0], at[1]);
	await expect(anchors).toHaveCount(0);
	for (const [x, y] of [[500, 300], [600, 400], [500, 400]] as const) {
		await expect.poll(() => app.inkIn(x - 10, y - 10, 20, 20)).toBeGreaterThan(20);
	}
	// Ctrl+click opens a finished path. Alt pulls handles out of a corner, then breaks them.
	await page.mouse.move(600, 400);
	await page.keyboard.down('Control');
	await page.mouse.down();
	await page.mouse.up();
	await page.keyboard.up('Control');
	await expect(anchors).toHaveCount(3);
	await page.keyboard.down('Alt');
	await app.drag([[600, 300], [700, 300]]);
	await app.drag([[700, 300], [700, 200]]);
	await page.keyboard.up('Alt');
	const place = (side: string) =>
		page.locator(`[data-handle="${side}"]`).evaluate((c) => [c.getAttribute('cx'), c.getAttribute('cy')].map(Number));
	const box = (await page.getByRole('application').boundingBox())!;
	const [outX, outY] = await place('out');
	expect(outX! + box.x).toBeCloseTo(700, 0);
	expect(outY! + box.y).toBeCloseTo(200, 0);
	// Going back to a corner takes both handles away.
	await expect(page.getByRole('button', { name: 'Make smooth' })).toBeVisible();
	// A click beside the path ends the change.
	await page.mouse.click(900, 600);
	await expect(anchors).toHaveCount(0);
	expect(await app.inkIn(880, 580, 40, 40)).toBe(0);
});

test('an automatic curve goes on as a path with handles', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Shift+Backquote');
	for (const at of [[400, 500], [500, 400], [600, 500]] as const) await page.mouse.click(at[0], at[1]);
	await page.getByRole('button', { name: 'Pen', exact: true }).click();
	await expect(page.locator('[data-knot]')).toHaveCount(0);
	await expect(page.locator('[data-anchor]')).toHaveCount(3);
	// The points placed before can still be taken back.
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(page.locator('[data-anchor]')).toHaveCount(2);
	await page.getByRole('button', { name: 'Redo', exact: true }).click();
	await expect(page.locator('[data-anchor]')).toHaveCount(3);
	await page.mouse.click(700, 400);
	await page.mouse.click(700, 400);
	await expect(page.locator('[data-anchor]')).toHaveCount(0);
	await expect.poll(() => app.inkIn(490, 390, 20, 20)).toBeGreaterThan(20);
	// From one end the path can go on.
	await page.keyboard.press('v');
	await page.mouse.click(500, 400);
	await page.getByRole('button', { name: 'Points' }).click();
	await page.mouse.click(400, 500);
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.mouse.click(400, 600);
	await page.keyboard.press('v');
	await expect.poll(() => app.inkIn(390, 540, 20, 20)).toBeGreaterThan(20);
	await expect(page.locator('[data-anchor]')).toHaveCount(0);
});

test.describe('with fingers', () => {
	test.use({ hasTouch: true });
	test('taps place points of a path', async ({ app }) => {
		const { page } = app;
		await page.keyboard.press('p');
		for (const at of [[400, 400], [500, 300], [600, 400], [605, 405]] as const) await page.touchscreen.tap(at[0], at[1]);
		await expect(page.locator('[data-anchor]')).toHaveCount(0);
		await expect.poll(() => app.inkIn(440, 340, 20, 20)).toBeGreaterThan(20);
	});
});
