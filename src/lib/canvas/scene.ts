import RBush from 'rbush';
import { contains, intersects, pointInPolygon, union, type Point, type Rect } from './geometry.ts';
import type { PageDoc, PageObject, TextObject } from './page-doc.ts';
import { anchorsOf, inkBounds, inkLayers, inkTouches, unpackPoints, type Ink, type InkLayers } from './stroke.ts';
import type { Context2D, TileSource } from './tiles.ts';
import { inkOnDark } from './color.ts';
import { fillInk } from './grain.ts';

interface Entry {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
	id: string;
	object: PageObject;
	layers?: InkLayers;
}

/** The order ink is painted in: highlighter goes under every pen, whichever came first. */
function inkOrder(a: Entry, b: Entry): number {
	const rank = (e: Entry) => ((e.object as Ink).tool === 'highlighter' ? 0 : 1);
	return rank(a) - rank(b) || a.object.z - b.object.z;
}

/** What lies under the work on a page, and never moves by accident. */
export const isSheet = (object: PageObject) => object.t === 'pdf' || object.t === 'question';

export type Placed = Exclude<PageObject, Ink>;

const MAX_PATHS = 6000;
/** A guess used until a text box has been on screen and measured. */
const TEXT_GUESS = { w: 240, h: 28 };

const boxOf = (e: Entry): Rect => ({ x: e.minX, y: e.minY, w: e.maxX - e.minX, h: e.maxY - e.minY });

/** Where everything on the page is, kept in step with the document. */
export class Scene implements TileSource {
	private entries = new Map<string, Entry>();
	private inkTree = new RBush<Entry>();
	private placedTree = new RBush<Entry>();
	private sizes = new Map<string, { w: number; h: number }>();
	private paths = 0;
	/** Left out of the picture while a tool is moving or erasing them. */
	readonly hidden = new Set<string>();
	/** Work that a clean copy is shown in place of. It is kept, but can't be seen or touched. */
	veiled: ReadonlySet<string> = new Set();
	dark = false;

	constructor(private page: PageDoc) {
		for (const [id, object] of page.entries()) this.insert(id, object);
	}

	/** Re-reads the given objects and returns the areas of ink that need repainting. */
	refresh(ids: Iterable<string>): { ink: Rect[]; added: Entry[]; placed: boolean } {
		const ink: Rect[] = [];
		const added: Entry[] = [];
		let placed = false;
		for (const id of ids) {
			const before = this.entries.get(id);
			const object = this.page.get(id);
			if (before) {
				this.drop(before);
				if (before.object.t === 'ink') ink.push(boxOf(before));
				else placed = true;
			}
			if (!object) {
				this.sizes.delete(id);
				continue;
			}
			const entry = this.insert(id, object);
			if (object.t !== 'ink') placed = true;
			else if (before) ink.push(boxOf(entry));
			else added.push(entry);
		}
		return { ink, added, placed };
	}

	private insert(id: string, object: PageObject): Entry {
		const box = this.measure(id, object);
		const entry: Entry = {
			minX: box.x,
			minY: box.y,
			maxX: box.x + box.w,
			maxY: box.y + box.h,
			id,
			object
		};
		this.entries.set(id, entry);
		(object.t === 'ink' ? this.inkTree : this.placedTree).insert(entry);
		return entry;
	}

	private drop(entry: Entry): void {
		this.entries.delete(entry.id);
		(entry.object.t === 'ink' ? this.inkTree : this.placedTree).remove(entry);
	}

	private measure(id: string, object: PageObject): Rect {
		if (object.t === 'ink') return inkBounds(object);
		if (object.t === 'text') {
			const size = this.sizes.get(id) ?? TEXT_GUESS;
			return { x: object.x, y: object.y, w: object.w ?? size.w, h: size.h };
		}
		return { x: object.x, y: object.y, w: object.w, h: object.h };
	}

	/** Records how large a text box turned out to be on screen. */
	setTextSize(id: string, w: number, h: number): void {
		const known = this.sizes.get(id);
		if (known && Math.abs(known.w - w) < 0.5 && Math.abs(known.h - h) < 0.5) return;
		this.sizes.set(id, { w, h });
		const entry = this.entries.get(id);
		if (!entry) return;
		this.drop(entry);
		this.insert(id, entry.object);
	}

	get(id: string): PageObject | undefined {
		return this.entries.get(id)?.object;
	}

	bounds(id: string): Rect | undefined {
		const entry = this.entries.get(id);
		return entry && boxOf(entry);
	}

	*all(): Generator<[string, PageObject]> {
		for (const entry of this.entries.values()) yield [entry.id, entry.object];
	}

	/** The smallest box around everything on the page. */
	get extent(): Rect | null {
		return union([...this.entries.values()].map(boxOf));
	}

	get size(): number {
		return this.entries.size;
	}

	/** Images, PDF pages, questions, and text that touch `area`, or are among `others`. The bottom one is first. */
	placedIn(area: Rect, others: Iterable<string> = []): { id: string; object: Placed; box: Rect }[] {
		const found = new Set(this.search(this.placedTree, area));
		for (const id of others) {
			const entry = this.entries.get(id);
			if (entry && entry.object.t !== 'ink') found.add(entry);
		}
		return [...found]
			.map((e) => ({ id: e.id, object: e.object as Placed, box: boxOf(e) }))
			.sort((a, b) => a.object.z - b.object.z);
	}

