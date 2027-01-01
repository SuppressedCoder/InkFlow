import { cubicIn, cubicInOut, cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import type { AnimationConfig } from 'svelte/animate';
import type { TransitionConfig } from 'svelte/transition';

/*
 * Motion for things that Svelte adds, removes, or moves. Motion that CSS can do alone is in
 * app.css. Nothing here changes the size of the page, so the canvas is laid out once and the
 * pen never waits.
 */

/** In milliseconds. Leaving is faster than arriving. */
const ENTER = 220;
const LEAVE = 150;

const timed = (duration: number) => (prefersReducedMotion.current ? 0 : duration);

/** Brings the sidebar in from the edge of the window it belongs to. */
export const slideIn = (_: Element): TransitionConfig => ({
	duration: timed(ENTER),
	easing: cubicOut,
	css: (_, away) => `translate:${-100 * away}% 0`
});

/**
 * Sends the sidebar back to its edge. Svelte makes it `inert` meanwhile, and its own style lifts
 * it out of the layout then, so the page has its full width from the start.
 */
export const slideOut = (_: Element): TransitionConfig => ({
	duration: timed(LEAVE),
	easing: cubicIn,
	css: (_, away) => `translate:${-100 * away}% 0`
});

export const fadeIn = (_: Element): TransitionConfig => ({
	duration: timed(ENTER),
	easing: cubicOut,
	css: (t) => `opacity:${t}`
});

export const fadeOut = (_: Element): TransitionConfig => ({
	duration: timed(LEAVE),
	easing: cubicIn,
	css: (t) => `opacity:${t}`
});

/** Moves a list item to its new place. Items that stay out of sight just appear there. */
export function glide(_: Element, { from, to }: { from: DOMRect; to: DOMRect }): AnimationConfig {
	const dy = from.top - to.top;
	const seen = Math.min(from.top, to.top) < innerHeight && Math.max(from.bottom, to.bottom) > 0;
	return {
		duration: dy && seen ? timed(ENTER) : 0,
		easing: cubicOut,
		css: (_, away) => `translate:0 ${away * dy}px`
	};
}

/**
 * Grows a list item to its height and shrinks it back, so that the list makes room for it and
 * closes up behind it, and nothing passes over anything else. The easing is the same both ways:
 * when one part of a list closes as another opens, what is around them keeps still.
 */
export function unfold(item: HTMLElement): TransitionConfig {
	const { height, marginTop } = getComputedStyle(item);
	return {
		duration: timed(ENTER),
		easing: cubicInOut,
		css: (t) =>
			`overflow:hidden;opacity:${t};height:${t * parseFloat(height)}px;margin-top:${t * parseFloat(marginTop)}px`
	};
}

/**
 * For a list whose items unfold: call it before the list changes and what it gives after. Items
 * that were only put in another order then move to their new places. `animate:` can't be used
 * there, because it also moves the items that unfolding already moves.
 */
export function reorder(items: () => HTMLElement[]): () => void {
	const before = new Map(items().map((item) => [item, item.getBoundingClientRect().top]));
	return () => {
		const after = items();
		const same = after.length === before.size && after.every((item) => before.has(item));
		if (!same || [...before.keys()].every((item, i) => item === after[i])) return;
		for (const item of after) {
			for (const old of item.getAnimations()) if (old.id === 'reorder') old.cancel();
		}
		const moves = after.map((item) => [item, before.get(item)! - item.getBoundingClientRect().top] as const);
		for (const [item, dy] of moves) {
			if (!dy) continue;
			item.animate(
				{ translate: [`0 ${dy}px`, '0 0'] },
				{ id: 'reorder', duration: timed(ENTER), easing: 'ease-out' }
			);
		}
	};
}

/**
 * Scrolls a list while its items unfold, so that everything from `first` to `last` can be seen, or
 * as much of it as fits. With `top`, `first` also keeps that place in the window if it can. It ends
 * once the rows are still, or when someone scrolls.
 */
export function keepInSight(list: HTMLElement, first: Element, last = first, top?: number): () => void {
	// Rows start to move a moment after they were added.
	const soon = performance.now() + 100;
	const step = () => {
		const [view, a, b] = [list, first, last].map((el) => el.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
		const still = a.top - (top ?? a.top);
		const below = b.bottom - still - view.bottom;
		list.scrollTop += Math.min(still + Math.max(0, below), a.top - view.top);
		const moving = list.getAnimations({ subtree: true }).length > 0;
		if (moving || performance.now() < soon) frame = requestAnimationFrame(step);
	};
	let frame = requestAnimationFrame(step);
	const stop = () => {
		cancelAnimationFrame(frame);
		list.removeEventListener('wheel', stop);
		list.removeEventListener('pointerdown', stop);
	};
	list.addEventListener('wheel', stop, { passive: true });
	list.addEventListener('pointerdown', stop);
	return stop;
}

/** In pixels. What comes from further away than this fades in on the last part of its way. */
const NEAR = 32;

/** Shows where something that just took its place in the layout came from. */
export function arrive(item: Element, from: DOMRect, to: DOMRect): void {
	const [dx, dy] = [from.x - to.x, from.y - to.y];
	const part = Math.min(1, NEAR / Math.hypot(dx, dy));
	item.animate(
		{ translate: [`${dx * part}px ${dy * part}px`, '0 0'], opacity: [part < 1 ? 0 : 1, 1] },
		{ duration: timed(ENTER), easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
	);
}

/** Fades the window over to something else. Nothing in it can be pressed for that moment. */
export function fadeOver(change: () => void): void {
	// Old versions of Safari can't.
	if (prefersReducedMotion.current || !document.startViewTransition) return change();
	// Changing it again at once ends the first fade early, which is fine.
	document.startViewTransition(change).ready.catch(() => {});
}

/** Opens a dialog in front of everything, unless it is open. */
export function showDialog(dialog: HTMLDialogElement): void {
	if (!dialog.open) dialog.showModal();
}

/**
 * For Escape in a dialog, which the app closes itself. If the browser did, the app would only hear
 * of it a moment later, and the focus would go back to what opened the dialog.
 */
export function cancelDialog(e: Event, close: () => void): void {
	// A list of files in the dialog that was left without a choice sends the same event.
	if (e.target !== e.currentTarget) return;
	e.preventDefault();
	close();
}

/** Opens a dialog again that is still fading out. */
export function dialogIn(dialog: HTMLDialogElement): TransitionConfig {
	showDialog(dialog);
	return { duration: 0 };
}

/**
 * Closes a dialog and keeps it around while app.css fades it out. It is closed first, so the
 * page underneath takes the pen and the keyboard right away.
 */
export function dialogOut(dialog: HTMLDialogElement): TransitionConfig {
	if (dialog.open) {
		dialog.close();
		// The browser gives the focus back to what opened the dialog, where canvas shortcuts don't work.
		(document.activeElement as HTMLElement | null)?.blur();
	}
	return { duration: timed(LEAVE) };
}
