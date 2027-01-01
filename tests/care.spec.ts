import { expect, test } from './app.ts';

test.describe('fingers and a pen', () => {
	test.use({ hasTouch: true });

	test('with finger drawing on, a palm leaves the pen alone and two fingers zoom', async ({ app }) => {
		const { page } = app;
		await app.call('setting_set', { key: 'ink.touch', value: true });
		await page.reload();
		await expect(page.getByLabel('Page title')).toBeVisible();
		await page.keyboard.press('b');
		const cdp = await page.context().newCDPSession(page);
		const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) =>
			cdp.send('Input.dispatchMouseEvent', {
				type, x, y, force: 0.5, pointerType: 'pen', button: 'left',
				buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1
			});
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

		await pen('mousePressed', 300, 300);
		for (let x = 310; x <= 400; x += 10) await pen('mouseMoved', x, 300);
		await touch('touchStart', [700, 600]);
		await touch('touchMove', [710, 610]);
		for (let x = 410; x <= 500; x += 10) await pen('mouseMoved', x, 300);
		await touch('touchEnd');
		await pen('mouseReleased', 500, 300);
		await expect.poll(() => app.inkIn(300, 290, 90, 20)).toBeGreaterThan(50);
		expect(await app.inkIn(410, 290, 80, 20)).toBeGreaterThan(50);

		await page.waitForTimeout(600);
		const title = page.getByLabel('Page title');
		const before = (await title.boundingBox())!.width;
		await touch('touchStart', [500, 500]);
		await touch('touchStart', [500, 500], [600, 500]);
		await touch('touchMove', [450, 500], [650, 500]);
		await touch('touchEnd');
		await expect.poll(async () => (await title.boundingBox())!.width / before).toBeCloseTo(2, 1);
	});
});

test.describe('with the sidebar', () => {
	test.use({ rail: true });

	test('a title stays with its page, and Escape keeps the old name', async ({ app }) => {
		const { page } = app;
		await page.keyboard.press('Control+n');
		await expect(page.getByLabel('Page title')).toBeFocused();
		await page.keyboard.type('Osmosis');
		await page.keyboard.press('Control+n');
		const rows = page.getByRole('treeitem');
		await expect(rows.filter({ hasText: 'Untitled page' })).toHaveCount(2);
		await expect(rows.filter({ hasText: 'Osmosis' })).toHaveCount(1);
		await expect(page.getByLabel('Page title')).toHaveValue('');

		await rows.filter({ hasText: 'Osmosis' }).getByRole('button').first().dblclick();
		await page.keyboard.type('Wrong');
		await page.keyboard.press('Escape');
		await expect(rows.filter({ hasText: 'Osmosis' })).toHaveCount(1);
		await expect(rows.filter({ hasText: 'Wrong' })).toHaveCount(0);
	});

	test('no page can be made in a deleted notebook', async ({ app }) => {
		const { page } = app;
		const tree = await app.call<{ notebook: { id: string }[] }>('tree_load');
		await page.locator(`[data-row="${tree.notebook[0]!.id}"]`).click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Move to trash' }).click();
		await expect(page.getByRole('button', { name: 'New page', exact: true })).toBeDisabled();
	});
});

test('copying from a panel leaves the page alone, and Space still moves it', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('b');
	await app.pen([[300, 300], [350, 310], [400, 300]]);
	await page.keyboard.press('v');
	await page.mouse.click(350, 309);
	const bar = page.getByRole('toolbar', { name: 'Selection' });
	await expect(bar).toBeVisible();
	await page.getByRole('button', { name: 'Flashcards' }).click();
	const panel = page.getByRole('complementary');
	const cut = () =>
		panel.evaluate((el) => {
			const event = new ClipboardEvent('cut', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
			el.dispatchEvent(event);
			return event.defaultPrevented;
		});
	expect(await cut()).toBe(false);
	await expect(bar).toBeVisible();

	const title = page.getByLabel('Page title');
	const before = (await title.boundingBox())!;
	await page.locator('body').evaluate(() => (document.activeElement as HTMLElement).blur());
	await page.keyboard.down(' ');
	await app.drag([[350, 305], [400, 345]]);
	await page.keyboard.up(' ');
	const after = (await title.boundingBox())!;
	expect([after.x - before.x, after.y - before.y].map(Math.round)).toEqual([50, 40]);
});

