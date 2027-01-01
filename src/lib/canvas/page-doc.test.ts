import { describe, expect, test, vi } from 'vitest';
import * as Y from 'yjs';
import type { IndexChanges } from '#lib/ipc.ts';
import { PageDoc, plainText, refreshOpenPages, type Storage } from './page-doc.ts';
import { Scene } from './scene.ts';
import { packPoints, type Ink, type InkPoint } from './stroke.ts';

class Memory implements Storage {
	id = 'page';
	updates: Uint8Array[] = [];
	index: IndexChanges[] = [];
	failing = false;
	load = async () => this.updates;
	append = async (update: Uint8Array, index: IndexChanges) => {
		if (this.failing) throw new Error('disk full');
		this.updates.push(update);
		this.index.push(index);
	};
	pdfText = async () => 'from the pdf';
}

function line(page: PageDoc, points: InkPoint[]): Ink {
	return {
		t: 'ink', z: page.nextZ(), tool: 'pen', color: '#000000', width: 2, sim: false, s: 1,
		...packPoints(points)
	};
}

function write(page: PageDoc, id: string, text: string) {
	const object = page.get(id);
	if (object?.t !== 'text') throw new Error('not text');
	const paragraph = new Y.XmlElement('paragraph');
	paragraph.insert(0, [new Y.XmlText(text)]);
	object.body.insert(object.body.length, [paragraph]);
}

function words(page: PageDoc, id: string): string | undefined {
	const object = page.get(id);
	return object?.t === 'text' ? plainText(object.body) : undefined;
}

