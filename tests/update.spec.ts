import type { Locator } from '@playwright/test';
import { expect, test } from './app.ts';

test.use({ rail: true, viewport: { width: 960, height: 1440 } });

/** How many lines the words of a button take, and whether they and the button stay inside. */
const fit = (button: Locator) =>
	button.evaluate((e) => {
		const words = document.createRange();
		words.selectNodeContents(e);
		const text = words.getBoundingClientRect();
		const box = e.getBoundingClientRect();
		const around = e.parentElement!.getBoundingClientRect();
		return {
			lines: new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size,
			wordsInside: text.left >= box.left && text.right <= box.right && text.top >= box.top && text.bottom <= box.bottom,
			buttonInside: box.left >= around.left && box.right <= around.right && box.bottom <= around.bottom
		};
	});
const fits = { lines: 1, wordsInside: true, buttonInside: true };

for (const large of [false, true]) {
	for (const width of [200, 264, 440]) {
		test(`the words fit on the update button in a sidebar ${width} wide${large ? ', with large buttons' : ''}`, async ({ app }) => {
			const { page, bridge } = app;
			await app.call('setting_set', { key: 'ui.railWidth', value: width });
			await app.call('setting_set', { key: 'ink.penSeen', value: large });
			// The desktop app, with an update to install and a sync problem that takes up more room.
			await page.addInitScript((bridge) => {
				const answers: Record<string, unknown> = {
					'plugin:app|version': '0.1.0',
					'plugin:event|listen': 1,
					update_on: true,
					update_fetch: '0.1.1',
					sync_status: { email: 'a@example.com', busy: false, synced_at: null, problem: 'Offline.' }
				};
				const invoke = async (cmd: string, args: { request?: unknown }) => {
					if (cmd !== 'invoke_core') return answers[cmd] ?? null;
					const response = await fetch(`${bridge}/invoke`, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(args.request)
					});
					if (!response.ok) throw await response.json();
					return response.json();
				};
				const metadata = { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } };
				Object.assign(globalThis, {
					isTauri: true,
					__TAURI_INTERNALS__: { invoke, metadata, transformCallback: () => 1, convertFileSrc: (path: string) => path }
				});
			}, bridge);
			await app.open();
			await app.settings('General');
			await page.getByRole('button', { name: 'Check now' }).click();
			const inSettings = page.getByRole('dialog').getByRole('button', { name: 'Restart to update' });
			expect.soft(await fit(inSettings)).toEqual(fits);
			await page.keyboard.press('Escape');

			const inMessage = page.getByRole('status').getByRole('button', { name: 'Restart to update' });
			expect.soft(await fit(inMessage)).toEqual(fits);

			// The sidebar starts hidden in a window this narrow.
			await page.keyboard.press('Control+\\');
			const sidebar = page.getByRole('navigation', { name: 'Notebooks' });
			await expect(sidebar.getByRole('button', { name: 'Not synced' })).toBeVisible();
			expect.soft(await fit(sidebar.getByRole('button', { name: 'Restart to update' }))).toEqual(fits);
		});
	}
}
