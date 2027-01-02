import { expect, test, type App } from './app.ts';

const bar = (app: App) => app.page.getByRole('toolbar', { name: 'Tools' });
const boxOf = async (app: App) => (await bar(app).boundingBox())!;
async function grip(app: App): Promise<[number, number]> {
	const { x, y, width, height } = (await app.page.getByLabel('Move the toolbar').boundingBox())!;
	return [x + width / 2, y + height / 2];
}
/** Whether a pop-up can be seen and pressed at each of its corners. */
const whole = (app: App, name: string) =>
	app.page.getByRole('group', { name }).evaluate((group) => {
		const { left, top, right, bottom } = group.getBoundingClientRect();
		const corners = [[left + 14, top + 14], [right - 14, top + 14], [left + 14, bottom - 14], [right - 14, bottom - 14]];
		return corners.every(([x, y]) => group.contains(document.elementFromPoint(x!, y!)));
	});

test('the toolbar is dragged anywhere, stays on the page, and is there next time', async ({ app }) => {
	const { page } = app;
	const home = await boxOf(app);
	expect([home.y, home.height]).toEqual([0, (await app.view()).y]);
	const [x, y] = await grip(app);
	await app.drag([[x, y], [x - 100, y + 300]]);
	// The handle stays under the pointer.
	const [nowX, nowY] = await grip(app);
	expect(nowX).toBeCloseTo(x - 100, 0);
	expect(nowY).toBeCloseTo(y + 300, 0);
	const moved = await boxOf(app);

	await app.saved();
	await app.open();
	expect((await boxOf(app)).x).toBeCloseTo(moved.x, 0);
	expect((await boxOf(app)).y).toBeCloseTo(moved.y, 0);

	// It can't be lost past an edge, not even when the window shrinks.
	await app.drag([await grip(app), [1270, 795]]);
	await page.setViewportSize({ width: 800, height: 600 });
	const corner = await boxOf(app);
	expect(corner.x + corner.width).toBeCloseTo((await app.view()).width - 8, 0);
	expect(corner.y + corner.height).toBeCloseTo(600 - 16, 0);
	await page.setViewportSize({ width: 1280, height: 800 });

	await page.getByLabel('Move the toolbar').dblclick();
	expect(await boxOf(app)).toEqual(home);

	// Dragging it to the top of the window puts it back too.
	await app.drag([await grip(app), [500, 400]]);
	expect((await boxOf(app)).y).toBeGreaterThan(300);
	await app.drag([await grip(app), [400, 20]]);
	expect(await boxOf(app)).toEqual(home);
});

test('above the page, every button is free and menus open downwards', async ({ app }) => {
	const { page } = app;
	for (const name of ['Show the sidebar', 'Ask Claude', 'Flashcards', 'Quizzes', 'Practice']) {
		await page.getByRole('button', { name, exact: true }).click({ trial: true });
	}
	await page.getByLabel('Pen 1').click();
	await page.getByLabel('Pen 1').click();
	expect(await whole(app, 'Pen options')).toBe(true);
	await page.getByRole('button', { name: /^Zoom/ }).click();
	expect(await whole(app, 'Zoom')).toBe(true);
	await page.getByLabel('Add a table').click();
	expect(await whole(app, 'Table size')).toBe(true);
	await page.getByRole('button', { name: '2 by 2' }).click();
	await expect(page.locator('.box table')).toBeVisible();
});

test('moving the toolbar keeps the text being typed open', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(300, 300);
	await page.keyboard.type('Half a ');
	const [x, y] = await grip(app);
	await app.drag([[x, y], [x, y + 500]]);
	await page.keyboard.type('sentence');
	await expect(page.locator('.box.editing')).toHaveText('Half a sentence');
});

test('arrow keys move the toolbar from its handle', async ({ app }) => {
	await app.page.getByLabel('Move the toolbar').focus();
	await app.page.keyboard.press('ArrowDown');
	const home = await boxOf(app);
	expect(home.y).toBeGreaterThan(8);
	await app.page.keyboard.press('ArrowDown');
	await app.page.keyboard.press('ArrowRight');
	const moved = await boxOf(app);
	expect(moved.x).toBeCloseTo(home.x + 24, 0);
	expect(moved.y).toBeCloseTo(home.y + 24, 0);
});

test('a pen drags the toolbar without drawing', async ({ app }) => {
	await app.page.getByLabel('Pen 1').click();
	const [x, y] = await grip(app);
	await app.pen([[x, y], [x, y + 100], [x, y + 200]]);
	expect((await grip(app))[1]).toBeCloseTo(y + 200, 0);
	await expect(app.page.getByLabel('Undo')).toBeDisabled();
});

