import type { Locator } from '@playwright/test';
import { expect, test, type App } from './app.ts';

test.use({ rail: true });

const row = (app: App, name: string): Locator =>
	app.page.getByRole('treeitem').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) });

const names = (app: App) => app.page.locator('[data-row] .name').allTextContents();

async function newPage(app: App, title: string): Promise<void> {
	await app.page.getByRole('button', { name: 'New page', exact: true }).click();
	await expect(app.page.getByLabel('Page title')).toBeFocused();
	await app.page.keyboard.type(title);
	await app.page.keyboard.press('Enter');
	// Enter goes on to the first line of text.
	await app.page.keyboard.press('Escape');
	await expect(row(app, title)).toBeVisible();
}

async function nameIt(app: App, name: string): Promise<void> {
	const field = app.page.getByLabel('Name', { exact: true });
	await expect(field).toBeFocused();
	await field.fill(name);
	await field.press('Enter');
}

/** Drags one row onto a point of another. `down` runs from 0 (top) to 1 (bottom). */
async function drag(app: App, from: string, to: string, down: number, right = 0): Promise<void> {
	const a = (await row(app, from).boundingBox())!;
	const b = (await row(app, to).boundingBox())!;
	const x = a.x + 60;
	await app.page.mouse.move(x, a.y + a.height / 2);
	await app.page.mouse.down();
	await app.page.mouse.move(x + right, b.y + b.height * down, { steps: 6 });
	await app.page.mouse.up();
}

test('pages reorder, nest, and stay that way', async ({ app }) => {
	for (const title of ['One', 'Two', 'Three']) await newPage(app, title);
	expect(await names(app)).toEqual(['My notebook', 'Notes', 'Untitled page', 'One', 'Two', 'Three']);
	await drag(app, 'Three', 'One', 0.1);
	await expect.poll(() => names(app)).toEqual(['My notebook', 'Notes', 'Untitled page', 'Three', 'One', 'Two']);
	await drag(app, 'Two', 'Three', 0.9, 40);
	await expect.poll(() => names(app)).toEqual(['My notebook', 'Notes', 'Untitled page', 'Three', 'Two', 'One']);
	await app.open();
	expect(await names(app)).toEqual(['My notebook', 'Notes', 'Untitled page', 'Three', 'Two', 'One']);
	const tree = await app.call<{ page: { title: string; id: string; parent_page_id: string }[] }>('tree_load');
	const find = (t: string) => tree.page.find((p) => p.title === t)!;
	expect(find('Two').parent_page_id).toBe(find('Three').id);
});

test('Undo puts back what was moved, and nothing moves to where it is already', async ({ app }) => {
	const { page } = app;
	for (const title of ['One', 'Two', 'Three']) await newPage(app, title);
	const before = await names(app);
	await drag(app, 'Two', 'One', 0.9);
	await expect(page.locator('.ghost')).toHaveCount(0);
	expect(await names(app)).toEqual(before);
	await drag(app, 'One', 'Three', 0.9);
	await expect.poll(() => names(app)).toEqual(['My notebook', 'Notes', 'Untitled page', 'Two', 'Three', 'One']);
	await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
	await expect.poll(() => names(app)).toEqual(before);
});

test('the pen drags up and down, and the list goes on near its ends', async ({ app }) => {
	const { page } = app;
	const titles = Array.from({ length: 12 }, (_, i) => `Page ${i + 1}`);
	for (const title of titles) await newPage(app, title);
	await page.setViewportSize({ width: 1280, height: 400 });
	const list = page.locator('nav .list');
	await list.hover();
	// The list goes to a new page by itself, until someone scrolls.
	await page.mouse.wheel(0, -2000);
	await expect.poll(() => list.evaluate((l) => l.scrollTop)).toBe(0);
	const cdp = await page.context().newCDPSession(page);
	const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number, buttons = 1) =>
		cdp.send('Input.dispatchMouseEvent', {
			type, x, y, force: buttons ? 0.4 : 0, pointerType: 'pen', button: buttons || type !== 'mouseMoved' ? 'left' : 'none', buttons, clickCount: 1
		});
	const from = (await row(app, 'Untitled page').boundingBox())!;
	const [x, y] = [from.x + 60, from.y + from.height / 2];
	await pen('mouseMoved', x, y, 0);
	// Otherwise the browser takes the pen to scroll, as it does with a finger.
	await expect(row(app, 'Untitled page').locator('.main')).toHaveCSS('touch-action', 'none');
	const end = (await list.boundingBox())!;
	await pen('mousePressed', x, y);
	await pen('mouseMoved', x, end.y + end.height - 8);
	const last = page.getByLabel('New page in Notes');
	await expect(last).toBeInViewport({ ratio: 1 });
	const add = (await last.boundingBox())!;
	await pen('mouseMoved', x, add.y + 4);
	await pen('mouseReleased', x, add.y + 4, 0);
	await expect.poll(() => names(app)).toEqual(['My notebook', 'Notes', ...titles, 'Untitled page']);
});

