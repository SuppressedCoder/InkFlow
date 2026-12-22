import { expect, test } from './app.ts';

test('anchors light up, say what a click does, and points land exactly on them', async ({ app }) => {
	const { page } = app;
	const mark = page.locator('.snap');
	const canvas = page.getByRole('application');
	const marked = async (x: number, y: number) => {
		const box = (await mark.boundingBox())!;
		expect([box.x, box.y].map(Math.round)).toEqual([x, y]);
	};
	await page.keyboard.press('p');
	await page.mouse.click(400, 300);
	await page.mouse.click(600, 300);
	await page.keyboard.press('Enter');
	await page.mouse.move(700, 500);
	await expect(mark).toHaveCount(0);
	// The first point of a new path snaps to the end of the line that is there.
	await page.mouse.move(605, 304);
	await expect(mark).toHaveText('anchor');
	await marked(600, 300);
	await page.mouse.click(605, 304);
	await expect(page.locator('[data-handle]')).toHaveCount(0);
	await page.mouse.click(600, 500);
	await page.mouse.move(604, 504);
	await expect(mark).toHaveText('finish');
	await page.mouse.click(395, 304);
	await page.mouse.move(604, 303);
	await expect(mark).toHaveText('close');
	await expect(canvas).toHaveCSS('cursor', /svg/);
	await page.mouse.click(604, 303);
	await expect(page.locator('[data-anchor]')).toHaveCount(0);
	await expect(mark).toHaveCount(0);

	// The new shape lies exactly on the old line.
	await page.keyboard.press('v');
	await page.mouse.click(500, 400);
	await page.getByRole('button', { name: 'Size' }).click();
	await expect(page.getByRole('textbox', { name: 'Width' })).toHaveValue('200');
	await expect(page.getByRole('textbox', { name: 'Height' })).toHaveValue('200');

	// The auto curve snaps too, and Ctrl+U turns snapping off.
	await page.keyboard.press('Escape');
	await page.keyboard.press('Shift+Backquote');
	await page.mouse.move(597, 504);
	await expect(mark).toHaveText('anchor');
	await page.keyboard.press('Control+u');
	await page.mouse.move(596, 503);
	await expect(mark).toHaveCount(0);
});

test('a drawing held by an anchor snaps to another one, and so does a point that is moved', async ({ app }) => {
	const { page } = app;
	const mark = page.locator('.snap');
	await page.keyboard.press('p');
	for (const y of [300, 500]) {
		await page.mouse.click(400, y);
		await page.mouse.click(600, y);
		await page.keyboard.press('Enter');
	}
	await page.keyboard.press('v');
	await page.mouse.move(600, 500);
	await page.mouse.down();
	await page.mouse.move(405, 304, { steps: 5 });
	await expect(mark).toHaveText('anchor');
	await page.mouse.up();
	await expect(mark).toHaveCount(0);
	await page.getByRole('button', { name: 'Size' }).click();
	const box = (await page.getByRole('application').boundingBox())!;
	await expect(page.getByRole('textbox', { name: 'Distance from the left' })).toHaveValue(String(200 - box.x - 72));
	await page.keyboard.press('a');
	await app.drag([[200, 300], [398, 302]]);
	await page.keyboard.press('Enter');
	await expect.poll(() => app.inkIn(250, 290, 100, 20)).toBe(0);
});
