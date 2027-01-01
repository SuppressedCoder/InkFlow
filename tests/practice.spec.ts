import type { Locator, Page } from '@playwright/test';
import { contrast, expect, test, type App } from './app.ts';
import type { FakeClaude } from './fake-claude.ts';
import { makePdf } from './files.ts';
import { CONE, COPY, LIMIT, MARKS, reply } from './questions.ts';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Practice' });
const space = (page: Page, part: string) => page.getByRole('group', { name: `Answer to part ${part}` });
const topOf = async (thing: Locator) => (await thing.boundingBox())!.y;

/** Makes questions and closes the panel. */
async function make(app: App, claude: FakeClaude, ...questions: object[]): Promise<void> {
	const { page } = app;
	await page.getByRole('button', { name: 'Practice' }).click();
	await page.getByLabel('What about?').fill('Related rates');
	await page.getByLabel('Exam').fill('AP Calculus AB');
	await page.getByRole('button', { name: 'Make questions' }).click();
	claude.replies.push(reply(...questions));
	await page.getByLabel('Claude API key').fill('sk-good');
	await page.getByRole('button', { name: 'Save key' }).click();
	await expect(page.getByRole('region', { name: 'Question 1' })).toBeVisible();
	await page.getByRole('button', { name: 'Close Practice' }).click();
}

/** Puts a place on the page near the top of the window. */
async function scrollTo(page: Page, thing: Locator, top = 200): Promise<void> {
	await page.mouse.move(700, 400);
	await page.mouse.wheel(0, (await topOf(thing)) - top);
	await expect.poll(async () => Math.abs((await topOf(thing)) - top)).toBeLessThan(2);
}

test('a request becomes a free-response question with room to answer', async ({ app, claude }) => {
	const { page } = app;
	await make(app, claude, CONE, LIMIT);
	const [asked] = claude.requests;
	expect(asked.model).toBe('claude-sonnet-5-6');
	const text = asked.messages[0].content.at(-1).text;
	expect(text).toContain('Write 1 free-response question.');
	expect(text).toContain('The exam is AP Calculus AB.');
	expect(text).toContain('Related rates');

	const question = page.getByRole('region', { name: 'Question 1' });
	await expect(question).toContainText('AP Calculus AB · Free response · No calculator');
	await expect(question.locator('table')).toHaveCount(1);
	await expect(question.getByAltText('Figure for question 1')).toBeVisible();
	// The room kept for each text is the room it takes.
	const tight = await page.locator('[data-block]').evaluateAll((all) => all.filter((b) => b.scrollHeight > b.clientHeight + 1).length);
	expect(tight).toBe(0);

	// Writing near the end of a space makes it taller, and what is below makes way.
	await scrollTo(page, space(page, 'a'));
	const before = (await space(page, 'a').boundingBox())!;
	const next = await topOf(space(page, 'b'));
	await page.keyboard.press('b');
	const y = before.y + before.height - 30;
	await app.pen([[500, y - 20], [540, y], [600, y - 10]]);
	await expect.poll(async () => (await space(page, 'a').boundingBox())!.height).toBeGreaterThan(before.height + 90);
	expect(await topOf(space(page, 'b'))).toBeGreaterThan(next + 90);
	expect(await app.inkIn(490, y - 40, 130, 60)).toBeGreaterThan(50);
	// One undo takes back the stroke and the room it made.
	await page.keyboard.press('Control+z');
	await expect.poll(async () => (await space(page, 'a').boundingBox())!.height).toBeCloseTo(before.height, 0);
	expect(await topOf(space(page, 'b'))).toBeCloseTo(next, 0);

	// Text can be typed there, and moves along when the space above it grows.
	await page.keyboard.press('t');
	await page.mouse.click(520, next + 40);
	await page.keyboard.type('Chain rule');
	await page.keyboard.press('Escape');
	const typed = page.locator('[data-object]').filter({ hasText: /^Chain rule$/ });
	const typedAt = await topOf(typed);
	await page.keyboard.press('b');
	await app.pen([[500, y - 20], [540, y], [600, y - 10]]);
	await expect.poll(() => topOf(typed)).toBeGreaterThan(typedAt + 90);

	await app.saved();
	await app.open();
	await expect(page.getByRole('region', { name: 'Question 1' })).toHaveCount(1);
});

