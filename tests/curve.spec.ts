import { contrast, expect, test } from './app.ts';

test('clicked points make a curve that can be changed later', async ({ app }) => {
	const { page } = app;
	const knots = page.locator('[data-knot]');
	await page.keyboard.press('Shift+Backquote');
	await page.mouse.click(400, 500);
	await page.mouse.click(600, 300);
	await page.mouse.click(700, 140);
	await page.keyboard.press('Control+z');
	await expect(knots).toHaveCount(2);
	expect(await contrast(page.getByRole('button', { name: 'Done' }))).toBeGreaterThan(4.5);
	// Pressing and dragging puts the point where the drag ends.
	await app.drag([[790, 450], [800, 500]]);
	await expect(knots).toHaveCount(3);
	// A second click on the last point ends the curve, so a double click does too.
	await page.mouse.click(800, 500);
	await expect(knots).toHaveCount(0);
	await expect.poll(() => app.inkIn(590, 290, 20, 20)).toBeGreaterThan(20);
	expect(await app.inkIn(480, 280, 20, 30)).toBe(0);

	await app.saved();
	await page.reload();
	await expect(page.getByLabel('Page title')).toBeVisible();
	await expect.poll(() => app.inkIn(590, 290, 20, 20)).toBeGreaterThan(20);
	await page.keyboard.press('v');
	await app.drag([[600, 300], [600, 350]]);
	await page.keyboard.press('Shift+Backquote');
	await page.mouse.click(600, 350);
	await expect(knots).toHaveCount(3);
	await app.drag([[600, 350], [600, 250]]);
	await page.keyboard.press('Enter');
	await expect.poll(() => app.inkIn(590, 240, 20, 20)).toBeGreaterThan(20);
	expect(await app.inkIn(590, 340, 20, 20)).toBe(0);
	await page.keyboard.press('Control+z');
	await expect.poll(() => app.inkIn(590, 340, 20, 20)).toBeGreaterThan(20);
});

test('a click on the first point closes the shape, and another tool finishes a curve', async ({ app }) => {
	const { page } = app;
	const knots = page.locator('[data-knot]');
	await page.keyboard.press('Shift+Backquote');
	for (const at of [[500, 300], [650, 450], [500, 600], [350, 450], [500, 300]] as const) await page.mouse.click(at[0], at[1]);
	await expect(knots).toHaveCount(0);
	// The circle passes between the points on all four sides.
	for (const [x, y] of [[606, 344], [606, 556], [394, 556], [394, 344]] as const) {
		await expect.poll(() => app.inkIn(x - 15, y - 15, 30, 30)).toBeGreaterThan(20);
	}
	await page.mouse.click(900, 300);
	await page.mouse.click(1000, 300);
	await page.keyboard.press('v');
	await expect(knots).toHaveCount(0);
	await expect.poll(() => app.inkIn(940, 290, 20, 20)).toBeGreaterThan(20);
	// One point is not a curve.
	await page.keyboard.press('Shift+Backquote');
	await page.mouse.click(900, 500);
	await page.keyboard.press('Escape');
	expect(await app.inkIn(880, 480, 40, 40)).toBe(0);
});

test('Undo takes back what was done to an open curve, not what was written before it', async ({ app }) => {
	const { page } = app;
	const knots = page.locator('[data-knot]');
	const undo = page.getByRole('button', { name: 'Undo', exact: true });
	const redo = page.getByRole('button', { name: 'Redo', exact: true });
	await page.keyboard.press('b');
	await app.drag([[400, 650], [700, 650]]);
	await page.keyboard.press('Shift+Backquote');
	for (const at of [[400, 500], [600, 300], [800, 500]] as const) await page.mouse.click(at[0], at[1]);
	// A drag is one step, and goes back to where the point was.
	await app.drag([[600, 300], [600, 260], [600, 200]]);
	await undo.click();
	await expect(knots).toHaveCount(3);
	await page.mouse.move(600, 300);
	await undo.click();
	await expect(knots).toHaveCount(2);
	await redo.click();
	await expect(knots).toHaveCount(3);
	await page.getByRole('button', { name: 'Done' }).click();
	await expect.poll(() => app.inkIn(590, 290, 20, 20)).toBeGreaterThan(20);
	expect(await app.inkIn(590, 190, 20, 20)).toBe(0);
	// A finished curve that was opened again goes back to how it was, and then closes.
	await page.mouse.click(600, 300);
	await app.drag([[600, 300], [600, 200]]);
	await undo.click();
	await expect(knots).toHaveCount(3);
	await undo.click();
	await expect(knots).toHaveCount(0);
	await expect.poll(() => app.inkIn(590, 290, 20, 20)).toBeGreaterThan(20);
	expect(await app.inkIn(500, 640, 100, 20)).toBeGreaterThan(20);
});

test.describe('with fingers', () => {
	test.use({ hasTouch: true });
	test('taps place points and the last one again finishes', async ({ app }) => {
		const { page } = app;
		await page.keyboard.press('Shift+Backquote');
		for (const at of [[400, 400], [500, 300], [600, 400], [605, 405]] as const) await page.touchscreen.tap(at[0], at[1]);
		await expect(page.locator('[data-knot]')).toHaveCount(0);
		await expect.poll(() => app.inkIn(490, 290, 20, 20)).toBeGreaterThan(20);
	});
});
