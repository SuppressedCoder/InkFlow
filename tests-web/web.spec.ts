import type { Page } from '@playwright/test';
import { addPicture, canvas, expect, open, pictureWidth, press, stored, test, write } from './app.ts';

const painted = (page: Page) =>
	page.locator('.page > canvas').first().evaluate((canvas) => {
		const { width, height } = canvas as HTMLCanvasElement;
		const { data } = (canvas as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height);
		let n = 0;
		for (let i = 3; i < data.length; i += 4) if (data[i]! > 40) n++;
		return n;
	});

test('notes and ink are there after a reload', async ({ page, hasTouch }) => {
	await open(page);
	await write(page, hasTouch, 'Kept in the browser');
	await press(page.getByLabel('Pen 1'), hasTouch);
	const box = (await canvas(page).boundingBox())!;
	await page.mouse.move(box.x + 80, box.y + 420);
	await page.mouse.down();
	await page.mouse.move(box.x + 240, box.y + 460, { steps: 12 });
	await page.mouse.up();
	await expect.poll(() => painted(page)).toBeGreaterThan(100);
	await stored(page);
	await page.reload();
	await expect(canvas(page).getByText('Kept in the browser')).toBeVisible();
	await expect.poll(() => painted(page)).toBeGreaterThan(100);
});

test('a picture is kept', async ({ page }) => {
	await open(page);
	await addPicture(page);
	await stored(page);
	await page.reload();
	await expect.poll(() => pictureWidth(page)).toBe(10);
});

test('InkFlow opens without a connection', async ({ page, context, hasTouch, browserName }) => {
	test.skip(browserName !== 'chromium', 'Playwright runs service workers offline only in Chromium');
	await open(page);
	await write(page, hasTouch, 'Written on a train');
	await page.evaluate(() => navigator.serviceWorker.ready);
	await stored(page);
	await context.setOffline(true);
	await page.reload();
	await expect(canvas(page).getByText('Written on a train')).toBeVisible();
	// Parts of the app that weren't opened yet work too.
	await press(page.getByRole('button', { name: 'Flashcards' }), hasTouch);
	await expect(page.getByRole('complementary', { name: 'Flashcards' })).toBeVisible();
});

test('a second tab takes over with everything the first one had', async ({ page, context, hasTouch }) => {
	await open(page);
	await write(page, hasTouch, 'From the first tab');
	// At once, before the first tab would have saved by itself.
	const second = await context.newPage();
	await open(second);
	await expect(canvas(second).getByText('From the first tab')).toBeVisible();
	await expect(page.getByRole('alertdialog')).toContainText('open in another tab');
	await write(second, hasTouch, 'and the second');
	await page.bringToFront();
	await page.getByRole('button', { name: 'Use it here' }).click();
	await expect(canvas(page).getByText('and the second')).toBeVisible();
	await expect(second.getByRole('alertdialog')).toBeVisible();
});

test('the app can be installed', async ({ page, request }) => {
	await open(page);
	const manifest = await (await request.get('/manifest.webmanifest')).json();
	for (const { src } of manifest.icons) expect((await request.get(src)).status()).toBe(200);
	await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
});
