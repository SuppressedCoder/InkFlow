import { expect, test, type App } from './app.ts';
import { PNG } from './files.ts';

/** Adds a 400 by 200 picture and gives a way to read where it is. */
async function addPicture(app: App) {
	await app.page.setInputFiles('input[type=file]', { name: 'red.png', mimeType: 'image/png', buffer: PNG });
	const image = app.page.locator('[data-object] img');
	await expect(image).toBeVisible();
	await app.page.keyboard.press('Escape');
	const at = async () => {
		const { x, y, width, height } = (await image.boundingBox())!;
		return { x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) };
	};
	return { at, start: await at() };
}
const bar = (app: App) => app.page.getByRole('toolbar', { name: 'Selection' });

for (const key of ['v', 't']) {
	test(`one drag moves a picture that was not selected (${key})`, async ({ app }) => {
		const { at, start } = await addPicture(app);
		await app.page.keyboard.press('t');
		await app.page.keyboard.press(key);
		await app.drag([[start.x + 50, start.y + 50], [start.x + 90, start.y + 80]]);
		await expect.poll(at).toEqual({ ...start, x: start.x + 40, y: start.y + 30 });
		await expect(bar(app)).toBeVisible();
	});
}

test('Select picks things by pressing them, with a box, and with shift', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('b');
	await app.pen([[300, 200], [340, 210], [380, 200]]);
	await app.pen([[300, 600], [340, 610], [380, 600]]);
	const { start } = await addPicture(app);
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await page.mouse.click(340, 209);
	await expect(page.getByLabel('Color Red')).toBeVisible();
	await page.mouse.click(start.x + 20, start.y + 20);
	await expect(page.getByLabel('Color Red')).toHaveCount(0);
	await expect(bar(app)).toBeVisible();
	await page.mouse.click(1200, 150);
	await expect(bar(app)).toHaveCount(0);

	await app.drag([[280, 180], [400, 230]]);
	await page.keyboard.down('Shift');
	await page.mouse.click(340, 609);
	await page.keyboard.up('Shift');
	await page.keyboard.press('Delete');
	await expect.poll(() => app.inkIn(280, 180, 120, 450)).toBe(0);
	await expect(page.locator('[data-object] img')).toHaveCount(1);
});

test('Lasso only draws loops, and a double click with Select edits text', async ({ app }) => {
	const { page } = app;
	const { start } = await addPicture(app);
	await page.keyboard.press('q');
	await page.mouse.click(start.x + 50, start.y + 50);
	await expect(bar(app)).toHaveCount(0);
	await page.keyboard.press('t');
	await page.mouse.click(350, 180);
	await page.keyboard.type('Cell');
	await page.keyboard.press('Escape');
	await page.keyboard.press('v');
	await page.mouse.dblclick(362, 180);
	await expect(page.getByLabel('Text box')).toBeFocused();
	await page.keyboard.press('End');
	await page.keyboard.type('s');
	await page.keyboard.press('Escape');
	await expect(page.locator('.box')).toHaveText('Cells');
});

test.describe('with fingers', () => {
	test.use({ hasTouch: true });

	test('a tap selects a picture while the pen is in hand, and one finger moves it', async ({ app }) => {
		const { page } = app;
		// Without a pen around, the finger would draw instead.
		await app.call('setting_set', { key: 'ink.penSeen', value: true });
		await app.open();
		const { at, start } = await addPicture(app);
		await page.keyboard.press('b');
		await page.touchscreen.tap(start.x + 60, start.y + 60);
		await expect(bar(app)).toBeVisible();
		await expect(page.getByLabel('Pen 1')).toHaveAttribute('aria-pressed', 'true');

		const cdp = await page.context().newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
		await touch('touchStart', { x: start.x + 60, y: start.y + 60 });
		await touch('touchMove', { x: start.x + 80, y: start.y + 70 });
		await touch('touchMove', { x: start.x + 110, y: start.y + 90 });
		await touch('touchEnd');
		await expect.poll(at).toEqual({ ...start, x: start.x + 50, y: start.y + 30 });

		const moved = await at();
		await app.pen([[moved.x + 50, moved.y + 50], [moved.x + 120, moved.y + 60], [moved.x + 200, moved.y + 50]]);
		await expect(bar(app)).toHaveCount(0);
		await expect.poll(() => app.inkIn(moved.x + 40, moved.y + 40, 180, 40)).toBeGreaterThan(100);
		expect(await at()).toEqual(moved);
	});
});

test.describe('with the sidebar', () => {
	test.use({ rail: true });

	test('held upright, the toolbar stays whole and the sidebar makes room for a panel', async ({ app }) => {
		const { page } = app;
		const sidebar = page.getByRole('navigation', { name: 'Notebooks' });
		const inside = async () => {
			const main = (await page.getByRole('main').boundingBox())!;
			for (const name of ['Select', 'Redo']) {
				const { x, width } = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
				expect(x).toBeGreaterThanOrEqual(main.x);
				expect(x + width).toBeLessThanOrEqual(main.x + main.width);
			}
		};
		await page.setViewportSize({ width: 912, height: 1368 });
		await expect(sidebar).toBeVisible();
		await inside();
		await page.getByRole('button', { name: 'Flashcards' }).click();
		await expect(sidebar).toHaveCount(0);
		await inside();
		await page.getByRole('button', { name: 'Show the sidebar' }).click();
		await expect(sidebar).toBeVisible();
		await expect(page.getByRole('complementary')).toHaveCount(0);

		await page.setViewportSize({ width: 412, height: 860 });
		await expect(sidebar).toHaveCount(0);
		await inside();
		await page.getByRole('button', { name: 'Show the sidebar' }).click();
		await expect(sidebar).toBeVisible();
		await sidebar.getByRole('button', { name: 'New page', exact: true }).click();
		await expect(sidebar).toHaveCount(0);
	});
});

test('one key picks a tool, and the same key again takes the next in its group', async ({ app }) => {
	const { page } = app;
	const inHand = (name: string) =>
		expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
	const steps = [
		['v', 'Select'], ['v', 'Lasso'], ['v', 'Select'], ['q', 'Lasso'],
		['b', 'Pen 1'], ['b', 'Pen 2'], ['b', 'Pen 3'], ['b', 'Pen 1'],
		['n', 'Pencil 4'], ['Shift+B', 'Highlighter 5'], ['Shift+Backquote', 'Curve'], ['p', 'Pen tool'], ['e', 'Eraser'], ['t', 'Type'], ['Shift+E', 'Eraser'], ['t', 'Type']
	] as const;
	for (const [key, name] of steps) {
		await page.keyboard.press(key);
		await inHand(name);
	}
	// While someone types, letters are only letters.
	await page.mouse.click(400, 300);
	await page.keyboard.type('vpvq[');
	await inHand('Type');
	await page.keyboard.press('Escape');
	await expect(page.locator('.box')).toHaveText('vpvq[');

	await page.keyboard.press('1');
	await page.keyboard.press(']');
	await page.getByLabel('Pen 1').click();
	await expect(page.getByLabel('Width 1.9')).toHaveAttribute('aria-pressed', 'true');

	await page.keyboard.down('v');
	for (let i = 0; i < 4; i++) await page.keyboard.down('v');
	await page.keyboard.up('v');
	await inHand('Select');
});