describe('a page', () => {
	test('comes back from storage as it was', async () => {
		const memory = new Memory();
		const page = await PageDoc.open(memory);
		const id = page.add(line(page, [[0, 0, 0.5], [10, 10, 0.5]]));
		const text = page.addText(5, 6);
		write(page, text, 'Osmosis');
		write(page, text, 'moves water');
		await page.close();

		const again = await PageDoc.open(memory);
		expect(again.get(id)).toMatchObject({ t: 'ink', width: 2 });
		const box = again.get(text);
		expect(box?.t === 'text' && plainText(box.body)).toBe('Osmosis\nmoves water');
		expect(memory.index.at(-1)!.put).toContainEqual({
			object_id: text, kind: 'text', text: 'Osmosis\nmoves water'
		});
	});

	test('keeps a change until it can be saved', async () => {
		const memory = new Memory();
		const page = await PageDoc.open(memory);
		const errors: (Error | null)[] = [];
		page.onsaveerror = (e) => errors.push(e);
		memory.failing = true;
		const id = page.add(line(page, [[0, 0, 0.5]]));
		await page.save();
		expect(page.unsaved).toBe(true);
		memory.failing = false;
		await page.save();
		expect(page.unsaved).toBe(false);
		expect(errors.map((e) => e?.message ?? null)).toEqual(['disk full', null]);
		expect((await PageDoc.open(memory)).get(id)).toBeDefined();
	});

	test('keeps trying after it was left, and shows the result if it is open again', async () => {
		vi.useFakeTimers();
		const memory = new Memory();
		const page = await PageDoc.open(memory);
		memory.failing = true;
		const id = page.add(line(page, [[0, 0, 0.5]]));
		await page.close();
		const again = await PageDoc.open(memory);
		expect(again.get(id)).toBeUndefined();
		memory.failing = false;
		await vi.advanceTimersByTimeAsync(3100);
		vi.useRealTimers();
		expect(memory.updates).toHaveLength(1);
		expect(again.get(id)).toBeDefined();
	});

	test('stays open while work that was started on it brings more work', async () => {
		const memory = new Memory();
		const page = await PageDoc.open(memory);
		const wait = () => new Promise((done) => setTimeout(done, 5));
		void page.hold(wait().then(() => void page.hold(wait().then(() => page.addText(0, 0)))));
		await page.close();
		expect(memory.updates).toHaveLength(1);
	});

	test('undoes one step at a time', async () => {
		const page = await PageDoc.open(new Memory());
		const a = page.step(() => page.add(line(page, [[0, 0, 0.5]])));
		const b = page.step(() => page.add(line(page, [[5, 5, 0.5]])));
		page.undo.undo();
		expect([page.get(a), page.get(b)].map(Boolean)).toEqual([true, false]);
		page.undo.redo();
		expect(page.get(b)).toBeDefined();
	});

	test('undoes a new text box together with its first words', async () => {
		const page = await PageDoc.open(new Memory());
		page.step(() => page.add(line(page, [[0, 0, 0.5]])));
		page.undo.undo();
		const id = page.addEmptyText(5, 6, null);
		expect([page.undo.canUndo(), page.undo.canRedo()]).toEqual([false, true]);
		const close = page.followText(id, true);
		page.step(() => write(page, id, 'Osmosis'));
		page.step(() => write(page, id, 'moves water'));
		close(false);
		page.undo.undo();
		expect(words(page, id)).toBe('Osmosis');
		page.undo.undo();
		expect([page.get(id), page.undo.canUndo()]).toEqual([undefined, false]);
		page.undo.redo();
		expect(words(page, id)).toBe('Osmosis');
	});

	test('forgets a new text box that stayed empty, but not what was done meanwhile', async () => {
		const page = await PageDoc.open(new Memory());
		const id = page.addEmptyText(0, 0, null);
		const close = page.followText(id, true);
		const ink = page.step(() => page.add(line(page, [[0, 0, 0.5]])));
		page.step(() => write(page, id, 'Osmosis'));
		page.undo.undo();
		close(true);
		expect([page.get(id), page.undo.canRedo()]).toEqual([undefined, false]);
		page.undo.undo();
		expect([page.get(ink), page.undo.canUndo()]).toEqual([undefined, false]);
	});

	test('brings a text that was emptied back in one step', async () => {
		const page = await PageDoc.open(new Memory());
		const id = page.addText(0, 0);
		write(page, id, 'Osmosis');
		const close = page.followText(id, false);
		page.step(() => {
			const object = page.get(id);
			if (object?.t === 'text') object.body.delete(0, 1);
		});
		close(true);
		expect(page.get(id)).toBeUndefined();
		page.undo.undo();
		expect(words(page, id)).toBe('Osmosis');
	});

	test('merges edits made on two devices', async () => {
		const [one, two] = [new Memory(), new Memory()];
		const a = await PageDoc.open(one);
		const b = await PageDoc.open(two);
		const ink = a.add(line(a, [[0, 0, 0.5]]));
		const text = b.addText(0, 0);
		await Promise.all([a.save(), b.save()]);
		// Sync puts the updates of both devices into both libraries.
		one.updates = two.updates = [...one.updates, ...two.updates];
		await refreshOpenPages(['page']);
		expect([a, b].every((p) => p.get(ink) && p.get(text))).toBe(true);
	});
});

test('a lasso takes ink that is mostly inside and leaves the rest', async () => {
	const page = await PageDoc.open(new Memory());
	const inside = page.add(line(page, [[10, 10, 0.5], [20, 20, 0.5]]));
	page.add(line(page, [[90, 90, 0.5], [300, 300, 0.5], [400, 400, 0.5]]));
	const pdf = page.add({ t: 'pdf', z: 1, asset: 'x', page: 0, x: 5, y: 5, w: 50, h: 50 });
	const scene = new Scene(page);
	const loop = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
	expect(scene.inLasso(loop)).toEqual([inside]);
	expect(scene.placedAt({ x: 30, y: 30 })?.id).toBe(pdf);
});

test('the stroke picked at a crossing is the one on top', async () => {
	const page = await PageDoc.open(new Memory());
	const across: InkPoint[] = [[0, 50, 0.5], [50, 50, 0.5], [100, 50, 0.5]];
	const first = page.add(line(page, across));
	const second = page.add(line(page, [[50, 0, 0.5], [50, 50, 0.5], [50, 100, 0.5]]));
	const marker = page.add({ ...line(page, across), tool: 'highlighter' });
	expect(new Scene(page).inkAt({ x: 50, y: 50 }, 2)).toEqual([marker, first, second]);
});
