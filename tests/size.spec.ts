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
	await pull('-1 -1', -303, -103);
	await expect(line).toHaveValue('2.6');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+z');
	await page.mouse.click(450, 300);
	await expect(width).toHaveValue('300');
});

test('the corner of a text box sets its width, and its lines follow', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(300, 300);
	await page.keyboard.type('Cells break glucose down step by step and store the energy in ATP.');
	await page.keyboard.press('Escape');
	await page.keyboard.press('v');
	await page.mouse.click(330, 312);
	const sizeOf = async (what: string) => {
		const { width, height } = (await page.locator(what).boundingBox())!;
		return { w: Math.round(width), h: Math.round(height) };
	};
	const before = await sizeOf('[data-object]');
	const handle = (await page.getByTitle('Drag to change the width').boundingBox())!;
	const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	// In many small steps, which must not add up to more than the way itself.
	await page.mouse.move(x - 200, y + 40, { steps: 20 });
	await expect.poll(async () => (await sizeOf('[data-object]')).w).toBe(before.w - 200);
	const pulled = await sizeOf('[data-object]');
	expect(pulled.h).toBeGreaterThan(before.h);
	await expect.poll(() => sizeOf('.frame')).toEqual(pulled);
	await page.mouse.up();
	await expect.poll(() => sizeOf('[data-object]')).toEqual(pulled);
	await expect.poll(() => sizeOf('.frame')).toEqual(pulled);
	await page.keyboard.press('Control+z');
	await expect.poll(() => sizeOf('[data-object]')).toEqual(before);
});

test('a label keeps its words together when a drawing is resized with it', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(300, 300);
	await page.keyboard.type('Mitochondrion');
	await page.keyboard.press('Escape');
	await page.keyboard.press('b');
	await app.pen([[420, 400], [520, 420], [620, 440]]);
	const label = page.locator('[data-object]');
	const before = (await label.boundingBox())!;
	await page.keyboard.press('Control+a');
	const handle = (await page.getByTitle('Drag to resize').boundingBox())!;
	await app.drag([[handle.x + 7, handle.y + 7], [handle.x - 153, handle.y - 73]]);
	await expect.poll(() => app.inkIn(480, 360, 200, 120)).toBe(0);
	const after = (await label.boundingBox())!;
	expect([after.width, after.height]).toEqual([before.width, before.height]);
});

test('the corner of something low only reacts a little to moving up and down', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('p');
	for (const at of [[400, 300], [600, 310], [800, 300]] as const) await page.mouse.click(at[0], at[1]);
	await page.keyboard.press('v');
	await page.mouse.click(600, 310);
	const frame = page.locator('.frame');
	const before = (await frame.boundingBox())!;
	const handle = (await page.getByTitle('Drag to resize').boundingBox())!;
	await app.drag([[handle.x + 7, handle.y + 7], [handle.x + 7, handle.y + 37]]);
	const after = (await frame.boundingBox())!;
	expect(after.width).toBeLessThan(before.width * 1.05);
});
