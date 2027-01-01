import { ySyncPluginKey } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import type { IndexChanges } from '#lib/ipc.ts';
import { questionText, type QuestionObject } from '#lib/practice/question.ts';
import type { Rect } from './geometry.ts';
import type { Ink } from './stroke.ts';

export interface ImageObject {
	t: 'image';
	z: number;
	asset: string;
	x: number;
	y: number;
	w: number;
	h: number;
	/** The part of the picture that shows, as fractions of it. Missing or null shows all of it. */
	crop?: Rect | null;
}
export interface PdfObject {
	t: 'pdf';
	z: number;
	asset: string;
	/** Page of the file, counted from 0. */
	page: number;
	x: number;
	y: number;
	w: number;
	h: number;
}
/** Text lives in a nested Yjs type so that edits on two devices merge by character. */
export interface TextObject {
	t: 'text';
	z: number;
	x: number;
	y: number;
	/** Null until someone sets a width; the box then fits its content. */
	w: number | null;
	body: Y.XmlFragment;
}
export type PageObject = Ink | ImageObject | PdfObject | TextObject | QuestionObject;
export type ObjectPatch = Partial<{
	x: number;
	y: number;
	w: number | null;
	h: number;
	s: number;
	z: number;
	width: number;
	color: string;
	crop: Rect | null;
}>;

export interface Storage {
	/** The page this is for. */
	id: string;
	load(): Promise<Uint8Array[]>;
	append(update: Uint8Array, index: IndexChanges): Promise<void>;
	/** Text of one page of an imported PDF, for search. Undefined until it has been read. */
	pdfText(asset: string, page: number): Promise<string | undefined>;
}

/** Marks changes made on this device by a tool, as opposed to loading or sync. */
const TOOL = 'tool';
const SAVE_AFTER_MS = 400;
type Step = Y.UndoManager['undoStack'][number];

export function newId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(9));
	return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}

const open = new Set<PageDoc>();

/** Writes every open page now. Says whether everything is stored. */
export async function saveOpenPages(): Promise<boolean> {
	const pages = [...open];
	for (const page of pages) page.onleave();
	await Promise.all(pages.map((page) => page.save()));
	return pages.every((page) => !page.unsaved);
}

/** Shows what other devices did to pages that are open here. */
export async function refreshOpenPages(ids: string[]): Promise<void> {
	await Promise.all([...open].filter((page) => ids.includes(page.id)).map((page) => page.refresh()));
}

/** The content of one page: a map of objects in a Yjs document, saved as it changes. */
export class PageDoc {
	readonly doc = new Y.Doc();
	private objects = this.doc.getMap<unknown>('objects');
	readonly undo = new Y.UndoManager(this.objects, {
		trackedOrigins: new Set([TOOL, ySyncPluginKey]),
		captureTimeout: 600
	});
	private pending: Uint8Array[] = [];
	private touched = new Set<string>();
	private timer: ReturnType<typeof setTimeout> | undefined;
	private saving: Promise<void> = Promise.resolve();
	private lastZ = 0;
	private held: Promise<unknown> = Promise.resolve();
	private closing = false;

	/** Called when InkFlow is about to close, to put away what is only half made. */
	onleave: () => void = () => {};
	/** Called with the ids that were added, changed, or removed. */
	onchange: (ids: Set<string>) => void = () => {};
	/** Called when saving fails, and with null once it works again. */
	onsaveerror: (error: Error | null) => void = () => {};

	private constructor(private storage: Storage) {}

	static async open(storage: Storage): Promise<PageDoc> {
		const page = new PageDoc(storage);
		const updates = await storage.load();
		page.doc.transact(() => {
			for (const update of updates) Y.applyUpdate(page.doc, update, 'load');
		}, 'load');
		for (const [, object] of page.entries()) page.lastZ = Math.max(page.lastZ, object.z);
		page.doc.on('update', (update: Uint8Array, origin: unknown) => {
			if (origin === 'load' || origin === 'remote') return;
			page.pending.push(update);
			page.schedule();
		});
		page.objects.observeDeep((events) => {
			const ids = new Set<string>();
			for (const event of events) {
				if (event.path.length > 0) ids.add(String(event.path[0]));
				else for (const key of event.changes.keys.keys()) ids.add(key);
			}
			for (const id of ids) page.touched.add(id);
			page.onchange(ids);
		});
		open.add(page);
		return page;
	}