test('a page moves to a section in another notebook with its content', async ({ app }) => {
	await newPage(app, 'Travels');
	await app.page.mouse.click(700, 400);
	await app.page.keyboard.type('Packed notes');
	await app.page.keyboard.press('Escape');
	await app.page.getByRole('button', { name: 'New notebook' }).click();
	await nameIt(app, 'Second');
	await row(app, 'Second').hover();
	await app.page.getByLabel('New section in Second').click();
	await nameIt(app, 'Target');
	await row(app, 'Notes').first().click();
	await drag(app, 'Travels', 'Target', 0.5);
	await row(app, 'Target').click();
	await expect(row(app, 'Travels')).toBeVisible();
	await expect(app.page.locator('[data-object]')).toHaveText('Packed notes');
});

test('deleting can be undone, or restored later from the trash', async ({ app }) => {
	await newPage(app, 'Keep me');
	await row(app, 'Keep me').click({ button: 'right' });
	await app.page.getByRole('menuitem', { name: 'Move to trash' }).click();
	await expect(row(app, 'Keep me')).toHaveCount(0);
	await app.page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
	await expect(row(app, 'Keep me')).toBeVisible();

	await row(app, 'Keep me').locator('.main').press('Delete');
	await expect(row(app, 'Keep me')).toHaveCount(0);
	await app.page.getByLabel('Trash').click();
	await app.page.getByRole('button', { name: 'Restore' }).click();
	await expect(row(app, 'Keep me')).toBeVisible();
});

test('what is restored from the trash brings back the section and the notebook it is in', async ({ app }) => {
	const { page } = app;
	await newPage(app, 'Keep me');
	for (const name of ['Keep me', 'Notes', 'My notebook']) {
		await row(app, name).locator('.main').press('Delete');
		await expect(row(app, name)).toHaveCount(0);
	}
	await page.getByLabel('Trash').click();
	const trash = page.getByRole('dialog', { name: 'Trash' });
	await trash.getByRole('listitem').filter({ hasText: 'Keep me' }).getByRole('button', { name: 'Restore' }).click();
	await expect(trash).toContainText('Nothing here');
	expect(await names(app)).toEqual(['My notebook', 'Notes', 'Untitled page', 'Keep me']);
	await expect(page.getByLabel('Page title')).toHaveValue('Keep me');
});

test('the name of the open page can be seen while it is edited', async ({ app }) => {
	await newPage(app, 'Before');
	await row(app, 'Before').locator('.main').dblclick();
	const field = app.page.getByLabel('Name', { exact: true });
	await expect(field).toBeFocused();
	// The paper behind the open page belongs to the row, so a covered field is not what a click meets.
	const onTop = await field.evaluate((el) => {
		const box = el.getBoundingClientRect();
		return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
	});
	expect(onTop).toBe(true);
	await nameIt(app, 'After');
	await expect(row(app, 'After')).toBeVisible();
});

test('sections take a color, a group, and a new name', async ({ app }) => {
	await row(app, 'My notebook').click({ button: 'right' });
	await app.page.getByRole('menuitem', { name: 'New section group' }).click();
	await nameIt(app, 'Semester 1');
	await drag(app, 'Notes', 'Semester 1', 0.5);
	await expect.poll(() => names(app)).toEqual(['My notebook', 'Semester 1', 'Notes', 'Untitled page']);
	await row(app, 'Notes').click({ button: 'right' });
	await app.page.getByLabel('Color rose').click();
	await row(app, 'Notes').locator('.main').press('F2');
	await nameIt(app, 'Biology');
	await expect(row(app, 'Biology')).toBeVisible();
	await row(app, 'Semester 1').click();
	await expect(row(app, 'Biology')).toHaveCount(0);
});

test('a new page goes to the end of the open section', async ({ app }) => {
	await newPage(app, 'One');
	await app.page.getByRole('button', { name: 'New page in Notes' }).click();
	await expect(app.page.getByLabel('Page title')).toBeFocused();
	await app.page.keyboard.type('Two');
	await app.page.keyboard.press('Enter');
	await expect.poll(() => names(app)).toEqual(['My notebook', 'Notes', 'Untitled page', 'One', 'Two']);
});

