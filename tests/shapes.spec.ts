import { expect, test, type App } from './app.ts';

type Point = [number, number];
/** A rough circle around a point. */
const circle = (x: number, y: number, r: number): Point[] =>
	Array.from({ length: 41 }, (_, i) => {
		const t = (2 * Math.PI * i) / 40;
		const wobble = r + 5 * Math.sin(5 * t);
		return [x + wobble * Math.cos(t), y + wobble * Math.sin(t)];
	});

/** Draws, rests at the end, then moves on to `then` before letting go. */
async function drawAndHold(app: App, points: Point[], then?: Point): Promise<void> {
	const { mouse } = app.page;
	await mouse.move(...points[0]!);
	await mouse.down();
	for (const point of points) await mouse.move(...point);
	await app.page.waitForTimeout(650);
	if (then) await mouse.move(...then, { steps: 5 });
	await mouse.up();
}

/** The height of the selection around the only thing on the page. */
async function selected(app: App): Promise<{ w: number; h: number }> {
	await app.page.keyboard.press('Control+a');
	const { width, height } = (await app.page.locator('.frame').boundingBox())!;
	return { w: width, h: height };
}

test('resting at the end makes a rough circle round, and dragging on resizes it', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('p');
	await drawAndHold(app, circle(600, 400, 80), [760, 400]);
	const { w, h } = await selected(app);
	expect(Math.abs(w - h)).toBeLessThan(1.5);
	expect(w).toBeGreaterThan(300);
	await page.keyboard.press('Control+z');
	await expect.poll(() => app.inkIn(400, 200, 400, 400)).toBe(0);
});

test('a rough line becomes level, unless the setting is off or the pen never rests', async ({ app }) => {
	const { page } = app;
	const line: Point[] = Array.from({ length: 31 }, (_, i) => [400 + 10 * i, 300 + 6 * Math.sin(i / 4)]);
	await page.keyboard.press('p');
	await drawAndHold(app, line);
	expect((await selected(app)).h).toBeLessThan(10);
	await page.keyboard.press('Delete');

	await page.keyboard.press('p');
	await app.drag(line);
	expect((await selected(app)).h).toBeGreaterThan(14);
	await page.keyboard.press('Delete');

	await page.keyboard.press('Control+,');
	await page.getByLabel('Hold still to straighten shapes').uncheck();
	await page.keyboard.press('Escape');
	// A closed dialog has no role any more, but keys go to the page only once it is gone.
	await expect(page.locator('dialog')).toHaveCount(0);
	await page.keyboard.press('p');
	await drawAndHold(app, line);
	expect((await selected(app)).h).toBeGreaterThan(14);
});
