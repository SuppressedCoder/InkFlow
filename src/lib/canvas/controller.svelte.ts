import { DOMParser as ProseMirrorParser } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { cellAround, CellSelection, inSameTable } from '@tiptap/pm/tables';
import { flushSync } from 'svelte';
import { cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import type { Editor } from '@tiptap/core';
import { textSchema } from '#lib/editor/schema.ts';
import { emptyTable, hasTable, NEW_COLUMN, scaleTables } from '#lib/editor/table.ts';
import { settings } from '#lib/settings.svelte.ts';
import { AT_BOTTOM, coveredBy } from '#lib/ui/bar-place.ts';
import { frame, PHONE } from '#lib/ui/frame.svelte.ts';
import { tools, type ToolName } from '#lib/tools.svelte.ts';
import {
	between, isSameView, MIN_ZOOM, pan, toPage, toScreen, viewRect, zoomAt, zoomStop, type Camera
} from './camera.ts';
import { inkOnDark } from './color.ts';
import { copyObjects, pasteObject, type ObjectCopy } from './clipboard.ts';
import { cropOf, fullRect } from './crop.ts';
import { edgeSpeed, setOff } from './edge.ts';
import { contains, grow, intersects, union, type Point, type Rect } from './geometry.ts';
import { LatencyMeter } from './latency.ts';
import { plainText, type PageDoc, type PageObject } from './page-doc.ts';
import { isSheet, Scene, type Placed } from './scene.ts';
import { answerArea, digest, heightOf, partAt, shiftAt, type QuestionObject } from '#lib/practice/question.ts';
import { corner, flatten, length } from './bezier.ts';
import { anchorsThrough, segmentAt, smooth } from './curve.ts';
import { keepOnPaper, LEFT, onPaper, roomOn, startOf, TOP, zoomToFit, type Paper } from './paper.ts';
import { PenPath, type OpenPath } from './pen-path.svelte.ts';
import { findRoom } from './room.ts';
import { lineBox, shifted, shiftInk, STILL, type Shift } from './shift.ts';
import { follow, outline, recognize, type Shape } from './shapes.ts';
import { Steps } from './steps.svelte.ts';
import { anchorsOf, asInk, inkBounds, inkLayers, layersOf, packPoints, pencilPressure, unpackPoints, type Ink, type InkPoint } from './stroke.ts';
import { COAST_MS, coasted, coastTime, Swipe } from './swipe.ts';
import { TileCache } from './tiles.ts';
import { fillInk } from './grain.ts';
import { penIsNear, screenIsFaster } from './faster-screen.ts';
import { WetInk, type PenStyle } from './wet-ink.ts';

export interface Canvases {
	root: HTMLElement;
	ink: HTMLCanvasElement;
	active: HTMLCanvasElement;
	wet: HTMLCanvasElement;
}

/** The side or corner of the selection that is pulled: -1 for left and top, 1 for right and bottom. */
export interface Side {
	x: -1 | 0 | 1;
	y: -1 | 0 | 1;
}

/** An anchor that the pointer has snapped to, and what a click there does. */
export interface Snap extends Point {
	does: 'anchor' | 'close' | 'finish';
}

/** A curve being placed or changed with the Curve tool. Its knots are in page coordinates. */
export interface OpenCurve {
	/** The finished curve that this changes, or null for a new one. */
	id: string | null;
	knots: Point[];
	closed: boolean;
	/** The knot that was pressed last. */
	active: number;
	changed: boolean;
	/** How a finished curve looks. A new one looks like the pen that was used last. */
	style: PenStyle | null;
}

type Gesture =
	| { kind: 'knot'; from: Point; moved: boolean; added: boolean; before: () => void }
	| { kind: 'path' }
	| { kind: 'ink' }
	| { kind: 'erase'; ids: Set<string>; last: Point }
	| { kind: 'lasso' }
	| { kind: 'move'; from: Point; moved: boolean; copy?: boolean; anchor?: Point | null }
	| { kind: 'marquee'; from: Point }
	| { kind: 'resize'; from: Point; box: Rect; side: Side }
	| { kind: 'pan'; swipe: Swipe }
	| { kind: 'zoom'; from: Point; start: Camera; moved: boolean }
	| { kind: 'click'; from: Point; start: PointerEvent };

/** Which questions show their clean copy, for when a page is opened again. */
const editedOn = new Map<string, ReadonlySet<string>>();

const HOME: Camera = { x: -72, y: -56, z: 1 };
/** The least width of a text box. */
export const NARROWEST = 60;
/** How long the page takes to get somewhere by itself. */
const GLIDE_MS = 220;
/** The same for one step of a mouse wheel. */
const WHEEL_MS = 140;
const ERASER_RADIUS = 9;
/** Up to this many strokes keep their thickness on screen while a side is pulled. */
const MOST_EXACT = 60;
const TAP_DISTANCE = 5;
/** This much is seen beyond the end of what is marked before the page stops, in pixels. */
const SEEN = 48;
/** How long a press stays in one place to open the menu, in milliseconds. */
const MENU_MS = 550;
/** How close to an anchor the pointer snaps to it, in pixels of the screen. */
const SNAP_DISTANCE = 9;
/** How long a pen rests at the end of a rough shape before it becomes a clean one. */
const HOLD_MS = 450;
/** A resting hand still moves this much. */
const HOLD_DISTANCE = 4;
/** Smaller drawings, such as letters, never turn into shapes. */
const LEAST_SHAPE = 36;
/** Writing this close to the end of an answer space makes it taller, by a few lines. */
const ANSWER_MARGIN = 48;
const ANSWER_STEP = 96;
/** Work this far beside a question belongs to it, and moves along when the question grows. */
const BESIDE = 640;
/** Below this width a page opens zoomed out, so a line of text fits. */
const NARROW = 760;
/** Text that starts further to the right than this is beside the main text. */
const ASIDE = 200;
/** The title of a page with its date. */
const TITLE_HEIGHT = 58;
/** How wide text gets before it wraps. The text box has the same limit. */
const LINE_WIDTH = 560;
const RAW = typeof window !== 'undefined' && 'onpointerrawupdate' in window;

/** Whether a wheel turns in steps, as most mice do. */
const isStep = (e: WheelEvent & { wheelDelta?: number }): boolean =>
	e.deltaMode === 1 || (!!e.wheelDelta && e.wheelDelta % 120 === 0);

export const latency = new LatencyMeter();

/** Everything that happens between a pointer and one open page. */
export class PageController {
	readonly scene: Scene;
	private tiles: TileCache;
	private wet!: WetInk;
	private canvases!: Canvases;

	camera = $state.raw<Camera>(HOME);
	/** What the page is laid out on, or null for an infinite canvas. */
	paper = $state.raw<Paper | null>(null);
	/** False until the page has a view to go back to, or someone moves around. */
	private viewed = false;
	placed = $state.raw<{ id: string; object: Placed; box: Rect }[]>([]);
	selection = $state.raw<ReadonlySet<string>>(new Set());
	selectionBox = $state.raw<Rect | null>(null);
	/** A move or resize that has been started but not saved yet. */
	shift = $state.raw<Shift | null>(null);
	lasso = $state.raw<Point[] | null>(null);
	/** Whether the lasso is drawn by hand, and not a box pulled open with Select. */
	looping = $state(false);
	/** Whether the selection was made with the button of the pen, which can then also move it. */
	heldByButton = $state(false);
	/** The menu for the selection or an empty place: where it opens in the window, and on the page. */
	menu = $state.raw<{ x: number; y: number; at: Point } | null>(null);
	private waiting: ReturnType<typeof setTimeout> | undefined;
	editing = $state<string | null>(null);
	/** A picture being cropped: all of it, and the part to keep. Both are in page coordinates. */
	cropping = $state.raw<{ id: string; full: Rect; keep: Rect } | null>(null);
	/** Where the caret should go when a text box opens, in client coordinates. Null is the end. */
	caret: Point | 'start' | null = null;
	/** The open text box's editor, while the caret is in a table. */
	tableEditor = $state.raw<Editor | null>(null);
	/** The open text box's editor. */
	textEditor = $state.raw<Editor | null>(null);
	eraser = $state.raw<Point | null>(null);
	curve = $state.raw<OpenCurve | null>(null);
	private curveSteps = $state.raw(new Steps<OpenCurve>());
	/** Where the next point of a curve would go. */
	private ahead: Point | null = null;
	/** The anchor that lights up because the pointer has snapped to it. */
	snap = $state.raw<Snap | null>(null);
	private texts = new Set<() => void>();
	readonly pen = new PenPath(() => this.redraw());
	/** Whether the page has steps to take back, or to do again. */
	private steps = $state.raw({ back: false, forward: false });
	width = $state(0);
	height = $state(0);
	private dpr = 1;

	private gesture: Gesture | null = null;
	private pointer: number | null = null;
	private pointerType = '';
	private rect = new DOMRect();
	private touches = new Map<number, Point>();
	/** The one finger that moves the page. */
	private swipe: Swipe | null = null;
	private spaceHeld = $state(false);
	private frame = 0;
	private zoomedAt = 0;
	private placedStale = true;
	private penSeenAt = -Infinity;

	constructor(
		readonly page: PageDoc,
		readonly pageId: string
	) {
		this.scene = new Scene(page);
		this.scene.dark = settings.dark;
		this.tiles = new TileCache(this.scene);
		this.edited = editedOn.get(pageId) ?? this.edited;
		this.veil();
		page.onchange = (ids) => this.contentChanged(ids);
		const undoChanged = () => {
			this.steps = { back: page.undo.canUndo(), forward: page.undo.canRedo() };
		};
		page.undo.on('stack-item-added', undoChanged);
		page.undo.on('stack-item-popped', () => {
			undoChanged();
			this.showRetraced();
		});
		page.undo.on('stack-cleared', undoChanged);
	}

	attach(canvases: Canvases): () => void {
		this.canvases = canvases;
		this.wet = new WetInk(canvases.wet, canvases.root);
		const { root } = canvases;
		const observer = new ResizeObserver(() => this.resize());
		observer.observe(root);
		this.resize();
		requestAnimationFrame(() => (this.onScreen = true));

		const stop = new AbortController();
		const on = <K extends keyof HTMLElementEventMap>(
			type: K,
			run: (e: HTMLElementEventMap[K]) => void,
			options: AddEventListenerOptions = {}
		) => root.addEventListener(type, run, { ...options, signal: stop.signal });
		on('pointerdown', (e) => this.down(e));
		on('pointermove', (e) => this.move(e));
		if (RAW) {
			root.addEventListener('pointerrawupdate', (e) => this.rawMove(e as PointerEvent), {
				signal: stop.signal
			});
		}
		on('pointerup', (e) => this.up(e));
		on('pointercancel', (e) => this.cancel(e));
		on('dblclick', (e) => this.doubleClick(e));
		on('pointerleave', () => {
			this.eraser = null;
			this.snap = null;
			if (!this.ahead && !this.pen.ahead) return;
			this.ahead = null;
			this.pen.ahead = null;
			this.redraw();
		});
		on('wheel', (e) => this.wheel(e), { passive: false });
		return () => {
			stop.abort();
			observer.disconnect();
			cancelAnimationFrame(this.frame);
			this.stopGliding();
			this.tiles.clear();
		};
	}

	// Drawing the view

	private resize(): void {
		const { root, ink, active, wet } = this.canvases;
		// A page that nobody has moved yet fits the new size too, such as after turning the screen.
		const { untouched } = this;
		this.rect = root.getBoundingClientRect();
		this.width = this.rect.width;
		this.height = this.rect.height;
		this.dpr = window.devicePixelRatio || 1;
		for (const canvas of [ink, active, wet]) {
			const w = Math.max(1, Math.round(this.width * this.dpr));
			const h = Math.max(1, Math.round(this.height * this.dpr));
			if (canvas.width !== w) canvas.width = w;
			if (canvas.height !== h) canvas.height = h;
		}
		if (untouched && this.width > 0) this.setCameraSilently(this.start);
		this.camera = this.keep(this.camera);
		this.placedStale = true;
		this.showCaret();
		// Drawn now, not on the next frame, because resizing a canvas clears it.
		this.draw();
	}

	redraw(): void {
		this.frame ||= requestAnimationFrame(() => this.draw());
	}

	private draw(): void {
		cancelAnimationFrame(this.frame);
		this.frame = 0;
		const { ink } = this.canvases;
		const settled = performance.now() - this.zoomedAt > 140;
		const context = ink.getContext('2d')!;
		const more = this.tiles.draw(context, this.camera, this.dpr, ink.width, ink.height, settled);
		if (this.placedStale) {
			this.placedStale = false;
			const view = viewRect(this.camera, this.width, this.height);
			// What is held is in sight, however far away it was before.
			const others = this.measured ? [this.measured] : this.shift ? this.selection : [];
			this.placed = this.scene.placedIn(grow(view, 200 / this.camera.z), others);
		}
		this.drawActive();
		if (more) this.redraw();
	}

	/** Paints the selected ink where it is being dragged to. */
	private drawActive(): void {
		const { active } = this.canvases;
		const context = active.getContext('2d')!;
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, active.width, active.height);
		const k = this.camera.z * this.dpr;
		context.setTransform(k, 0, 0, k, -this.camera.x * k, -this.camera.y * k);
		if (this.curve) this.drawCurve(context, this.curve);
		if (this.pen.path) this.drawPath(context, this.pen.path);
		if (!this.shift) return;
		const { shift } = this;
		const inks = this.selectedInks.filter(([id]) => !this.scene.veiled.has(id)).map(([, ink]) => ink);
		// Many strokes are stretched as pictures while they move, which is quicker.
		const exact = shift.sx !== shift.sy && inks.length <= MOST_EXACT;
		if (!exact) {
			const { origin, dx, dy, sx, sy } = shift;
			context.translate(origin.x + dx, origin.y + dy);
			context.scale(sx, sy);
			context.translate(-origin.x, -origin.y);
		}
		for (const ink of inks) {
			const shown = exact ? shiftInk(ink, shift) : ink;
			const color = this.scene.dark ? inkOnDark(ink.color) : ink.color;
			fillInk(context, inkLayers(shown), color, ink.grain ? shown : null);
		}
	}

	setDark(dark: boolean): void {
		if (this.scene.dark === dark) return;
		this.scene.dark = dark;
		this.tiles.clear();
		this.redraw();
	}

	/** Goes up with every change to the page. */
	private version = $state(0);

	private contentChanged(ids: Set<string>): void {
		const { undoing, redoing } = this.page.undo;
		if (undoing || redoing) for (const id of ids) this.retraced.set(id, this.scene.bounds(id));
		this.version++;
		this.extent = undefined;
		const { ink, added, placed } = this.scene.refresh(ids);
		for (const area of ink) this.tiles.invalidate(area);
		for (const entry of added) {
			const isHighlighter = (entry.object as Ink).tool === 'highlighter';
			const area = {
				x: entry.minX,
				y: entry.minY,
				w: entry.maxX - entry.minX,
				h: entry.maxY - entry.minY
			};
			this.tiles.append(area, (context) => {
				if (isHighlighter) context.globalCompositeOperation = 'destination-over';
				this.scene.paintInk(context, entry);
			});
		}
		if (placed) this.placedStale = true;
		if (this.edited.size > 0) {
			this.showNewWork(ids);
			this.veil();
		}
		if ([...this.selection].some((id) => !this.scene.get(id))) {
			this.select([...this.selection].filter((id) => this.scene.get(id)));
		} else if (this.selection.size > 0) this.measureSelection();
		if (this.editing && !this.scene.get(this.editing)) this.editing = null;
		if (this.cropping && ids.has(this.cropping.id)) this.cropping = null;
		if (this.found && ids.has(this.found.id)) this.found = null;
		if (this.curve?.id && ids.has(this.curve.id)) this.dropCurve();
		if (this.pen.path?.id && ids.has(this.pen.path.id)) this.dropPath();
		this.redraw();
	}

	/** What a step back or forward changes, and where it was before. */
	private retraced = new Map<string, Rect | undefined>();

	/** Brings what Undo or Redo changed into view if none of it is, or the place where it was. */
	private showRetraced(): void {
		const boxes = [...this.retraced].map(([id, was]) => this.scene.bounds(id) ?? was).filter((b) => !!b);
		this.retraced.clear();
		const all = union(boxes);
		const { camera } = this;
		const seen = grow(viewRect(camera, this.clear, this.height), -24 / camera.z);
		if (!all || this.width === 0 || boxes.some((b) => intersects(seen, b))) return;
		this.glideTo(this.viewOf(all, camera.z));
	}

	/** Has a text box on screen report its size when asked. Returns how to stop that. */
	watchText(measure: () => void): () => void {
		this.texts.add(measure);
		return () => this.texts.delete(measure);
	}

	textMeasured(id: string, w: number, h: number): void {
		if (this.shift && this.selection.has(id)) {
			// A pull goes by the size that the text had before it.
			this.laidOut.set(id, { w, h });
			if (this.oneText) this.pulled = { w, h };
			return;
		}
		this.scene.setTextSize(id, w, h);
		this.extent = undefined;
		// The bar beside a text goes by its size.
		this.placedStale = true;
		this.redraw();
		if (this.selection.has(id)) this.measureSelection();
		if (this.editing === id) this.makeRoom(this.scene.bounds(id)!, id);
	}

	// Moving around

	setCamera(camera: Camera): void {
		this.stopGliding();
		this.show(this.keep(camera));
	}

	private show(camera: Camera): void {
		if (camera.z !== this.camera.z) {
			this.zoomedAt = performance.now();
			setTimeout(() => this.redraw(), 160);
		}
		this.camera = camera;
		this.viewed = true;
		this.placedStale = true;
		this.redraw();
		// What is held stays under the pointer, however the page is moved.
		if (this.marks) this.marks();
		else if (this.holds && this.heldBy) this.move(this.heldBy);
	}

	/** Whether a drag is under way that goes on while the page moves below it. */
	private get holds(): boolean {
		const { gesture } = this;
		if (gesture?.kind === 'move') return gesture.moved;
		return gesture?.kind === 'marquee' || gesture?.kind === 'resize' || !!this.marks;
	}
	/** The last event of the drag under way. */
	private heldBy: PointerEvent | null = null;
	private comingAlong = 0;

	/** Moves the page along for as long as something is held close to an edge of what is in sight. */
	private comeAlong(): void {
		if (this.comingAlong || !this.edgePull) return;
		const start = performance.now();
		let last = start;
		const step = (now: number) => {
			const pull = this.edgePull;
			this.comingAlong = pull ? requestAnimationFrame(step) : 0;
			if (!pull) return;
			const way = Math.min(50, now - last) * setOff(now - start);
			last = now;
			if (way <= 0) return;
			this.setCamera(this.beyond(this.camera, pull.x * way, pull.y * way));
			this.draw();
		};
		this.comingAlong = requestAnimationFrame(step);
	}

	private get edgePull(): Point | null {
		if (!this.holds) return null;
		const { camera, clear, height, lastAt, pressedAt } = this;
		const { x, y } = edgeSpeed(lastAt, { x: 0, y: 0, w: clear, h: height });
		// Marking goes as far as there is something to mark.
		const all = this.marks ? this.editing && this.scene.bounds(this.editing) : this.gesture?.kind === 'marquee' && this.contents;
		const [first, last] = all
			? [toScreen(camera, all), toScreen(camera, { x: all.x + all.w, y: all.y + all.h })]
			: [{ x: -Infinity, y: -Infinity }, { x: Infinity, y: Infinity }];
		// What was picked up close to an edge stays there until it is pulled towards it.
		const along = (pull: number, by: number, first: number, last: number, end: number) =>
			by * Math.sign(pull) >= TAP_DISTANCE && (pull < 0 ? first < SEEN : last > end - SEEN) ? pull : 0;
		const pull = {
			x: along(x, lastAt.x - pressedAt.x, first.x, last.x, clear),
			y: along(y, lastAt.y - pressedAt.y, first.y, last.y, height)
		};
		return pull.x || pull.y ? pull : null;
	}

	/** Marks text up to the pointer again, while a drag marks it. */
	private marks: (() => void) | null = null;

	/**
	 * Goes along with a drag that marks text in the open box from this press on, also past an edge
	 * of the page. The browser marks text by itself whenever the pointer moves, if it `knows` of the press.
	 */
	followMarking(e: PointerEvent, knows = true): void {
		if (e.pointerType === 'touch' || e.button !== 0) return;
		this.rect = this.canvases.root.getBoundingClientRect();
		this.lastAt = this.pressedAt = this.local(e);
		const stop = new AbortController();
		const end = () => {
			this.marks = null;
			stop.abort();
		};
		let from: number | undefined;
		const go = (e: PointerEvent) => {
			if (e.buttons === 0) return end();
			this.lastAt = this.local(e);
			if (distance(this.pressedAt, this.lastAt) < TAP_DISTANCE) return;
			this.marks = () => (from = this.markTo(e, from));
			if (!knows) this.marks();
			this.comeAlong();
		};
		addEventListener('pointermove', go, { signal: stop.signal });
		for (const over of ['pointerup', 'pointercancel', 'blur']) addEventListener(over, end, { signal: stop.signal });
	}

	/** Marks the open text up to a place in the window, from `from` or where the mark begins now. Returns that. */
	private markTo({ clientX, clientY }: PointerEvent, from?: number): number | undefined {
		const editor = this.textEditor;
		if (!editor || editor.isDestroyed) return from;
		const { view, state } = editor;
		const { doc, selection } = state;
		from ??= selection instanceof CellSelection ? selection.$anchorCell.pos + 1 : selection.anchor;
		const { left, right, top, bottom } = view.dom.getBoundingClientRect();
		const within = (at: number, from: number, to: number) => Math.max(from + 1, Math.min(at, to - 1));
		const at = view.posAtCoords({
			left: within(clientX, left, right),
			top: within(clientY, Math.max(top, this.rect.top), Math.min(bottom, this.rect.bottom))
		});
		if (!at) return from;
		const [start, end] = [doc.resolve(from), doc.resolve(at.pos)];
		const [cell, other] = [cellAround(start), cellAround(end)];
		const marked =
			cell && other && cell.pos !== other.pos && inSameTable(cell, other)
				? new CellSelection(cell, other)
				: TextSelection.between(start, end);
		if (!marked.eq(selection)) view.dispatch(state.tr.setSelection(marked));
		return from;
	}

	private gliding = 0;
	/** Where the page is on its way to by itself. */
	private goal: Camera | null = null;
	/** Whether it goes on from a flick. */
	private coasting = false;
	/** Whether anyone has seen the page yet. Until then there is nothing to move. */
	private onScreen = false;

	private stopGliding(): void {
		cancelAnimationFrame(this.gliding);
		this.goal = null;
		this.coasting = false;
	}

	/**
	 * Moves the page there in a moment, unless someone moves it meanwhile. To a place that is out
	 * of sight it goes at once, as what rushes by on the way would show nothing.
	 */
	private glideTo(camera: Camera, ms = GLIDE_MS): void {
		const from = this.camera;
		const to = this.keep(camera);
		const view = (c: Camera) => viewRect(c, this.width, this.height);
		const still = prefersReducedMotion.current || !this.onScreen || !intersects(view(from), view(to));
		this.glide(to, still ? 0 : ms, (t) => between(from, to, cubicOut(t / ms)));
	}

	/** Goes on after a flick with this speed, slower and slower, as far as there is something to see. */
	private coast(speed: Point): void {
		const from = this.camera;
		const { z } = from;
		const to = this.keep(this.beyond(from, -speed.x * COAST_MS, -speed.y * COAST_MS));
		const way = { x: (from.x - to.x) * z, y: (from.y - to.y) * z };
		const ms = Math.max(coastTime(way.x, speed.x), coastTime(way.y, speed.y));
		if (ms === 0) return;
		this.glide(to, ms, (t) => pan(from, coasted(way.x, speed.x, t), coasted(way.y, speed.y, t)));
		this.coasting = true;
	}

	/** Shows the views of a way, each after so many milliseconds, until the page is there. */
	private glide(to: Camera, ms: number, way: (t: number) => Camera): void {
		this.stopGliding();
		this.goal = to;
		const start = performance.now();
		const step = (now: number) => {
			const t = Math.max(0, now - start);
			const there = t >= ms;
			this.show(there ? to : way(t));
			if (!there) this.gliding = requestAnimationFrame(step);
			else {
				this.stopGliding();
				// The zoom stays as it is now, so ink gets sharp right away.
				this.zoomedAt = -Infinity;
			}
			// Now, and not on the next frame, or ink would trail behind text.
			this.draw();
		};
		if (ms === 0) step(start);
		else this.gliding = requestAnimationFrame(step);
	}

	/** The box around everything on the page, worked out again after a change. */
	private extent: Rect | null | undefined;
	private get everything(): Rect | null {
		if (this.extent === undefined) this.extent = this.scene.extent;
		return this.extent;
	}

	/** The nearest view that shows the paper. On an infinite canvas, every view will do. */
	private keep(camera: Camera): Camera {
		if (!this.paper || this.width === 0) return camera;
		const { paper, everything, width } = this;
		return keepOnPaper(camera, paper, everything, width, this.covered.top, width - this.clear);
	}

	/** Lays the page out anew. What is on it stays where it is. */
	setPaper(paper: Paper | null): void {
		if (paper === this.paper) return;
		this.paper = paper;
		if (this.width === 0) return;
		if (this.scene.size === 0) return this.setCamera(this.start);
		if (!paper) return;
		this.setCamera({ ...this.camera, z: Math.min(this.camera.z, zoomToFit(paper, this.width)) });
	}

	/** Brings paper back to the middle once the window that it was moved aside for is closed. */
	settle(): void {
		const to = this.goal ?? this.camera;
		if (this.width > 0 && this.keep(to).x !== to.x) this.glideTo(to);
	}

	/** Keeps what is in sight where it is while the top of the page moves down by this much, or up. */
	topMoved(by: number): void {
		if (this.width === 0) return;
		const { camera } = this;
		const y = camera.y + by / camera.z;
		// A title in sight is not pushed out of it.
		this.setCamera({ ...camera, y: camera.y < 40 ? Math.min(y, Math.max(camera.y, this.start.y)) : y });
	}

	/** Whether nothing is on the page yet. */
	get empty(): boolean {
		void this.version;
		return this.scene.size === 0;
	}

	/** Restores a view before the page is on screen. */
	setCameraSilently(camera: Camera): void {
		this.camera = camera;
		this.viewed = true;
	}

	zoomTo(zoom: number): void {
		const middle = { x: this.clear / 2, y: this.height / 2 };
		this.glideTo(zoomAt(this.goal ?? this.camera, middle, zoom));
	}

	/** Makes everything this many times as large. Steps that follow each other quickly add up. */
	zoomBy(factor: number): void {
		this.zoomTo((this.goal ?? this.camera).z * factor);
	}

	/** One click with the Zoom tool, at a point of the screen that stays where it is. */
	private zoomStep(at: Point, out: boolean): void {
		this.glideTo(zoomAt(this.camera, at, zoomStop(this.camera.z, out)));
	}

	/** The box around everything on the page, and around its title at the top left. */
	private get contents(): Rect {
		void this.version;
		const { paper } = this;
		const title = paper ? { x: LEFT, y: TOP, w: paper.w, h: 1 } : { x: 0, y: 0, w: 1, h: 1 };
		// What is being dragged counts where it is now.
		const held = this.shift && this.selected;
		return union([this.everything, title, held].filter((b) => !!b))!;
	}

	/** Shows everything on the page at once, as close to where it starts as that allows. */
	fitAll(): void {
		if (!this.everything) return this.goHome();
		const { start, covered } = this;
		const { x, y, w, h } = this.contents;
		const [side, top, bottom] = [40, covered.top + 4, covered.bottom + 26];
		const fit = Math.min((this.clear - 2 * side) / w, (this.height - top - bottom) / h);
		const z = Math.max(MIN_ZOOM, Math.min(1, fit));
		this.glideTo({
			x: Math.min(x - side / z, Math.max(x + w - (this.clear - side) / z, (start.x * start.z) / z)),
			y: Math.min(y - top / z, Math.max(y + h - (this.height - bottom) / z, (start.y * start.z) / z)),
			z
		});
	}

	/** The bar of the text that is being typed, in the view. */
	typingBar: Rect | null = null;

	/** Moves the page so that typing stays in sight, clear of the toolbar, its bar, and a keyboard. */
	showCaret(): void {
		const marked = this.editing ? window.getSelection() : null;
		if (!marked?.focusNode) return;
		const { focusNode: node, focusOffset } = marked;
		// Only the end that moves, as what is marked may be taller than the view.
		const caret = document.createRange();
		caret.setStart(node, focusOffset);
		const line = node instanceof Element ? (node.children[focusOffset] ?? node) : caret;
		const { left, top, bottom } = line.getBoundingClientRect();
		if (!top && !bottom) return;
		const at = this.local({ clientX: left, clientY: top });
		const low = at.y + bottom - top;
		const { covered, typingBar: bar } = this;
		const lowest = this.height - (this.typesOnScreen ? 16 : covered.bottom);
		const [first, last] = [16, this.clear - 24];
		const hidden = at.y < covered.top || (bar && intersects(bar, { ...at, w: 1, h: low - at.y }));
		// The bar then fits above the line.
		const highest = covered.top + (bar ? bar.h + 24 : 0);
		const dy = low > lowest ? lowest - low : hidden ? highest - at.y : 0;
		const dx = at.x > last ? last - at.x : at.x < first ? first - at.x : 0;
		if (dx || dy) this.setCamera(pan(this.camera, dx, dy));
	}

	/** How much of the top and bottom of the view to leave free, for the toolbar and for some air. */
	get covered(): { top: number; bottom: number } {
		// On a phone the toolbar stays at the bottom.
		return coveredBy(frame.phone ? AT_BOTTOM : settings.get('ui.toolbar'), this.height);
	}

	/** How much of the right side of the view lies behind an open window. */
	behind = $state(0);
	/** The width that is in sight. Where a window covers nearly all of it, there is none to prefer. */
	get clear(): number {
		const left = this.width - this.behind;
		return left < 240 ? this.width : left;
	}

	/** How far the title reaches. */
	titleWidth = $state(0);
	/** The title and its date in the view, for what should not cover them. */
	get titleBox(): Rect {
		const { z } = this.camera;
		return { ...toScreen(this.camera, { x: 0, y: 0 }), w: this.titleWidth * z, h: TITLE_HEIGHT * z };
	}

	/** Whether a pen came down a moment ago, so that a touch is more likely the hand that holds it. */
	get justWrote(): boolean {
		return performance.now() - this.penSeenAt < 1200;
	}

	/** Whether an on-screen keyboard has taken so much room that the tools step aside. */
	get typesOnScreen(): boolean {
		return !!this.editing && frame.height < 480 && settings.touchOnly;
	}

	goHome(): void {
		this.glideTo(this.start);
	}

	/** Shows the end of what is on the page. */
	goToEnd(): void {
		const { camera, covered, contents, start } = this;
		const end = contents.y + contents.h - (this.height - covered.bottom - 26) / camera.z;
		this.glideTo({ ...camera, y: Math.max((start.y * start.z) / camera.z, end) });
	}

	/** Moves over the page by this many pixels of the view, from where it is already going. */
	scroll(dx: number, dy: number): void {
		this.glideTo(this.beyond(this.goal ?? this.camera, dx, dy));
	}

	/** The view this many pixels further on, or less, so that something on the page stays in sight. */
	private beyond(from: Camera, dx: number, dy: number): Camera {
		const { z } = from;
		const { x, y, w, h } = this.contents;
		const first = this.firstAt(z);
		const along = (at: number, by: number, first: number, last: number) =>
			by < 0 ? Math.max(at + by / z, Math.min(at, first)) : Math.min(at + by / z, Math.max(at, last));
		return {
			x: dx ? along(from.x, dx, first.x, x + w - 120 / z) : from.x,
			y: dy ? along(from.y, dy, first.y, y + h - 120 / z) : from.y,
			z
		};
	}

	/** Where the page begins with this zoom: at its title, or at what lies above it or to its left. */
	private firstAt(z: number): Point {
		const { start } = this;
		const { x, y } = this.everything ?? { x: Infinity, y: Infinity };
		return { x: Math.min(start.x * start.z, x * z - 48) / z, y: Math.min(start.y * start.z, y * z - 48) / z };
	}

	/** How much of the page lies above and below what is in sight, in pixels of the view. */
	get scrolled(): { above: number; below: number } {
		const { camera, contents, covered, height } = this;
		const { y, z } = camera;
		return {
			above: Math.max(0, (y - this.firstAt(z).y) * z),
			below: Math.max(0, (contents.y + contents.h - y) * z + covered.bottom + 56 - height)
		};
	}

	/** How many pages the longest file on the page has. */
	filePages(): number {
		let most = 0;
		for (const [, object] of this.scene.all()) if (object.t === 'pdf') most = Math.max(most, object.page + 1);
		return most;
	}

	/** Moves down by a screenful, or up by minus one. A little of what was in sight stays there. */
	turn(screens: number): void {
		const { covered } = this;
		this.scroll(0, screens * (this.height - covered.top - covered.bottom - 48));
	}

	/** Whether nobody has moved or zoomed the page since it was opened. */
	get untouched(): boolean {
		return !this.viewed || isSameView(this.camera, this.keep(this.start));
	}

	/** The view of a page that was just opened. */
	private get start(): Camera {
		const { top } = this.covered;
		if (this.paper) {
			const z = zoomToFit(this.paper, this.width);
			return { x: startOf(this.paper, this.clear, z), y: TOP - top / z, z };
		}
		if (this.width >= NARROW) return { ...HOME, y: -top - 20 };
		let right = 1;
		for (const [id, object] of this.scene.all()) {
			// What is beside the text may stay out of sight. To show it, everything would get tiny.
			if ((isSheet(object) || object.t === 'text') && object.x < ASIDE) {
				right = Math.max(right, object.x + this.scene.bounds(id)!.w);
			}
		}
		// By the width, as the page is measured before the window around it knows that it is a phone's.
		const margin = this.width < PHONE ? 20 : 48;
		const z = Math.max(0.5, Math.min(1, (this.width - margin - 16) / right));
		return { x: -margin / z, y: -top / z, z };
	}

	/** An object that a card or a citation led to, outlined for a moment. */
	pointedAt = $state.raw<{ id: string; box: Rect } | null>(null);
	/** Words that a search led to. They stay marked until the page is used. */
	found = $state.raw<{ id: string; boxes: Rect[] } | null>(null);

	/** The text that is laid out although it may be out of sight. */
	private measured: string | undefined;

	/** The element of a text, wherever it is on the page. Its size is known from then on. */
	textBox(id: string): HTMLElement | null {
		this.measured = id;
		this.placedStale = true;
		this.draw();
		flushSync();
		this.measureTexts();
		this.measured = undefined;
		this.placedStale = true;
		this.redraw();
		return this.canvases.root.querySelector(`[data-object="${CSS.escape(id)}"]`);
	}

	/**
	 * Brings an object into view, or the part of it that is at `at`. The page only moves sideways
	 * as far as it takes to see all of it. With `mark`, the object is pointed out.
	 */
	reveal(id: string, { mark = false, at }: { mark?: boolean; at?: Rect } = {}): void {
		if (this.scene.get(id)?.t === 'text') this.textBox(id);
		const box = this.scene.bounds(id);
		if (!box) return;
		if (mark) this.pointedAt = { id, box };
		const z = Math.min((this.clear - 80) / Math.max(1, box.w), Math.max(1, this.camera.z));
		this.glideTo(this.viewOf(box, z, at));
	}

	/** The view with a box in its middle, or with the part of it that is at `at`. Of a tall one, its top. */
	private viewOf(box: Rect, z: number, at?: Rect): Camera {
		const { clear, height, start } = this;
		const usual = (start.x * start.z) / z;
		const beyond = box.x + box.w + 40 / z - clear / z;
		const tall = box.h * z > height - 120;
		const y = at
			? at.y + at.h / 2 - (height * 0.4) / z
			: tall
				? box.y - 40 / z
				: box.y + box.h / 2 - height / 2 / z;
		return {
			x: Math.min(Math.max(usual, beyond), box.x - 40 / z),
			y: Math.max(this.firstAt(z).y, y),
			z
		};
	}

	/** Where the canvas is in the window. */
	get screenRect(): DOMRect {
		return this.canvases.root.getBoundingClientRect();
	}

	private wheelAt = -Infinity;
	private inSteps = false;

	private wheel(e: WheelEvent): void {
		e.preventDefault();
		if (this.gesture && !this.holds) return;
		const unit = e.deltaMode === 1 ? 24 : 1;
		// A trackpad moves smoothly by itself, even if one of its many moves is as long as a step.
		const goesOn = e.timeStamp - this.wheelAt < 60;
		this.inSteps = isStep(e) && (this.inSteps || !goesOn);
		this.wheelAt = e.timeStamp;
		const from = (this.inSteps && this.goal) || this.camera;
		const go = (to: Camera) => (this.inSteps ? this.glideTo(to, WHEEL_MS) : this.setCamera(to));
		if (e.ctrlKey || e.metaKey) {
			// Trackpad pinches arrive as small ctrl+wheel steps, mouse wheels as big ones.
			const step = Math.max(-60, Math.min(60, e.deltaY * unit));
			return go(zoomAt(from, this.local(e), from.z * Math.exp(-step * 0.006)));
		}
		const sideways = e.shiftKey && e.deltaX === 0;
		const dx = sideways ? e.deltaY : e.deltaX;
		const dy = sideways ? 0 : e.deltaY;
		go(pan(from, -dx * unit, -dy * unit));
	}

	holdSpace(held: boolean): void {
		this.spaceHeld = held;
	}

	/** The tool the next press will use, for the cursor. */
	get effectiveTool(): ToolName {
		return this.spaceHeld ? 'pan' : tools.current;
	}

	// Pointers

	private local(e: { clientX: number; clientY: number }): Point {
		return { x: e.clientX - this.rect.x, y: e.clientY - this.rect.y };
	}

	at(e: { clientX: number; clientY: number }): Point {
		return toPage(this.camera, this.local(e));
	}

	private down(e: PointerEvent): void {
		if (e.pointerType === 'pen') penIsNear();
		if ((e.target as Element).closest('[data-ui]')) return;
		// The next click with the Zoom tool goes on from where the last one is taking the page.
		if (this.goal && this.effectiveTool === 'zoom') this.setCamera(this.goal);
		const { coasting } = this;
		this.stopGliding();
		this.rect = this.canvases.root.getBoundingClientRect();
		if (e.pointerType === 'pen') {
			// Whatever a resting hand was doing ends when the pen comes down.
			this.penSeenAt = performance.now();
			this.touches.clear();
			this.swipe = null;
			this.tapAt = null;
			if (this.pointer !== null && this.pointerType === 'touch') this.abandon();
		}
		this.lastButton = e.pointerType === 'mouse' ? e.button : null;
		if (e.pointerType === 'touch' && !this.touchDown(e, coasting)) return;
		if (this.pointer !== null) return;
		if (e.pointerType === 'mouse' && e.button === 2) return;
		if (this.cropping && !this.spaceHeld && e.button !== 1) {
			// A press beside the picture ends the crop and does nothing else.
			e.preventDefault();
			this.finishCrop();
			return;
		}

		const tool = this.toolFor(e);
		const at = this.at(e);
		this.editing = null;
		// The keys are for the page now. The browser would leave them with what was pressed before: in
		// the sidebar, Delete puts the whole page in the trash.
		(document.activeElement as HTMLElement | null)?.blur();
		const looking = tool === 'pan' || tool === 'zoom';
		if (!looking) this.found = null;
		if (this.curve && tool !== 'curve' && !looking) this.finishCurve();
		if (this.pen.path && tool !== 'path' && !looking) this.finishPath();
		if (e.cancelable) e.preventDefault();
		window.getSelection()?.removeAllRanges();
		this.capture(e);
		// Only these tools have no other use for a press that stays where it is.
		if (tool === 'select' || tool === 'lasso' || e.pointerType === 'touch') this.waitForMenu(e);

		if (tool === 'zoom') {
			this.gesture = { kind: 'zoom', from: this.local(e), start: this.camera, moved: false };
			return;
		}
		if (this.grab(e, tool, at)) return;
		if (this.selection.size > 0 && !(tool === 'select' && e.shiftKey)) this.select([]);
		// Beside the paper there is nothing to write on, so a press there moves the page.
		const writes = tool === 'ink' || (tool === 'text' && !this.scene.placedAt(at));
		switch (writes && !this.canWriteAt(at) ? 'pan' : tool) {
			case 'select':
				this.looping = false;
				this.gesture = { kind: 'marquee', from: at };
				break;
			case 'ink':
				this.startInk(e);
				break;
			case 'curve': {
				const before = this.holdCurve();
				const added = this.pressCurve(at, SNAP_DISTANCE / this.camera.z);
				if (added !== null) this.gesture = { kind: 'knot', from: at, moved: false, added, before };
				break;
			}
			case 'path':
				if (this.pressPath(e, SNAP_DISTANCE / this.camera.z)) this.gesture = { kind: 'path' };
				break;
			case 'eraser':
				this.gesture = { kind: 'erase', ids: new Set(), last: at };
				this.showEraser(e);
				this.eraseAlong(at, at);
				break;
			case 'lasso':
				this.looping = true;
				this.gesture = { kind: 'lasso' };
				this.lasso = [at];
				break;
			case 'pan':
				this.gesture = { kind: 'pan', swipe: new Swipe(this.local(e), e.timeStamp, true) };
				break;
			case 'text':
				this.gesture = { kind: 'click', from: this.local(e), start: e };
				break;
		}
	}

	private canWriteAt(at: Point): boolean {
		return !this.paper || onPaper(this.paper, at);
	}

	/** Takes hold of what was pressed, so one drag selects and moves it. */
	private grab(e: PointerEvent, tool: ToolName, at: Point): boolean {
		const held = this.onSelection(at, e.pointerType);
		const under = this.scene.objectAt(at, 6 / this.camera.z);
		if (tool === 'select' && e.shiftKey) {
			if (!under || isSheet(under.object)) return false;
			const ids = new Set(this.selection);
			if (!ids.delete(under.id)) ids.add(under.id);
			this.select(ids);
			return true;
		}
		// A finger never types or draws here, so it can always move what is selected.
		const free = tool === 'select' || tool === 'lasso' || e.pointerType === 'touch' || this.heldByButton;
		if (!(held && free && tool !== 'pan')) {
			const type = under?.object.t;
			// A drag that starts on a PDF page or a question picks up the notes written on it.
			const wanted = tool === 'select' ? type && !isSheet(under!.object) : type === 'image';
			// A pen may be writing on the picture, so with the Type tool only a mouse grabs it.
			if (!wanted || !(tool === 'select' || (tool === 'text' && e.pointerType === 'mouse'))) {
				return false;
			}
			if (!this.selection.has(under!.id)) this.select([under!.id]);
		}
		this.gesture = { kind: 'move', from: at, moved: false };
		return true;
	}

	/** Opens the menu if the press stays where it is. */
	private waitForMenu(e: PointerEvent): void {
		this.stopWaiting();
		this.waiting = setTimeout(() => {
			if (this.pointer !== e.pointerId) return;
			this.abandon();
			this.openMenu(e);
		}, MENU_MS);
	}
	private stopWaiting(): void {
		clearTimeout(this.waiting);
		this.waiting = undefined;
	}

	/** Opens the menu on what was pressed, which becomes selected, or on an empty place. */
	private openMenu(e: { clientX: number; clientY: number }): void {
		const at = this.at(e);
		if (!this.onSelection(at, this.pointerType)) this.selectAt(at, false);
		this.menu = { x: e.clientX, y: e.clientY, at };
	}

	/** The right button of a mouse. A pen or finger opens the menu by staying in one place. */
	contextMenu(e: MouseEvent): void {
		// Text being typed keeps the menu of the browser, with its spelling corrections.
		if ((e.target as Element).closest('[contenteditable="true"], input')) return;
		e.preventDefault();
		if ((e.target as Element).closest('[data-ui]')) return;
		if (this.pointer !== null || this.lastButton !== 2 || this.cropping || this.curve || this.pen.path) return;
		this.rect = this.canvases.root.getBoundingClientRect();
		this.editing = null;
		this.openMenu(e);
	}
	/** The button of the last press if it was a mouse's. */
	private lastButton: number | null = null;

	private capture(e: PointerEvent): void {
		this.pointer = e.pointerId;
		this.pointerType = e.pointerType;
		this.lastAt = this.pressedAt = this.local(e);
		this.heldBy = e;
		this.canvases.root.setPointerCapture(e.pointerId);
	}

	/** A pen or finger may also press a little beside the selection, as a line of writing is thin. */
	private onSelection(at: Point, pointerType: string): boolean {
		const slack = pointerType === 'mouse' ? 0 : 10 / this.camera.z;
		return !!this.selectionBox && this.inBox(grow(this.selectionBox, slack), at);
	}

	private inBox(box: Rect, at: Point): boolean {
		return at.x >= box.x && at.x <= box.x + box.w && at.y >= box.y && at.y <= box.y + box.h;
	}

	private toolFor(e: PointerEvent): ToolName {
		if (this.spaceHeld || (e.pointerType === 'mouse' && e.button === 1)) return 'pan';
		if (e.pointerType === 'pen') {
			// Flipping a Surface pen over, or holding its side button.
			if (e.button === 5 || e.buttons & 32) return 'eraser';
			if (e.button === 2 || e.buttons & 2) return 'lasso';
		}
		return tools.current;
	}

	/** A ring marks the eraser under a mouse or finger. A pen shows where it is by itself. */
	private showEraser(e: PointerEvent): void {
		this.eraser = e.pointerType === 'pen' ? null : this.local(e);
	}

	private move(e: PointerEvent): void {
		if (e.pointerType === 'pen') penIsNear();
		if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
			this.touchMove(e);
			return;
		}
		if (tools.current === 'eraser' && !this.spaceHeld) this.showEraser(e);
		if (!this.gesture) this.hover(e);
		if (e.pointerId !== this.pointer || !this.gesture) return;
		const at = this.at(e);
		this.lastAt = this.local(e);
		const gesture = this.gesture;
		if (this.waiting && distance(this.pressedAt, this.lastAt) > TAP_DISTANCE) this.stopWaiting();
		switch (gesture.kind) {
			case 'ink':
				this.extendInk(e, !RAW);
				break;
			case 'erase': {
				this.showEraser(e);
				let last = gesture.last;
				for (const event of coalesced(e)) {
					const next = this.at(event);
					this.eraseAlong(last, next);
					last = next;
				}
				gesture.last = last;
				break;
			}
			case 'lasso':
				this.lasso = [...(this.lasso ?? []), ...coalesced(e).map((c) => this.at(c))];
				break;
			case 'knot': {
				const moved = gesture.moved || distance(gesture.from, at) * this.camera.z >= 3;
				// A press that adds a point and then moves it is one step.
				if (moved) this.moveKnot(this.snapMoved(at), !gesture.moved && !gesture.added);
				gesture.moved = moved;
				break;
			}
			case 'path':
				this.snap = null;
				this.pen.drag(at, e, 3 / this.camera.z, (p) => this.snapMoved(p));
				break;
			case 'marquee': {
				const { from } = gesture;
				this.lasso = [from, { x: at.x, y: from.y }, at, { x: from.x, y: at.y }];
				break;
			}
			case 'move':
				if (!gesture.moved) {
					// A pen or finger never stays quite still.
					const slack = this.pointerType === 'mouse' ? 3 : TAP_DISTANCE;
					if (distance(gesture.from, at) * this.camera.z < slack) break;
					gesture.moved = true;
					gesture.copy = e.altKey;
					gesture.anchor = this.anchorHeld(gesture.from);
				}
				this.preview({ ...STILL, ...this.moveBy(gesture.from, at, gesture.anchor) }, gesture.copy);
				break;
			case 'resize': {
				const { box, from, side } = gesture;
				/** How far it was pulled outwards. */
				const out = { x: (at.x - from.x) * side.x, y: (at.y - from.y) * side.y };
				const origin = {
					x: side.x < 0 ? box.x + box.w : box.x,
					y: side.y < 0 ? box.y + box.h : box.y
				};
				const least = 0.05;
				if (this.oneText) {
					// Its lines decide how tall it gets.
					this.preview({ ...STILL, sx: Math.max(NARROWEST, box.w + out.x) / box.w, origin });
				} else if (side.x && side.y) {
					// The corner stays on its diagonal, as near to the pointer as it gets there.
					const far = (out.x * box.w + out.y * box.h) / (box.w ** 2 + box.h ** 2);
					const scale = Math.max(least, 1 + far);
					this.preview({ ...STILL, sx: scale, sy: scale, origin });
				} else {
					const sx = side.x ? Math.max(least, 1 + out.x / box.w) : 1;
					const sy = side.y ? Math.max(least, 1 + out.y / box.h) : 1;
					this.preview({ ...STILL, sx, sy, origin });
				}
				break;
			}
			case 'zoom': {
				const by = this.local(e).x - gesture.from.x;
				gesture.moved ||= Math.abs(by) >= TAP_DISTANCE;
				if (!gesture.moved) break;
				// Twice as large for every 120 pixels to the right, around where the drag began.
				this.setCamera(zoomAt(gesture.start, gesture.from, gesture.start.z * 2 ** (by / 120)));
				break;
			}
			case 'pan':
				this.follow(gesture.swipe, e);
				break;
			case 'click':
				if (distance(gesture.from, this.local(e)) < TAP_DISTANCE) break;
				// A pen that moves is writing, whichever tool the keyboard was using.
				if (e.pointerType === 'pen') {
					tools.current = 'ink';
					this.startInk(gesture.start);
					this.extendInk(e, true);
				} else if (e.pointerType === 'mouse') this.markFrom(gesture.start);
				break;
		}
		this.heldBy = e;
		this.comeAlong();
	}

	private rawMove(e: PointerEvent): void {
		if (e.pointerId === this.pointer && this.gesture?.kind === 'ink') this.extendInk(e, true);
	}

	private up(e: PointerEvent): void {
		// Makes the buttons larger, which moves the page, so not in the middle of the first stroke.
		if (e.pointerType === 'pen' && !settings.get('ink.penSeen')) queueMicrotask(() => settings.set('ink.penSeen', true));
		if (e.pointerType === 'touch' && this.touches.delete(e.pointerId)) {
			if (this.swipe) this.coast(this.swipe.speed(e.timeStamp));
			this.swipe = null;
			return;
		}
		if (e.pointerId !== this.pointer) return;
		this.stopWaiting();
		const gesture = this.gesture;
		this.pointer = null;
		this.gesture = null;
		this.snap = null;
		if (!gesture) return;
		switch (gesture.kind) {
			case 'ink':
				this.finishInk();
				break;
			case 'erase':
				this.finishErase(gesture.ids);
				break;
			case 'lasso':
				this.finishLasso();
				break;
			case 'knot':
				if (!gesture.moved && !gesture.added) this.clickKnot();
				break;
			case 'path':
				if (this.pen.release()) this.finishPath();
				break;
			case 'pan':
				// A mouse puts the page down where it lets go.
				if (e.pointerType !== 'mouse') this.coast(gesture.swipe.speed(e.timeStamp));
				break;
			case 'marquee':
				this.finishMarquee(gesture.from, this.at(e));
				break;
			case 'move':
				if (gesture.moved) this.commitShift(gesture.copy);
				else if (tools.current === 'select') this.selectAt(gesture.from);
				break;
			case 'resize':
				this.commitShift();
				break;
			case 'zoom':
				if (!gesture.moved) this.zoomStep(gesture.from, e.altKey);
				break;
			case 'click':
				if (distance(gesture.from, this.local(e)) < TAP_DISTANCE) this.clickText(e);
				break;
		}
	}

	private cancel(e: PointerEvent): void {
		if (this.touches.delete(e.pointerId)) this.swipe = null;
		if (e.pointerId !== this.pointer) return;
		this.stopWaiting();
		const gesture = this.gesture;
		this.pointer = null;
		this.gesture = null;
		// Windows cancels a pen stroke when it takes over the pointer. Keep what was written.
		if (gesture?.kind === 'ink') this.finishInk();
		if (gesture?.kind === 'erase') {
			for (const id of gesture.ids) this.unhide(id);
		}
		if (gesture?.kind === 'knot') gesture.before();
		if (gesture?.kind === 'path') this.pen.cancel();
		this.lasso = null;
		this.snap = null;
		if (this.shift) this.dropShift();
		this.redraw();
	}

	// Touch: one finger pans, two zoom, and a palm next to a working pen does nothing.

	/** Whether a finger may use the tool in hand. One that stops a page after a flick does only that. */
	private touchDown(e: PointerEvent, stops: boolean): boolean {
		const first = this.pointer;
		const finger = first !== null && this.pointerType === 'touch';
		if ((first !== null && !finger) || performance.now() - this.penSeenAt < 500) return false;
		if (finger) {
			// A second finger turns whatever the first one started into a pinch.
			this.abandon();
			this.touches.set(first, this.lastAt);
		} else if (stops) this.tapAt = null;
		else if (this.touches.size === 0) {
			// Reading and typing need a finger to move around, whatever else it may do.
			if (settings.fingerDraws && tools.current !== 'text' && tools.current !== 'select') return true;
			this.tapAt = { x: e.clientX, y: e.clientY };
			if (this.selectionBox && this.inBox(this.selectionBox, this.at(e))) return true;
			if (tools.current === 'path' && this.pen.holds(this.at(e), 18 / this.camera.z)) {
				this.tapAt = null;
				return true;
			}
		}
		this.touches.set(e.pointerId, this.local(e));
		this.swipe = this.touches.size === 1 ? new Swipe(this.local(e), e.timeStamp) : null;
		e.preventDefault();
		this.canvases.root.setPointerCapture(e.pointerId);
		return false;
	}

	/** Drops what a press started, as if nothing had touched the page. */
	private abandon(): void {
		const { gesture } = this;
		this.stopWaiting();
		this.gesture = null;
		this.pointer = null;
		this.tapAt = null;
		this.lasso = null;
		this.eraser = null;
		this.snap = null;
		if (gesture?.kind === 'ink') {
			this.letGo();
			this.wet.finish();
			this.wet.wipe();
		} else if (gesture?.kind === 'erase') for (const id of gesture.ids) this.unhide(id);
		else if (gesture?.kind === 'knot') gesture.before();
		else if (gesture?.kind === 'path') this.pen.cancel();
		if (this.shift) this.dropShift();
		this.redraw();
	}

	private tapAt: Point | null = null;
	/** Where the pointer came down, and where it was last. */
	private pressedAt: Point = { x: 0, y: 0 };
	private lastAt: Point = { x: 0, y: 0 };

	private touchMove(e: PointerEvent): void {
		const before = [...this.touches.values()];
		const from = this.touches.get(e.pointerId)!;
		const now = this.local(e);
		this.touches.set(e.pointerId, now);
		if (before.length === 1) {
			// After a pinch, the finger that stays moves the page on.
			this.swipe ??= new Swipe(from, e.timeStamp);
			return this.follow(this.swipe, e);
		}
		if (before.length !== 2) return;
		const after = [...this.touches.values()];
		const mid = (p: Point[]) => ({ x: (p[0]!.x + p[1]!.x) / 2, y: (p[0]!.y + p[1]!.y) / 2 });
		const [a, b] = [mid(before), mid(after)];
		const ratio = distance(after[0]!, after[1]!) / Math.max(1, distance(before[0]!, before[1]!));
		const moved = pan(this.camera, b.x - a.x, b.y - a.y);
		this.setCamera(zoomAt(moved, b, moved.z * ratio));
	}

	private follow(swipe: Swipe, e: PointerEvent): void {
		const { x, y } = swipe.to(this.local(e), e.timeStamp);
		if (x || y) this.setCamera(pan(this.camera, x, y));
	}

	/** A finger tap reaches the page as a click. It types, or selects a picture under any tool. */
	tap(e: MouseEvent): void {
		const at = this.tapAt;
		this.tapAt = null;
		if (!at || (e.target as Element).closest('[data-ui]')) return;
		if (distance(at, { x: e.clientX, y: e.clientY }) >= 12) return;
		this.found = null;
		if (this.cropping) return this.finishCrop();
		if (tools.current === 'zoom') return this.zoomStep(this.local(e), e.altKey);
		if (tools.current === 'select') return this.selectAt(this.at(e));
		if (tools.current === 'curve') {
			if (this.pressCurve(this.at(e), 18 / this.camera.z) === false) this.clickKnot();
			return;
		}
		if (tools.current === 'path') {
			if (this.pressPath(e, 18 / this.camera.z) && this.pen.release()) this.finishPath();
			return;
		}
		const under = this.scene.placedAt(this.at(e));
		this.select(under?.object.t === 'image' ? [under.id] : []);
		if (tools.current === 'text') this.clickText(e);
	}

	/** With the Select tool, a double click edits text and curves, and crops a picture. */
	private doubleClick(e: MouseEvent): void {
		if (tools.current !== 'select' || (e.target as Element).closest('[data-ui]')) return;
		const under = this.scene.objectAt(this.at(e), 6 / this.camera.z);
		if (under?.object.t === 'image') return this.startCrop(under.id);
		if (under && this.hasPoints(under.id)) return this.editPoints(under.id);
		if (!this.scene.textAt(this.at(e))) return;
		this.select([]);
		this.clickText(e);
	}

	// Ink

	/** A mouse or finger has no pressure, so thickness follows speed instead. */
	private simulated = false;

	/** How the pen in hand draws. */
	private get penStyle(): PenStyle {
		const { pen } = tools;
		return { ...pen, grain: pen.tool === 'pencil' };
	}

	private startInk(e: PointerEvent): void {
		const pen = this.penStyle;
		const color = this.scene.dark ? inkOnDark(pen.color) : pen.color;
		const gesture: Gesture = { kind: 'ink' };
		this.gesture = gesture;
		this.simulated = e.pointerType !== 'pen';
		this.letGo();
		this.wet.begin({ ...pen, color }, this.simulated, this.camera, this.dpr);
		latency.strokeStarted(e.timeStamp);
		const { trail, direct } = this.wet.help;
		latency.help = { trail: trail && settings.get('ink.trail'), direct, faster: screenIsFaster() };
		latency.watchFrames(() => this.gesture === gesture);
		this.extendInk(e, true);
	}

	private inkPoint(e: PointerEvent): InkPoint {
		const { x, y } = this.at(e);
		if (e.pointerType !== 'pen') return [x, y, 0.5];
		const pressure = Math.max(0.03, e.pressure);
		if (tools.pen.tool !== 'pencil') return [x, y, pressure];
		// Laying a pencil on its side shades, as on paper.
		const slope = (degrees: number) => Math.tan((degrees * Math.PI) / 180);
		const lean = (Math.atan(Math.hypot(slope(e.tiltX), slope(e.tiltY))) * 180) / Math.PI;
		return [x, y, pencilPressure(pressure, lean)];
	}

	private extendInk(e: PointerEvent, keep: boolean): void {
		const started = performance.now();
		if (this.snapped) {
			const { shape, held } = this.snapped;
			// The hand that was resting may still shake a little.
			if (distance(this.local(e), held) < HOLD_DISTANCE) return;
			this.wet.replace(cleanInk(follow(shape, toPage(this.camera, held), this.at(e))));
			return;
		}
		if (keep) {
			const events = coalesced(e);
			this.wet.add(events.map((c) => ({ at: this.inkPoint(c), time: c.timeStamp })));
			this.lastAt = this.local(e);
			this.wet.paint(e.type !== 'pointerrawupdate');
			latency.record(e.timeStamp, started, performance.now(), events.length);
			this.watchForHold();
		} else this.wet.paint(true);
		// This event comes right before each frame.
		if (e.type === 'pointermove' && settings.get('ink.trail')) this.wet.lead(e);
	}

	private hold: { at: Point; timer: ReturnType<typeof setTimeout> } | null = null;
	/** The clean shape in place of what was drawn, and where the pointer was when it appeared. */
	private snapped: { shape: Shape; held: Point } | null = null;

	private watchForHold(): void {
		if (this.hold && distance(this.hold.at, this.lastAt) < HOLD_DISTANCE) return;
		clearTimeout(this.hold?.timer);
		if (!settings.get('ink.snap')) return;
		this.hold = { at: this.lastAt, timer: setTimeout(() => this.snapShape(), HOLD_MS) };
	}

	private snapShape(): void {
		if (this.gesture?.kind !== 'ink') return;
		const drawn = this.wet.path.map(([x, y]) => ({ x, y }));
		const shape = recognize(drawn, LEAST_SHAPE / this.camera.z);
		if (!shape) return;
		this.snapped = { shape, held: this.lastAt };
		this.wet.replace(cleanInk(shape));
	}

	private letGo(): void {
		clearTimeout(this.hold?.timer);
		this.hold = null;
		this.snapped = null;
	}

	private finishInk(): void {
		const clean = !!this.snapped;
		this.letGo();
		const points = this.wet.finish();
		if (points.length > 0) {
			const pen = tools.pen;
			const ink: Ink = {
				t: 'ink',
				z: this.page.nextZ(),
				tool: pen.tool,
				color: pen.color,
				width: pen.width,
				sim: this.simulated,
				...(clean && { clean }),
				...(pen.tool === 'pencil' && { grain: true }),
				s: 1,
				...packPoints(points)
			};
			this.page.step(() => this.makeRoom(inkBounds(ink), this.page.add(ink)));
		}
		// Finished ink appears and wet ink goes in the same frame, so nothing flickers.
		this.draw();
		this.wet.wipe();
	}

	// Practice questions

	/** A question with everything written on it, which moves and goes away together. */
	private withWork(id: string): string[] {
		const q = this.scene.get(id);
		if (q?.t !== 'question') return [id];
		return [id, ...this.workOn(q).map(([other]) => other)];
	}

	/** What lies on a question, by its middle. */
	private workOn(q: QuestionObject): [id: string, object: PageObject][] {
		return [...this.scene.all()].filter(([id, object]) => {
			if (isSheet(object)) return false;
			const { x, y, w, h } = this.scene.bounds(id)!;
			return this.inBox(q, { x: x + w / 2, y: y + h / 2 });
		});
	}

	/** The part of a question that something is an answer to, or -1. */
	private partOf(q: QuestionObject, id: string): number {
		const { x, y, w, h } = this.scene.bounds(id)!;
		return partAt(q, x + w / 2, y + h / 2);
	}

	/** The work in one answer space. */
	workIn(q: QuestionObject, part: number): [id: string, object: PageObject][] {
		return this.workOn(q).filter(([id]) => this.partOf(q, id) === part);
	}

	/**
	 * A key for the work in each answer space, or an empty one where there is none. It changes
	 * when the work does, but not when it only moves along with the question.
	 */
	workKeys(q: QuestionObject): string[] {
		// Read so that this is worked out again after every change.
		void this.version;
		const found: string[][] = q.parts.map(() => []);
		for (const [id, object] of this.workOn(q)) {
			found[this.partOf(q, id)]?.push(object.t === 'text' ? id + plainText(object.body) : id);
		}
		return found.map((ids) => (ids.length > 0 ? digest(ids.sort().join('\n')) : ''));
	}

	/** Questions that show Claude's clean copy instead of the work itself. */
	edited = $state.raw<ReadonlySet<string>>(new Set());

	/** Switches a question between Raw and Edited. The work itself never changes. */
	showEdited(id: string, edited: boolean): void {
		const next = new Set(this.edited);
		if (edited) next.add(id);
		else next.delete(id);
		this.edited = next;
		editedOn.set(this.pageId, next);
		this.veil();
		this.redraw();
	}

	/** Hides the work that a clean copy is shown for. */
	private veil(): void {
		const { scene } = this;
		const veiled = new Set<string>();
		for (const id of this.edited) {
			const q = scene.get(id);
			if (q?.t !== 'question') continue;
			for (const [work] of this.workOn(q)) if (q.parts[this.partOf(q, work)]?.tidy) veiled.add(work);
		}
		const before = scene.veiled;
		const changed = [...before, ...veiled].filter((id) => before.has(id) !== veiled.has(id));
		if (changed.length === 0) return;
		scene.veiled = veiled;
		this.placedStale = true;
		for (const id of changed) if (scene.get(id)?.t === 'ink') this.tiles.invalidate(scene.bounds(id)!);
	}

	/** Goes back to Raw where someone writes on a clean copy, or they wouldn't see it. */
	private showNewWork(ids: Set<string>): void {
		for (const id of this.edited) {
			const q = this.scene.get(id);
			if (q?.t !== 'question') continue;
			const isNew = ([work]: [string, PageObject]) =>
				ids.has(work) && !this.scene.veiled.has(work) && !!q.parts[this.partOf(q, work)]?.tidy;
			if (this.workOn(q).some(isNew)) this.showEdited(id, false);
		}
	}

	/** Makes an answer space taller when what was just written gets near its end. */
	private makeRoom({ x, y, w, h }: Rect, writing: string): void {
		for (const [id, q] of this.scene.all()) {
			if (q.t !== 'question') continue;
			const part = partAt(q, x + w / 2, y + h / 2);
			if (part < 0) continue;
			const area = answerArea(q, part);
			const short = y + h + ANSWER_MARGIN - (area.y + area.h);
			if (short <= 0) return;
			const parts = q.parts.map((p, i) => (i === part ? { ...p, space: p.space + short + ANSWER_STEP } : p));
			this.reflow(id, q, { ...q, parts }, writing);
			return;
		}
	}

	/** Changes a question as one step for undo. What is on it and below it makes way. */
	changeQuestion(id: string, change: (q: QuestionObject) => QuestionObject): void {
		const q = this.scene.get(id);
		if (q?.t === 'question') this.page.step(() => this.reflow(id, q, change(q)));
	}

	private reflow(id: string, before: QuestionObject, changed: QuestionObject, writing?: string): void {
		const after = { ...changed, h: heightOf(changed) };
		for (const [other, object] of [...this.scene.all()]) {
			if (other === id || other === writing) continue;
			const box = this.scene.bounds(other)!;
			// Another column of the page stays as it is.
			if (box.x + box.w < before.x - BESIDE || box.x > before.x + before.w + BESIDE) continue;
			const at = isSheet(object) ? box.y : box.y + box.h / 2;
			const by = shiftAt(before, after, at - before.y);
			if (Math.abs(by) > 0.5) this.page.patch(other, { y: object.y + by });
		}
		this.page.add(after, id);
	}

	// Snapping to anchors

	/** An anchor of another drawing that is close enough to snap to. */
	private anchorNear(at: Point, reach: number, except?: ReadonlySet<string>): Point | null {
		return settings.get('ink.anchors') ? this.scene.anchorAt(at, reach, except) : null;
	}

	/** Shows what a click would do here, with the Pen tool or the Curve tool in hand. */
	private hover(e: PointerEvent): void {
		const tool = this.effectiveTool;
		this.snap = null;
		if (tool !== 'path' && tool !== 'curve') return;
		const at = this.at(e);
		const reach = SNAP_DISTANCE / this.camera.z;
		const { curve, pen } = this;
		const own = curve?.knots ?? pen.path?.anchors ?? [];
		const growing = curve ? !curve.id : !!pen.path?.growing;
		const near = own.map((p) => distance(p, at));
		const nearest = near.indexOf(Math.min(...near));
		if (near.length > 0 && near[nearest]! <= reach) {
			const { x, y } = own[nearest]!;
			const last = nearest === own.length - 1;
			const closes = growing && nearest === 0 && own.length > (curve ? 2 : 1);
			// The first click on an anchor with a handle only takes the handle away.
			const straight = curve ? true : length(pen.path!.anchors[nearest]!.out) === 0;
			const ends = growing && last && own.length > 1 && straight;
			this.snap = { x, y, does: closes ? 'close' : ends ? 'finish' : 'anchor' };
			this.ahead = null;
			pen.ahead = null;
			this.redraw();
			return;
		}
		if (own.length > 0 && !growing) return;
		const free = tool === 'path' && e.shiftKey && own.length > 0;
		const found = free ? null : this.anchorNear(at, reach);
		if (found) this.snap = { x: found.x, y: found.y, does: 'anchor' };
		if (curve) {
			this.ahead = found ?? at;
			this.redraw();
		} else pen.hover(found ?? at, e.shiftKey);
	}

	/** Where a point that is dragged to `at` goes: onto an anchor nearby, or just there. */
	private snapMoved(at: Point): Point {
		const reach = SNAP_DISTANCE / this.camera.z;
		const own = this.curve ?? this.pen.path;
		const points = this.curve?.knots ?? this.pen.path?.anchors ?? [];
		const found =
			(settings.get('ink.anchors') &&
				points.find((p, i) => i !== own!.active && distance(p, at) <= reach)) ||
			this.anchorNear(at, reach);
		this.snap = found ? { x: found.x, y: found.y, does: 'anchor' } : null;
		return found ? { x: found.x, y: found.y } : at;
	}

	/** The anchor of a selected drawing that was pressed, which then snaps to others. */
	private anchorHeld(at: Point): Point | null {
		const reach = SNAP_DISTANCE / this.camera.z;
		return (
			this.selectedInks.flatMap(([, ink]) => anchorsOf(ink)).find((p) => distance(p, at) <= reach) ?? null
		);
	}

	private moveBy(from: Point, at: Point, anchor?: Point | null): { dx: number; dy: number } {
		const by = { dx: at.x - from.x, dy: at.y - from.y };
		this.snap = null;
		if (!anchor) return by;
		const there = { x: anchor.x + by.dx, y: anchor.y + by.dy };
		const found = this.anchorNear(there, SNAP_DISTANCE / this.camera.z, this.selection);
		if (!found) return by;
		this.snap = { x: found.x, y: found.y, does: 'anchor' };
		return { dx: found.x - anchor.x, dy: found.y - anchor.y };
	}

	// Curves

	/**
	 * Presses the page with the Curve tool. Says whether that added a point, or null when it
	 * ended a change to a finished curve.
	 */
	private pressCurve(at: Point, reach: number): boolean | null {
		const place = this.anchorNear(at, reach) ?? at;
		this.snap = null;
		this.ahead = null;
		if (!this.curve) {
			const id = this.scene.inkAt(at, reach).findLast((i) => (this.scene.get(i) as Ink).knots);
			if (id) this.reopenCurve(id);
		}
		const { curve } = this;
		if (!curve) {
			this.openCurve({ id: null, knots: [place], closed: false, active: 0, changed: true, style: null });
			return true;
		}
		const { knots, closed, id } = curve;
		const near = knots.map((k) => distance(k, at));
		const nearest = near.indexOf(Math.min(...near));
		if (near[nearest]! <= reach) {
			this.curve = { ...curve, active: nearest };
			return false;
		}
		let index = knots.length;
		if (id) {
			const segment = segmentAt(knots, closed, at, reach);
			if (segment === null) {
				this.finishCurve();
				return null;
			}
			index = segment + 1;
		}
		this.changeCurve({ knots: knots.toSpliced(index, 0, id ? at : place), active: index });
		return true;
	}

	private openCurve(curve: OpenCurve): void {
		this.curve = curve;
		this.curveSteps = new Steps();
		this.redraw();
	}

	/** Changes the open curve, as a step of its own unless it is part of the last one. */
	private changeCurve(change: Partial<OpenCurve>, step = true): void {
		if (!this.curve) return;
		if (step) this.curveSteps.add(this.curve);
		this.curve = { ...this.curve, ...change, changed: true };
		this.redraw();
	}

	/** Returns a function that brings back the curve as it is now, for a press that is called off. */
	private holdCurve(): () => void {
		const { curve } = this;
		if (!curve) return () => this.dropCurve();
		const forget = this.curveSteps.hold();
		return () => {
			forget();
			this.curve = curve;
			this.redraw();
		};
	}

	private reopenCurve(id: string): void {
		const ink = this.scene.get(id);
		if (ink?.t !== 'ink' || !ink.knots) return;
		this.hideInk(id);
		this.openCurve({
			id,
			knots: ink.knots.map(([x, y]) => ({ x: ink.x + x * ink.s, y: ink.y + y * ink.s })),
			closed: !!ink.closed,
			active: -1,
			changed: false,
			style: { tool: ink.tool, color: ink.color, width: ink.width * ink.s, grain: ink.grain }
		});
	}

	private moveKnot(to: Point, step: boolean): void {
		const { curve } = this;
		if (curve) this.changeCurve({ knots: curve.knots.with(curve.active, to) }, step);
	}

	/** A click on the last point of a new curve ends it, and one on the first closes it. */
	private clickKnot(): void {
		const curve = this.curve;
		if (!curve || curve.id) return;
		const { knots, active } = curve;
		if (active === 0 && knots.length > 2) this.curve = { ...curve, closed: true };
		else if (active < knots.length - 1) return;
		this.finishCurve();
	}

	/** Takes away the point that was pressed last. */
	removeKnot(): void {
		const curve = this.curve;
		if (!curve || curve.active < 0) return;
		const knots = curve.knots.toSpliced(curve.active, 1);
		if (knots.length === 0) return this.dropCurve();
		this.changeCurve({ knots, active: Math.max(0, curve.active - 1) });
		if (knots.length < 2 && curve.id) this.finishCurve();
	}

	finishCurve(): void {
		const curve = this.curve;
		if (!curve) return;
		this.dropCurve();
		const { id, knots, closed, changed } = curve;
		if (!changed) return;
		if (knots.length < 2) {
			if (id) this.page.step(() => this.page.remove([id]));
			return;
		}
		this.saveLine(curve, smooth(knots, closed), (at) => ({
			knots: knots.map((k) => [k.x - at.x, k.y - at.y])
		}));
	}

	/** Saves an open curve or path, given what to keep so that its points can be changed again. */
	private saveLine(
		{ id, closed, style }: Pick<OpenPath, 'id' | 'closed' | 'style'>,
		line: Point[],
		points: (at: Point) => Pick<Ink, 'knots' | 'anchors'>
	): void {
		const packed = packPoints(asInk(line));
		const { tool, color, width, grain } = style ?? this.penStyle;
		const z = (id && this.scene.get(id)?.z) || this.page.nextZ();
		const ink: Ink = {
			t: 'ink', z, tool, color, width, sim: false, clean: true, s: 1, ...packed, closed,
			...(grain && { grain }),
			...points(packed)
		};
		this.page.step(() => this.makeRoom(inkBounds(ink), this.page.add(ink, id ?? undefined)));
	}

	/** Puts the curve away without saving it. */
	dropCurve(): void {
		const id = this.curve?.id;
		this.curve = null;
		this.ahead = null;
		if (id) this.unhide(id);
		this.redraw();
	}

	private drawCurve(context: CanvasRenderingContext2D, curve: OpenCurve): void {
		const { id, knots, closed, style } = curve;
		const ahead = !id && this.ahead;
		const closes = this.snap?.does === 'close';
		const line = closes || !ahead ? smooth(knots, closed || closes) : smooth([...knots, ahead], false);
		this.drawLine(context, line, style, ahead || closes ? 0.4 : 1);
	}

	private drawLine(
		context: CanvasRenderingContext2D, line: Point[], style: PenStyle | null, strength: number
	): void {
		const { tool, color, width, grain } = style ?? this.penStyle;
		const layers = layersOf(asInk(line), { tool, size: width, sim: false, clean: true, grain });
		const from = grain && line[0] ? line[0] : null;
		fillInk(context, layers, this.scene.dark ? inkOnDark(color) : color, from, strength);
	}

	// Paths of the Pen tool

	/** Presses the page with the Pen tool. Returns false when that ended the path. */
	private pressPath(e: MouseEvent, reach: number): boolean {
		const at = this.at(e);
		if (!this.pen.path && (e.ctrlKey || e.metaKey)) {
			const id = this.scene.inkAt(at, reach).findLast((i) => this.hasPoints(i));
			if (id) this.reopenPath(id);
			return false;
		}
		this.snap = null;
		if (this.pen.press(at, reach, e, this.anchorNear(at, reach) ?? at)) return true;
		this.finishPath();
		return false;
	}

	/** Whether this is a line whose points can be changed. */
	hasPoints(id: string): boolean {
		const object = this.scene.get(id);
		return object?.t === 'ink' && !!(object.knots ?? object.anchors);
	}

	/** Opens a finished curve or path with the tool that made it. */
	editPoints(id: string): void {
		const object = this.scene.get(id);
		if (object?.t !== 'ink') return;
		this.select([]);
		tools.pickLine(object.anchors ? 'path' : 'curve');
		if (object.anchors) this.reopenPath(id);
		else this.reopenCurve(id);
	}

	/** Opens a finished path. A curve of the Curve tool opens as the same line with handles. */
	private reopenPath(id: string): void {
		const ink = this.scene.get(id);
		if (ink?.t !== 'ink') return;
		if (ink.knots) {
			this.reopenCurve(id);
			this.curveToPath();
			return;
		}
		const { x, y, s, tool, color, width, grain } = ink;
		this.hideInk(id);
		this.pen.open({
			id,
			anchors: (ink.anchors ?? []).map(([ax, ay, ix, iy, ox, oy]) => ({
				x: x + ax * s, y: y + ay * s, in: { x: ix * s, y: iy * s }, out: { x: ox * s, y: oy * s }
			})),
			closed: !!ink.closed,
			active: -1,
			growing: false,
			changed: false,
			style: { tool, color, width: width * s, grain }
		});
	}

	/** Goes on with the open curve in the Pen tool. */
	curveToPath(): void {
		const { curve } = this;
		if (!curve) return;
		const asPath = ({ knots, ...rest }: OpenCurve): OpenPath => ({
			...rest, anchors: anchorsThrough(knots, rest.closed), growing: !rest.id
		});
		this.curve = null;
		this.ahead = null;
		this.pen.open(asPath(curve), this.curveSteps.as(asPath));
	}

	finishPath(): void {
		const { path } = this.pen;
		if (!path) return;
		this.dropPath();
		const { id, anchors, closed, changed } = path;
		if (!changed) return;
		if (anchors.length < 2) {
			if (id) this.page.step(() => this.page.remove([id]));
			return;
		}
		this.saveLine(path, flatten(anchors, closed), (at) => ({
			anchors: anchors.map((a) => [a.x - at.x, a.y - at.y, a.in.x, a.in.y, a.out.x, a.out.y])
		}));
	}

	/** Puts the path away without saving it. */
	dropPath(): void {
		const id = this.pen.path?.id;
		this.pen.open(null);
		if (id) this.unhide(id);
	}

	/** Takes the pressed point away, and the path with its last one. */
	removeAnchor(): void {
		if (!this.pen.remove()) this.finishPath();
	}

	private drawPath(context: CanvasRenderingContext2D, path: OpenPath): void {
		const { anchors, closed, style } = path;
		const { ahead } = this.pen;
		if (this.snap?.does === 'close') this.drawLine(context, flatten(anchors, true), style, 0.4);
		else if (ahead) this.drawLine(context, flatten([anchors.at(-1)!, corner(ahead)], false), style, 0.4);
		this.drawLine(context, flatten(anchors, closed), style, 1);
	}

	/** Keeps the crop, curve, or path that is still open. */
	finishOpen(): void {
		this.finishCrop();
		this.finishCurve();
		this.finishPath();
	}

	// Eraser

	private eraseAlong(from: Point, to: Point): void {
		if (this.gesture?.kind !== 'erase') return;
		const radius = ERASER_RADIUS / this.camera.z;
		const steps = Math.max(1, Math.ceil(distance(from, to) / radius));
		for (let i = 0; i <= steps; i++) {
			const at = {
				x: from.x + ((to.x - from.x) * i) / steps,
				y: from.y + ((to.y - from.y) * i) / steps
			};
			for (const id of this.scene.inkAt(at, radius)) {
				this.gesture.ids.add(id);
				this.hideInk(id);
				this.redraw();
			}
		}
	}

	private finishErase(ids: Set<string>): void {
		if (ids.size > 0) this.page.step(() => this.page.remove(ids));
		for (const id of ids) this.scene.hidden.delete(id);
	}

	private hideInk(id: string): void {
		this.scene.hidden.add(id);
		this.tiles.invalidate(this.scene.bounds(id)!);
	}

	private unhide(id: string): void {
		this.scene.hidden.delete(id);
		const box = this.scene.bounds(id);
		if (box) this.tiles.invalidate(box);
	}

	// Selecting, moving, and resizing

	private finishLasso(): void {
		const loop = this.lasso ?? [];
		this.lasso = null;
		const [start] = loop;
		if (!start) return;
		// A tap takes what is under it, or lets go of everything on an empty place.
		const drawn = loop.some((p) => distance(start, p) * this.camera.z >= TAP_DISTANCE);
		if (drawn) this.select(this.scene.inLasso(loop));
		else this.selectAt(start, false);
		this.heldByButton = this.selection.size > 0 && tools.current !== 'lasso';
	}

	private finishMarquee(from: Point, to: Point): void {
		this.lasso = null;
		if (distance(from, to) * this.camera.z < TAP_DISTANCE) return this.selectAt(to);
		const corners = [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }];
		this.select([...this.selection, ...this.scene.inLasso(corners)]);
	}

	private selectAt(at: Point, sheets = true): void {
		const under = this.scene.objectAt(at, 6 / this.camera.z);
		this.select(under && (sheets || !isSheet(under.object)) ? this.withWork(under.id) : []);
	}

	select(ids: Iterable<string>): void {
		this.selection = new Set(ids);
		// What was added in the middle of typing is in hand now.
		if (this.selection.size > 0) this.stopEditing();
		this.heldByButton = false;
		this.measureSelection();
	}

	selectAll(): void {
		tools.current = 'select';
		this.select([...this.scene.all()].filter(([, o]) => !isSheet(o)).map(([id]) => id));
	}

	private measureSelection(): void {
		const boxes = [...this.selection].map((id) => this.scene.bounds(id)).filter((b) => !!b);
		this.selectionBox = union(boxes);
	}

	/** Pulls a corner, which keeps proportions, or a side, which stretches. */
	startResize(e: PointerEvent, side: Side = { x: 1, y: 1 }): void {
		// A side lands exactly under the pointer, so it leaves out the room around thick lines.
		const box = side.x && side.y ? this.selectionBox : this.selectionSize;
		if (!box) return;
		e.preventDefault();
		this.rect = this.canvases.root.getBoundingClientRect();
		this.capture(e);
		this.gesture = { kind: 'resize', from: this.at(e), box, side };
	}

	/** Moves one text box by its grip. */
	startMove(e: PointerEvent, id: string): void {
		e.preventDefault();
		this.rect = this.canvases.root.getBoundingClientRect();
		this.select([id]);
		this.capture(e);
		this.gesture = { kind: 'move', from: this.at(e), moved: false };
	}

	private preview(shift: Shift, copy = false): void {
		if (!this.shift && !copy) {
			this.lifted = [...this.selection].filter((id) => this.scene.get(id)?.t === 'ink');
			for (const id of this.lifted) this.hideInk(id);
		}
		this.shift = shift;
		this.redraw();
	}
	/** Ink that is shown where it is being moved to, and no longer where it was. */
	private lifted: string[] = [];

	private dropShift(): void {
		// The selection may have changed since.
		for (const id of this.lifted) this.unhide(id);
		this.lifted = [];
		this.shift = null;
		this.pulled = null;
		this.laidOut = new Map();
	}

	/** Takes back a drag that is still going on, and says whether there was one. */
	dropDrag(): boolean {
		// A stroke can only be taken back once it is there.
		if (!this.gesture || this.gesture.kind === 'ink') return false;
		this.abandon();
		return true;
	}

	/** Sizes of texts that were laid out anew while they were pulled. */
	private laidOut = new Map<string, { w: number; h: number }>();
	/** The size of the one text that is being pulled. */
	private pulled = $state.raw<{ w: number; h: number } | null>(null);

	/** Whether a text box is selected and nothing else. Only its width can be pulled. */
	get oneText(): boolean {
		const [id] = this.selection;
		return this.selection.size === 1 && this.scene.get(id!)?.t === 'text';
	}

	private commitShift(copy = false): void {
		const { shift, laidOut } = this;
		if (!shift) return;
		const { sx, sy, turn } = shift;
		this.dropShift();
		this.last = { shift, copy };
		if (copy) {
			// Only moves can leave a copy behind.
			this.insertCopies(copyObjects(this.scene, this.selection), { x: shift.dx, y: shift.dy });
			return;
		}
		this.page.step(() => {
			for (const id of this.selection) {
				const object = this.scene.get(id);
				if (!object) continue;
				const at = shifted(shift, object);
				if ((sx === 1 && sy === 1 && turn === 0) || object.t === 'question') this.page.patch(id, at);
				else if (object.t === 'ink') this.page.add(shiftInk(object, shift), id);
				else if (object.t === 'text') {
					scaleTables(object.body, sx);
					// A box that fits its table keeps doing so, and a label among other things its words.
					if (object.w === null && (hasTable(object.body) || !this.oneText)) this.page.patch(id, at);
					else {
						const w = Math.max(NARROWEST, (this.scene.bounds(id)?.w ?? 240) * sx);
						this.page.patch(id, { ...at, w });
					}
				} else this.page.patch(id, { ...at, w: object.w * sx, h: object.h * sy });
			}
		});
		for (const [id, { w, h }] of laidOut) this.textMeasured(id, w, h);
		this.redraw();
	}

	/** The last move, resize, or turn, and whether it made a copy. */
	private last: { shift: Shift; copy: boolean } | null = null;

	/** Does the last move, resize, or turn once more. Before the first one, it makes a copy. */
	transformAgain(): void {
		const box = this.selectionSize;
		if (!this.last || !box) return this.duplicate();
		const { shift, copy } = this.last;
		const { sx, sy, turn } = shift;
		if ((turn !== 0 && this.selectionLine === null) || (sx !== sy && !this.canStretch)) return;
		// A resize or a turn is about the thing itself, wherever it is now.
		const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
		const moved = sx === 1 && sy === 1 && turn === 0;
		this.shift = moved ? shift : { ...shift, dx: 0, dy: 0, origin: turn ? middle : box };
		this.commitShift(copy);
	}

	private apply(shift: Partial<Shift>): void {
		this.shift = { ...STILL, ...shift };
		this.commitShift();
	}

	nudge(dx: number, dy: number): void {
		this.apply({ dx, dy });
	}

	// Exact sizes

	private get selectedInks(): [id: string, ink: Ink][] {
		return [...this.selection].flatMap((id) => {
			const object = this.scene.get(id);
			return object?.t === 'ink' ? [[id, object] as [string, Ink]] : [];
		});
	}

	/** The selected strokes that can be writing, in the order they were written. */
	get selectedWriting(): [x: number, y: number][][] {
		return this.selectedInks
			.filter(([, ink]) => ink.tool !== 'highlighter' && !ink.clean && !ink.knots && !ink.anchors)
			.sort(([, a], [, b]) => a.z - b.z)
			.map(([, ink]) => unpackPoints(ink).map(([x, y]) => [x, y]));
	}

	selectionHas(type: PageObject['t']): boolean {
		return [...this.selection].some((id) => this.scene.get(id)?.t === type);
	}

	/** The box around the selection, measured along the middle of its lines. */
	get selectionSize(): Rect | null {
		// Read so that this is measured again whenever the selection changes.
		if (!this.selectionBox) return null;
		const boxes = [...this.selection]
			.filter((id) => this.scene.get(id)?.t !== 'ink')
			.map((id) => this.scene.bounds(id));
		const inks = lineBox(this.selectedInks.map(([, ink]) => ink));
		return union([...boxes, inks].filter((b) => !!b));
	}

	/** Whether the sides can be pulled. Text and PDF pages keep their proportions. */
	get canStretch(): boolean {
		return !this.selectionHas('text') && !this.selectionHas('pdf') && !this.selectionHas('question');
	}

	/** How thick the selected lines are, or null when something else is selected too. */
	get selectionLine(): number | 'mixed' | null {
		const inks = this.selectedInks;
		if (!this.selectionBox || inks.length === 0 || inks.length < this.selection.size) return null;
		const [first, ...others] = inks.map(([, ink]) => ink.width * ink.s);
		return others.every((w) => Math.abs(w - first!) < 0.05) ? first! : 'mixed';
	}

	/** Gives the selection this width or height, measured from its top left corner. */
	setSize(side: 'w' | 'h', to: number, together: boolean): void {
		const box = this.selectionSize;
		if (!box || box[side] === 0 || to < 1) return;
		const scale = to / box[side];
		const [sx, sy] = together ? [scale, scale] : side === 'w' ? [scale, 1] : [1, scale];
		this.apply({ sx, sy, origin: { x: box.x, y: box.y }, keepLines: true });
	}

	setPlace(to: Partial<Point>): void {
		const box = this.selectionSize;
		if (box) this.apply({ dx: (to.x ?? box.x) - box.x, dy: (to.y ?? box.y) - box.y });
	}

	/** Turns the selected ink clockwise around its middle. */
	turnSelection(degrees: number): void {
		const box = this.selectionSize;
		if (!box || this.selectionLine === null || degrees % 360 === 0) return;
		const origin = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
		this.apply({ turn: (degrees * Math.PI) / 180, origin });
	}

	setLineWidth(width: number): void {
		const wanted = Math.max(0.2, Math.min(200, width));
		this.page.step(() => {
			for (const [id, ink] of this.selectedInks) this.page.patch(id, { width: wanted / ink.s });
		});
	}

	deleteSelection(): void {
		const ids = this.selection;
		this.select([]);
		if (ids.size > 0) this.page.step(() => this.page.remove(ids));
	}

	/** Copies the selected objects a little lower on the same page. */
	duplicate(): void {
		this.insertCopies(copyObjects(this.scene, this.selection), { x: 24, y: 24 });
	}

	/** Adds copied objects and selects them. */
	insertCopies(copies: ObjectCopy[], offset: Point): void {
		const ids = this.page.step(() => copies.map((c) => pasteObject(this.page, c, offset)));
		tools.current = 'select';
		this.select(ids);
	}

	/** Adds plain text in a new box: around a place, or in free room if none is given. */
	insertText(text: string, at?: Point): void {
		const content = {
			type: 'doc',
			content: text.split(/\r?\n/).map((line) => ({
				type: 'paragraph',
				content: line ? [{ type: 'text', text: line }] : []
			}))
		};
		this.insertContent(content, text.length > 60 ? 560 : null, at);
	}

	/** Adds formatted text in a new box: around a place, or in free room if none is given. */
	insertHtml(html: string, w: number | null = 520, at?: Point): void {
		const holder = document.createElement('div');
		holder.innerHTML = html;
		const content = ProseMirrorParser.fromSchema(textSchema).parse(holder).toJSON();
		this.insertContent(content, w, at);
	}

	private insertContent(content: Record<string, unknown>, wanted: number | null, at?: Point): void {
		const w = wanted && Math.min(wanted, this.widest);
		if (!at) return this.insertInRoom(content, w);
		const copy = { t: 'text' as const, z: 0, x: at.x - (w ?? 120) / 2, y: at.y - 40, w, content };
		this.insertCopies([copy], { x: 0, y: 0 });
	}

	/** Adds an empty table, ready to type in its first cell. */
	insertTable(rows: number, columns: number): void {
		const column = Math.min(NEW_COLUMN, Math.floor(this.widest / columns));
		const size = { w: columns * column, h: rows * 34 };
		// The bar of the table is above it while someone types there, and would hide what it lies on.
		const above = 14 + ((settings.largeButtons ? 52 : 38) + 10) / this.camera.z;
		const at = this.placeFor(size, { above });
		const copy = { t: 'text' as const, z: 0, ...at, w: null, content: emptyTable(rows, columns, column) };
		const id = this.page.step(() => pasteObject(this.page, copy, { x: 0, y: 0 }));
		this.select([]);
		tools.current = 'text';
		this.caret = 'start';
		this.bringIntoSight({ ...at, ...size });
		this.draw();
		this.startEditing(id);
	}

	/** Adds text where there is room for it, and selects it. */
	private insertInRoom(content: Record<string, unknown>, w: number | null): void {
		const { page, scene, camera } = this;
		page.undo.stopCapturing();
		// How tall it is only shows on the page, so it is laid out there before its place is known.
		const copy = { t: 'text' as const, z: 0, x: camera.x, y: camera.y, w, content };
		const id = pasteObject(page, copy, { x: 0, y: 0 });
		this.layTexts();
		// A table that is wider than the paper breaks its lines instead.
		if (scene.bounds(id)!.w > this.widest) {
			page.patch(id, { w: this.widest });
			this.layTexts();
		}
		page.patch(id, this.placeFor(scene.bounds(id)!, { self: id }));
		page.undo.stopCapturing();
		tools.current = 'select';
		this.select([id]);
		this.bringIntoSight(scene.bounds(id)!);
	}

	/** How wide something new may be to fit on a sheet, and on the screen of a phone. */
	get widest(): number {
		const sheet = this.paper ? roomOn(this.paper) : Infinity;
		return frame.phone ? Math.min(sheet, Math.max(160, (this.width - 36) / this.camera.z)) : sheet;
	}

	/** Text typed just now has grown its box, which is otherwise noticed a frame later. */
	private measureTexts(): void {
		for (const measure of this.texts) measure();
	}

	/** Lays out a text that was added or changed just now. */
	private layTexts(): void {
		this.draw();
		flushSync();
		this.measureTexts();
	}

	/**
	 * Where something new goes that nobody pointed out a place for: at the caret if nothing is
	 * typed there yet, below the text that is being typed, or else in the first free place in view,
	 * in line with the text there. It covers no text, picture, or ink, and a PDF page or a question
	 * only if nothing else is in view. `self` is the new thing, if it is on the page already. With
	 * `after`, it goes below that.
	 */
	placeFor(
		size: { w: number; h: number },
		{ above = 24, self, after }: { above?: number; self?: string; after?: string } = {}
	): Point {
		this.measureTexts();
		const { scene, paper, editing } = this;
		const typed = scene.bounds(after ?? editing ?? '');
		if (typed && !after && this.textEditor?.isEmpty && !this.tableEditor) return { x: typed.x, y: typed.y };
		const view = viewRect(this.camera, this.clear, this.height);
		const { z } = this.camera;
		const texts = scene.placedIn(view).filter((p) => p.object.t === 'text' && p.id !== self);
		const margin = paper || contains(view, { x: 0, y: view.y }) ? 0 : view.x + 60 / z;
		const left = typed?.x ?? (texts.length > 0 ? Math.min(...texts.map((p) => p.box.x)) : margin);
		const [first, end] = paper ? [0, LEFT + paper.w] : [view.x + 12 / z, view.x + view.w];
		// What is too wide for the view stays in line with the text.
		const last = end - 24 - size.w;
		const from = {
			x: Math.max(first, last < first ? left : Math.min(left, last)),
			y: Math.max(TITLE_HEIGHT, typed ? typed.y + typed.h : view.y + this.covered.top / z)
		};
		const find = (sheets: boolean) =>
			findRoom(from, size, above, paper, (area) => scene.lowestIn(area, sheets, self));
		// What is typed on a PDF page goes on there.
		const free = find(!typed);
		return typed || free.y + size.h <= view.y + view.h ? free : find(false);
	}

	/** Moves the page to have something new in sight, or its top if it is taller than the view. */
	bringIntoSight({ x, y, w, h }: Rect): void {
		const { camera, covered } = this;
		const { z } = camera;
		const [left, right] = [camera.x, camera.x + this.clear / z];
		const [top, bottom] = [camera.y + covered.top / z, camera.y + (this.height - covered.bottom - 24) / z];
		const wide = w > right - left;
		const tall = h > bottom - top - 80 / z;
		const to = { ...camera };
		if (x < left || (x + w > right && !wide)) to.x = wide ? x - 24 / z : x + w / 2 - (right - left) / 2;
		if (y < top || y + h > bottom) to.y = tall ? y - (covered.top + 40) / z : y + h / 2 - this.height / 2 / z;
		if (to.x !== camera.x || to.y !== camera.y) this.glideTo(to);
	}

	/** Puts what was read under the selected handwriting, or in its place. One undo takes both back. */
	insertRead(lines: string[], replace: boolean): void {
		const box = this.selectionBox;
		if (!box) return;
		const content = {
			type: 'doc',
			content: lines.map((text) => ({
				type: 'paragraph',
				content: text ? [{ type: 'text', text }] : []
			}))
		};
		const y = replace ? box.y : box.y + box.h + 12;
		const copy = { t: 'text' as const, z: 0, x: box.x, y, w: null, content };
		const ink = [...this.selection].filter((id) => this.scene.get(id)?.t === 'ink');
		this.page.step(() => {
			if (replace) this.page.remove(ink);
			this.insertCopies([copy], { x: 0, y: 0 });
		});
	}

	/** Every page of the PDF that the selected page came from. */
	selectWholePdf(): void {
		const first = [...this.selection][0];
		const object = first ? this.scene.get(first) : undefined;
		if (object?.t !== 'pdf') return;
		const same = [...this.scene.all()].filter(([, o]) => o.t === 'pdf' && o.asset === object.asset);
		this.select(same.map(([id]) => id));
	}

	/** The selected picture, if that is all that is selected. */
	get selectedImage(): string | null {
		const [id, more] = this.selection;
		return id && !more && this.scene.get(id)?.t === 'image' ? id : null;
	}

	/** The selected curve or path, if that is all that is selected. */
	get selectedLine(): string | null {
		const [id, more] = this.selection;
		return id && !more && this.hasPoints(id) ? id : null;
	}

	startCrop(id: string): void {
		const object = this.scene.get(id);
		if (object?.t !== 'image') return;
		this.select([id]);
		const { x, y, w, h } = object;
		this.cropping = { id, full: fullRect(object), keep: { x, y, w, h } };
	}

	setCrop(keep: Rect): void {
		if (this.cropping) this.cropping = { ...this.cropping, keep };
	}

	/** The rest of the picture stays in the file, so it can be cropped again later. */
	finishCrop(): void {
		const cropping = this.cropping;
		this.cropping = null;
		const object = cropping && this.scene.get(cropping.id);
		if (object?.t !== 'image') return;
		const { id, full, keep } = cropping!;
		const same = (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(object[k] - keep[k]) < 0.01);
		if (!same) this.page.step(() => this.page.patch(id, { ...keep, crop: cropOf(full, keep) }));
	}

	cancelCrop(): void {
		this.cropping = null;
	}

	recolorSelection(color: string): void {
		this.page.step(() => {
			for (const id of this.selection) {
				if (this.scene.get(id)?.t === 'ink') this.page.patch(id, { color });
			}
		});
	}

	// Text

	private clickText(e: { clientX: number; clientY: number }): void {
		const at = this.at(e);
		const found = this.scene.textAt(at);
		this.caret = found ? { x: e.clientX, y: e.clientY } : null;
		if (found) {
			this.startEditing(found.id);
			return;
		}
		const under = this.scene.placedAt(at);
		if (under?.object.t === 'image') {
			this.select([under.id]);
			return;
		}
		// The first line's middle sits where the click was.
		if (this.canWriteAt(at)) this.typeAt({ x: at.x, y: at.y - 12 });
	}

	/** Opens the text that a drag began on, and marks it from there. */
	private markFrom(start: PointerEvent): void {
		const found = this.scene.textAt(this.at(start));
		if (!found) return;
		this.gesture = null;
		this.pointer = null;
		this.caret = { x: start.clientX, y: start.clientY };
		this.startEditing(found.id);
		this.followMarking(start, false);
	}

	/** Goes on with a new line of text: the first of the page, or the next after something on it. */
	typeNext(after?: string): void {
		const line = { w: 1, h: 24 };
		const place = this.placeFor(line, { above: after ? 12 : 24, after });
		this.caret = null;
		this.typeAt(place);
		this.bringIntoSight({ ...place, ...line });
	}

	private typeAt(at: Point): void {
		this.page.undo.stopCapturing();
		// On a phone, lines end at the edge of the screen, and on paper before the edge of the sheet.
		const screen = frame.phone ? this.camera.x + (this.width - 16) / this.camera.z - at.x : Infinity;
		const sheet = this.paper ? LEFT + this.paper.w - 24 - at.x : Infinity;
		const room = Math.min(sheet, Math.max(160, screen));
		const w = room < LINE_WIDTH || frame.phone ? Math.round(Math.max(60, Math.min(LINE_WIDTH, room))) : null;
		const id = this.page.addEmptyText(at.x, at.y, w);
		this.draw();
		this.startEditing(id);
	}

	private startEditing(id: string): void {
		// Text that stayed empty goes away as it closes, and that has to be over before this one opens.
		if (this.editing && this.editing !== id) {
			this.stopEditing();
			flushSync();
		}
		this.editing = id;
		// The editor takes the keyboard now, not a moment later, so no key is lost.
		flushSync();
	}

	stopEditing(): void {
		this.editing = null;
	}

	/** Takes back the last step of what is open on the page, or else of the page itself. */
	undo(): void {
		const { curve, pen } = this;
		if (this.cropping) this.cancelCrop();
		else if (curve) {
			const before = this.curveSteps.back(curve);
			if (!before) return this.dropCurve();
			this.curve = before;
			this.redraw();
		} else if (pen.path) {
			if (!pen.undo()) this.dropPath();
		} else this.page.undo.undo();
	}

	redo(): void {
		const { curve, pen } = this;
		if (this.cropping) return;
		if (curve) {
			this.curve = this.curveSteps.forward(curve) ?? curve;
			this.redraw();
		} else if (pen.path) pen.redo();
		else this.page.undo.redo();
	}

	get canUndo(): boolean {
		return this.steps.back || !!(this.cropping ?? this.curve ?? this.pen.path);
	}

	get canRedo(): boolean {
		if (this.cropping) return false;
		if (this.curve) return this.curveSteps.canRedo;
		return this.pen.path ? this.pen.canRedo : this.steps.forward;
	}

	/** The selection box where it is now, following a drag. */
	private get selected(): Rect | null {
		const box = this.selectionBox;
		if (!box) return null;
		const s = this.shift ?? STILL;
		return { ...shifted(s, box), ...(this.pulled ?? { w: box.w * s.sx, h: box.h * s.sy }) };
	}

	/** The same in screen coordinates. */
	get selectionOnScreen(): Rect | null {
		const box = this.selected;
		const { z } = this.camera;
		return box && { ...toScreen(this.camera, box), w: box.w * z, h: box.h * z };
	}
}

const cleanInk = (shape: Shape): InkPoint[] => asInk(outline(shape));

function coalesced(e: PointerEvent): PointerEvent[] {
	const events = e.getCoalescedEvents?.() ?? [];
	return events.length > 0 ? events : [e];
}

function distance(a: Point, b: Point): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}
