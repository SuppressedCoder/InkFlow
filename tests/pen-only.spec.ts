import { expect, test } from './app.ts';
import type { Locator } from '@playwright/test';

test.beforeEach(async ({ app }) => {
	await app.call('setting_set', { key: 'ink.penSeen', value: true });
	await app.open();
});

test('a pen zooms and moves the page from the toolbar', async ({ app }) => {
	const { page } = app;
	const tap = async (at: Locator) => {
		const { x, y, width, height } = (await at.boundingBox())!;
		await app.pen([[x + width / 2, y + height / 2]]);
	};
	const title = async () => (await page.getByLabel('Page title').boundingBox())!;
	const start = await title();
	await tap(page.getByRole('button', { name: 'Zoom: 100%' }));
	const zoomIn = page.getByRole('button', { name: 'Zoom in' });
	await expect(zoomIn).toBeVisible();
	await page.waitForTimeout(200);
	await tap(zoomIn);
	await expect.poll(async () => (await title()).width / start.width).toBeCloseTo(1.25, 2);
	await expect(page.getByRole('button', { name: 'Zoom: 125%' })).toBeVisible();
	await tap(page.getByRole('button', { name: 'Actual size' }));
	await expect.poll(async () => (await title()).width).toBeCloseTo(start.width, 0);
	const hand = page.getByRole('button', { name: 'Move the page' });
	await page.keyboard.press('b');
	await tap(hand);
	await expect(zoomIn).toHaveCount(0);

	const before = await title();
	await app.pen([[600, 400], [650, 450], [700, 500]]);
	await expect.poll(async () => (await title()).y - before.y).toBeCloseTo(100, 0);
	expect(await app.inkIn(590, 390, 120, 120)).toBe(0);
	// Putting the hand down takes up what was there before.
	await tap(hand);
	await expect(page.getByLabel('Pen 1')).toHaveAttribute('aria-pressed', 'true');
});

test('a bar formats the text that is being typed', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('t');
	await app.pen([[500, 400]]);
	const box = page.getByLabel('Text box');
	await page.keyboard.type('Mitosis');
	const bar = page.getByRole('toolbar', { name: 'Text' });
	await bar.getByLabel('Heading').click();
	await expect(box.locator('h2')).toHaveText('Mitosis');
	await expect(bar.getByLabel('Heading')).toHaveAttribute('aria-pressed', 'true');
	await box.getByText('Mitosis').dblclick();
	await bar.getByLabel('Underline').click();
	await expect(box.locator('h2 u')).toHaveText('Mitosis');
	await bar.getByRole('button', { name: 'Done' }).click();
	await expect(bar).toHaveCount(0);
	await expect(page.locator('.box h2 u')).toHaveText('Mitosis');
});

test('the bar for a text right below the title leaves the title in sight', async ({ app }) => {
	const { page } = app;
	const title = page.getByLabel('Page title');
	const bar = page.getByRole('toolbar', { name: 'Text' });
	const apart = async () => {
		const [a, b] = [(await title.boundingBox())!, (await bar.boundingBox())!];
		return a.x + a.width <= b.x || b.y >= a.y + a.height;
	};
	await title.fill('Mitosis');
	await page.keyboard.press('Enter');
	// Once something is on the page, the choice of its kind no longer stands below the title.
	await page.keyboard.press('b');
	await app.pen([[600, 500], [700, 520]]);
	await page.keyboard.press('t');
	await app.pen([[80, 190]]);
	await page.keyboard.type('Cells divide in four phases');
	await expect(bar).toBeVisible();
	expect(await apart()).toBe(true);
	await bar.getByRole('button', { name: 'Done' }).click();

	// A longer title is shown in full and leaves no room beside it.
	await title.fill('Mitosis, and how it differs from meiosis in all of its phases, with examples');
	await page.keyboard.press('Enter');
	expect(await title.evaluate((field) => field.scrollWidth <= field.clientWidth)).toBe(true);
	await page.getByText('Cells divide').click();
	await expect(bar).toBeVisible();
	expect(await apart()).toBe(true);
	// Nor does it cover the text.
	const text = (await page.getByLabel('Text box').boundingBox())!;
	expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(text.y + text.height);
});

/**
 * Whether Windows may turn handwriting into text here. Chromium allows it in a field that
 * could be scrolled both ways by touch, which every element around it has a say in.
 */
const takesHandwriting = (field: Locator) =>
	field.evaluate((element) => {
		const around = [];
		for (let e: Element | null = element; e; e = e.parentElement) around.unshift(getComputedStyle(e));
		let [x, y] = [true, true];
		for (const { touchAction, overflowX, overflowY } of around) {
			const all = touchAction === 'auto' || touchAction === 'manipulation';
			x = (x || /auto|scroll/.test(overflowX)) && (all || touchAction.includes('pan-x'));
			y = (y || /auto|scroll/.test(overflowY)) && (all || touchAction.includes('pan-y'));
		}
		return x && y;
	});

test.describe('with the sidebar', () => {
	test.use({ rail: true });

	test('text boxes and names take handwriting, and the page around them takes ink', async ({ app }) => {
		const { page } = app;
		await page.keyboard.press('t');
		expect(await takesHandwriting(page.getByLabel('Page title'))).toBe(true);
		await app.pen([[700, 400]]);
		const box = page.getByLabel('Text box');
		expect(await takesHandwriting(box)).toBe(true);
		const { width, height } = (await box.boundingBox())!;
		expect(width).toBeGreaterThan(250);
		expect(height).toBeGreaterThan(44);
		await page.keyboard.type('Cells');
		await page.keyboard.press('Escape');
		expect(await takesHandwriting(page.locator('[data-object]'))).toBe(false);

		const under = await page.evaluateHandle(() => document.elementFromPoint(900, 600));
		expect(await under.evaluate((e) => getComputedStyle(e!).touchAction)).toBe('none');

		await page.getByRole('treeitem').last().locator('.main').press('F2');
		expect(await takesHandwriting(page.getByLabel('Name', { exact: true }))).toBe(true);
	});
});