test.describe('on a touchscreen', () => {
	test.use({ hasTouch: true, viewport: { width: 912, height: 1368 } });

	test('every pen is in sight beside the sidebar', async ({ app }) => {
		await app.page.getByLabel('Show the sidebar').click();
		for (const pen of ['Pen 1', 'Highlighter 5']) {
			await expect(app.page.getByLabel(pen)).toBeInViewport({ ratio: 0.6 });
		}
		await expect.poll(() => app.page.locator('.pens').evaluate((p) => p.scrollWidth - p.clientWidth)).toBe(0);
	});

	test('a finger drags the toolbar', async ({ app }) => {
		const cdp = await app.page.context().newCDPSession(app.page);
		const [x, y] = await grip(app);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
		await touch('touchStart', { x, y });
		for (let i = 1; i <= 5; i++) await touch('touchMove', { x, y: y + i * 100 });
		await touch('touchEnd');
		expect((await grip(app))[1]).toBeCloseTo(y + 500, -1);
	});
});

test('a saved pen that never had its width changed becomes as thin as a new one', async ({ app }) => {
	const { page } = app;
	const pens = [
		{ tool: 'pen', color: '#2459e0', width: 2.4 },
		{ tool: 'pen', color: '#c62f3b', width: 5.5 }
	];
	await app.call('setting_set', { key: 'ink.pens', value: pens });
	await app.open();
	await page.getByLabel('Pen 1').click();
	await page.getByLabel('Pen 1').click();
	await expect(page.getByLabel('Width 1.3')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByLabel('Blue', { exact: true })).toHaveAttribute('aria-pressed', 'true');
	await page.getByLabel('Pen 2').click();
	await page.getByLabel('Pen 2').click();
	await expect(page.locator('.widths [aria-pressed="true"]')).toHaveCount(0);
	await page.keyboard.press('[');
	await expect(page.getByLabel('Width 3.8')).toHaveAttribute('aria-pressed', 'true');
});

test('once a pen is used, options are large and a resting hand leaves them open', async ({ app }) => {
	const { page } = app;
	const press = async (name: string) => {
		const { x, y, width, height } = (await page.getByLabel(name, { exact: true }).boundingBox())!;
		expect(Math.min(width, height), name).toBeGreaterThanOrEqual(38);
		await app.pen([[x + width / 2, y + height / 2]]);
	};
	const options = page.getByRole('group', { name: 'Pen options' });
	await page.getByLabel('Pen 1').click();
	await app.pen([[300, 400], [400, 420]]);
	await press('Pen 1');
	await expect(options).toBeVisible();
	expect(await whole(app, 'Pen options')).toBe(true);
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 900, y: 600 }] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await press('Teal');
	await press('Width 1.9');
	await expect(page.getByLabel('Teal')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByLabel('Width 1.9')).toHaveAttribute('aria-pressed', 'true');
	// Writing goes on with one touch of the pen to the page.
	await app.pen([[300, 500], [400, 520]]);
	await expect(options).toHaveCount(0);
});

test('the toolbar never covers the title of a page that was just opened', async ({ app }) => {
	const title = (await app.page.getByLabel('Page title').boundingBox())!;
	const { y, height } = await boxOf(app);
	expect(title.y).toBeGreaterThanOrEqual(y + height);
});

test('no bar moves when a window opens, and the window covers neither', async ({ app }) => {
	const { page } = app;
	const study = page.getByRole('toolbar', { name: 'Study this page' });
	const places = async () => [await boxOf(app), await study.boundingBox()];
	const lookAt = async (width: number, height: number, x: number, y: number) => {
		await page.setViewportSize({ width, height });
		await app.call('setting_set', { key: 'ui.rail', value: true });
		await app.call('setting_set', { key: 'ui.toolbar', value: { x, y } });
		await app.open();
		const before = await places();
		for (const name of ['Ask Claude', 'Flashcards', 'Quizzes', 'Practice']) {
			await study.getByRole('button', { name }).click();
			const open = page.getByRole('complementary', { name });
			await expect(open).toBeVisible();
			expect(await places()).toEqual(before);
			const box = (await open.boundingBox())!;
			for (const bar of await places()) {
				const apart = box.y >= bar!.y + bar!.height || box.y + box.height <= bar!.y ||
					box.x >= bar!.x + bar!.width || box.x + box.width <= bar!.x;
				expect(apart, `${name} at ${width}, ${x}, ${y}`).toBe(true);
			}
		}
		await study.getByRole('button', { name: 'Practice' }).click();
		await expect(page.getByRole('complementary')).toHaveCount(0);
		expect(await places()).toEqual(before);
	};
	await lookAt(1280, 800, 0.5, 0);
	await lookAt(1280, 800, 0, 0);
	await lookAt(1280, 800, 1, 1);
	await lookAt(912, 1368, 0.5, 0);
});