test('what a question says stays in sight at its later parts', async ({ app, claude }) => {
	const { page } = app;
	await make(app, claude, CONE);
	await scrollTo(page, space(page, 'b'), 300);
	const pinned = page.getByRole('complementary', { name: 'Question 1, pinned' });
	await expect(pinned).toContainText('conical tank');
	await pinned.getByRole('button').click();
	await expect(pinned).not.toContainText('conical tank');
	await page.keyboard.press('Control+0');
	await expect(pinned).toHaveCount(0);
});

test('a multiple-choice question is answered and explained', async ({ app, claude }) => {
	const { page } = app;
	await make(app, claude, LIMIT);
	const question = page.getByRole('region', { name: 'Question 1' });
	await expect(question.getByRole('button', { name: 'Check answer' })).toBeDisabled();
	await question.getByRole('radio', { name: 'Choice A' }).click();
	await expect(question).not.toContainText('The answer is');
	expect(await contrast(question.getByRole('radio', { name: 'Choice A' }))).toBeGreaterThan(4.5);
	expect(await contrast(question.getByRole('button', { name: 'Check answer' }))).toBeGreaterThan(4.5);
	await question.getByRole('button', { name: 'Check answer' }).click();
	await expect(question).toContainText('The answer is (C).');
	await expect(question).toContainText('Claude worked this answer out');
	await question.getByRole('button', { name: 'Try again' }).click();
	await question.getByRole('radio', { name: 'Choice C' }).click();
	await question.getByRole('button', { name: 'Check answer' }).click();
	await expect(question).toContainText('Right.');
});

test('a PDF of questions is laid out without adding the file to the page', async ({ app, claude }) => {
	const { page } = app;
	await page.getByRole('button', { name: 'Practice' }).click();
	await page.getByRole('button', { name: 'Format mine' }).click();
	await panel(page).locator('input[type=file]').setInputFiles({
		name: 'Homework.pdf',
		mimeType: 'application/pdf',
		buffer: makePdf(10, (i) => `Exercise ${i + 1}`)
	});
	await expect(page.getByLabel('Last page')).toHaveValue('8');
	await page.getByLabel('First page').fill('2');
	await page.getByLabel('Last page').fill('3');
	claude.replies.push({ text: [JSON.stringify({ questions: [LIMIT], note: 'Exercise 3 has no question.' })] });
	await page.getByRole('button', { name: 'Format on this page' }).click();
	await page.getByLabel('Claude API key').fill('sk-good');
	await page.getByRole('button', { name: 'Save key' }).click();
	await expect(page.getByRole('region', { name: 'Question 1' })).toBeVisible();
	await expect(panel(page).getByRole('status')).toHaveText('Exercise 3 has no question.');
	const { content } = claude.requests[0].messages[0];
	expect(content.filter((c: { type: string }) => c.type === 'image')).toHaveLength(2);
	const { text } = content.at(-1);
	expect(text).toContain('[Page 2]\nExercise 2');
	expect(text).not.toContain('Exercise 4');
	expect(text).toContain("Don't write new ones");
	await expect(page.getByLabel(/PDF page/)).toHaveCount(0);
});

