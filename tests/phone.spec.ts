import { expect, test, type App } from './app.ts';

/** A phone held upright, with nothing to point with but fingers. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, rail: false });

async function fingers(app: App) {
	const cdp = await app.page.context().newCDPSession(app.page);
	return (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
		cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
}

const cameraOf = (app: App) =>
	app.page.locator('.world').evaluate((world) => (world as HTMLElement).style.transform);

test('every button on the page fits a finger, and none covers another', async ({ app }) => {
	const { page } = app;
	const boxes = await page.locator('.desk button:visible').evaluateAll((buttons) =>
		buttons.map((b) => {
			const { x, y, width, height } = b.getBoundingClientRect();
			// The last pens may be scrolled out of the bar.
			const top = document.elementFromPoint(x + width / 2, y + height / 2);
			return { name: b.ariaLabel, pen: b.className.includes('pen'), width, height, reached: b.contains(top) };
		})
	);
	expect(boxes.length).toBeGreaterThan(8);
	for (const box of boxes.filter((b) => !b.pen)) {
		expect(box, box.name ?? '').toMatchObject({ reached: true });
		expect(Math.min(box.width, box.height), box.name ?? '').toBeGreaterThanOrEqual(44);
	}
	await page.getByLabel('Show the sidebar').tap();
	await expect(page.getByRole('navigation', { name: 'Notebooks' })).toBeVisible();
});

test('a page opens close to the edge of the screen', async ({ app }) => {
	const left = async () => (await app.page.getByLabel('Page title').boundingBox())?.x;
	await expect.poll(left).toBeCloseTo(20, 0);
	await app.page.keyboard.press('Control+n');
	await expect(app.page.getByLabel('Page title')).toBeFocused();
	await expect.poll(left).toBeCloseTo(20, 0);
});

test('one finger draws with a pen in hand, and two move the page', async ({ app }) => {
	const { page } = app;
	const touch = await fingers(app);
	await page.getByLabel('Pen 1').tap();
	const before = await cameraOf(app);
	await touch('touchStart', [100, 400]);
	for (let i = 1; i <= 10; i++) await touch('touchMove', [100 + i * 15, 400]);
	await touch('touchEnd');
	await expect.poll(() => app.inkIn(90, 380, 180, 40)).toBeGreaterThan(100);
	expect(await cameraOf(app)).toBe(before);

	await touch('touchStart', [100, 500]);
	await touch('touchStart', [100, 500], [200, 500]);
	await touch('touchMove', [100, 560], [200, 560]);
	await touch('touchEnd');
	expect(await cameraOf(app)).not.toBe(before);
	await page.getByLabel('Undo').tap();
	await expect(page.getByLabel('Undo')).toBeDisabled();
});

test('after a pen was used, a finger moves the page', async ({ app }) => {
	const { page } = app;
	const touch = await fingers(app);
	await page.getByLabel('Pen 1').tap();
	await app.pen([[100, 300], [200, 320]]);
	await page.waitForTimeout(600);
	const before = await cameraOf(app);
	await touch('touchStart', [100, 400]);
	await touch('touchMove', [100, 450]);
	await touch('touchMove', [100, 500]);
	await touch('touchEnd');
	expect(await cameraOf(app)).not.toBe(before);
});

test('text wraps at the edge and stays above the keyboard', async ({ app }) => {
	const { page } = app;
	await page.touchscreen.tap(60, 700);
	await page.keyboard.type('Words that would run past the right edge of a phone if they did not wrap');
	const box = page.locator('.box.editing');
	expect((await box.boundingBox())!.x).toBeGreaterThanOrEqual(0);
	expect((await box.boundingBox())!.height).toBeGreaterThan(40);

	// An on-screen keyboard leaves about half.
	await page.setViewportSize({ width: 390, height: 440 });
	await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeHidden();
	await expect.poll(async () => {
		const { y, height } = (await box.boundingBox())!;
		return y + height;
	}).toBeLessThan(440);
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
});

test('the other tools are in a list', async ({ app }) => {
	const { page } = app;
	await page.getByRole('button', { name: 'More tools' }).tap();
	await page.getByRole('button', { name: 'Table' }).tap();
	await expect(page.locator('.box table')).toBeVisible();
	await page.getByRole('button', { name: 'More tools' }).tap();
	await page.getByRole('button', { name: 'Lasso' }).tap();
	await expect(page.getByRole('button', { name: 'More tools' })).toHaveAttribute('aria-pressed', 'true');
});

test('pages and sections have their options without a right-click', async ({ app }) => {
	const { page } = app;
	await page.getByLabel('Show the sidebar').tap();
	await page.getByRole('button', { name: /^Options for/ }).last().tap();
	await page.getByRole('menuitem', { name: 'Rename' }).tap();
	await expect(page.getByLabel('Name')).toBeFocused();
});