	private search(tree: RBush<Entry>, area: Rect): Entry[] {
		const found = tree.search({
			minX: area.x,
			minY: area.y,
			maxX: area.x + area.w,
			maxY: area.y + area.h
		});
		return this.veiled.size > 0 ? found.filter((e) => !this.veiled.has(e.id)) : found;
	}

	isEmpty(area: Rect): boolean {
		return !this.search(this.inkTree, area).some((e) => !this.hidden.has(e.id));
	}

	/** How far down the things in an area reach, or null if it is empty. PDF pages and questions only count with `sheets`. */
	lowestIn(area: Rect, sheets: boolean, except?: string): number | null {
		const ink = this.search(this.inkTree, area).filter((e) => !this.hidden.has(e.id));
		const placed = this.search(this.placedTree, area).filter((e) => sheets || !isSheet(e.object));
		return [...ink, ...placed].reduce<number | null>(
			(lowest, e) => (e.id === except ? lowest : Math.max(lowest ?? -Infinity, e.maxY)),
			null
		);
	}

	paint(context: Context2D, area: Rect): void {
		const found = this.search(this.inkTree, area).filter((e) => !this.hidden.has(e.id));
		found.sort(inkOrder);
		for (const entry of found) this.paintInk(context, entry);
	}

	paintInk(context: Context2D, entry: Entry): void {
		const ink = entry.object as Ink;
		if (!entry.layers) {
			if (this.paths >= MAX_PATHS) {
				for (const e of this.entries.values()) delete e.layers;
				this.paths = 0;
			}
			entry.layers = inkLayers(ink);
			this.paths++;
		}
		const color = this.dark ? inkOnDark(ink.color) : ink.color;
		fillInk(context, entry.layers, color, ink.grain ? ink : null);
	}

	/** The strokes at a point, bottom one first. */
	inkAt(at: Point, radius: number): string[] {
		const area = { x: at.x - radius, y: at.y - radius, w: radius * 2, h: radius * 2 };
		return this.search(this.inkTree, area)
			.filter((e) => !this.hidden.has(e.id) && inkTouches(e.object as Ink, at, radius))
			.sort(inkOrder)
			.map((e) => e.id);
	}

	/** The nearest anchor of a drawing within `radius`, leaving out the drawings in `except`. */
	anchorAt(at: Point, radius: number, except?: ReadonlySet<string>): Point | null {
		const area = { x: at.x - radius, y: at.y - radius, w: radius * 2, h: radius * 2 };
		let best = radius;
		let found: Point | null = null;
		for (const { id, object } of this.search(this.inkTree, area)) {
			if (this.hidden.has(id) || except?.has(id)) continue;
			for (const p of anchorsOf(object as Ink)) {
				const d = Math.hypot(p.x - at.x, p.y - at.y);
				if (d <= best) [best, found] = [d, p];
			}
		}
		return found;
	}

	/** The topmost image, PDF page, or text box at a point. */
	placedAt(at: Point): { id: string; object: Placed } | undefined {
		const found = this.placedIn({ x: at.x, y: at.y, w: 0.01, h: 0.01 });
		const text = found.findLast((f) => f.object.t === 'text');
		return text ?? found.at(-1);
	}

	/** The topmost thing at a point, with ink a little easier to hit than it looks. */
	objectAt(at: Point, reach: number): { id: string; object: PageObject } | undefined {
		const ink = this.inkAt(at, reach).at(-1);
		return ink ? { id: ink, object: this.get(ink)! } : this.placedAt(at);
	}

	textAt(at: Point): { id: string; object: TextObject } | undefined {
		const found = this.placedAt(at);
		return found?.object.t === 'text' ? { id: found.id, object: found.object } : undefined;
	}

	/**
	 * What a lasso picked up: ink that is mostly inside it, and images or text that are
	 * fully inside. PDF pages and questions stay put, so notes on top of them can be circled.
	 */
	inLasso(loop: readonly Point[]): string[] {
		const xs = loop.map((p) => p.x);
		const ys = loop.map((p) => p.y);
		const area = { x: Math.min(...xs), y: Math.min(...ys), w: 0, h: 0 };
		area.w = Math.max(...xs) - area.x;
		area.h = Math.max(...ys) - area.y;
		const ids: string[] = [];
		for (const entry of this.search(this.inkTree, area)) {
			const points = unpackPoints(entry.object as Ink);
			const inside = points.filter(([x, y]) => pointInPolygon({ x, y }, loop)).length;
			if (inside * 2 >= points.length) ids.push(entry.id);
		}
		for (const entry of this.search(this.placedTree, area)) {
			if (isSheet(entry.object)) continue;
			const { minX, minY, maxX, maxY } = entry;
			const corners = [
				{ x: minX, y: minY },
				{ x: maxX, y: minY },
				{ x: maxX, y: maxY },
				{ x: minX, y: maxY }
			];
			if (corners.every((c) => pointInPolygon(c, loop))) ids.push(entry.id);
		}
		return ids;
	}

	touches(id: string, area: Rect): boolean {
		const box = this.bounds(id);
		return !!box && intersects(box, area);
	}

	covers(id: string, at: Point): boolean {
		const box = this.bounds(id);
		return !!box && contains(box, at);
	}
}
