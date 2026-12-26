import { expect, test } from './app.ts';

test('marked words become a card that can be studied', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(300, 300);
	await page.keyboard.type('Osmosis: water moving through a membrane');
	await page.keyboard.press('Control+a');
	await page.keyboard.press('Control+Shift+K');
	await expect(page.getByLabel('Front')).toHaveValue('Osmosis');
	await expect(page.getByLabel('Back')).toHaveValue('water moving through a membrane');
	await page.keyboard.press('Control+Enter');
	await page.getByLabel('Front').fill('Euler’s identity?');
	await page.getByLabel('Back').fill('$e^{i\\pi} + 1 = 0$');
	await page.getByRole('button', { name: 'Add card' }).click();
	const panel = page.getByRole('complementary', { name: 'Flashcards' });
	await expect(panel.getByRole('article')).toHaveCount(2);
	await expect(panel.locator('.katex')).toHaveCount(1);
	await expect(panel.getByRole('button', { name: 'note' })).toHaveCount(1);

	await panel.getByRole('button', { name: 'Study 2 cards' }).click();
	const study = page.getByRole('dialog', { name: 'Study flashcards' });
	await expect(study).toContainText('Osmosis');
	await expect(study).not.toContainText('membrane');
	await page.keyboard.press('Space');
	await expect(study.getByRole('button', { name: 'Good, back in 10 min' })).toBeVisible();
	await expect(study).toContainText('water moving through a membrane');
	await page.keyboard.press('4');
	await expect(study).toContainText('Euler');
	await expect(study).toContainText('1 left');

	await page.keyboard.press('z');
	await expect(study).toContainText('2 left');
	await expect(study).toContainText('water moving through a membrane');
	await page.keyboard.press('4');
	// A new card that was only just learned comes back in the same sitting.
	for (const wait of ['10 min', /\d+ days/]) {
		await expect(study.getByRole('button', { name: 'Show answer' })).toBeVisible();
		await page.keyboard.press('Space');
		await expect(study.getByRole('button', { name: /^Good/ })).toContainText(wait);
		await page.keyboard.press('3');
	}
	await expect(study).toContainText('3 answers, 100% remembered');
	await page.keyboard.press('Escape');
	await expect(panel.getByRole('button', { name: /^Study/ })).toHaveCount(0);
});

test('a card learned just before the day ends still comes back', async ({ app }) => {
	const { page } = app;
	await page.getByRole('button', { name: 'Flashcards' }).click();
	await page.getByRole('button', { name: 'New card' }).click();
	await page.keyboard.type('One');
	await page.keyboard.press('Tab');
	await page.keyboard.type('Eins');
	await page.keyboard.press('Control+Enter');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Study 1 card' }).click();
	const study = page.getByRole('dialog', { name: 'Study flashcards' });
	await expect(study).toContainText('One');
	// On this clock the day is over before the card is due again.
	await page.clock.setFixedTime(Date.now() - 2 * 24 * 60 * 60 * 1000);
	await page.keyboard.press('Space');
	await page.keyboard.press('3');
	await expect(study.getByRole('button', { name: 'Show answer' })).toBeVisible();
	await expect(study).toContainText('1 left');
});

test('cards can be changed, deleted, and brought back', async ({ app }) => {
	const { page } = app;
	await page.getByRole('button', { name: 'Flashcards' }).click();
	await page.getByRole('button', { name: 'New card' }).click();
	await page.keyboard.type('One');
	await page.keyboard.press('Tab');
	await page.keyboard.type('Eins');
	await page.keyboard.press('Control+Enter');
	await page.keyboard.press('Escape');
	const card = page.getByRole('article');
	await expect(card).toContainText('One');
	await expect(card).toContainText('Eins');
	await card.getByRole('button', { name: 'Edit card' }).click();
	await page.getByLabel('Back').fill('Uno');
	await page.getByRole('button', { name: 'Save card' }).click();
	await expect(card).toContainText('Uno');
	await card.getByRole('button', { name: 'Delete card' }).click();
	await expect(card).toHaveCount(0);
	await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
	await expect(card).toHaveCount(1);
});

test('Claude drafts cards that can be sorted out first', async ({ app, claude }) => {
	const { page } = app;
	await page.mouse.click(300, 300);
	await page.keyboard.type('Mitochondria make ATP');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Flashcards' }).click();
	await page.getByRole('button', { name: 'Make with Claude' }).click();
	const drafts = [
		{ front: 'What do mitochondria make?', back: 'ATP', source: '' },
		{ front: 'Too easy?', back: 'Yes', source: '' }
	];
	claude.replies.push({ text: [JSON.stringify({ cards: drafts })] });
	await page.getByLabel('Claude API key').fill('sk-good');
	await page.getByRole('button', { name: 'Save key' }).click();
	const suggested = page.getByRole('region', { name: 'Suggested cards' });
	await suggested.getByLabel('Keep card 2').uncheck();
	await suggested.getByLabel('Back of card 1').fill('ATP, from glucose');
	await suggested.getByRole('button', { name: 'Add 1 card' }).click();
	await expect(page.getByRole('article')).toHaveText(/ATP, from glucose/);
	expect(claude.requests[0].system[1].text).toContain('Mitochondria make ATP');
});