	get(id: string): PageObject | undefined {
		return read(this.objects.get(id));
	}

	*entries(): Generator<[string, PageObject]> {
		for (const [id, value] of this.objects.entries()) {
			const object = read(value);
			if (object) yield [id, object];
		}
	}

	nextZ(): number {
		this.lastZ = Math.max(this.lastZ + 0.001, Date.now());
		return this.lastZ;
	}

	/** Runs a tool's changes as one step for undo. */
	step<T>(work: () => T): T {
		this.undo.stopCapturing();
		const result = this.doc.transact(work, TOOL);
		this.undo.stopCapturing();
		return result;
	}

	add(object: Exclude<PageObject, TextObject>, id = newId()): string {
		this.doc.transact(() => this.objects.set(id, object), TOOL);
		return id;
	}

	addText(x: number, y: number, w: number | null = null): string {
		const id = newId();
		this.doc.transact(() => {
			const map = new Y.Map<unknown>();
			map.set('t', 'text');
			map.set('z', this.nextZ());
			map.set('x', x);
			map.set('y', y);
			map.set('w', w);
			map.set('body', new Y.XmlFragment());
			this.objects.set(id, map);
		}, TOOL);
		return id;
	}

	/** Adds a text box to type in. Nobody can see it while it is empty, so this is no step to undo yet. */
	addEmptyText(x: number, y: number, w: number | null): string {
		return this.doc.transact(() => this.addText(x, y, w));
	}

	/**
	 * Follows a text box while it is open. An empty one can't be seen, so undo and redo should never
	 * stop at one: a new box is one step with its first words, and it goes in one step with the last of
	 * them. The result is for when the text closes, and takes the box away if it is empty.
	 */
	followText(id: string, fresh: boolean): (empty: boolean) => void {
		const { undo } = this;
		const box = this.objects.get(id) as Y.Map<unknown>;
		const own = new Set<Step>();
		const note = ({ stackItem, changedParentTypes }: { stackItem: Step; changedParentTypes: Map<unknown, unknown> }) => {
			if (changedParentTypes.has(box)) own.add(stackItem);
		};
		undo.on('stack-item-added', note);
		return (empty) => {
			undo.off('stack-item-added', note);
			if (fresh && empty) {
				// What was typed and taken out again is gone for good.
				this.doc.transact(() => this.objects.delete(id));
				undo.undoStack = undo.undoStack.filter((step) => !own.has(step));
				undo.redoStack = undo.redoStack.filter((step) => !own.has(step));
				undo.emit('stack-cleared', [{ undoStackCleared: true, redoStackCleared: true }]);
			} else if (empty) {
				if (own.has(undo.undoStack.at(-1)!)) undo.lastChange = Date.now();
				this.remove([id]);
			} else if (fresh) {
				const first = undo.undoStack.find((step) => own.has(step));
				const made = Y.createDeleteSet();
				const { client, clock } = box._item!.id;
				made.clients.set(client, [{ clock, len: 1 }]);
				if (first) first.insertions = Y.mergeDeleteSets([made, first.insertions]);
			}
		};
	}

	patch(id: string, fields: ObjectPatch): void {
		const value = this.objects.get(id);
		if (!value) return;
		this.doc.transact(() => {
			if (value instanceof Y.Map) {
				for (const [key, v] of Object.entries(fields)) value.set(key, v);
			} else {
				this.objects.set(id, { ...(value as object), ...fields });
			}
		}, TOOL);
	}

	remove(ids: Iterable<string>): void {
		this.doc.transact(() => {
			for (const id of ids) this.objects.delete(id);
		}, TOOL);
	}

	get id(): string {
		return this.storage.id;
	}

	/** Takes in what sync has stored for this page. Changes that are here already do nothing. */
	async refresh(): Promise<void> {
		const updates = await this.storage.load();
		if (!open.has(this)) return;
		this.doc.transact(() => {
			for (const update of updates) Y.applyUpdate(this.doc, update, 'remote');
		}, 'remote');
	}

