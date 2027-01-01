import { expect, test, type App } from './app.ts';
import { PNG } from './files.ts';

/** Pastes where the keys are going, as Ctrl+V does. */
const paste = (app: App, clip: { html?: string; text?: string; picture?: Buffer }) =>
	app.page.evaluate(
		({ html, text, picture }) => {
			const data = new DataTransfer();
			if (html) data.setData('text/html', html);
			if (text) data.setData('text/plain', text);
			if (picture) {
				const bytes = Uint8Array.from(atob(picture), (c) => c.charCodeAt(0));
				data.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
			}
			const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
			(document.activeElement ?? document.body).dispatchEvent(event);
		},
		{ ...clip, picture: clip.picture?.toString('base64') }
	);

test('a picture goes where the caret is, and typing goes on below it', async ({ app }) => {
	const { page } = app;
	const pictures = page.locator('[data-object] img');
	await page.mouse.click(400, 200);
	await paste(app, { picture: PNG });
	await expect(pictures).toHaveCount(1);
	await expect.poll(async () => Math.round((await pictures.boundingBox())!.x)).toBe(400);
	await expect(page.locator('.ProseMirror')).toBeFocused();
	await page.keyboard.type('Osmosis');
	await paste(app, { picture: PNG });
	await expect(pictures).toHaveCount(2);
	await expect(page.locator('.ProseMirror')).toHaveText('');
	await page.keyboard.type('Diffusion');
	await page.keyboard.press('Escape');

	const boxes = await page.locator('[data-object]').evaluateAll((all) =>
		all.map((e) => ({ is: e.textContent!.trim() || 'picture', top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().bottom }))
	);
	boxes.sort((a, b) => a.top - b.top);
	expect(boxes.map((b) => b.is)).toEqual(['picture', 'Osmosis', 'picture', 'Diffusion']);
	for (const [i, box] of boxes.slice(1).entries()) expect(box.top).toBeGreaterThanOrEqual(boxes[i]!.bottom);
});

test('a drawing goes on the page while someone types', async ({ app }) => {
	const { page } = app;
	await page.getByLabel('Pen 1').click();
	await app.pen([[300, 300], [350, 300], [400, 300]]);
	await page.keyboard.press('Control+a');
	await page.keyboard.press('Control+c');
	await page.keyboard.press('t');
	await page.mouse.click(700, 500);
	await expect(page.locator('.ProseMirror')).toBeFocused();
	await page.keyboard.press('Control+v');
	await expect.poll(() => app.inkIn(690, 480, 120, 40)).toBeGreaterThan(50);
	await expect(page.locator('.ProseMirror')).toHaveCount(0);
	expect(await app.inkIn(290, 290, 120, 20)).toBeGreaterThan(50);
});

const ENERGY = '<span class="katex"><span class="katex-mathml"><math><semantics><mi>E</mi><annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">E=mc2</span></span>';
const ARTICLE = `<h2>Mass</h2><p>It is <b>energy</b>: ${ENERGY}</p><ul><li>One</li><li>Two</li></ul>`;

for (const typing of [true, false]) {
	test(`text keeps its headings, lists, and equations (${typing ? 'while typing' : 'on the page'})`, async ({ app }) => {
		const { page } = app;
		if (typing) await page.mouse.click(400, 300);
		await paste(app, { html: ARTICLE, text: 'Mass\nIt is energy: EE = mc^2E=mc2\nOne\nTwo' });
		await page.keyboard.press('Escape');
		const text = page.locator('[data-object]');
		await expect(text.locator('h2')).toHaveText('Mass');
		await expect(text.locator('strong')).toHaveText('energy');
		await expect(text.locator('li')).toHaveText(['One', 'Two']);
		await expect(text.locator('.equation')).toHaveAttribute('aria-label', 'E = mc^2');

		// A text box copied as a whole keeps them too, here between two words.
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Control+c');
		await page.keyboard.press('t');
		await page.mouse.click(400, 600);
		await page.keyboard.type('Before');
		await page.keyboard.press('Control+v');
		await page.keyboard.press('Escape');
		await expect(text).toHaveCount(2);
		await expect(text.filter({ hasText: 'Before' }).locator('li')).toHaveText(['One', 'Two']);
	});
}
