import { expect, test } from './app.ts';

test('the settings have parts, which the arrow keys go through', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Control+,');
	const settings = page.getByRole('dialog', { name: 'Settings' });
	// A ring around "Close" would be the first thing to see.
	await expect(settings).toBeFocused();
	await expect(settings.getByRole('radio', { name: 'Match system' })).toBeVisible();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(settings.getByRole('tab', { name: 'General' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowDown');
	await expect(settings.getByRole('tab', { name: 'Writing' })).toBeFocused();
	await expect(settings.getByRole('tabpanel', { name: 'Writing' })).toBeVisible();
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('ArrowUp');
	await expect(settings.getByRole('tabpanel', { name: 'Keys' })).toContainText('Show or hide the sidebar');
});

test('InkFlow starts in the theme that was chosen, without a flash of the other one', async ({ app }) => {
	const { page } = app;
	await page.addInitScript(() => {
		const seen: (string | undefined)[] = [];
		Object.assign(window, { seen });
		const look = () => seen.push(document.documentElement?.dataset.theme);
		new MutationObserver(look).observe(document, { attributeFilter: ['data-theme'], subtree: true });
	});
	const themes = () => page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)]);
	await app.open();
	expect(await themes()).toEqual(['light']);

	await app.settings('General');
	await page.getByRole('radio', { name: 'Dark' }).click();
	await app.open();
	expect(await themes()).toEqual(['dark']);

	// Without a choice, it is the theme of the system.
	await app.settings('General');
	await page.getByRole('radio', { name: 'Match system' }).click();
	await page.emulateMedia({ colorScheme: 'dark' });
	await app.open();
	expect(await themes()).toEqual(['dark']);
	await page.emulateMedia({ colorScheme: 'light' });
	await app.open();
	expect(await themes()).toEqual(['light']);
});
