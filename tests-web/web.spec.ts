import { test as base, expect, type Locator, type Page } from '@playwright/test';

const test = base.extend<{ page: Page }>({
	page: async ({ page }, use) => {
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		// A blocked script or style is only reported here.
		page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && errors.push(m.text()));
		await use(page);
		expect(errors).toEqual([]);
	}
});

const canvas = (page: Page) => page.getByRole('application');
async function open(page: Page) {
	await page.goto('/');
	await expect(page.getByLabel('Page title')).toBeVisible();
}
/** Presses with a finger where there is one. */
const press = (at: Locator, hasTouch: boolean, options = {}) => (hasTouch ? at.tap(options) : at.click(options));

async function write(page: Page, hasTouch: boolean, words: string) {
	await press(canvas(page), hasTouch, { position: { x: 60, y: 300 } });
	await expect(page.getByLabel('Text box')).toBeFocused();
	await page.keyboard.type(words);
	await page.keyboard.press('Escape');
}
/** Leaves time for the pause before writing is stored. */
const stored = (page: Page) => page.waitForTimeout(2000);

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
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFElEQVR42mOQj3/wnxjMMKqQvgoBr3DsVeHg1zgAAAAASUVORK5CYII=',
		'base64'
	);
	await page.locator('input[type=file]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
	const picture = page.locator('.placed img');
	const loaded = () => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth);
	await expect.poll(loaded).toBe(10);
	await stored(page);
	await page.reload();
	await expect.poll(loaded).toBe(10);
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
