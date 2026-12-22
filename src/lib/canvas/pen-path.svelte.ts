import {
	corner, isSmooth, length, minus, nearestOn, plus, pullHandle, reversed, split, straighten, times,
	toggleCorner, type Anchor
} from './bezier.ts';
import type { Point } from './geometry.ts';
import type { PenStyle } from './wet-ink.ts';

/** A path being placed or changed with the Pen tool, in page coordinates. */
export interface OpenPath {
	/** The finished path that this changes, or null for a new one. */
	id: string | null;
	anchors: Anchor[];
	closed: boolean;
	/** The anchor that was pressed last, or -1. Its handles show. */
	active: number;
	/** True while clicks add anchors at the end. */
	growing: boolean;
	changed: boolean;
	/** How a finished path looks. A new one looks like the pen that was used last. */
	style: PenStyle | null;
}

export interface Keys {
	shiftKey: boolean;
	altKey: boolean;
}

/** What a press took hold of. */
type Grip = {
	part: 'anchor' | 'in' | 'out' | 'both';
	from: Point;
	/** The anchor as it was when the press began. */
	start: Anchor;
	moved: boolean;
	/** What letting go without a drag does. */
	click: 'nothing' | 'toggle' | 'end' | 'close';
};

const NONE: Point = { x: 0, y: 0 };

/** The Pen tool's part of one page: it changes the open path, and the page draws and saves it. */
export class PenPath {
	path = $state.raw<OpenPath | null>(null);
	/** Where the next anchor would go. */
	ahead: Point | null = null;
	private grip: Grip | null = null;
	private past: OpenPath[] = [];
	private future: OpenPath[] = [];
	/** The path as it was before the press that is going on. */
	private before: { path: OpenPath | null; steps: number } = { path: null, steps: 0 };

	constructor(private onchange: () => void) {}

	open(path: OpenPath | null): void {
		this.path = path;
		this.ahead = null;
		this.grip = null;
		this.past = [];
		this.future = [];
		this.onchange();
	}

	/** The handles to show: those of the pressed anchor, and those beside it that face it. */
	get handles(): { index: number; side: 'in' | 'out'; at: Point }[] {
		if (!this.path || this.path.active < 0) return [];
		const { anchors, closed, active } = this.path;
		const n = anchors.length;
		const shown = [
			{ index: active, side: 'out' as const },
			{ index: active, side: 'in' as const },
			{ index: closed ? (active - 1 + n) % n : active - 1, side: 'out' as const },
			{ index: closed ? (active + 1) % n : active + 1, side: 'in' as const }
		];
		return shown.flatMap(({ index, side }, i) => {
			const anchor = anchors[index];
			if (!anchor || length(anchor[side]) === 0 || (i > 1 && index === active)) return [];
			return [{ index, side, at: plus(anchor, anchor[side]) }];
		});
	}

	/** Whether a press here would take hold of an anchor or a handle. */
	holds(at: Point, reach: number): boolean {
		const near = (p: Point) => length(minus(p, at)) <= reach;
		return this.handles.some((h) => near(h.at)) || !!this.path?.anchors.some(near);
	}

	/**
	 * Presses the page, where a new anchor would go to `place`. Returns false when the press
	 * was beside a finished path, which ends it.
	 */
	press(at: Point, reach: number, { shiftKey, altKey }: Keys, place = at): boolean {
		const { path } = this;
		this.before = { path, steps: this.past.length };
		this.ahead = null;
		if (!path) {
			this.open({
				id: null, anchors: [corner(place)], closed: false, active: 0, growing: true, changed: true,
				style: null
			});
			this.grip = { part: 'both', from: at, start: corner(place), moved: true, click: 'nothing' };
			return true;
		}
		const { anchors, growing } = path;
		const near = (p: Point) => length(minus(p, at));
		const handle = this.handles.find((h) => near(h.at) <= reach);
		if (handle) {
			const start = anchors[handle.index]!;
			this.grip = { part: handle.side, from: at, start, moved: false, click: 'nothing' };
			this.path = { ...path, active: handle.index };
			return true;
		}
		const nearest = anchors.reduce((best, a, i) => (near(a) < near(anchors[best]!) ? i : best), 0);
		if (near(anchors[nearest]!) <= reach) {
			const closes = growing && nearest === 0 && anchors.length > 1;
			const ends = growing && nearest === anchors.length - 1;
			this.grip = {
				part: altKey || closes ? 'both' : 'anchor',
				from: at,
				start: anchors[nearest]!,
				moved: false,
				click: altKey ? 'toggle' : closes ? 'close' : ends ? 'end' : 'nothing'
			};
			this.path = { ...path, active: nearest };
			return true;
		}
		if (growing) {
			const last = anchors.at(-1)!;
			const added = corner(shiftKey ? plus(last, straighten(minus(at, last))) : place);
			this.change({ anchors: [...anchors, added], active: anchors.length });
			this.grip = { part: 'both', from: at, start: added, moved: true, click: 'nothing' };
			return true;
		}
		const found = nearestOn(anchors, path.closed, at, reach);
		if (!found) return false;
		const index = found.segment + 1;
		const next = split(anchors, found.segment, found.t);
		this.change({ anchors: next, active: index });
		this.grip = { part: 'anchor', from: at, start: next[index]!, moved: true, click: 'nothing' };
		return true;
	}

