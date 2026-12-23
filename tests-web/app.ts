import { test as base, expect, type Locator, type Page } from '@playwright/test';

export { expect };
export const test = base.extend<{ page: Page }>({
	page: async ({ page }, use) => {
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		// A blocked script or style is only reported here.
		page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && errors.push(m.text()));
		await use(page);
		expect(errors).toEqual([]);
	}
});

export const canvas = (page: Page) => page.getByRole('application');
export async function open(page: Page) {
	await page.goto('/');
	await expect(page.getByLabel('Page title')).toBeVisible();
}
/** Presses with a finger where there is one. */
export const press = (at: Locator, hasTouch: boolean, options = {}) => (hasTouch ? at.tap(options) : at.click(options));

export async function write(page: Page, hasTouch: boolean, words: string) {
	await press(canvas(page), hasTouch, { position: { x: 60, y: 300 } });
	await expect(page.getByLabel('Text box')).toBeFocused();
	await page.keyboard.type(words);
	await page.keyboard.press('Escape');
}
/** Leaves time for the pause before writing is stored. */
export const stored = (page: Page) => page.waitForTimeout(2000);

/** Adds a picture that is 10 pixels wide, and waits until it shows. */
export async function addPicture(page: Page) {
	const buffer = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
		'base64'
	);
	await page.locator('input[type=file]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer });
	await expect.poll(() => pictureWidth(page)).toBe(10);
}
export const pictureWidth = (page: Page) =>
	page.locator('.placed img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth);
