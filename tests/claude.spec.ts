import { expect, test, type App } from './app.ts';
import { makePdf } from './files.ts';

async function openPanel(app: App): Promise<void> {
	await app.page.keyboard.press('Control+j');
	await app.page.getByLabel('Claude API key').fill('sk-good');
	await app.page.getByRole('button', { name: 'Save key' }).click();
	await expect(app.page.getByLabel('Question')).toBeFocused();
}

test('a wrong key is explained and a good one is accepted', async ({ app }) => {
	await app.page.keyboard.press('Control+j');
	await app.page.getByLabel('Claude API key').fill('sk-bad');
	await app.page.getByRole('button', { name: 'Save key' }).click();
	await expect(app.page.getByRole('alert')).toContainText('didn\'t accept your API key');
	await app.page.getByLabel('Claude API key').fill('sk-good');
	await app.page.getByRole('button', { name: 'Save key' }).click();
	await expect(app.page.getByRole('button', { name: 'Summarize this page' })).toBeVisible();
});

test('answers cite the page, render math, and can go onto it', async ({ app, claude }) => {
	const { page } = app;
	await page.locator('input[type=file]').setInputFiles({
		name: 'Slides.pdf',
		mimeType: 'application/pdf',
		buffer: makePdf(6, (i) => `Osmosis slide ${i + 1}`)
	});
	await expect
		.poll(async () => (await app.call<unknown[]>('search', { query: 'osmosis', limit: 9 })).length)
		.toBe(6);
	await openPanel(app);
	const hits = await app.call<{ object_id: string; snippet: string }[]>('search', { query: 'slide 5', limit: 1 });
	const id = hits[0]!.object_id.slice(0, 5);
	claude.replies.push({
		text: ['## Osmosis\nWater moves **down** its gradient ', `[[${id}]]. So $\\Psi = \\Psi_s$`, ' costs $5 today.']
	});
	await page.keyboard.type('What is osmosis?');
	await page.keyboard.press('Enter');
	const answer = page.locator('.answer');
	await expect(answer.locator('strong')).toHaveText('down');
	await expect(answer.locator('.katex')).toHaveCount(1);
	await expect(answer).toContainText('costs $5 today.');
	await expect(page.getByLabel('Question')).toHaveValue('');

	const [asked] = claude.requests;
	expect(asked.system[1].text).toContain('from="Page 5 of Slides.pdf">\nOsmosis slide 5');
	const [image, text] = asked.messages.at(-1).content;
	expect(image.source.media_type).toBe('image/jpeg');
	expect(text.text).toBe('What is osmosis?');

	await answer.getByRole('button', { name: 'p. 5' }).click();
	await expect(page.getByLabel('PDF page 5', { exact: true })).toBeInViewport({ ratio: 0.4 });
	await page.getByRole('button', { name: 'Add to page' }).click();
	await expect(page.locator('[data-object] h2')).toHaveText('Osmosis');
	await expect(page.locator('[data-object]').filter({ hasText: 'gradient' }).locator('.equation')).toHaveAttribute(
		'aria-label',
		'\\Psi = \\Psi_s'
	);
	// It is selected there to be moved, but the next question is about the page.
	await expect(page.getByLabel('Question')).toHaveAttribute('placeholder', 'Ask about this page');

	await app.saved();
	await app.open();
	await page.keyboard.press('Control+j');
	await expect(page.locator('.answer')).toContainText('Water moves');
});

test('hard questions step up, and a smarter model is one press away', async ({ app, claude }) => {
	const { page } = app;
	await openPanel(app);
	claude.replies.push({ handOver: true }, { text: ['Sonnet says hi.'] }, { text: ['Opus says hi.'] });
	await page.keyboard.type('Prove it');
	await page.keyboard.press('Enter');
	await expect(page.locator('footer')).toContainText('Sonnet');
	await page.getByRole('button', { name: 'Ask a smarter model' }).click();
	await expect(page.locator('footer').last()).toContainText('Opus');
	expect(claude.requests.map((r) => r.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6']);
});

test('a diagram is shown safely and added as a picture', async ({ app, claude }) => {
	const { page } = app;
	await openPanel(app);
	claude.replies.push({
		text: ['Here:\n```svg\n<svg viewBox="0 0 200 100"><script>window.bad = 1</script>', '<circle cx="50" cy="50" r="40"/></svg>\n```\nDone <img src=x onerror="window.bad=1">.']
	});
	await page.getByRole('button', { name: 'Draw a diagram of the main idea' }).click();
	await page.getByRole('button', { name: 'Add diagram to page' }).click();
	await expect(page.locator('[data-object] img')).toBeVisible();
	expect(await page.evaluate(() => 'bad' in window)).toBe(false);
	await expect(page.locator('.answer img')).toHaveCount(1);
});

test('stopping keeps what was written, and a lasso narrows the question', async ({ app, claude }) => {
	const { page } = app;
	await page.keyboard.press('b');
	await app.pen([[200, 300], [260, 330], [320, 300]]);
	await page.keyboard.press('q');
	await app.drag([[150, 250], [380, 250], [380, 380], [150, 380], [150, 250]]);
	await openPanel(app);
	await expect(page.getByText('About your selection')).toBeVisible();
	claude.replies.push({ text: ['First half,', ' second half.'], pause: 5000 });
	await page.keyboard.type('What is this?');
	await page.keyboard.press('Enter');
	await expect(page.locator('.answer')).toContainText('First half,');
	await page.getByRole('button', { name: 'Stop' }).click();
	await expect(page.locator('footer')).toBeVisible();
	await expect(page.locator('.answer')).toHaveText('First half,');
	const content = claude.requests[0].messages[0].content;
	expect(content[0].type).toBe('image');
	expect(content[1].text).toContain('<selection>');
});

test('the picture Claude gets has text and ink where they are on the page', async ({ app, claude }) => {
	const { page } = app;
	await page.keyboard.press('Control+\\');
	await page.mouse.click(400, 300);
	await page.keyboard.type('Label');
	await page.keyboard.press('Escape');
	await page.keyboard.press('b');
	await app.pen([[400, 400], [450, 405], [500, 400]]);
	await openPanel(app);
	await page.keyboard.type('?');
	await page.keyboard.press('Enter');
	await expect(page.locator('.answer')).toBeVisible();
	const canvas = (await page.getByLabel('Page canvas').boundingBox())!;
	const data = claude.requests[0].messages[0].content[0].source.data;
	const dark = await page.evaluate(
		async ({ data, canvas, spots }) => {
			const image = new Image();
			image.src = `data:image/jpeg;base64,${data}`;
			await image.decode();
			const k = image.width / canvas.width;
			const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
			context.drawImage(image, 0, 0);
			return spots.map(([x, y, w, h]) => {
				const area = [x! - canvas.x, y! - canvas.y, w!, h!].map((v) => v * k);
				const { data } = context.getImageData(area[0]!, area[1]!, area[2]!, area[3]!);
				let n = 0;
				for (let i = 0; i < data.length; i += 4) if (data[i]! < 120) n++;
				return n;
			});
		},
		{ data, canvas, spots: [[400, 288, 60, 24], [400, 390, 100, 25], [280, 100, 100, 400]] }
	);
	expect(dark[0]).toBeGreaterThan(50);
	expect(dark[1]).toBeGreaterThan(50);
	expect(dark[2]).toBe(0);
});