test('the tools work on every page that is opened after another', async ({ app }) => {
	const { page } = app;
	await newPage(app, 'One');
	for (const name of ['Untitled page', 'One', 'Untitled page']) {
		await row(app, name).click();
		await expect(page.getByLabel('Page title')).toHaveValue(name === 'One' ? 'One' : '');
		const tables = await page.locator('.box table').count();
		await page.getByRole('button', { name: 'Add a table' }).click();
		await page.getByRole('button', { name: '2 by 2' }).click();
		await expect(page.locator('.box table')).toHaveCount(tables + 1);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await page.keyboard.press('Control+z');
		await expect(page.locator('.box table')).toHaveCount(tables);
	}
});

test('a section that is pressed stays in place, and shows its pages and the one that was open last', async ({ app }) => {
	const { page } = app;
	const { notebook } = await app.call<{ notebook: { id: string }[] }>('tree_load');
	const make = (table: string, fields: object) => app.call<{ id: string }>('node_create', { table, fields });
	for (let n = 10; n < 40; n++) {
		const fields = { notebook_id: notebook[0]!.id, name: `Week ${n}`, color: 'rose', sort_key: `x${n}` };
		const { id } = await make('section', fields);
		for (const k of [1, 2, 3, 4]) await make('page', { section_id: id, title: `Week ${n}, day ${k}`, sort_key: `a${k}` });
	}
	await page.reload();
	const press = (name: string) => row(app, name).locator('.main').click();
	const top = async (name: string) => (await row(app, name).boundingBox())!.y;
	await press('Week 24');
	await press('Week 24, day 3');
	await expect(page.getByLabel('Page title')).toHaveValue('Week 24, day 3');

	// The pages of the section that was open are in sight, above the one that is pressed. They fold
	// away once the sidebar is no longer pointed at.
	await row(app, 'Week 26').scrollIntoViewIfNeeded();
	const before = await top('Week 26');
	await press('Week 26');
	await expect(row(app, 'Week 26, day 4')).toBeInViewport();
	expect(Math.abs((await top('Week 26')) - before)).toBeLessThan(1.5);
	await expect(row(app, 'Week 24, day 3')).toBeVisible();
	await page.mouse.move(800, 400);
	await expect(row(app, 'Week 24, day 3')).toHaveCount(0);
	expect(Math.abs((await top('Week 26')) - before)).toBeLessThan(1.5);

	// At the lower edge of the list, a section makes room for its pages.
	await press('Week 39');
	const list = (await page.locator('nav .list').boundingBox())!;
	await expect.poll(async () => (await top('Week 39, day 4')) + 32).toBeLessThanOrEqual(list.y + list.height);
	await press('Week 24');
	await expect(page.getByLabel('Page title')).toHaveValue('Week 24, day 3');
});

test('a double press on a section renames that one, even below the section that was open', async ({ app }) => {
	const { page } = app;
	for (const title of ['One', 'Two']) await newPage(app, title);
	await page.getByRole('button', { name: 'New notebook' }).click();
	await nameIt(app, 'Second');
	const [notes, below] = [row(app, 'Notes'), page.locator('.section')];
	await expect(below).toHaveCount(2);
	await below.first().locator('.main').click();
	await expect(row(app, 'Two')).toBeVisible();
	const { x, y, width, height } = (await below.last().boundingBox())!;
	await page.mouse.dblclick(x + width / 2, y + height / 2, { delay: 50 });
	await nameIt(app, 'Lab');
	await expect(row(app, 'Lab')).toHaveAttribute('aria-expanded', 'true');
	await expect(notes).toHaveCount(1);
});

test('a page that is found shows up in the sidebar, even in a notebook that is folded shut', async ({ app }) => {
	const { page } = app;
	await newPage(app, 'Osmosis');
	await row(app, 'Untitled page').click();
	await row(app, 'My notebook').locator('.main').click();
	await expect(row(app, 'Osmosis')).toHaveCount(0);
	await page.keyboard.press('Control+f');
	await page.keyboard.type('osmo');
	await expect(page.getByRole('option', { name: /Osmosis/ })).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(row(app, 'Osmosis')).toBeInViewport();
	await expect(row(app, 'Osmosis')).toHaveAttribute('aria-selected', 'true');
});