	private schedule(): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.save(), SAVE_AFTER_MS);
	}

	/** Writes everything not yet stored. Calls run one after another. */
	save(): Promise<void> {
		clearTimeout(this.timer);
		this.saving = this.saving.then(() => this.write()).then(() => this.finish());
		return this.saving;
	}

	private async write(): Promise<void> {
		if (this.pending.length === 0) return;
		const updates = this.pending;
		const touched = [...this.touched];
		this.pending = [];
		this.touched.clear();
		try {
			await this.storage.append(Y.mergeUpdates(updates), await this.indexFor(touched));
			this.onsaveerror(null);
		} catch (e) {
			// Put everything back and try again, so a full disk never loses a stroke.
			this.pending.unshift(...updates);
			for (const id of touched) this.touched.add(id);
			this.onsaveerror(e instanceof Error ? e : new Error(String(e)));
			clearTimeout(this.timer);
			this.timer = setTimeout(() => void this.save(), 3000);
		}
	}

	private async indexFor(ids: string[]): Promise<IndexChanges> {
		const index: IndexChanges = { put: [], remove: [] };
		for (const id of ids) {
			const object = this.get(id);
			if (!object) index.remove.push(id);
			else if (object.t === 'text') {
				index.put.push({ object_id: id, kind: 'text', text: plainText(object.body) });
			} else if (object.t === 'question') {
				index.put.push({ object_id: id, kind: 'text', text: questionText(object) });
			} else if (object.t === 'pdf') {
				const text = await this.storage.pdfText(object.asset, object.page);
				// Whoever reads the text adds it to search, so nothing is written here before then.
				if (text !== undefined) index.put.push({ object_id: id, kind: 'pdf', text });
			}
		}
		return index;
	}

	get unsaved(): boolean {
		return this.pending.length > 0;
	}

	/** Keeps the page open until `work` is done, even if someone has left it. */
	hold<T>(work: Promise<T>): Promise<T> {
		const settled = work.then(
			() => {},
			() => {}
		);
		this.held = Promise.all([this.held, settled]);
		return work;
	}

	/** Stores what is left and lets go of the page. If that fails, it stays and keeps trying. */
	async close(): Promise<void> {
		// Work can bring more work, such as the next of several files.
		for (let held; held !== this.held; ) {
			held = this.held;
			await held;
		}
		this.closing = true;
		await this.save();
	}

	/** Lets go of a page that was left, once everything in it is stored. */
	private async finish(): Promise<void> {
		if (!this.closing || this.unsaved || !open.delete(this)) return;
		this.undo.destroy();
		this.doc.destroy();
		// It may have been opened again before its last changes were stored.
		await refreshOpenPages([this.id]).catch(() => {});
	}
}

function read(value: unknown): PageObject | undefined {
	if (value instanceof Y.Map) {
		const body = value.get('body');
		if (value.get('t') !== 'text' || !(body instanceof Y.XmlFragment)) return undefined;
		return {
			t: 'text',
			z: Number(value.get('z')),
			x: Number(value.get('x')),
			y: Number(value.get('y')),
			w: (value.get('w') as number | null) ?? null,
			body
		};
	}
	const object = value as PageObject | undefined;
	// Skip kinds written by a newer version rather than failing on them.
	return object && ['ink', 'image', 'pdf', 'question'].includes(object.t) ? object : undefined;
}

/** One line for a row of a table, with tabs between the cells. */
function rowText(row: Y.XmlElement): string {
	return row
		.toArray()
		.map((cell) => (cell instanceof Y.XmlElement ? plainText(cell).replaceAll('\n', ' ') : ''))
		.join('\t');
}

/** Text of a rich-text body with one line per block. */
export function plainText(node: Y.XmlFragment | Y.XmlElement): string {
	const lines: string[] = [];
	let line = '';
	for (const child of node.toArray()) {
		if (child instanceof Y.XmlText) {
			for (const part of child.toDelta() as { insert: unknown }[]) {
				if (typeof part.insert === 'string') line += part.insert;
			}
		} else if (child instanceof Y.XmlElement) {
			if (child.nodeName === 'hardBreak') line += '\n';
			else {
				if (line) lines.push(line);
				line = '';
				lines.push(child.nodeName === 'tableRow' ? rowText(child) : plainText(child));
			}
		}
	}
	if (line) lines.push(line);
	return lines.join('\n');
}
