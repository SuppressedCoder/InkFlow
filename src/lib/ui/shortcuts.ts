import DOMPurify from 'dompurify';
import { fromClipboard, toClipboard } from '#lib/canvas/clipboard.ts';
import type { PageController } from '#lib/canvas/controller.svelte.ts';
import { settings } from '#lib/settings.svelte.ts';
import { tools } from '#lib/tools.svelte.ts';

/** Whether a key press belongs to a text field rather than the canvas. */
export function typing(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || target.matches('input, textarea, select'))
	);
}

function zoomKey(e: KeyboardEvent, controller: PageController): boolean {
	if (!(e.ctrlKey || e.metaKey)) return false;
	if (e.key === '=' || e.key === '+') controller.zoomTo(controller.camera.z * 1.25);
	else if (e.key === '-') controller.zoomTo(controller.camera.z / 1.25);
	else if (e.key === '0') controller.fitAll();
	else if (e.key === '1') controller.zoomTo(1);
	else return false;
	return true;
}

/** Keys for the curve that is being placed. */
function curveKey(e: KeyboardEvent, mod: boolean, controller: PageController): boolean {
	if (e.key === 'Escape') controller.finishCurve();
	// Enter still works the buttons below the curve.
	else if (e.key === 'Enter' && !(e.target as Element).closest('button')) controller.finishCurve();
	else if (e.key === 'Backspace' || e.key === 'Delete') controller.removeKnot();
	else if (mod && e.key.toLowerCase() === 'z') {
		if (controller.curve?.id) controller.dropCurve();
		else controller.removeKnot();
	} else return false;
	return true;
}

/** Keys for the path that is open in the Pen tool. */
function pathKey(e: KeyboardEvent, mod: boolean, controller: PageController): boolean {
	const { pen } = controller;
	const key = e.key.toLowerCase();
	const step = e.shiftKey ? 10 : 1;
	// Enter still works the buttons below the path.
	if (key === 'escape' || (key === 'enter' && !(e.target as Element).closest('button'))) {
		controller.finishPath();
	} else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) pen.redo();
	else if (mod && key === 'z') {
		if (!pen.undo()) controller.dropPath();
	} else if (mod) return false;
	else if (key === 'backspace' || key === 'delete' || key === '-') controller.removeAnchor();
	else if (key === 'c' && e.shiftKey) pen.toggleCorner();
	else if (key === 'arrowleft') pen.nudge(-step, 0);
	else if (key === 'arrowright') pen.nudge(step, 0);
	else if (key === 'arrowup') pen.nudge(0, -step);
	else if (key === 'arrowdown') pen.nudge(0, step);
	else return false;
	return true;
}

/** Canvas keys. Returns true when the key was used. */
export function canvasKey(e: KeyboardEvent, controller: PageController): boolean {
	const mod = e.ctrlKey || e.metaKey;
	const key = e.key.toLowerCase();
	if (controller.cropping && !typing(e.target)) {
		// Enter and Tab still work the buttons beside the picture.
		if (e.key === 'Escape' || (mod && key === 'z')) controller.cancelCrop();
		else if (e.key === 'Enter' && !(e.target as Element).closest('button')) controller.finishCrop();
		else if (mod || ['Enter', 'Tab', ' '].includes(e.key)) return zoomKey(e, controller);
		return true;
	}
	if (controller.curve && !typing(e.target) && curveKey(e, mod, controller)) return true;
	if (controller.pen.path && !typing(e.target) && pathKey(e, mod, controller)) return true;
	const field = e.target instanceof HTMLElement && e.target.matches('input, textarea, select');
	if (mod && !field) {
		if (key === 'z') {
			if (e.shiftKey) controller.redo();
			else controller.undo();
			return true;
		}
		if (key === 'y') {
			controller.redo();
			return true;
		}
	}
	if (mod) {
		if (zoomKey(e, controller)) return true;
		if (key === 'a' && !typing(e.target)) {
			if (e.shiftKey) controller.select([]);
			else controller.selectAll();
		} else if (key === 'd' && controller.selection.size > 0) controller.transformAgain();
		else if (key === 'u' && !typing(e.target)) settings.set('ink.anchors', !settings.get('ink.anchors'));
		else return false;
		return true;
	}
	if (e.key === 'Escape') {
		if (controller.editing) controller.stopEditing();
		else if (controller.selection.size > 0) controller.select([]);
		else return false;
		return true;
	}
	if (typing(e.target) || e.altKey) return false;
	if (key === ' ') {
		controller.holdSpace(true);
		return true;
	}
	if (key === 'home') {
		controller.goHome();
		return true;
	}
	if (controller.selection.size > 0) {
		const step = e.shiftKey ? 10 : 1;
		if (key === 'delete' || key === 'backspace') controller.deleteSelection();
		else if (key === 'enter' && controller.selectedImage && !(e.target as Element).closest('button')) {
			controller.startCrop(controller.selectedImage);
		} else if (key === 'enter' && controller.selectedLine && !(e.target as Element).closest('button')) {
			controller.editPoints(controller.selectedLine);
		} else if (key === 'arrowleft') controller.nudge(-step, 0);
		else if (key === 'arrowright') controller.nudge(step, 0);
		else if (key === 'arrowup') controller.nudge(0, -step);
		else if (key === 'arrowdown') controller.nudge(0, step);
		else return toolKey(key, e) || otherKey(key, e, controller);
		return true;
	}
	return toolKey(key, e) || otherKey(key, e, controller);
}