test('a title shows here while it is typed, and is kept when the pen goes on or InkFlow closes', async ({ app }) => {
	const { page } = app;
	const title = page.getByLabel('Page title');
	const open = page.getByRole('treeitem', { selected: true });
	const saved = async () =>
		(await app.call<{ page: { title: string }[] }>('tree_load')).page.map((p) => p.title);
	await page.getByLabel('Pen 1').click();
	await page.keyboard.press('Control+n');
	await expect(title).toBeFocused();
	await page.keyboard.type('Mito');
	await expect(open).toContainText('Mito');
	await page.keyboard.press('Escape');
	await expect(open).toContainText('Untitled page');

	await page.keyboard.press('Control+n');
	await expect(title).toBeFocused();
	await page.keyboard.type('Mitosis');
	await app.pen([[700, 400], [760, 400]]);
	await expect.poll(saved).toContain('Mitosis');
	await expect(open).toContainText('Mitosis');

	await page.keyboard.press('Control+n');
	await expect(title).toHaveValue('');
	await expect(title).toBeFocused();
	await page.keyboard.type('Meiosis');
	expect(await saved()).not.toContain('Meiosis');
	await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
	await expect.poll(saved).toContain('Meiosis');
});

test('a page that was chosen here takes the keys, so Delete removes what is selected on it', async ({ app }) => {
	const { page } = app;
	await newPage(app, 'Cells');
	await page.keyboard.press('t');
	await page.mouse.click(700, 400);
	await page.keyboard.type('Ribosome');
	await page.keyboard.press('Escape');
	await page.keyboard.press('v');
	await row(app, 'Untitled page').click();
	await expect(page.getByLabel('Page title')).toHaveValue('');
	await row(app, 'Cells').click();
	const text = page.locator('[data-object]');
	await expect(text).toHaveText('Ribosome');
	await text.click();
	await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();
	await page.keyboard.press('Delete');
	await expect(text).toHaveCount(0);
	await expect(row(app, 'Cells')).toBeVisible();

	// Without a press on the page, too.
	await row(app, 'Untitled page').click();
	await expect(page.getByLabel('Page title')).toHaveValue('');
	await row(app, 'Cells').click();
	await expect(page.getByLabel('Page title')).toHaveValue('Cells');
	await page.keyboard.press('Control+z');
	await page.keyboard.press('e');
	await expect(page.getByRole('button', { name: 'Eraser', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Delete');
	await expect(row(app, 'Cells')).toBeVisible();
});

test('the page takes the keys as soon as a search is left', async ({ app }) => {
	const { page } = app;
	const search = page.getByRole('dialog', { name: 'Search' });
	const eraser = page.getByRole('button', { name: 'Eraser', exact: true });
	for (const leave of [() => page.keyboard.press('Escape'), () => page.mouse.click(1200, 760)]) {
		await page.keyboard.press('t');
		await expect(eraser).toHaveAttribute('aria-pressed', 'false');
		await page.getByRole('button', { name: 'Search', exact: true }).click();
		await expect(search).toBeVisible();
		await leave();
		await page.keyboard.press('e');
		await expect(eraser).toHaveAttribute('aria-pressed', 'true');
		await page.keyboard.press('Control+f');
		await expect(search).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(search).toHaveCount(0);
	}
});

test('only the first look at a new page starts in its title', async ({ app }) => {
	const title = app.page.getByLabel('Page title');
	await newPage(app, 'One');
	await row(app, 'Untitled page').click();
	await expect(title).toHaveValue('');
	await row(app, 'One').click();
	await expect(title).toHaveValue('One');
	await expect(title).not.toBeFocused();
});

test('once a pen is seen, the open page keeps the button for its menu, and a pen renames it with that', async ({ app }) => {
	const { page } = app;
	const options = page.getByLabel('Options for Untitled page');
	await page.mouse.move(700, 400);
	await expect(options).toHaveCSS('opacity', '0');
	await app.pen([[700, 400], [760, 400]]);
	await expect(options).toHaveCSS('opacity', '1');
	const { width, height } = (await options.boundingBox())!;
	expect(Math.min(width, height)).toBeGreaterThanOrEqual(36);

	const tap = async (at: Locator) => {
		const { x, y, width, height } = (await at.boundingBox())!;
		await app.pen([[x + width / 2, y + height / 2]]);
	};
	await page.waitForTimeout(300);
	await tap(options);
	const rename = page.getByRole('menuitem', { name: 'Rename' });
	await expect(rename).toBeVisible();
	await page.waitForTimeout(200);
	await tap(rename);
	await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
});
