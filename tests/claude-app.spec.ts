import { expect, test } from './app.ts';

const NOTES = `# Cellular respiration

Glucose becomes **ATP** in three steps:

1. Glycolysis, in the *cytoplasm*
2. The Krebs cycle
3. The electron transport chain

- Oxygen is the last acceptor
  - so water forms

> Fermentation needs no oxygen.

\`\`\`
C6H12O6 + 6O2
\`\`\`

See [the textbook](https://example.com).`;

test.use({ rail: true });

test('the Claude app reads a page and adds one that can be edited', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(600, 300);
	await page.keyboard.type('Osmosis moves water');
	await page.keyboard.press('Escape');
	await app.saved();

	const answers = await app.asClaudeApp([
		['search_notes', () => ({ query: 'osmosis' })],
		['read_page', (hits) => ({ page_id: /page_id ([\w-]+)/.exec(hits)![1] })],
		['list_notebooks', () => ({})],
		['create_page', (tree) => ({ section_id: /section_id ([\w-]+)/.exec(tree)![1], title: 'Respiration', markdown: NOTES })],
		['add_flashcards', (made) => ({ page_id: /page_id is ([\w-]+)/.exec(made)![1], cards: [{ front: 'Where is glycolysis?', back: 'Cytoplasm' }] })]
	]);
	expect(answers[1]).toContain('Osmosis moves water');

	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await page.getByRole('treeitem', { name: 'Respiration' }).click();
	const canvas = page.getByRole('application');
	await expect(canvas.getByRole('heading', { name: 'Cellular respiration', level: 1 })).toBeVisible();
	await expect(canvas.locator('ol > li')).toHaveCount(3);
	await expect(canvas.locator('ul ul > li')).toHaveText('so water forms');
	await expect(canvas.locator('strong')).toHaveText('ATP');
	await expect(canvas.locator('pre')).toHaveText('C6H12O6 + 6O2');
	await expect(canvas.getByRole('link', { name: 'the textbook' })).toHaveAttribute('href', 'https://example.com');
	await expect(page.getByRole('button', { name: /^Study/ })).toContainText('1');

	await canvas.getByText('The Krebs cycle').dblclick();
	await page.keyboard.press('End');
	await page.keyboard.type(' makes NADH');
	await page.keyboard.press('Escape');
	await expect(canvas.getByText('The Krebs cycle makes NADH')).toBeVisible();

	// Connected now, so the panel offers to go on in the Claude app.
	await page.getByRole('button', { name: 'Ask Claude' }).click();
	await expect(page.getByRole('button', { name: 'Ask about this page' })).toBeVisible();
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});