/** Keys that need the page, not only a tool. */
function otherKey(key: string, e: KeyboardEvent, controller: PageController): boolean {
	if (e.repeat) return false;
	if (key === 'g' && e.shiftKey) controller.insertTable(3, 3);
	else if (key === 'a' && !e.shiftKey) {
		const line = controller.selectedLine;
		if (line) controller.editPoints(line);
		else tools.current = 'select';
	} else return false;
	return true;
}

/**
 * The keys, as Settings lists them. They are Illustrator's defaults wherever InkFlow has the
 * same tool or command, except that plain E is the eraser too. The others stay off keys that
 * Illustrator uses.
 */
export const TOOL_KEYS: [keys: string[], what: string][] = [
	[['V'], 'Select, then Lasso'],
	[['A'], 'Change the points of the selected drawing'],
	[['Q'], 'Lasso'],
	[['P'], 'Pen tool'],
	[['Shift', '~'], 'Auto curve'],
	[['T'], 'Type'],
	[['B'], 'Ink pen, then your next pen'],
	[['Shift', 'B'], 'Highlighter'],
	[['N'], 'Pencil'],
	[['E'], 'Eraser'],
	[['H'], 'Hand, to move the page'],
	[['Space'], 'Hand while it is held'],
	[['Z'], 'Zoom: click to zoom in, Alt+click to zoom out, or drag sideways'],
	[['Shift', 'G'], 'Add a table'],
	[['1', '–', '9'], 'A pen by its place in the toolbar'],
	[['[', ']'], 'Thinner or thicker line'],
	[['Shift', 'C'], 'Switch a point between corner and smooth'],
	[['Alt'], 'Hold and drag to copy'],
	[['Ctrl', 'D'], 'Do the last move again'],
	[['Ctrl', 'U'], 'Snap to anchors, on or off'],
	[['Ctrl', '⇧', 'A'], 'Select nothing'],
	[['Ctrl', '+'], 'Zoom in'],
	[['Ctrl', '-'], 'Zoom out'],
	[['Ctrl', 'scroll'], 'Zoom at the pointer. A trackpad pinch does too.'],
	[['Ctrl', '0'], 'Show the whole page'],
	[['Ctrl', '1'], 'Actual size'],
	[['Ctrl', 'K'], 'Settings'],
	[['Ctrl', 'F'], 'Search'],
	[['Esc'], 'Stop typing, so these keys work']
];

function toolKey(key: string, { repeat, shiftKey, code }: KeyboardEvent): boolean {
	const number = Number(key);
	if (key === '[') tools.stepWidth(-1);
	else if (key === ']') tools.stepWidth(1);
	// A key that is held down must not run through its group.
	else if (repeat) return false;
	// The key left of 1, wherever the layout puts the ~ itself.
	else if (shiftKey && (code === 'Backquote' || key === '~')) tools.pickLine('curve');
	else if (shiftKey) {
		if (key === 'b') tools.pickKind('highlighter');
		else if (key === 'e') tools.current = 'eraser';
		else return false;
	} else if (key === 'v') tools.current = tools.current === 'select' ? 'lasso' : 'select';
	else if (key === 'q') tools.current = 'lasso';
	else if (key === 't') tools.current = 'text';
	else if (key === 'p') tools.pickLine('path');
	else if (key === 'b') tools.pickKind('pen');
	else if (key === 'n') tools.pickKind('pencil');
	else if (key === 'e') tools.current = 'eraser';
	else if (key === 'h') tools.current = 'pan';
	else if (key === 'z') tools.current = 'zoom';
	else if (number >= 1 && number <= tools.pens.length) tools.pickPen(number - 1);
	else return false;
	return true;
}

export function copySelection(e: ClipboardEvent, controller: PageController, cut: boolean): void {
	if (typing(e.target) || controller.selection.size === 0 || !e.clipboardData) return;
	const { html, text } = toClipboard(controller.scene, controller.selection);
	e.clipboardData.setData('text/html', html);
	e.clipboardData.setData('text/plain', text);
	e.preventDefault();
	if (cut) controller.deleteSelection();
}

/** Pastes objects copied from InkFlow. Returns false if the clipboard holds something else. */
export function pasteObjects(data: DataTransfer, controller: PageController): boolean {
	const found = fromClipboard(data.getData('text/html'));
	if (!found) return false;
	const { copies, box } = found;
	const { x, y } = controller.center;
	controller.insertCopies(copies, { x: x - box.x - box.w / 2, y: y - box.y - box.h / 2 });
	return true;
}

/** Pastes text with a table in it, such as cells from Excel. Returns false for anything else. */
export function pasteTable(html: string, controller: PageController): boolean {
	const holder = document.createElement('div');
	holder.innerHTML = DOMPurify.sanitize(html);
	if (holder.querySelectorAll('table :is(td, th)').length < 2) return false;
	controller.insertHtml(holder.innerHTML, null);
	return true;
}