	/** Follows a press. An anchor that is moved goes where `snap` puts it. */
	drag(at: Point, { shiftKey, altKey }: Keys, slack: number, snap: (p: Point) => Point): void {
		const { path, grip } = this;
		if (!path || !grip) return;
		const by = minus(at, grip.from);
		if (!grip.moved) {
			if (length(by) < slack) return;
			grip.moved = true;
			this.change({ closed: path.closed || grip.click === 'close' });
		}
		const { start, part } = grip;
		const keep = (p: Point) => (shiftKey ? straighten(p) : p);
		let anchor: Anchor;
		if (part === 'anchor') {
			const to = plus(start, keep(by));
			anchor = { ...start, ...(shiftKey ? to : snap(to)) };
		} else if (part === 'both') {
			const out = length(by) < slack ? NONE : keep(minus(at, start));
			// Closing bends the side that arrives. The side that left first keeps its length.
			if (grip.click === 'close') anchor = pullHandle(start, 'in', times(out, -1), altKey);
			else anchor = { ...start, out, in: altKey ? start.in : times(out, -1) };
		} else anchor = pullHandle(start, part, keep(minus(at, start)), altKey || !isSmooth(start));
		this.path = { ...this.path!, anchors: path.anchors.with(path.active, anchor) };
		this.onchange();
	}

	/** Ends a press. Returns true when it finished the path. */
	release(): boolean {
		const { path, grip } = this;
		this.grip = null;
		if (!path || !grip) return false;
		if (grip.click === 'close') {
			if (!grip.moved) this.change({ closed: true });
			return true;
		}
		if (grip.moved) return false;
		if (grip.click === 'toggle') this.toggleCorner();
		if (grip.click !== 'end') return false;
		// A click on the last anchor takes its handle away, so the next side can start straight.
		const last = path.anchors.at(-1)!;
		if (length(last.out) === 0) return true;
		this.change({ anchors: path.anchors.with(-1, { ...last, out: NONE }) });
		return false;
	}

	/** Takes back the press that is going on. */
	cancel(): void {
		if (!this.grip) return;
		const { path, steps } = this.before;
		this.grip = null;
		this.path = path;
		this.past.length = steps;
		this.onchange();
	}

	hover(at: Point, shiftKey: boolean): void {
		if (!this.path?.growing) return;
		const last = this.path.anchors.at(-1)!;
		this.ahead = shiftKey ? plus(last, straighten(minus(at, last))) : at;
		this.onchange();
	}

	/** Whether the pressed anchor is smooth, or null when none is pressed. */
	get smooth(): boolean | null {
		const anchor = this.path?.anchors[this.path.active];
		return anchor ? isSmooth(anchor) : null;
	}

	toggleCorner(): void {
		if (!this.path || this.smooth === null) return;
		const { anchors, closed, active } = this.path;
		this.change({ anchors: toggleCorner(anchors, closed, active) });
	}

	nudge(dx: number, dy: number): void {
		const anchor = this.path?.anchors[this.path.active];
		if (!anchor) return;
		const { anchors, active } = this.path!;
		this.change({ anchors: anchors.with(active, { ...anchor, ...plus(anchor, { x: dx, y: dy }) }) });
	}

	/** Takes the pressed anchor away. Returns false when nothing is left to draw. */
	remove(): boolean {
		if (!this.path || this.path.active < 0) return true;
		const { anchors, active, closed } = this.path;
		this.change({
			anchors: anchors.toSpliced(active, 1),
			active: Math.max(0, active - 1),
			closed: closed && anchors.length > 3
		});
		return this.path.anchors.length > 1 || (this.path.growing && this.path.anchors.length > 0);
	}

	/** Whether clicks can go on from the pressed anchor. */
	get canContinue(): boolean {
		if (!this.path || this.path.growing || this.path.closed) return false;
		const { anchors, active } = this.path;
		return active === 0 || active === anchors.length - 1;
	}

	continue(): void {
		if (!this.canContinue) return;
		const { anchors, active } = this.path!;
		const next = active === 0 ? reversed(anchors) : anchors;
		this.change({ anchors: next, active: next.length - 1, growing: true });
	}

	/** Takes back one step. Returns false when there is none. */
	undo(): boolean {
		return this.step(this.past, this.future);
	}

	redo(): boolean {
		return this.step(this.future, this.past);
	}

	private step(from: OpenPath[], to: OpenPath[]): boolean {
		const next = from.pop();
		if (!next || !this.path) return false;
		to.push(this.path);
		this.path = next;
		this.grip = null;
		this.onchange();
		return true;
	}

	private change(change: Partial<OpenPath>): void {
		if (!this.path) return;
		this.past.push(this.path);
		this.future = [];
		this.path = { ...this.path, ...change, changed: true };
		this.onchange();
	}
}