test('a question moves and goes away with the work on it', async ({ app, claude }) => {
	const { page } = app;
	await make(app, claude, CONE);
	await scrollTo(page, space(page, 'a'));
	const { x, y } = (await space(page, 'a').boundingBox())!;
	await page.keyboard.press('b');
	await app.pen([[x + 40, y + 40], [x + 90, y + 60], [x + 140, y + 40]]);
	await page.keyboard.press('v');
	await page.mouse.click(x + 300, y + 120);
	await app.drag([[x + 300, y + 120], [x + 360, y + 180]]);
	await expect.poll(async () => (await space(page, 'a').boundingBox())!.x).toBeCloseTo(x + 60, 0);
	expect(await app.inkIn(x + 90, y + 90, 120, 50)).toBeGreaterThan(50);
	await page.keyboard.press('Delete');
	await expect(page.getByRole('region', { name: 'Question 1' })).toHaveCount(0);
	expect(await app.inkIn(x + 90, y + 90, 120, 50)).toBe(0);
	await page.keyboard.press('Control+z');
	await expect(page.getByRole('region', { name: 'Question 1' })).toHaveCount(1);
});

test('Claude scores the work and writes its feedback under each part', async ({ app, claude }) => {
	const { page } = app;
	await make(app, claude, CONE, LIMIT);
	const question = page.getByRole('region', { name: 'Question 1' });
	await scrollTo(page, space(page, 'a'));
	const button = question.getByRole('button', { name: 'Check my work' });
	await scrollTo(page, button, 500);
	await button.click();
	await expect(question.getByRole('alert')).toContainText('Write your work in the boxes first');
	await scrollTo(page, space(page, 'a'));
	const { x, y } = (await space(page, 'a').boundingBox())!;
	await page.keyboard.press('b');
	await app.pen([[x + 40, y + 40], [x + 90, y + 60], [x + 140, y + 40]]);
	const b = (await space(page, 'b').boundingBox())!;
	await page.keyboard.press('t');
	await page.mouse.click(b.x + 40, b.y + 30);
	await page.keyboard.type('Units are cubic feet per minute');
	await page.keyboard.press('Escape');
	const typed = page.locator('[data-object]').filter({ hasText: /^Units are/ });
	const gap = (await topOf(typed)) - b.y;

	claude.replies.push({ text: [JSON.stringify(MARKS)] });
	await scrollTo(page, button, 500);
	await button.click();
	const feedback = question.getByRole('group', { name: 'Feedback on part b' });
	await expect(feedback).toContainText('1 of 2 points');
	await expect(feedback).toContainText('forgot the chain rule');
	await expect(feedback).toContainText('Hard to read: the exponent');
	await expect(question.locator('footer')).toContainText('3 of 4 points');
	const { content } = claude.requests.at(-1).messages[0];
	expect(content.map((c: { type: string }) => c.type)).toEqual(['image', 'text']);
	expect(content[1].text).toContain('<answer part="a">\nHandwriting: image 1\n</answer>');
	expect(content[1].text).toContain('Typed:\nUnits are cubic feet per minute');
	expect(content[1].text).toContain('1. Chain rule');
	// The work stays in its box, below the feedback on the part before.
	expect((await topOf(typed)) - (await topOf(space(page, 'b')))).toBeCloseTo(gap, 0);
	const tight = await page.locator('[data-block]').evaluateAll((all) => all.filter((e) => e.scrollHeight > e.clientHeight + 1).length);
	expect(tight).toBe(0);

	await scrollTo(page, feedback, 300);
	await feedback.getByRole('button', { name: 'Worked answer' }).click();
	await expect(question).toContainText('Claude worked this answer out');
	await page.keyboard.press('Control+z');
	await expect(question).not.toContainText('Claude worked this answer out');

	// Feedback on work that has changed says so.
	await expect(question).not.toContainText('Your work has changed');
	await scrollTo(page, space(page, 'b'));
	const now = (await space(page, 'b').boundingBox())!;
	await page.keyboard.press('b');
	await app.pen([[now.x + 40, now.y + 100], [now.x + 90, now.y + 110], [now.x + 140, now.y + 100]]);
	await expect(feedback).toContainText('Your work has changed since');
	await expect(question.getByRole('group', { name: 'Feedback on part a' })).not.toContainText('Your work has changed');
	await page.keyboard.press('Control+z');
	await expect(feedback).not.toContainText('Your work has changed');

	// One undo takes all of the feedback back.
	await page.keyboard.press('Control+z');
	await expect(feedback).toHaveCount(0);
	expect((await topOf(typed)) - (await topOf(space(page, 'b')))).toBeCloseTo(gap, 0);
});