test('the row above the page never wraps, its icons stay in the corner, and what does not fit is in a list', async ({ app }) => {
	const { page } = app;
	await app.call('setting_set', { key: 'ink.penSeen', value: true });
	await app.open();
	await page.getByLabel('Show the sidebar').click();
	for (const width of [1440, 1280, 1100, 960, 912, 860, 720]) {
		await page.setViewportSize({ width, height: 800 });
		// The app hears of it in the next frame, before that is drawn.
		await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
		expect((await boxOf(app)).height, `${width}`).toBe(52);
		const edges = await page.locator('.desk > .row').evaluate((row) => {
			const buttons = [...row.querySelectorAll('button')].filter((button) => !button.closest('.pens'));
			return buttons.map((button) => button.getBoundingClientRect()).map(({ left, right }) => [left, right] as const);
		});
		expect(edges[0]![0], `${width}`).toBeGreaterThanOrEqual(8);
		expect(edges.at(-1)![1], `${width}`).toBeCloseTo(width - 8, 0);
		for (const [i, [left]] of edges.entries()) {
			if (i) expect(left, `${width}, button ${i}`).toBeGreaterThan(edges[i - 1]![1]);
		}
		for (const name of ['Ask Claude', 'Flashcards', 'Quizzes', 'Practice']) {
			const icon = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
			expect(icon.x, `${name} at ${width}`).toBeGreaterThan(width - 200);
			expect(icon.y + icon.height).toBe((await app.view()).y);
		}
		for (const pen of ['Pen 1', 'Highlighter 5']) {
			await expect(page.getByLabel(pen), `${width}`).toBeInViewport({ ratio: 0.6 });
		}
	}
	// With little room, the tools used least are behind the dots.
	await expect(page.getByLabel('Add a table')).toHaveCount(0);
	const dots = page.getByRole('button', { name: 'More tools' });
	await dots.click();
	await page.getByRole('button', { name: 'Curve' }).click();
	await expect(dots).toHaveAttribute('aria-pressed', 'true');
	await dots.click();
	expect(await whole(app, 'More tools')).toBe(true);
	await page.getByRole('button', { name: 'Zoom in' }).click();
	await page.getByRole('button', { name: 'Move the page' }).click();
	await expect(dots).toHaveAttribute('aria-pressed', 'true');
	await app.drag([[300, 400], [300, 500]]);
	await expect(page.getByLabel('Undo')).toBeDisabled();
});

test('the hand is with the zoom where the row is full, and is put down in the same place', async ({ app }) => {
	const { page } = app;
	await app.call('setting_set', { key: 'ink.penSeen', value: true });
	await page.setViewportSize({ width: 960, height: 800 });
	await app.open();
	const hand = page.getByRole('button', { name: 'Move the page' });
	await expect(hand).toHaveCount(0);
	const zoom = page.getByRole('button', { name: /^Zoom: / });
	const place = await zoom.boundingBox();
	await zoom.click();
	await hand.click();
	await expect(hand).toHaveAttribute('aria-pressed', 'true');
	expect(await hand.boundingBox()).toEqual(place);
	await hand.click();
	await expect(page.getByRole('button', { name: 'Type', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(zoom).toBeVisible();
});

test('the tools are midway between the two ends of the row', async ({ app }) => {
	const { page } = app;
	const gaps = async () => {
		const [redo, hand] = [await page.getByLabel('Redo').boundingBox(), await page.getByLabel('Move the page').boundingBox()];
		const tools = await boxOf(app);
		return [tools.x - redo!.x - redo!.width, hand!.x - tools.x - tools.width] as const;
	};
	const even = async () => {
		const [left, right] = await gaps();
		expect(left).toBeGreaterThan(40);
		expect(right).toBeCloseTo(left, 0);
	};
	await even();
	await page.getByLabel('Show the sidebar').click();
	await even();
});

test('the page keeps its place when the toolbar is dragged off and put back, and when a window opens', async ({ app }) => {
	const { page } = app;
	await page.mouse.move(600, 500);
	await page.mouse.wheel(0, 300);
	const places = async () => [await app.view(), await page.getByLabel('Page title').boundingBox()];
	const before = await places();
	const [x, y] = await grip(app);
	await app.drag([[x, y], [x - 100, 600]]);
	expect(await places()).toEqual(before);
	await page.getByLabel('Move the toolbar').dblclick();
	expect(await places()).toEqual(before);
	for (const name of ['Ask Claude', 'Flashcards', 'Quizzes', 'Practice']) {
		await page.getByRole('button', { name, exact: true }).click();
		await expect(page.getByRole('complementary', { name })).toBeVisible();
		expect(await places()).toEqual(before);
	}
});

test('what was typed in a window is still there after a look at another one, and Escape closes it', async ({ app }) => {
	const { page } = app;
	const tab = (name: string) => page.getByRole('toolbar', { name: 'Study this page' }).getByRole('button', { name });
	await tab('Practice').click();
	const wish = page.getByLabel('What about?');
	await wish.fill('Related rates with a cone');
	await tab('Quizzes').click();
	await expect(wish).toBeHidden();
	await expect(tab('Quizzes')).toHaveAttribute('aria-expanded', 'true');
	await tab('Practice').click();
	await expect(wish).toHaveValue('Related rates with a cone');
	await wish.press('Escape');
	await expect(page.getByRole('complementary')).toHaveCount(0);
	await tab('Practice').click();
	await expect(wish).toHaveValue('Related rates with a cone');
});