test('Enter goes on from the title of an empty page to its notes', async ({ app }) => {
	const { page } = app;
	const title = page.getByLabel('Page title');
	const text = page.locator('[data-object]');
	await page.getByLabel('Pen 1').click();
	await page.keyboard.press('Control+n');
	await expect(title).toBeFocused();
	await page.keyboard.type('Mitosis');
	await page.keyboard.press('Enter');
	await page.keyboard.type('The cell divides');
	await expect(text).toHaveText('The cell divides');
	await expect(title).toHaveValue('Mitosis');
	const [above, below] = [(await title.boundingBox())!, (await text.boundingBox())!];
	expect(below.y).toBeGreaterThan(above.y + above.height);
	expect(Math.abs(below.x - above.x)).toBeLessThan(8);
	await page.keyboard.press('Escape');

	// With notes on the page, it only ends the title.
	await page.keyboard.press('t');
	await title.click();
	await page.keyboard.press('End');
	await page.keyboard.type(' 1');
	await page.keyboard.press('Enter');
	await expect(title).not.toBeFocused();
	await page.keyboard.press('e');
	await expect(page.getByRole('button', { name: 'Eraser', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(text).toHaveText('The cell divides');

	// What stays empty is gone again, and there is nothing to undo.
	await page.keyboard.press('Control+n');
	await expect(title).toHaveValue('');
	await expect(title).toBeFocused();
	await page.keyboard.type('Meiosis');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('toolbar', { name: 'Text' }).or(page.locator('.ProseMirror'))).not.toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(text).toHaveCount(0);
	await expect(page.getByLabel('Undo')).toBeDisabled();
});

test('undo takes back words where they were typed, and then their box with them', async ({ app }) => {
	const { page } = app;
	const text = page.locator('[data-object]');
	await page.mouse.click(400, 400);
	await page.keyboard.type('Osmosis');
	await page.keyboard.press('Control+z');
	await expect(text).toHaveText('');
	await page.keyboard.type('Diffusion');
	await expect(text).toHaveText('Diffusion');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+z');
	await expect(text).toHaveCount(0);
	await expect(page.getByLabel('Undo')).toBeDisabled();
	await page.keyboard.press('Control+Shift+Z');
	await expect(text).toHaveText('Diffusion');
});

test('a click on the page leaves what can be undone and redone as it was', async ({ app }) => {
	const { page } = app;
	const text = page.locator('[data-object]', { hasText: 'Osmosis' });
	await page.mouse.click(400, 400);
	await page.keyboard.type('Osmosis');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+z');
	await expect(text).toHaveCount(0);
	await page.mouse.click(600, 500);
	await expect(page.getByLabel('Undo')).toBeDisabled();
	await page.keyboard.press('Control+Shift+Z');
	await expect(text).toHaveCount(1);
	await page.keyboard.press('Control+z');
	await expect(text).toHaveCount(0);
});

test('Tab stays in the text', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(400, 400);
	await page.keyboard.press('Tab');
	await page.keyboard.type('a');
	await page.keyboard.press('Tab');
	await page.keyboard.press('Shift+Tab');
	await page.keyboard.press('Shift+Tab');
	await page.keyboard.type('b');
	await page.keyboard.press('Enter');
	await page.keyboard.type('- one');
	await page.keyboard.press('Tab');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Tab');
	await page.keyboard.type('two');
	await page.keyboard.press('Escape');
	const text = page.locator('[data-object]');
	expect(await text.locator('p').first().evaluate((p) => p.textContent)).toBe('\tab');
	await expect(text.locator('li li')).toHaveText('two');
	await expect(page.getByLabel('Page title')).toHaveValue('');
});

test('a curve and a path that are still open are kept when InkFlow closes', async ({ app }) => {
	const { page } = app;
	for (const [key, y] of [['Shift+Backquote', 300], ['p', 500]] as const) {
		await page.keyboard.press(key);
		await page.mouse.click(400, y);
		await page.mouse.click(500, y);
		await page.mouse.click(600, y);
		await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
		await app.saved();
		await page.reload();
		await expect(page.getByLabel('Page title')).toBeVisible();
		await expect.poll(() => app.inkIn(400, y - 10, 200, 20)).toBeGreaterThan(100);
	}
});
