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
	await tap(page.getByRole('button', { name: 'Move and zoom' }));
	const zoomIn = page.getByRole('button', { name: 'Zoom in' });
	await expect(zoomIn).toBeVisible();
	await page.waitForTimeout(200);
	await tap(zoomIn);
	await expect.poll(async () => (await title()).width / start.width).toBeCloseTo(1.25, 2);
	await tap(page.getByRole('button', { name: 'Actual size' }));
	await expect.poll(async () => (await title()).width).toBeCloseTo(start.width, 0);
	await tap(page.getByRole('button', { name: 'Move the page' }));
	await expect(zoomIn).toHaveCount(0);

	const before = await title();
	await app.pen([[600, 400], [650, 450], [700, 500]]);
	await expect.poll(async () => (await title()).y - before.y).toBeCloseTo(100, 0);
	expect(await app.inkIn(590, 390, 120, 120)).toBe(0);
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