test('messy work gets a clean copy, and Raw always brings the original back', async ({ app, claude }) => {
	const { page } = app;
	await make(app, claude, CONE);
	const question = page.getByRole('region', { name: 'Question 1' });
	await scrollTo(page, question, 60);
	const { x, y } = (await space(page, 'a').boundingBox())!;
	const ink = () => app.inkIn(x + 2, y + 2, 600, 190);
	const write = (dy: number) => app.pen([[x + 40, y + dy], [x + 90, y + dy + 20], [x + 140, y + dy]]);
	await page.keyboard.press('b');
	await write(40);
	const written = await ink();
	expect(written).toBeGreaterThan(50);

	const press = (name: string) => question.getByRole('button', { name, exact: true }).dispatchEvent('click');
	await expect(question.getByRole('button', { name: 'Raw' })).toHaveCount(0);
	claude.replies.push({ text: [JSON.stringify(COPY)] });
	await press('Tidy up');
	await expect(space(page, 'a').locator('.katex-display')).toHaveCount(3);
	await expect.poll(ink).toBe(0);
	// Nothing was written in part b, so nothing is shown there.
	await expect(space(page, 'b')).toHaveText('');
	expect(claude.requests.at(-1).messages[0].content.at(-1).text).not.toContain('Correct expression');

	await press('Raw');
	await expect.poll(ink).toBe(written);
	await expect(space(page, 'a').locator('.katex-display')).toHaveCount(0);
	await press('Edited');
	await expect.poll(ink).toBe(0);

	// The feedback is under the work in both views, and is about the original.
	claude.replies.push({ text: [JSON.stringify(MARKS)] });
	await press('Check my work');
	await expect(question.getByRole('group', { name: 'Feedback on part a' })).toContainText('2 of 2 points');
	expect(claude.requests.at(-1).messages[0].content[0].type).toBe('image');
	await press('Raw');
	await expect(question.getByRole('group', { name: 'Feedback on part a' })).toBeVisible();
	await press('Edited');

	// The eraser can't reach what isn't shown.
	await page.keyboard.press('Shift+E');
	await app.drag([[x + 30, y + 50], [x + 150, y + 50]]);
	// Writing on the copy goes back to the original, and the copy is out of date.
	await page.keyboard.press('b');
	await write(90);
	await expect.poll(ink).toBeGreaterThan(written * 1.5);
	await expect(question).toContainText('Edited is out of date');

	await app.saved();
	await app.open();
	await expect(question.getByRole('button', { name: 'Raw' })).toHaveAttribute('aria-pressed', 'true');
});

test('one undo takes a clean copy away', async ({ app, claude }) => {
	const { page } = app;
	await make(app, claude, CONE);
	const question = page.getByRole('region', { name: 'Question 1' });
	await scrollTo(page, question, 60);
	const { x, y } = (await space(page, 'a').boundingBox())!;
	await page.keyboard.press('b');
	await app.pen([[x + 40, y + 40], [x + 90, y + 60], [x + 140, y + 40]]);
	claude.replies.push({ text: [JSON.stringify(COPY)] });
	await question.getByRole('button', { name: 'Tidy up' }).dispatchEvent('click');
	await expect(question.getByRole('button', { name: 'Edited' })).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Control+z');
	await expect(question.getByRole('button', { name: 'Edited' })).toHaveCount(0);
	await expect.poll(() => app.inkIn(x + 2, y + 2, 600, 190)).toBeGreaterThan(50);
});
