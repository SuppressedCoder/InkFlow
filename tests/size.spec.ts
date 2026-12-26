import { expect, test } from './app.ts';

test('a drawing gets the exact size, place, turn, and thickness that is typed', async ({ app }) => {
	const { page } = app;
	const field = (name: string) => page.getByRole('textbox', { name });
	const type = async (name: string, value: string) => {
		await field(name).fill(value);
		await field(name).press('Enter');
	};
	await page.keyboard.press('p');
	for (const at of [[400, 300], [600, 300], [600, 400], [400, 400], [400, 300]] as const) await page.mouse.click(at[0], at[1]);
	await page.keyboard.press('v');
	await page.mouse.click(500, 300);
	await page.getByRole('button', { name: 'Size' }).click();
	await expect(field('Width')).toHaveValue('200');
	await expect(field('Height')).toHaveValue('100');
	await type('Width', '300');
	await expect(field('Height')).toHaveValue('150');
	await expect(field('Line thickness')).toHaveValue('1.3');
	await expect.poll(() => app.inkIn(690, 340, 20, 20)).toBeGreaterThan(20);
	await page.getByRole('button', { name: 'Keep proportions' }).click();
	await type('Height', '1 in');
	await expect(field('Height')).toHaveValue('96');
	await expect(field('Width')).toHaveValue('300');
	await type('Turn', '90');
	await expect(field('Width')).toHaveValue('96');
	await expect(field('Height')).toHaveValue('300');
	await type('Line thickness', '8');
	await expect(field('Width')).toHaveValue('96');
	await page.getByRole('combobox', { name: 'Unit' }).selectOption('cm');
	await expect(field('Width')).toHaveValue('2.54');
	await type('Distance from the left', '0');
	await expect(field('Distance from the left')).toHaveValue('0');
	// Words change nothing, and a press on the page uses what was typed last.
	await type('Width', 'wide');
	await expect(field('Width')).toHaveValue('2.54');
	await field('Width').fill('5.08');
	await page.mouse.click(1000, 600);
	await expect(field('Width')).toHaveCount(0);
	await page.keyboard.press('Control+a');
	await expect(field('Width')).toHaveValue('5.08');
	await expect(field('Line thickness')).toHaveValue('8');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+z');
	await page.keyboard.press('Control+a');
	await expect(field('Width')).toHaveValue('2.54');
});

test('pulling a side stretches a drawing and keeps its line as it was', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Shift+Backquote');
	for (const at of [[400, 400], [500, 300], [600, 400]] as const) await page.mouse.click(at[0], at[1]);
	await page.keyboard.press('v');
	await page.mouse.click(500, 300);
	await page.getByRole('button', { name: 'Size' }).click();
	const pull = async (side: string, dx: number, dy: number) => {
		const box = (await page.locator(`[data-pull="${side}"]`).boundingBox())!;
		const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
		await app.drag([[x, y], [x + dx, y + dy]]);
	};
	const width = page.getByRole('textbox', { name: 'Width' });
	const line = page.getByRole('textbox', { name: 'Line thickness' });
	await expect(width).toHaveValue('200');
	await pull('-1 0', -100, 0);
	await expect(width).toHaveValue('300');
	await expect(line).toHaveValue('1.3');
	await expect.poll(() => app.inkIn(290, 385, 30, 25)).toBeGreaterThan(20);
	await expect.poll(() => app.inkIn(440, 290, 20, 20)).toBeGreaterThan(20);
	// The curve can still be changed.
	await page.getByRole('button', { name: 'Points' }).click();
	await expect(page.locator('[data-anchor]')).toHaveCount(3);
	await page.keyboard.press('Escape');
	await page.keyboard.press('v');
	await page.mouse.click(450, 300);
	// A corner keeps proportions and makes the line thicker, away from the opposite corner.
	await pull('-1 -1', -303, -10);
	await expect(line).toHaveValue('2.6');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+z');
	await page.mouse.click(450, 300);
	await expect(width).toHaveValue('300');
});
